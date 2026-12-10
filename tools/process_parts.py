#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""零件贴图后处理流水线。

把 AI 生成的零件原图处理成游戏可用的 256x256 贴图与纯白剪影：

    python tools/process_parts.py --in <原图目录> --out assets/game/res/parts [--report <json路径>]

输入文件必须命名为 part_<id>.png，输出 part_<id>.png 与 part_<id>_mask.png
（与 spec 接口契约 §11 资源命名一致）。

所有原图先在内存里处理并校验，全部合格才写盘；任何一张不合格都以非零退出码结束，
列出不合格文件与原因，并且不会覆盖已有的输出。
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image

CANVAS = 256
FILL_RATIO = 0.80
LONG_EDGE = int(round(CANVAS * FILL_RATIO))  # 205
DEFAULT_TOLERANCE = 24
DEFAULT_MASK_THRESHOLD = 128
TRANSPARENT_ALPHA = 8  # alpha <= 8 视为透明
MASK_WHITE = (255, 255, 255)

COVERAGE_MIN = 0.35
COVERAGE_MAX = 0.95
MAX_CENTER_OFFSET = 6.0
MIN_MARGIN = 4

INPUT_PREFIX = "part_"
MASK_SUFFIX = "_mask"
ID_PATTERN = re.compile(r"^[A-Za-z0-9_]+$")


@dataclass
class PartResult:
    src: Path
    part_id: str = ""
    ok: bool = True
    reasons: list = field(default_factory=list)
    notes: list = field(default_factory=list)
    needs_manual: bool = False
    src_size: tuple = None
    keyed: bool = False
    bg_color: tuple = None
    body_size: tuple = None
    scale: float = None
    out_size: tuple = None
    coverage: float = None
    center_offset: float = None
    center_delta: tuple = None
    margin: int = None
    part_arr: np.ndarray = None
    mask_arr: np.ndarray = None

    def fail(self, reason: str) -> None:
        self.ok = False
        self.reasons.append(reason)


def parse_args(argv=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="把零件原图后处理成 256x256 贴图与纯白剪影，并产出校验报告。"
    )
    parser.add_argument("--in", dest="src", required=True, help="原图目录（内含 part_<id>.png）")
    parser.add_argument("--out", dest="dst", required=True, help="输出目录，例如 assets/game/res/parts")
    parser.add_argument("--report", default=None, help="校验报告 JSON 路径（可选，不传则只打印终端表格）")
    parser.add_argument(
        "--tolerance",
        type=int,
        default=DEFAULT_TOLERANCE,
        help=f"背景色抠除容差（每通道最大差值），默认 {DEFAULT_TOLERANCE}",
    )
    parser.add_argument(
        "--mask-threshold",
        type=int,
        default=DEFAULT_MASK_THRESHOLD,
        help=f"剪影 alpha 二值化阈值，默认 {DEFAULT_MASK_THRESHOLD}；传 0 表示保留原 alpha",
    )
    return parser.parse_args(argv)


def part_id_from_name(name: str):
    stem = Path(name).stem
    if not stem.startswith(INPUT_PREFIX):
        return None
    part_id = stem[len(INPUT_PREFIX):]
    if not part_id or part_id.endswith(MASK_SUFFIX) or not ID_PATTERN.match(part_id):
        return None
    return part_id


def detect_background(arr: np.ndarray, tolerance: int):
    """按四角像素判断背景色。四角全透明时返回 (None, notes)，表示无需抠图。"""
    h, w = arr.shape[:2]
    corners = np.array(
        [arr[0, 0], arr[0, w - 1], arr[h - 1, 0], arr[h - 1, w - 1]], dtype=np.int32
    )
    notes = []
    opaque = corners[:, 3] > TRANSPARENT_ALPHA
    if not opaque.any():
        return None, notes
    if not opaque.all():
        notes.append("四角透明度不一致，仅用不透明角估计背景色")
    rgb = corners[opaque][:, :3]
    bg = np.round(np.median(rgb, axis=0)).astype(np.int32)
    spread = int(np.max(np.abs(rgb - bg)))
    if spread > tolerance:
        notes.append(f"四角背景色不一致（最大通道差 {spread} > 容差 {tolerance}），背景色取四角中值")
    return bg, notes


def key_background(arr: np.ndarray, bg: np.ndarray, tolerance: int) -> np.ndarray:
    """按容差抠除背景色；容差到两倍容差之间做软边，并还原边缘像素的固有色。"""
    rgb = arr[..., :3].astype(np.float32)
    alpha = arr[..., 3].astype(np.float32) / 255.0
    dist = np.max(np.abs(rgb - bg.reshape(1, 1, 3).astype(np.float32)), axis=-1)
    soft = np.clip((dist - tolerance) / float(max(tolerance, 1)), 0.0, 1.0)
    a = alpha * soft

    fg = rgb.copy()
    band = (a > 0.02) & (a < 0.999)
    if band.any():
        a_band = a[band][:, None]
        unmixed = (rgb[band] - bg.reshape(1, 3).astype(np.float32) * (1.0 - a_band)) / a_band
        fg[band] = np.clip(unmixed, 0.0, 255.0)
    fg[a <= 0.02] = 0.0

    out = np.empty_like(arr)
    out[..., :3] = np.round(fg).astype(np.uint8)
    out[..., 3] = np.round(a * 255.0).astype(np.uint8)
    return out


def alpha_bbox(arr: np.ndarray):
    """alpha > 0 的包围盒 (x0, y0, x1, y1)，x1/y1 为开区间；全透明返回 None。"""
    ys, xs = np.nonzero(arr[..., 3] > 0)
    if ys.size == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def frame_opaque_ratio(arr: np.ndarray, ring: int = 2) -> float:
    """原图最外圈 ring 像素里的非透明占比，用来判断背景是否抠净、主体是否被原图裁切。"""
    h, w = arr.shape[:2]
    frame = np.zeros((h, w), dtype=bool)
    frame[:ring, :] = True
    frame[-ring:, :] = True
    frame[:, :ring] = True
    frame[:, -ring:] = True
    solid = arr[..., 3] > 0
    return float(np.count_nonzero(solid & frame)) / float(frame.sum())


def fit_size(w: int, h: int, long_edge: int = LONG_EDGE):
    """等比缩放后的尺寸：最长边固定为 long_edge。"""
    if w >= h:
        return long_edge, max(1, min(long_edge, int(round(h * long_edge / float(w)))))
    return max(1, min(long_edge, int(round(w * long_edge / float(h))))), long_edge


def resize_premultiplied(arr: np.ndarray, size) -> np.ndarray:
    """预乘 alpha 后再缩放，避免透明区域的颜色渗进边缘。"""
    w, h = size
    rgb = arr[..., :3].astype(np.float32) / 255.0
    alpha = arr[..., 3].astype(np.float32) / 255.0
    premul = np.concatenate([rgb * alpha[..., None], alpha[..., None]], axis=-1)

    out = np.empty((h, w, 4), dtype=np.float32)
    for i in range(4):
        channel = Image.fromarray(np.ascontiguousarray(premul[..., i], dtype=np.float32))
        out[..., i] = np.asarray(channel.resize((w, h), Image.LANCZOS), dtype=np.float32)

    a = np.clip(out[..., 3], 0.0, 1.0)
    safe = np.maximum(a[..., None], 1e-4)
    rgb_out = np.where(a[..., None] > 1e-4, out[..., :3] / safe, 0.0)
    rgb_out = np.clip(rgb_out, 0.0, 1.0)

    result = np.empty((h, w, 4), dtype=np.uint8)
    result[..., :3] = np.round(rgb_out * 255.0).astype(np.uint8)
    result[..., 3] = np.round(a * 255.0).astype(np.uint8)
    result[result[..., 3] == 0] = 0
    return result


def paste_centered(arr: np.ndarray, canvas: int = CANVAS) -> np.ndarray:
    h, w = arr.shape[:2]
    out = np.zeros((canvas, canvas, 4), dtype=np.uint8)
    x0 = (canvas - w) // 2
    y0 = (canvas - h) // 2
    out[y0:y0 + h, x0:x0 + w] = arr
    return out


def build_mask(arr: np.ndarray, threshold: int) -> np.ndarray:
    """纯白剪影：RGB 全 255，alpha 取自零件图（可按阈值二值化让边缘干净）。"""
    mask = np.zeros_like(arr)
    mask[..., :3] = MASK_WHITE
    if threshold > 0:
        mask[..., 3] = np.where(arr[..., 3] >= threshold, 255, 0).astype(np.uint8)
    else:
        mask[..., 3] = arr[..., 3]
    return mask


def validate(res: PartResult, mask_threshold: int) -> None:
    part = res.part_arr
    mask = res.mask_arr
    h, w = part.shape[:2]
    res.out_size = (w, h)
    if (w, h) != (CANVAS, CANVAS):
        res.fail(f"输出尺寸 {w}x{h} 不是 {CANVAS}x{CANVAS}")

    mh, mw = mask.shape[:2]
    if (mw, mh) != (CANVAS, CANVAS):
        res.fail(f"剪影尺寸 {mw}x{mh} 不是 {CANVAS}x{CANVAS}")
    if not np.all(mask[..., :3] == np.array(MASK_WHITE, dtype=np.uint8)):
        res.fail("剪影 RGB 不是纯白 (255,255,255)")
    expected_alpha = (
        np.where(part[..., 3] >= mask_threshold, 255, 0).astype(np.uint8)
        if mask_threshold > 0
        else part[..., 3]
    )
    if not np.array_equal(mask[..., 3], expected_alpha):
        res.fail("剪影 alpha 与零件 alpha 不一致")

    solid = part[..., 3] > 0
    res.coverage = float(solid.mean())
    if not (COVERAGE_MIN <= res.coverage <= COVERAGE_MAX):
        res.fail(f"非透明像素占比 {res.coverage:.3f} 不在 [{COVERAGE_MIN}, {COVERAGE_MAX}]")

    bbox = alpha_bbox(part)
    if bbox is None:
        res.fail("输出没有非透明像素")
        return
    x0, y0, x1, y1 = bbox
    dx = (x0 + x1) / 2.0 - CANVAS / 2.0
    dy = (y0 + y1) / 2.0 - CANVAS / 2.0
    res.center_delta = (dx, dy)
    res.center_offset = float(math.hypot(dx, dy))
    res.margin = int(min(x0, y0, CANVAS - x1, CANVAS - y1))
    if res.center_offset > MAX_CENTER_OFFSET:
        res.fail(f"包围盒中心偏差 {res.center_offset:.2f}px 超过 {MAX_CENTER_OFFSET}px")
    if res.margin < MIN_MARGIN:
        res.fail(f"alpha 距画布边界仅 {res.margin}px（需 >= {MIN_MARGIN}px）")


def process_one(path: Path, args: argparse.Namespace) -> PartResult:
    res = PartResult(src=path)
    res.part_id = part_id_from_name(path.name) or ""
    if not res.part_id:
        res.fail("文件名必须为 part_<id>.png（id 仅含字母/数字/下划线，且不以 _mask 结尾）")
        return res

    try:
        with Image.open(path) as im:
            im.load()
            arr = np.array(im.convert("RGBA"), dtype=np.uint8)
    except Exception as exc:  # noqa: BLE001 - 任何读取失败都算这个文件不合格
        res.fail(f"读取失败：{exc}")
        return res

    res.src_size = (arr.shape[1], arr.shape[0])
    notes = []
    bg, bg_notes = detect_background(arr, args.tolerance)
    notes.extend(bg_notes)

    if bg is not None:
        before = int(np.count_nonzero(arr[..., 3] > 0))
        arr = key_background(arr, bg, args.tolerance)
        after = int(np.count_nonzero(arr[..., 3] > 0))
        res.keyed = True
        res.bg_color = tuple(int(v) for v in bg)
        if before > 0:
            removed = 1.0 - after / float(before)
            if removed < 0.02:
                notes.append(f"抠图几乎没有效果（仅移除 {removed * 100:.1f}% 像素），主体可能与背景色过近")
            elif removed > 0.90:
                notes.append(f"抠图移除了 {removed * 100:.1f}% 像素，主体可能与背景色过近")

    frame_ratio = frame_opaque_ratio(arr)
    if frame_ratio > 0.02:
        notes.append(
            f"原图外框仍有 {frame_ratio * 100:.1f}% 非透明像素（背景未抠净或主体被原图边界裁切）"
        )

    res.notes = notes
    res.needs_manual = bool(notes)

    bbox = alpha_bbox(arr)
    if bbox is None:
        res.fail("没有非透明像素，无法裁切")
        return res
    x0, y0, x1, y1 = bbox
    body = arr[y0:y1, x0:x1]
    body_w, body_h = body.shape[1], body.shape[0]

    new_w, new_h = fit_size(body_w, body_h)
    res.body_size = (new_w, new_h)
    res.scale = round(max(new_w, new_h) / float(max(body_w, body_h)), 4)

    canvas = paste_centered(resize_premultiplied(body, (new_w, new_h)))
    res.part_arr = canvas
    res.mask_arr = build_mask(canvas, args.mask_threshold)
    validate(res, args.mask_threshold)
    return res


def _disp_width(text: str) -> int:
    return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1 for ch in text)


def _pad(text: str, width: int) -> str:
    return text + " " * max(0, width - _disp_width(text))


def _fmt_pair(pair) -> str:
    return f"{pair[0]}x{pair[1]}" if pair else "-"


def print_table(results) -> None:
    headers = ("文件", "id", "尺寸", "覆盖率", "偏差", "边距", "抠图", "需人工", "结果", "原因")
    rows = []
    for r in results:
        rows.append(
            (
                r.src.name,
                r.part_id or "-",
                _fmt_pair(r.out_size),
                f"{r.coverage:.3f}" if r.coverage is not None else "-",
                f"{r.center_offset:.2f}" if r.center_offset is not None else "-",
                str(r.margin) if r.margin is not None else "-",
                "是" if r.keyed else "否",
                "是" if r.needs_manual else "否",
                "合格" if r.ok else "不合格",
                "；".join(r.reasons),
            )
        )
    widths = []
    for i, header in enumerate(headers):
        width = _disp_width(header)
        for row in rows:
            width = max(width, _disp_width(row[i]))
        widths.append(width)

    def fmt(row):
        return "  ".join(_pad(cell, widths[i]) for i, cell in enumerate(row)).rstrip()

    print(fmt(headers))
    print("  ".join("-" * width for width in widths))
    for row in rows:
        print(fmt(row))


def build_report(args, src: Path, dst: Path, results) -> dict:
    files = []
    for r in results:
        files.append(
            {
                "file": r.src.name,
                "id": r.part_id or None,
                "ok": r.ok,
                "reasons": list(r.reasons),
                "needsManual": r.needs_manual,
                "notes": list(r.notes),
                "source": {
                    "width": r.src_size[0] if r.src_size else None,
                    "height": r.src_size[1] if r.src_size else None,
                    "backgroundKeyed": r.keyed,
                    "backgroundColor": list(r.bg_color) if r.bg_color else None,
                },
                "output": {
                    "size": list(r.out_size) if r.out_size else None,
                    "bodySize": list(r.body_size) if r.body_size else None,
                    "scale": r.scale,
                },
                "metrics": {
                    "coverage": round(r.coverage, 4) if r.coverage is not None else None,
                    "centerOffset": round(r.center_offset, 3) if r.center_offset is not None else None,
                    "centerDelta": [round(v, 3) for v in r.center_delta] if r.center_delta else None,
                    "margin": r.margin,
                },
                "outputs": (
                    [f"part_{r.part_id}.png", f"part_{r.part_id}_mask.png"] if r.part_id else []
                ),
            }
        )
    passed = sum(1 for r in results if r.ok)
    return {
        "tool": "process_parts.py",
        "input": str(src),
        "output": str(dst),
        "params": {
            "canvas": CANVAS,
            "longEdge": LONG_EDGE,
            "tolerance": args.tolerance,
            "maskThreshold": args.mask_threshold,
        },
        "thresholds": {
            "coverage": [COVERAGE_MIN, COVERAGE_MAX],
            "maxCenterOffset": MAX_CENTER_OFFSET,
            "minMargin": MIN_MARGIN,
        },
        "summary": {"total": len(results), "passed": passed, "failed": len(results) - passed},
        "files": files,
    }


def main(argv=None) -> int:
    args = parse_args(argv)
    src = Path(args.src)
    dst = Path(args.dst)
    if not src.is_dir():
        print(f"错误：输入目录不存在：{src}", file=sys.stderr)
        return 2

    files = sorted(p for p in src.iterdir() if p.is_file() and p.suffix.lower() == ".png")
    if not files:
        print(f"错误：{src} 里没有 .png 文件", file=sys.stderr)
        return 2

    results = [process_one(path, args) for path in files]
    print_table(results)
    for r in results:
        if r.notes:
            print(f"提示 {r.src.name}：" + "；".join(r.notes))

    if args.report:
        report_path = Path(args.report)
        if report_path.parent != Path(""):
            report_path.parent.mkdir(parents=True, exist_ok=True)
        report = build_report(args, src, dst, results)
        report_path.write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"报告：{report_path}")

    failed = [r for r in results if not r.ok]
    if failed:
        print("")
        print(f"不合格 {len(failed)}/{len(results)} 个文件，未写入任何输出：")
        for r in failed:
            print(f"  - {r.src.name}：" + "；".join(r.reasons))
        return 1

    dst.mkdir(parents=True, exist_ok=True)
    for r in results:
        Image.fromarray(r.part_arr).save(dst / f"part_{r.part_id}.png", format="PNG", optimize=True)
        Image.fromarray(r.mask_arr).save(
            dst / f"part_{r.part_id}_mask.png", format="PNG", optimize=True
        )
    print("")
    print(f"全部 {len(results)} 个零件合格，已写入 {len(results) * 2} 个文件到 {dst}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
