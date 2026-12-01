"""3D Mesh Part Segmenter for Interactive Exploded / Split View.

Splits a `.glb` asset into named sub-meshes inside a multi-node `.glb` scene:
1. If the input already has multiple disconnected geometry components (>= 2),
   preserves them as distinct named parts (merged down to `num_parts` if noisy).
2. If the input is a single watertight mesh (typical of TRELLIS / TripoSR),
   clusters triangle face centroids + normals into `num_parts` coherent regions
   using deterministic k-means (pure NumPy, zero sklearn dependency required).

Each exported node (`Part_1`, `Part_2`, ...) is preserved as a separate mesh in
the `.glb` so Three.js can explode parts radially from the model center and
isolate/highlight individual parts in the browser.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Tuple
import numpy as np


def _deterministic_kmeans(features: np.ndarray, k: int, max_iter: int = 25, seed: int = 42) -> np.ndarray:
    """Lightweight deterministic k-means (NumPy only) for face-level mesh clustering."""
    n = features.shape[0]
    k = max(1, min(k, n))
    rng = np.random.default_rng(seed)

    # K-means++ initialization for balanced spatial partitions
    centroids = np.empty((k, features.shape[1]), dtype=np.float64)
    first_idx = int(rng.integers(0, n))
    centroids[0] = features[first_idx]
    min_dist_sq = np.sum((features - centroids[0]) ** 2, axis=1)

    for c in range(1, k):
        total = float(min_dist_sq.sum())
        if total <= 1e-12:
            centroids[c] = features[int(rng.integers(0, n))]
        else:
            probs = min_dist_sq / total
            idx = int(rng.choice(n, p=probs))
            centroids[c] = features[idx]
        dist_sq = np.sum((features - centroids[c]) ** 2, axis=1)
        min_dist_sq = np.minimum(min_dist_sq, dist_sq)

    labels = np.zeros(n, dtype=np.int32)
    for _ in range(max_iter):
        # Compute squared distances to each centroid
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


def segment_glb_to_parts(
    input_glb: Path | str,
    output_glb: Path | str,
    num_parts: int = 4,
    normal_weight: float = 0.25,
) -> Dict[str, Any]:
    """Segment a `.glb` file into `num_parts` named sub-meshes for split/exploded viewing."""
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

    # Step 1: Try natural connected components first
    components = [c for c in mesh.split(only_watertight=False) if len(c.faces) >= 4]
    part_meshes: List[trimesh.Trimesh] = []

    if 2 <= len(components) <= num_parts:
        part_meshes = sorted(components, key=lambda m: len(m.faces), reverse=True)
    else:
        # Step 2: Cluster faces by normalized centroid + surface normal
        face_centers = mesh.triangles_center.astype(np.float64)
        bbox_span = np.maximum(mesh.bounds[1] - mesh.bounds[0], 1e-6)
        norm_centers = (face_centers - mesh.bounds[0]) / bbox_span

        face_normals = mesh.face_normals.astype(np.float64) * normal_weight
        features = np.hstack([norm_centers, face_normals])
        labels = _deterministic_kmeans(features, k=num_parts, seed=42)

        for idx in range(num_parts):
            face_indices = np.where(labels == idx)[0]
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
        "input_faces": int(len(mesh.faces)),
        "parts_count": len(parts_meta),
        "parts": parts_meta,
        "output_path": str(out_path),
    }
