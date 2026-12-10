#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 pixelfx 导出的多行雪碧图重排成单行。

单行的好处：
  - 运行时只需要按 x 偏移切帧，不依赖引擎对 rect 原点的解释；
  - 纹理高度只有一帧，显存更省。

用法：
    python tools/bake_fx.py --src D:/.../pixelfx-main/records
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "assets" / "game" / "res"

# 导出名 → (pixelfx 记录目录, 记录文件名, 输出文件名)
SHEETS = {
    "collect-burst": ("pickups/collect-burst", "collect-burst", "fx_place"),
    "poof": ("spawn/poof", "poof", "fx_wrong"),
    "crit-hit": ("impacts/crit-hit", "crit-hit", "fx_win"),
}
# 缩小一半再拼：单行总宽压到 2048 以内，低端机也不会超纹理上限；显示时按 2 倍最近邻放大
SHRINK = 2


def bake(src_root: Path, record_dir: str, record_name: str, out_name: str) -> None:
    meta_path = src_root / record_dir / f"{record_name}.json"
    png_path = src_root / record_dir / f"{record_name}.png"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))["meta"]["pixelfx"]
    frames = int(meta["frames"])
    cols = int(meta["columns"])
    fw, fh = int(meta["frameSize"][0]), int(meta["frameSize"][1])

    sheet = Image.open(png_path).convert("RGBA")
    tw, th = fw // SHRINK, fh // SHRINK
    out = Image.new("RGBA", (tw * frames, th), (0, 0, 0, 0))
    for i in range(frames):
        col = i % cols
        row = i // cols
        frame = sheet.crop((col * fw, row * fh, col * fw + fw, row * fh + fh))
        frame = frame.resize((tw, th), Image.NEAREST)
        out.paste(frame, (i * tw, 0))

    out.save(RES / "fx" / f"{out_name}.png", format="PNG", optimize=True)
    print(f"[fx] {out_name}: {frames}f {fw}x{fh} -> {out.width}x{out.height}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--src",
        default=str(Path.home() / "claude" / "dev-games" / "pixelfx-main" / "records"),
        help="pixelfx 的 records 目录",
    )
    args = parser.parse_args()
    src = Path(args.src)
    for record_dir, record_name, out_name in SHEETS.values():
        bake(src, record_dir, record_name, out_name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
