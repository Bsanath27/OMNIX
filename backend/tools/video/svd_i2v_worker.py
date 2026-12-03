"""Standalone Stable Video Diffusion (SVD) Image-to-Video worker for Apple Silicon MPS.

Runs under system Python (where PyTorch/Diffusers/MPS are installed) so OMNIX's core
.venv remains PyTorch-free.
"""
import argparse
import os
from pathlib import Path
import torch
from diffusers import StableVideoDiffusionPipeline
from diffusers.utils import export_to_video, load_image


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert an image to a diffusion video via SVD on MPS.")
    parser.add_argument("--image", required=True, help="Input image path")
    parser.add_argument("--output", required=True, help="Output MP4 path")
    parser.add_argument("--model", default="stabilityai/stable-video-diffusion-img2vid")
    parser.add_argument("--width", type=int, default=576)
    parser.add_argument("--height", type=int, default=320)
    parser.add_argument("--frames", type=int, default=14)
    parser.add_argument("--fps", type=int, default=7)
    parser.add_argument("--steps", type=int, default=15)
    parser.add_argument("--motion-bucket-id", type=int, default=127)
    parser.add_argument("--noise-aug-strength", type=float, default=0.02)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    # Apple MPS float16 overflows to NaN in AutoencoderKLTemporalDecoder; bfloat16 avoids NaN.
    dtype = torch.bfloat16 if device == "mps" else torch.float32

    pipe = StableVideoDiffusionPipeline.from_pretrained(
        args.model,
        torch_dtype=dtype,
        variant="fp16" if device == "mps" else None,
    )
    pipe.enable_attention_slicing()
    pipe = pipe.to(device)

    img = load_image(args.image).convert("RGB").resize((args.width, args.height))
    generator = torch.Generator(device="cpu").manual_seed(args.seed)

    result = pipe(
        img,
        width=args.width,
        height=args.height,
        num_frames=args.frames,
        num_inference_steps=args.steps,
        decode_chunk_size=2,
        motion_bucket_id=args.motion_bucket_id,
        noise_aug_strength=args.noise_aug_strength,
        generator=generator,
    )
    frames = result.frames[0]
    import numpy as np
    arr = np.asarray(frames[0], dtype=np.float32)
    if float(arr.std()) < 1.0:
        raise RuntimeError(f"SVD produced blank/degenerate frame (std={arr.std():.3f})")
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    export_to_video(frames, str(out_path), fps=args.fps)
    print(f"SVD_OK:{out_path}:{len(frames)}:std={arr.std():.1f}", flush=True)


if __name__ == "__main__":
    main()
