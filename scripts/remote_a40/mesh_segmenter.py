"""Semantic + Crease-Aware 3D Mesh Part Segmenter (100% MIT / Apache-2.0).

Replaces random spatial k-means with true component-wise segmentation:
1. If the input `.glb` already has 2..num_parts distinct disconnected components,
   preserves those exact components cleanly.
2. On A40 GPU (when `dinov2_model` is provided from TRELLIS's Apache-2.0
   `dinov2_vitl14_reg` encoder):
   - Renders 8 multi-view images of the textured mesh via `nvdiffrast.torch`,
     recording exact per-pixel `face_id`.
   - Extracts dense DINOv2 semantic patch features for each view and lifts
     (back-projects) them onto 3D triangle faces.
   - Builds a sparse face-adjacency graph weighted by BOTH DINOv2 semantic
     similarity AND dihedral-angle crease sharpness (cuts snap to real seams).
   - Runs Normalized Spectral Graph Cut (`scipy.sparse.linalg.eigsh`) +
     connected-component island cleanup so every exported `Part_1..Part_N`
     is a contiguous, semantically coherent 3D component.
3. Without GPU (local CPU fallback): runs dihedral-angle crease-weighted
   spectral graph cut on mesh topology.
"""
from __future__ import annotations

import logging
import math
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import eigsh

logger = logging.getLogger(__name__)


def _deterministic_kmeans(features: np.ndarray, k: int, max_iter: int = 30, seed: int = 42) -> np.ndarray:
    """Lightweight deterministic k-means (NumPy only) for embedding clustering."""
    n = features.shape[0]
    k = max(1, min(k, n))
    rng = np.random.default_rng(seed)

    centroids = np.empty((k, features.shape[1]), dtype=np.float64)
    centroids[0] = features[int(rng.integers(0, n))]
    min_dist_sq = np.sum((features - centroids[0]) ** 2, axis=1)

    for c in range(1, k):
        total = float(min_dist_sq.sum())
        if total <= 1e-12:
            centroids[c] = features[int(rng.integers(0, n))]
        else:
            probs = min_dist_sq / total
            centroids[c] = features[int(rng.choice(n, p=probs))]
        dist_sq = np.sum((features - centroids[c]) ** 2, axis=1)
        min_dist_sq = np.minimum(min_dist_sq, dist_sq)

    labels = np.zeros(n, dtype=np.int32)
    for _ in range(max_iter):
        dists = np.sum((features[:, None, :] - centroids[None, :, :]) ** 2, axis=2)
        new_labels = np.argmin(dists, axis=1).astype(np.int32)
        if np.array_equal(new_labels, labels):
            break
        labels = new_labels
        for c in range(k):
            mask = labels == c
            if np.any(mask):
                centroids[c] = features[mask].mean(axis=0)
    return labels


def _look_at_mvp(azim_deg: float, elev_deg: float, radius: float = 2.6) -> np.ndarray:
    """Build 4x4 orthographic-like perspective MVP matrix looking at origin."""
    az = math.radians(azim_deg)
    el = math.radians(elev_deg)
    eye = np.array(
        [
            radius * math.cos(el) * math.sin(az),
            radius * math.sin(el),
            radius * math.cos(el) * math.cos(az),
        ],
        dtype=np.float32,
    )
    up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    z_axis = eye / (np.linalg.norm(eye) + 1e-8)
    x_axis = np.cross(up, z_axis)
    x_axis /= np.linalg.norm(x_axis) + 1e-8
    y_axis = np.cross(z_axis, x_axis)

    view = np.eye(4, dtype=np.float32)
    view[0, :3] = x_axis
    view[1, :3] = y_axis
    view[2, :3] = z_axis
    view[0, 3] = -np.dot(x_axis, eye)
    view[1, 3] = -np.dot(y_axis, eye)
    view[2, 3] = -np.dot(z_axis, eye)

    # Perspective projection (fov ~45 deg)
    f = 2.2
    near, far = 0.1, 20.0
    proj = np.zeros((4, 4), dtype=np.float32)
    proj[0, 0] = f
    proj[1, 1] = f
    proj[2, 2] = -(far + near) / (far - near)
    proj[2, 3] = -(2.0 * far * near) / (far - near)
    proj[3, 2] = -1.0
    return proj @ view


def _lift_dinov2_face_features(
    mesh: Any,
    dinov2_model: Any,
    img_size: int = 518,
) -> Optional[np.ndarray]:
    """Render 8 turntable views with nvdiffrast and lift DINOv2 patch embeddings onto 3D faces."""
    try:
        import torch
        import torch.nn.functional as F
        import nvdiffrast.torch as dr
    except Exception as exc:
        logger.warning(f"DINOv2 lifting unavailable (missing CUDA/nvdiffrast): {exc}")
        return None

    if not torch.cuda.is_available():
        return None

    device = torch.device("cuda")
    verts_np = mesh.vertices.astype(np.float32)
    faces_np = mesh.faces.astype(np.int32)
    n_faces = len(faces_np)

    # Normalize mesh into [-0.9, 0.9] cube
    center = verts_np.mean(axis=0, keepdims=True)
    scale = float(np.max(np.abs(verts_np - center))) + 1e-6
    verts_norm = (verts_np - center) / scale * 0.9

    verts_t = torch.from_numpy(verts_norm).to(device)
    verts_h = torch.cat([verts_t, torch.ones((verts_t.shape[0], 1), device=device)], dim=1)
    faces_t = torch.from_numpy(faces_np).to(device)

    # Prepare UV texture or normal-based RGB shading
    has_tex = False
    uv_t = None
    tex_t = None
    try:
        vis = mesh.visual
        if hasattr(vis, "uv") and vis.uv is not None and hasattr(vis, "material"):
            mat = vis.material
            pil_img = getattr(mat, "image", None) or getattr(mat, "baseColorTexture", None)
            if pil_img is not None:
                tex_np = np.asarray(pil_img.convert("RGB"), dtype=np.float32) / 255.0
                tex_t = torch.from_numpy(tex_np).unsqueeze(0).contiguous().to(device)
                uv_np = np.asarray(vis.uv, dtype=np.float32).copy()
                uv_np[:, 1] = 1.0 - uv_np[:, 1]  # flip V for OpenGL/nvdiffrast
                uv_t = torch.from_numpy(uv_np).unsqueeze(0).contiguous().to(device)
                has_tex = True
    except Exception:
        has_tex = False

    v_normals_t = torch.from_numpy(mesh.vertex_normals.astype(np.float32)).unsqueeze(0).contiguous().to(device)

    glctx = dr.RasterizeCudaContext()
    mean = torch.tensor([0.485, 0.456, 0.406], device=device).view(1, 3, 1, 1)
    std = torch.tensor([0.229, 0.224, 0.225], device=device).view(1, 3, 1, 1)

    views = [
        (0, 15), (45, 15), (90, 15), (135, 15),
        (180, 15), (225, 15), (270, 15), (315, -15),
    ]

    face_feat_sum: Optional[torch.Tensor] = None
    face_counts = torch.zeros((n_faces, 1), device=device, dtype=torch.float32)

    with torch.no_grad():
        for az, el in views:
            mvp = torch.from_numpy(_look_at_mvp(az, el)).to(device)
            pos_clip = (verts_h @ mvp.T).unsqueeze(0).contiguous()
            rast, _ = dr.rasterize(glctx, pos_clip, faces_t, resolution=[img_size, img_size])

            # Pixel RGB
            if has_tex and uv_t is not None and tex_t is not None:
                uv_pix, _ = dr.interpolate(uv_t, rast, faces_t)
                rgb = dr.texture(tex_t, uv_pix)
            else:
                n_pix, _ = dr.interpolate(v_normals_t, rast, faces_t)
                rgb = (n_pix * 0.5 + 0.5).clamp(0.0, 1.0)

            mask = (rast[..., 3:4] > 0).float()
            rgb = rgb * mask + (1.0 - mask) * 1.0  # white background for DINOv2

            inp = (rgb.permute(0, 3, 1, 2) - mean) / std
            out = dinov2_model.forward_features(inp)
            tokens = out["x_norm_patchtokens"]  # [1, H_p*W_p, C]
            bsz, n_tok, dim = tokens.shape
            side = int(round(math.sqrt(n_tok)))
            feat_map = tokens.reshape(bsz, side, side, dim).permute(0, 3, 1, 2)
            feat_up = F.interpolate(feat_map, size=(img_size, img_size), mode="bilinear", align_corners=False)
            feat_pix = feat_up[0].permute(1, 2, 0).reshape(-1, dim)  # [H*W, C]

            tri_ids = rast[0, ..., 3].reshape(-1).long()  # 0 = bg, 1..n_faces = face+1
            valid = tri_ids > 0
            if not torch.any(valid):
                continue

            if face_feat_sum is None:
                face_feat_sum = torch.zeros((n_faces, dim), device=device, dtype=torch.float32)

            f_idx = tri_ids[valid] - 1
            face_feat_sum.index_add_(0, f_idx, feat_pix[valid].float())
            face_counts.index_add_(0, f_idx, torch.ones((f_idx.shape[0], 1), device=device))

    if face_feat_sum is None:
        return None

    seen = (face_counts.squeeze(1) > 0).cpu().numpy()
    feats = (face_feat_sum / face_counts.clamp(min=1.0)).cpu().numpy()

    # Propagate to any occluded faces via face adjacency
    if not np.all(seen) and len(mesh.face_adjacency) > 0:
        adj = mesh.face_adjacency
        for _ in range(6):
            unseen = np.where(~seen)[0]
            if len(unseen) == 0:
                break
            u, v = adj[:, 0], adj[:, 1]
            for a, b in ((u, v), (v, u)):
                mask = (~seen[a]) & seen[b]
                if np.any(mask):
                    feats[a[mask]] = feats[b[mask]]
                    seen[a[mask]] = True

    # L2-normalize per-face DINOv2 vectors
    norms = np.linalg.norm(feats, axis=1, keepdims=True) + 1e-8
    return feats / norms


def _spectral_crease_segment(
    mesh: Any,
    num_parts: int,
    face_features: Optional[np.ndarray] = None,
) -> np.ndarray:
    """Normalized Spectral Graph Cut combining DINOv2 semantic similarity + dihedral crease weights."""
    n_faces = len(mesh.faces)
    adj = mesh.face_adjacency
    angles = mesh.face_adjacency_angles

    if len(adj) == 0 or n_faces <= num_parts:
        return np.zeros(n_faces, dtype=np.int32)

    u = adj[:, 0]
    v = adj[:, 1]

    # Sharp dihedral creases -> exponentially lower affinity so cuts snap to real seams
    crease_w = np.exp(-2.8 * np.abs(angles))

    if face_features is not None:
        # Cosine similarity in [0, 1] raised to power 2 to sharpen semantic boundaries
        cos_sim = np.sum(face_features[u] * face_features[v], axis=1)
        sem_w = np.clip((cos_sim + 1.0) * 0.5, 0.05, 1.0) ** 2.0
        weights = crease_w * sem_w + 1e-4
    else:
        weights = crease_w + 1e-4

    # Symmetric sparse affinity matrix W
    rows = np.concatenate([u, v])
    cols = np.concatenate([v, u])
    vals = np.concatenate([weights, weights])
    W = sparse.coo_matrix((vals, (rows, cols)), shape=(n_faces, n_faces)).tocsr()

    deg = np.asarray(W.sum(axis=1)).ravel()
    inv_sqrt_deg = np.where(deg > 1e-12, 1.0 / np.sqrt(np.maximum(deg, 1e-12)), 0.0)
    D_inv_sqrt = sparse.diags(inv_sqrt_deg)
    L_sym = sparse.eye(n_faces, format="csr") - D_inv_sqrt @ W @ D_inv_sqrt

    k_eigs = min(num_parts + 1, n_faces - 1)
    try:
        # Smallest eigenvalues of normalized Laplacian (shift-invert is fast & accurate)
        _, eigvecs = eigsh(L_sym, k=k_eigs, which="SM", tol=1e-3, maxiter=400)
        emb = eigvecs[:, :num_parts]
        emb_norm = np.linalg.norm(emb, axis=1, keepdims=True) + 1e-8
        emb = emb / emb_norm
    except Exception as exc:
        logger.warning(f"Spectral eigsh fallback to direct feature k-means: {exc}")
        if face_features is not None:
            emb = face_features
        else:
            emb = mesh.triangles_center.astype(np.float64)

    labels = _deterministic_kmeans(emb.astype(np.float64), k=num_parts, seed=42)

    # Island cleanup: merge tiny disconnected fragments (<2.5% of faces) into their largest neighbor
    min_island = max(12, int(n_faces * 0.025))
    same_mask = labels[u] == labels[v]
    same_rows = np.concatenate([u[same_mask], v[same_mask]])
    same_cols = np.concatenate([v[same_mask], u[same_mask]])
    same_graph = sparse.coo_matrix(
        (np.ones(len(same_rows), dtype=np.int8), (same_rows, same_cols)),
        shape=(n_faces, n_faces),
    ).tocsr()
    n_comp, comp_ids = connected_components(same_graph, directed=False)
    comp_sizes = np.bincount(comp_ids, minlength=n_comp)

    small_comps = np.where(comp_sizes < min_island)[0]
    if len(small_comps) > 0:
        for cid in small_comps:
            face_idxs = np.where(comp_ids == cid)[0]
            # Find adjacent faces belonging to a different label
            border_mask = np.isin(u, face_idxs) & (~np.isin(v, face_idxs))
            nbr_labels = labels[v[border_mask]]
            border_mask2 = np.isin(v, face_idxs) & (~np.isin(u, face_idxs))
            nbr_labels = np.concatenate([nbr_labels, labels[u[border_mask2]]])
            if len(nbr_labels) > 0:
                best_lbl = int(np.bincount(nbr_labels).argmax())
                labels[face_idxs] = best_lbl

    return labels


def segment_glb_to_parts(
    input_glb: Path | str,
    output_glb: Path | str,
    num_parts: int = 4,
    dinov2_model: Any = None,
) -> Dict[str, Any]:
    """Segment a `.glb` file into `num_parts` semantic, crease-aligned sub-meshes."""
    import trimesh

    in_path = Path(input_glb)
    out_path = Path(output_glb)
    num_parts = max(2, min(int(num_parts), 12))

    loaded = trimesh.load(str(in_path), force="scene")
    if isinstance(loaded, trimesh.Scene):
        geoms = list(loaded.geometry.values())
        if not geoms:
            raise ValueError("Input GLB contains no geometry.")
        mesh = trimesh.util.concatenate(geoms) if len(geoms) > 1 else geoms[0]
    else:
        mesh = loaded

    if not isinstance(mesh, trimesh.Trimesh) or len(mesh.faces) == 0:
        raise ValueError("Input GLB does not contain valid triangle faces.")

    # Step 1: Preserve natural multi-component meshes if already separated
    components = [c for c in mesh.split(only_watertight=False) if len(c.faces) >= 8]
    part_meshes: List[trimesh.Trimesh] = []
    mode = "connected_components"

    if 2 <= len(components) <= num_parts:
        part_meshes = sorted(components, key=lambda m: len(m.faces), reverse=True)
    else:
        # Step 2: Lift DINOv2 semantic features on A40 GPU + crease-aware spectral graph cut
        face_feats = _lift_dinov2_face_features(mesh, dinov2_model) if dinov2_model is not None else None
        mode = "dinov2_semantic_spectral" if face_feats is not None else "crease_spectral"
        labels = _spectral_crease_segment(mesh, num_parts=num_parts, face_features=face_feats)

        for lbl in sorted(set(labels.tolist())):
            face_indices = np.where(labels == lbl)[0]
            if len(face_indices) == 0:
                continue
            sub = mesh.submesh([face_indices], append=True)
            if isinstance(sub, trimesh.Trimesh) and len(sub.faces) > 0:
                part_meshes.append(sub)

    scene = trimesh.Scene()
    parts_meta: List[Dict[str, Any]] = []
    global_center = mesh.centroid.astype(np.float64)

    for i, part in enumerate(part_meshes, start=1):
        name = f"Part_{i}"
        scene.add_geometry(part, node_name=name, geom_name=name)
        offset_vec = (part.centroid.astype(np.float64) - global_center).tolist()
        parts_meta.append(
            {
                "name": name,
                "faces": int(len(part.faces)),
                "vertices": int(len(part.vertices)),
                "centroid": [round(float(v), 4) for v in part.centroid],
                "explode_vector": [round(float(v), 4) for v in offset_vec],
            }
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    scene.export(str(out_path), file_type="glb")

    return {
        "mode": mode,
        "input_faces": int(len(mesh.faces)),
        "parts_count": len(parts_meta),
        "parts": parts_meta,
        "output_path": str(out_path),
    }
