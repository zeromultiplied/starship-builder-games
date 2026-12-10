#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""程序化美术流水线：生成营地主页、8 关背景、外星生物、地图 / 图鉴背景、面板九宫格、按钮、图标与系统徽章。

设计原则（来自 pixelfx / 文章里「像素靠算、不靠画」的结论）：
  - 所有图都是确定性生成：固定随机种子，同一份代码产出同一套图；
  - 形状用 2 倍超采样绘制再降采样，保证平涂色块的边缘干净；
  - 每张图限制调色板并做有序抖动，避免渐变糊成一片、也压住 PNG 体积；
  - 光源统一来自左上，暗部只压一档，高光只留最亮的一小块。

用法：
    python tools/gen_art.py                 # 生成全部素材
    python tools/gen_art.py --only bg_hull  # 只生成某一张（调试用）
"""

from __future__ import annotations

import argparse
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "assets" / "game" / "res"

W, H = 640, 960
SS = 2  # 超采样倍数
BAYER = np.array(
    [
        [0, 8, 2, 10],
        [12, 4, 14, 6],
        [3, 11, 1, 9],
        [15, 7, 13, 5],
    ],
    dtype=np.float32,
) / 16.0


# ---------------------------------------------------------------- 颜色工具


def rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t: float):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def shade(color, k: float):
    """k < 1 压暗，k > 1 提亮。"""
    return tuple(max(0, min(255, int(round(c * k)))) for c in color)


# ---------------------------------------------------------------- 基础画布


def gradient(top: str, bottom: str, w: int = W, h: int = H) -> Image.Image:
    a, b = np.array(rgb(top), dtype=np.float32), np.array(rgb(bottom), dtype=np.float32)
    t = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    arr = a[None, None, :] * (1 - t) + b[None, None, :] * t
    arr = np.repeat(arr, w, axis=1)
    # 轻微有序抖动，量化后不出现色带
    dither = (np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w, None] - 0.5) * 2.0
    arr = np.clip(arr + dither, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGB")


def fbm(w: int, h: int, scale: int, octaves: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    total = np.zeros((h, w), dtype=np.float32)
    weight = 0.0
    for o in range(octaves):
        gw = max(2, w // (scale >> o))
        gh = max(2, h // (scale >> o))
        grid = rng.random((gh, gw)).astype(np.float32)
        layer = np.array(
            Image.fromarray((grid * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC),
            dtype=np.float32,
        ) / 255.0
        total += layer * (0.5 ** o)
        weight += 0.5 ** o
    return total / max(weight, 1e-4)


def nebula(img: Image.Image, color: str, seed: int, strength: float, scale: int = 160,
           bias: float = 0.52, region=None) -> Image.Image:
    arr = np.array(img, dtype=np.float32)
    h, w = arr.shape[:2]
    n = fbm(w, h, scale, 4, seed)
    n = np.clip((n - bias) / max(1e-3, 1 - bias), 0, 1) ** 1.6
    if region is not None:
        x0, y0, x1, y1 = region
        mask = np.zeros((h, w), dtype=np.float32)
        mask[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)] = 1
        mask = np.array(
            Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(w / 12)),
            dtype=np.float32,
        ) / 255.0
        n *= mask
    c = np.array(rgb(color), dtype=np.float32)
    arr += c[None, None, :] * n[..., None] * strength
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def glow(img: Image.Image, cx: float, cy: float, radius: float, color: str, strength: float,
         power: float = 2.2) -> Image.Image:
    arr = np.array(img, dtype=np.float32)
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / max(1.0, radius)
    g = np.clip(1 - d, 0, 1) ** power * strength
    c = np.array(rgb(color), dtype=np.float32)
    arr += c[None, None, :] * g[..., None]
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def starfield(img: Image.Image, count: int, seed: int, y0=0, y1=H, bright=0.9,
              big_every=18) -> Image.Image:
    rng = random.Random(seed)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for i in range(count):
        x = rng.randrange(0, W)
        y = rng.randrange(y0, y1)
        r = rng.choice([0.6, 0.8, 1.0, 1.0, 1.4, 2.0])
        a = int(180 * bright * rng.uniform(0.35, 1.0))
        tone = rng.choice([(255, 255, 255), (200, 230, 255), (255, 226, 190)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=tone + (a,))
        if i % big_every == 0:
            arm = rng.choice([2, 3, 4])
            d.line([x - arm, y, x + arm, y], fill=tone + (min(255, a + 40),), width=1)
            d.line([x, y - arm, x, y + arm], fill=tone + (min(255, a + 40),), width=1)
    return Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")


def planet(img: Image.Image, cx: float, cy: float, r: float, colors: dict, seed: int = 1,
           light=(-0.55, -0.45), ring: bool = False, ring_color: str = "#8FA3C8",
           band_freq: float = 3.2, craters: int = 0) -> Image.Image:
    """平涂星球：受光面亮一档、背光面压暗，横向色带 + 可选环。"""
    arr = np.array(img, dtype=np.float32)
    h, w = arr.shape[:2]
    x0, x1 = int(max(0, cx - r - 8)), int(min(w, cx + r + 8))
    y0, y1 = int(max(0, cy - r - 8)), int(min(h, cy + r + 8))
    if x1 <= x0 or y1 <= y0:
        return img
    yy, xx = np.mgrid[y0:y1, x0:x1]
    nx = (xx - cx) / r
    ny = (yy - cy) / r
    d2 = nx * nx + ny * ny
    inside = d2 <= 1.0
    nz = np.sqrt(np.clip(1.0 - d2, 0, 1))
    lx, ly = light
    lz = 0.62
    ln = math.sqrt(lx * lx + ly * ly + lz * lz)
    ndl = np.clip((nx * lx + ny * ly + nz * lz) / ln, 0, 1)
    shade_map = 0.22 + 0.78 * ndl

    base = np.array(rgb(colors["base"]), dtype=np.float32)
    dark = np.array(rgb(colors.get("dark", colors["base"])), dtype=np.float32)
    lit = np.array(rgb(colors.get("lit", colors["base"])), dtype=np.float32)
    bandc = np.array(rgb(colors.get("band", colors["base"])), dtype=np.float32)

    wob = fbm(x1 - x0, y1 - y0, 48, 3, seed) * 0.35
    band = np.sin((ny + wob) * math.pi * band_freq) * 0.5 + 0.5
    base_rgb = base[None, None, :] * (1 - 0.45 * band[..., None]) + bandc[None, None, :] * (0.45 * band[..., None])

    col = dark[None, None, :] * (1 - shade_map[..., None]) + lit[None, None, :] * shade_map[..., None]
    col = col * 0.55 + base_rgb * 0.45
    # 边缘光
    rim = np.clip((np.sqrt(np.clip(d2, 0, 1)) - 0.86) / 0.14, 0, 1)
    col += np.array(rgb(colors.get("rim", "#AFFBFF")), dtype=np.float32)[None, None, :] * rim[..., None] * 0.7

    if craters:
        rng = random.Random(seed + 7)
        for _ in range(craters):
            a = rng.uniform(0, math.tau)
            rr = rng.uniform(0, 0.72)
            px = cx + math.cos(a) * rr * r
            py = cy + math.sin(a) * rr * r
            cr = rng.uniform(0.04, 0.11) * r
            m = ((xx - px) ** 2 + (yy - py) ** 2) <= cr * cr
            m &= inside
            col[m] *= 0.78
            m2 = ((xx - px + cr * 0.22) ** 2 + (yy - py - cr * 0.22) ** 2) <= (cr * 0.72) ** 2
            col[m2 & inside] *= 1.18

    region = arr[y0:y1, x0:x1]
    region[inside] = col[inside]
    arr[y0:y1, x0:x1] = region
    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")

    if ring:
        rc = rgb(ring_color)
        rx, ry = r * 1.85, r * 0.42
        # 环先画在星球后面：内侧会被星球本体盖住
        back = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        bd = ImageDraw.Draw(back)
        for k, alpha in ((1.0, 110), (0.78, 62), (0.58, 34)):
            bd.ellipse(
                [cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k],
                outline=rc + (alpha,),
                width=max(1, int(3 * k)),
            )
        out = Image.alpha_composite(out.convert("RGBA"), back)
        # 再补前景下半环，压住星球下沿
        front = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        fd = ImageDraw.Draw(front)
        for k, alpha in ((1.0, 150), (0.78, 90), (0.58, 50)):
            fd.arc(
                [cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k],
                8, 172, fill=rc + (alpha,), width=max(1, int(3 * k)),
            )
        out = Image.alpha_composite(out, front).convert("RGB")
    return out


# ---------------------------------------------------------------- 形状层


class Pen:
    """在 2 倍画布上用设计坐标画形状。"""

    def __init__(self, draw: ImageDraw.ImageDraw):
        self.d = draw

    def poly(self, pts, fill=None, outline=None, width: int = 2):
        p = [(x * SS, y * SS) for x, y in pts]
        self.d.polygon(p, fill=fill, outline=outline, width=width * SS)

    def line(self, pts, fill, width: int = 2, joint="curve"):
        p = [(x * SS, y * SS) for x, y in pts]
        self.d.line(p, fill=fill, width=width * SS, joint=joint)

    def ellipse(self, box, fill=None, outline=None, width: int = 2):
        self.d.ellipse([v * SS for v in box], fill=fill, outline=outline, width=width * SS)

    def circle(self, cx, cy, r, fill=None, outline=None, width: int = 2):
        self.ellipse([cx - r, cy - r, cx + r, cy + r], fill, outline, width)

    def rect(self, box, fill=None, outline=None, width: int = 2, radius: int = 0):
        b = [v * SS for v in box]
        if radius:
            self.d.rounded_rectangle(b, radius=radius * SS, fill=fill, outline=outline, width=width * SS)
        else:
            self.d.rectangle(b, fill=fill, outline=outline, width=width * SS)

    def arc(self, box, start, end, fill, width: int = 2):
        self.d.arc([v * SS for v in box], start, end, fill=fill, width=width * SS)


def draw_layer(img: Image.Image, fn, blur: float = 0.0, alpha: int = 255) -> Image.Image:
    layer = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
    pen = Pen(ImageDraw.Draw(layer))
    fn(pen)
    small = layer.resize((W, H), Image.LANCZOS)
    if blur > 0:
        small = small.filter(ImageFilter.GaussianBlur(blur))
    if alpha < 255:
        a = small.getchannel("A").point(lambda v: v * alpha // 255)
        small.putalpha(a)
    return Image.alpha_composite(img.convert("RGBA"), small).convert("RGB")


def ridge_pts(base_y: float, amp: float, seed: int, roughness: float = 0.55,
              left: float = -20, right: float = W + 20) -> list:
    rng = random.Random(seed)
    step = (right - left)
    heights = [base_y + rng.uniform(-amp, amp) * 0.4 for _ in range(5)]
    for _ in range(4):
        new = []
        for i in range(len(heights) - 1):
            a, b = heights[i], heights[i + 1]
            mid = (a + b) / 2 + rng.uniform(-1, 1) * amp * roughness
            new.extend([a, mid])
        new.append(heights[-1])
        heights = new
        roughness *= 0.55
        amp *= 0.62
    count = len(heights) - 1
    pts = [(left + step * i / count, heights[i]) for i in range(len(heights))]
    pts += [(right, H + 20), (left, H + 20)]
    return pts


def mountain(pen: Pen, base_y, amp, color, seed, outline=None, roughness=0.55):
    pen.poly(ridge_pts(base_y, amp, seed, roughness), fill=color, outline=outline, width=2)


def rocks(pen: Pen, items, color, outline=None):
    for cx, cy, r, squash in items:
        pts = []
        for i in range(7):
            a = math.tau * i / 7
            rr = r * (0.75 + 0.25 * ((i * 37) % 5) / 4)
            pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr * squash))
        pen.poly(pts, fill=color, outline=outline, width=2)


def window_grid(pen: Pen, x, y, w, h, cols, rows, color, gap=4):
    cw = (w - gap * (cols - 1)) / cols
    ch = (h - gap * (rows - 1)) / rows
    for r in range(rows):
        for c in range(cols):
            pen.rect([x + c * (cw + gap), y + r * (ch + gap), x + c * (cw + gap) + cw, y + r * (ch + gap) + ch], fill=color)


def crashed_ship(pen: Pen, cx, cy, scale, body, dark, glass, breach):
    """半埋的飞船残骸：机头朝左、尾部断裂，侧视剪影。"""
    s = scale
    pts = [
        (-150, 20), (-132, -18), (-96, -40), (-28, -50), (38, -44), (76, -26),
        (104, 4), (150, 12), (166, 34), (120, 44), (26, 52), (-70, 46), (-124, 38),
    ]
    pen.poly([(cx + x * s, cy + y * s) for x, y in pts], fill=body, outline=dark, width=3)
    # 机头驾驶舱
    pen.poly(
        [(cx - 128 * s, cy - 8 * s), (cx - 92 * s, cy - 34 * s), (cx - 44 * s, cy - 38 * s),
         (cx - 40 * s, cy - 10 * s)],
        fill=glass, outline=dark, width=2,
    )
    # 机身分缝
    for dx in (-62, -8, 46):
        pen.line([(cx + dx * s, cy - 40 * s), (cx + dx * s, cy + 44 * s)], fill=dark, width=2)
    # 断裂口
    pen.poly(
        [(cx + 20 * s, cy - 34 * s), (cx + 54 * s, cy - 20 * s), (cx + 40 * s, cy - 2 * s),
         (cx + 66 * s, cy + 10 * s), (cx + 34 * s, cy + 30 * s), (cx + 12 * s, cy + 14 * s)],
        fill=dark,
    )
    pen.circle(cx + 40 * s, cy + 2 * s, 9 * s, fill=breach)
    pen.circle(cx + 40 * s, cy + 2 * s, 4 * s, fill="#FFF0C0")
    # 尾翼
    pen.poly(
        [(cx + 90 * s, cy - 22 * s), (cx + 116 * s, cy - 66 * s), (cx + 138 * s, cy - 62 * s),
         (cx + 130 * s, cy + 6 * s)],
        fill=shade(rgb(body), 0.82), outline=dark, width=3,
    )
    # 舷窗
    for i in range(3):
        pen.circle(cx + (-96 + i * 24) * s, cy - 6 * s, 5 * s, fill=shade(rgb(glass), 1.25))
    # 受光边：左上到右上一条亮线
    pen.line([(cx - 132 * s, cy - 18 * s), (cx - 96 * s, cy - 40 * s), (cx - 28 * s, cy - 50 * s),
              (cx + 38 * s, cy - 44 * s)], fill=shade(rgb(body), 1.45), width=3)


def smoke_plume(pen: Pen, cx, cy, count, seed, color, r0=10, r1=26, drift=18, alpha=150):
    """半透明烟团叠加：比一串实心圆更像烟。"""
    rng = random.Random(seed)
    for i in range(count):
        t = i / max(1, count - 1)
        x = cx + math.sin(t * 3.4 + rng.uniform(-0.3, 0.3)) * drift * t + rng.uniform(-6, 6)
        y = cy - t * (110 if count > 8 else 60) + rng.uniform(-4, 4)
        r = r0 + (r1 - r0) * t + rng.uniform(-2, 2)
        a = int(alpha * (0.5 + 0.5 * (1 - t)) * rng.uniform(0.8, 1.0))
        pen.circle(x, y, r, fill=rgb(color) + (a,))
        pen.circle(x - r * 0.2, y - r * 0.2, r * 0.45, fill=rgb(color) + (min(255, a + 20),))


# ---------------------------------------------------------------- 场景基元


def finish(img: Image.Image, colors: int = 72, path: Path | None = None) -> Image.Image:
    """限制调色板并保存，避免渐变糊成一片，也压住体积。"""
    q = img.convert("RGB").quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    out = q.convert("RGB")
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
        out.save(path, format="PNG", optimize=True)
    return out


def vignette(img: Image.Image, strength: float = 0.45) -> Image.Image:
    arr = np.array(img, dtype=np.float32)
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx - w / 2) / (w / 2)
    ny = (yy - h / 2) / (h / 2)
    d = np.clip(np.sqrt(nx * nx * 0.72 + ny * ny) / 1.25, 0, 1)
    arr *= (1 - strength * d[..., None] ** 1.6)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def clouds(pen: Pen, y, color, seed, count=12, rmin=40, rmax=110):
    rng = random.Random(seed)
    for _ in range(count):
        cx = rng.uniform(-20, W + 20)
        cy = y + rng.uniform(-18, 18)
        r = rng.uniform(rmin, rmax)
        pen.ellipse([cx - r, cy - r * 0.28, cx + r, cy + r * 0.28], fill=color)


# ---------------------------------------------------------------- 8 个关卡场景


def scene_home(path: Path):
    img = gradient("#05091A", "#0B1733")
    img = nebula(img, "#1F5FA8", 11, 0.55, 170, region=(0.15, 0.0, 0.95, 0.55))
    img = nebula(img, "#7A4FB0", 12, 0.35, 220, region=(0.0, 0.25, 0.7, 0.75))
    img = starfield(img, 260, 21, 0, H - 120)
    img = glow(img, 520, 180, 240, "#2A7A9A", 0.35)
    img = planet(img, 470, 300, 150, dict(base="#1B6B86", dark="#0D3048", lit="#6FE0F0",
                                          band="#2E8FA8", rim="#AFFBFF"), seed=3, ring=True,
                 ring_color="#9FD8E8", band_freq=4.4, craters=5)
    img = planet(img, 105, 215, 34, dict(base="#C89A52", dark="#6A4A20", lit="#FFE0A0",
                                         band="#D7B06A", rim="#FFF2CC"), seed=5, band_freq=2.0, craters=4)
    img = glow(img, 470, 300, 230, "#3FD6E0", 0.18)

    def mid(p: Pen):
        mountain(p, 700, 46, "#0A1630", 31)
        mountain(p, 760, 60, "#081126", 32)
        # 远处残骸剪影
        crashed_ship(p, 330, 735, 0.92, "#132A46", "#060D1C", "#1E4E6A", "#FFB84D")
        smoke_plume(p, 355, 690, 7, 33, "#1A2C44", 8, 20, 14)
        # 地面信标
        p.circle(520, 806, 4, fill="#FFB84D")
        p.line([(520, 806), (520, 782)], fill="#243A55", width=3)

    img = draw_layer(img, mid)
    img = glow(img, 300, 700, 150, "#FFB84D", 0.2)
    img = glow(img, 520, 790, 60, "#FFB84D", 0.28)

    def near(p: Pen):
        mountain(p, 830, 34, "#050B17", 34, roughness=0.4)
        rocks(p, [(-10, 900, 90, 0.5), (60, 930, 60, 0.5), (600, 905, 100, 0.45)], "#03070F")

    img = draw_layer(img, near)
    img = vignette(img, 0.5)
    finish(img, 80, path)


def scene_story_home(path: Path):
    """营地主页：失事修船匠阿岚在棘原星上的临时住处（640×960）。

    构图对齐参考图：上方是窗外异星夜景，中景是人物工作台，下方留给主按钮与导航。
    全部平涂 + 暗部一层，光源来自吊灯与窗外冷光。
    """
    img = gradient("#0C0912", "#2A181E")
    # 墙面底色与微弱的暖光
    img = glow(img, 410, 150, 320, "#FFB84D", 0.10)
    img = glow(img, 470, 300, 260, "#2A7A9A", 0.12)

    def wall(p: Pen):
        # 大块墙板与接缝
        for x0, x1, tone in ((0, 150, "#2A1B21"), (150, 330, "#301E25"),
                             (330, 520, "#2C1D23"), (520, 640, "#2A1B21")):
            p.rect([x0, 0, x1, 760], fill=tone)
        for x in (150, 330, 520):
            p.line([(x, 0), (x, 760)], fill="#140C10", width=4)
            p.line([(x + 4, 0), (x + 4, 760)], fill="#3A262C", width=1)
        # 横向加强梁
        p.rect([0, 168, 640, 186], fill="#1A1014")
        p.rect([0, 170, 640, 176], fill="#3A262C")
        # 铆钉
        for x in range(20, 640, 64):
            for y in (30, 158, 196, 744):
                p.circle(x, y, 3, fill="#5A4038")
                p.circle(x - 1, y - 1, 1.4, fill="#8A6A58")
        # 顶部管线
        p.line([(0, 62), (640, 62)], fill="#1A1014", width=10)
        p.line([(0, 59), (640, 59)], fill="#4A3234", width=2)
        for x in (90, 250, 560):
            p.circle(x, 62, 7, fill="#32222A", outline="#120A0E", width=2)
        # 左下角电能箱
        p.rect([18, 560, 94, 690], fill="#241A22", outline="#10080C", width=3)
        p.rect([28, 574, 84, 604], fill="#122A2E", outline="#0A1418", width=2)
        for i in range(3):
            p.circle(38 + i * 18, 620, 3, fill="#3FD6E0")
        p.rect([26, 650, 86, 664], fill="#3A262C")

    img = draw_layer(img, wall)

    # ---------------- 圆窗：异星夜空
    def window(p: Pen):
        cx, cy, r = 470, 300, 150
        p.circle(cx, cy, r + 16, fill="#3A2830", outline="#120A0E", width=5)
        p.circle(cx, cy, r + 6, fill="#241820", outline="#4A3234", width=3)
        p.circle(cx, cy, r, fill="#123A4E", outline="#0A1418", width=3)
        # 天空分层
        p.ellipse([cx - r + 8, cy - 20, cx + r - 8, cy + r - 8], fill="#1A4A5A")
        p.ellipse([cx - r + 8, cy + 52, cx + r - 8, cy + r - 8], fill="#0E2634")
        # 月亮
        p.circle(424, 236, 28, fill="#D8C08A", outline="#8A6A48", width=2)
        p.circle(416, 230, 7, fill="#C0A470")
        p.circle(434, 246, 4, fill="#C0A470")
        # 星星
        rng = random.Random(501)
        for _ in range(26):
            a = rng.uniform(0, math.tau)
            rr = rng.uniform(12, r - 18)
            x, y = cx + math.cos(a) * rr, cy + math.sin(a) * rr
            p.circle(x, y, rng.choice([1, 1, 1.5, 2]), fill=(220, 240, 255, rng.randint(120, 230)))
        # 远处异星尖塔 / 山脊
        p.poly([(cx - 130, cy + 96), (cx - 64, cy + 30), (cx - 20, cy + 104),
                (cx + 34, cy + 12), (cx + 88, cy + 110), (cx + 140, cy + 46),
                (cx + 150, cy + 150), (cx - 150, cy + 150)], fill="#0A1A24")
        p.poly([(cx - 70, cy + 118), (cx - 30, cy + 70), (cx + 4, cy + 120)], fill="#08121A")
        # 兽群的眼睛
        p.circle(548, cy + 88, 3, fill="#FF7A3D")
        p.circle(558, cy + 86, 2.4, fill="#FF9A4D")
        p.circle(442, cy + 108, 2.2, fill="#FF7A3D")
        # 窗框十字
        p.rect([cx - 7, cy - r + 4, cx + 7, cy + r - 4], fill="#2E2228", outline="#140C10", width=2)
        p.rect([cx - r + 4, cy - 7, cx + r - 4, cy + 7], fill="#2E2228", outline="#140C10", width=2)
        p.line([(cx - 3, cy - r + 8), (cx - 3, cy + r - 8)], fill="#5A4238", width=2)
        p.line([(cx - r + 8, cy - 3), (cx + r - 8, cy - 3)], fill="#5A4238", width=2)
        # 外圈铆钉
        for i in range(12):
            a = math.tau * i / 12
            p.circle(cx + math.cos(a) * (r + 11), cy + math.sin(a) * (r + 11), 2.6,
                     fill="#6A4A44")

    img = draw_layer(img, window)
    img = glow(img, 470, 300, 210, "#2E7A9A", 0.16)

    # ---------------- 吊灯
    def lamp(p: Pen):
        p.line([(410, 0), (410, 92)], fill="#1A1014", width=4)
        p.poly([(368, 92), (452, 92), (468, 142), (352, 142)], fill="#3A4A52", outline="#120A0E", width=3)
        p.poly([(374, 96), (446, 96), (454, 112), (366, 112)], fill="#5A6A70")
        p.line([(352, 142), (468, 142)], fill="#1A1014", width=4)
        p.ellipse([394, 142, 426, 170], fill="#FFE1A8", outline="#8A5A18", width=2)
        p.circle(410, 156, 8, fill="#FFF2CC")

    img = draw_layer(img, lamp)
    img = glow(img, 410, 158, 250, "#FFB84D", 0.30)

    # ---------------- 左侧软木板
    def board(p: Pen):
        p.rect([36, 196, 236, 392], fill="#3A2A24", outline="#140C10", width=4, radius=6)
        p.rect([44, 204, 228, 384], fill="#4A3428")
        # 图纸
        for x, y, w, h, tone in (
            (62, 226, 66, 58, "#D8C8A8"),
            (140, 236, 74, 54, "#C8B890"),
            (78, 300, 58, 64, "#E0D0B0"),
        ):
            p.rect([x, y, x + w, y + h], fill=tone, outline="#6A5440", width=1)
            for i in range(3):
                p.line([(x + 8, y + 14 + i * 12), (x + w - 8, y + 14 + i * 12)],
                       fill="#8A7058", width=1)
        # 一张小照片：坠毁的船
        p.rect([164, 300, 218, 348], fill="#243A44", outline="#6A5440", width=2)
        p.poly([(170, 334), (188, 316), (210, 332), (170, 342)], fill="#0E2028")
        p.circle(206, 312, 5, fill="#D8C08A")
        # 橙色图钉
        for x, y in ((88, 220), (168, 230), (100, 294), (182, 294)):
            p.circle(x, y, 4, fill="#FF9A2E", outline="#5A2A08", width=1)

    img = draw_layer(img, board)

    # ---------------- 右侧架子与植物
    def shelf(p: Pen):
        p.rect([332, 478, 622, 496], fill="#5A3A2A", outline="#1A0E0A", width=3)
        p.rect([332, 496, 622, 506], fill="#3A241C")
        # 罐子
        for x, tone in ((356, "#2E6A72"), (404, "#8A5A30"), (452, "#4A5A7A")):
            p.rect([x - 18, 430, x + 18, 478], fill=tone, outline="#1A0E0A", width=2, radius=4)
            p.rect([x - 18, 430, x + 18, 442], fill="#8AC8D8")
            p.circle(x, 452, 5, fill="#FFE1A8")
        # 植物
        p.rect([534, 452, 584, 480], fill="#7A4A30", outline="#1A0E0A", width=2)
        for i in range(5):
            a = -math.pi / 2 + (i - 2) * 0.34
            p.line([(558, 452), (558 + math.cos(a) * 38, 452 + math.sin(a) * 46)],
                   fill="#2E6A40", width=6)
            p.circle(558 + math.cos(a) * 40, 452 + math.sin(a) * 48, 10, fill="#4A8A54")
        # 挂着的工具
        for x in (596, 612):
            p.line([(x, 506), (x, 560)], fill="#6A4A44", width=3)
            p.circle(x, 566, 4, fill="#8A6A58")

    img = draw_layer(img, shelf)

    # ---------------- 人物：阿岚
    def character(p: Pen):
        cx = 320
        # 身体／工装
        p.poly([(cx - 58, 660), (cx - 46, 548), (cx - 22, 526), (cx + 22, 526),
                (cx + 46, 548), (cx + 58, 660)], fill="#1E4A54", outline="#0A1A1E", width=3)
        # 胸前围裙
        p.poly([(cx - 34, 650), (cx - 28, 560), (cx + 28, 560), (cx + 34, 650)],
               fill="#2A6A72", outline="#123034", width=2)
        p.rect([cx - 12, 586, cx + 12, 610], fill="#FF9A2E")
        # 肩带
        p.line([(cx - 40, 570), (cx - 18, 542)], fill="#123034", width=5)
        p.line([(cx + 40, 570), (cx + 18, 542)], fill="#123034", width=5)
        # 手臂：左手扶杯，右手握扳手
        p.line([(cx - 46, 566), (cx - 76, 618), (cx - 66, 650)], fill="#1E4A54", width=16)
        p.circle(cx - 66, 650, 9, fill="#E8B48E")
        p.line([(cx + 46, 566), (cx + 78, 604), (cx + 92, 594)], fill="#1E4A54", width=16)
        p.circle(cx + 92, 594, 9, fill="#E8B48E")
        p.line([(cx + 92, 594), (cx + 128, 552)], fill="#8A96A0", width=6)
        p.circle(cx + 128, 552, 8, outline="#8A96A0", width=3)
        # 脖子与围巾
        p.rect([cx - 12, 512, cx + 12, 540], fill="#E8B48E")
        p.poly([(cx - 34, 538), (cx + 34, 538), (cx + 28, 520), (cx, 512), (cx - 28, 520)],
               fill="#FF9A2E", outline="#8A4A10", width=2)
        p.poly([(cx + 18, 530), (cx + 40, 556), (cx + 30, 564), (cx + 10, 538)], fill="#E07A1E")
        # 头
        p.circle(cx, 478, 48, fill="#F2C8A6", outline="#6A4030", width=2)
        # 头发：顶部与两侧
        p.poly([(cx - 48, 476), (cx - 40, 438), (cx - 16, 424), (cx + 18, 424),
                (cx + 42, 440), (cx + 48, 478), (cx + 32, 466), (cx + 12, 456),
                (cx - 14, 458), (cx - 34, 468)], fill="#402820", outline="#1A0E0A", width=2)
        p.circle(cx - 46, 486, 12, fill="#402820")
        p.circle(cx + 46, 486, 12, fill="#402820")
        p.circle(cx - 30, 448, 10, fill="#5A3A2A")
        p.circle(cx + 8, 438, 11, fill="#5A3A2A")
        # 护目镜推到额头上
        p.rect([cx - 34, 444, cx - 6, 462], fill="#2E6A72", outline="#0A1A1E", width=2, radius=4)
        p.rect([cx + 6, 444, cx + 34, 462], fill="#2E6A72", outline="#0A1A1E", width=2, radius=4)
        p.line([(cx - 6, 452), (cx + 6, 452)], fill="#0A1A1E", width=3)
        # 眼睛与笑
        p.ellipse([cx - 24, 478, cx - 16, 486], fill="#2A1A14")
        p.ellipse([cx + 16, 478, cx + 24, 486], fill="#2A1A14")
        p.arc([cx - 10, 492, cx + 10, 506], 20, 160, fill="#8A4A3A", width=2)
        # 脸颊
        p.circle(cx - 30, 496, 5, fill=(230, 150, 130, 120))
        p.circle(cx + 30, 496, 5, fill=(230, 150, 130, 120))

    img = draw_layer(img, character)

    # ---------------- 工作台（压在人物下半身前面）
    def bench(p: Pen):
        # 台面
        p.rect([0, 648, 640, 690], fill="#6A4028", outline="#1A0E0A", width=3)
        p.rect([0, 652, 640, 660], fill="#8A5A38")
        # 台面木纹
        for x in range(20, 640, 76):
            p.line([(x, 662), (x + 42, 686)], fill="#5A3420", width=2)
        # 台面下方柜体
        p.rect([0, 690, 640, 772], fill="#3A241C", outline="#120A0E", width=3)
        for x in range(0, 640, 128):
            p.rect([x + 12, 712, x + 108, 758], fill="#2A1A14", outline="#120A0E", width=2)
            p.rect([x + 48, 726, x + 72, 734], fill="#8A6A58")
        # 左侧工具箱
        p.rect([26, 698, 118, 748], fill="#2A4A52", outline="#0A1418", width=3, radius=4)
        p.rect([34, 706, 110, 718], fill="#3FD6E0")
        p.line([(72, 698), (72, 682)], fill="#8A96A0", width=4)
        # 右侧木箱
        p.rect([540, 694, 624, 760], fill="#5A3A2A", outline="#1A0E0A", width=3)
        p.line([(540, 720), (624, 720)], fill="#3A241C", width=3)
        # 桌上的零件与杯子
        p.rect([166, 638, 202, 652], fill="#3FD6E0", outline="#0A1418", width=2)
        p.circle(226, 642, 10, outline="#A8C8E8", width=4)
        p.rect([238, 624, 262, 652], fill="#2E6A72", outline="#0A1418", width=2, radius=3)
        p.circle(484, 638, 12, outline="#8A96A0", width=3)
        p.circle(504, 642, 8, outline="#8A96A0", width=3)
        # 头盔
        p.circle(564, 640, 30, fill="#2E6A72", outline="#0A1418", width=3)
        p.circle(564, 640, 22, fill="#123A44")
        p.arc([548, 628, 580, 652], 200, 340, fill="#6FF0F8", width=3)

    img = draw_layer(img, bench)

    # ---------------- 地面与地毯
    def floor(p: Pen):
        p.rect([0, 772, 640, 960], fill="#24141A")
        for y in (790, 818, 850, 886, 924):
            p.line([(0, y), (640, y)], fill="#1A0E12", width=2)
        for x in range(-40, 700, 80):
            p.line([(320 + (x - 320) * 0.55, 772), (x, 960)], fill="#1E1016", width=2)
        p.ellipse([70, 800, 570, 930], fill="#3A1A20")
        p.ellipse([100, 812, 540, 916], fill="#46202A")
        for i in range(4):
            p.ellipse([150 + i * 10, 830 + i * 8, 490 - i * 10, 894 - i * 8],
                      outline="#5A2A30", width=2)

    img = draw_layer(img, floor)

    img = glow(img, 320, 700, 260, "#FFB84D", 0.10)
    img = vignette(img, 0.52)
    finish(img, 96, path)


def alien_stalker(path: Path):
    """暗潮兽剪影：半蹲的四足异星生物，橙色双眼（RGBA，供 ThreatLayer 淡入）。"""
    w, h = 480, 360
    layer = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    s = SS

    def P(pts, fill, outline=None, width=3):
        p = [(x * s, y * s) for x, y in pts]
        d.polygon(p, fill=fill, outline=outline, width=width * s)

    def L(pts, fill, width=6):
        d.line([(x * s, y * s) for x, y in pts], fill=fill, width=width * s, joint="curve")

    def C(cx, cy, r, fill, outline=None, width=2):
        d.ellipse([(cx - r) * s, (cy - r) * s, (cx + r) * s, (cy + r) * s],
                  fill=fill, outline=outline, width=width * s)

    # 身体
    P([(120, 250), (150, 180), (230, 150), (320, 170), (370, 220), (360, 280),
       (300, 310), (200, 312), (140, 290)], "#1A0E22", "#4A2454", 3)
    # 背部骨刺
    for i in range(6):
        x = 165 + i * 34
        P([(x, 180 - i * 2), (x + 12, 132 - i * 4), (x + 24, 178 - i * 2)], "#241030", "#4A2454", 2)
    # 头
    P([(330, 210), (396, 190), (432, 222), (420, 266), (360, 274), (330, 250)],
      "#1A0E22", "#4A2454", 3)
    # 下颚与牙
    P([(388, 250), (432, 258), (404, 278), (374, 268)], "#120816", "#4A2454", 2)
    for i in range(4):
        P([(398 + i * 8, 262), (402 + i * 8, 276), (406 + i * 8, 262)], "#D8C8B8")
    # 双眼
    for x, y, r in ((382, 224, 11), (412, 228, 9)):
        C(x, y, r + 8, (255, 122, 61, 40))
        C(x, y, r, "#FF7A3D")
        C(x, y, r * 0.55, "#FFE1A8")
        C(x + 2, y, r * 0.24, "#3A1408")
    # 四肢
    L([(180, 290), (150, 330), (120, 342)], "#1A0E22", 18)
    L([(230, 305), (216, 338), (196, 350)], "#1A0E22", 16)
    L([(300, 305), (322, 336), (306, 352)], "#1A0E22", 16)
    L([(345, 285), (382, 320), (368, 344)], "#1A0E22", 18)
    # 爪
    for x, y in ((120, 342), (196, 350), (306, 352), (368, 344)):
        for dx in (-8, 0, 8):
            P([(x + dx, y), (x + dx + 4, y + 14), (x + dx - 4, y + 12)], "#3A1A44")
    # 尾巴
    L([(140, 270), (80, 292), (34, 274)], "#1A0E22", 12)
    P([(34, 274), (10, 256), (26, 292)], "#241030", "#4A2454", 2)
    # 背脊微光
    L([(160, 190), (230, 162), (320, 180)], (90, 42, 108, 120), 4)

    out = layer.resize((w, h), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, format="PNG", optimize=True)


def threat_vignette(path: Path):
    """紧迫氛围暗角：红色边缘径向渐变（RGBA，半分辨率即可，运行时拉伸铺满）。"""
    w, h = W // 2, H // 2
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx - w / 2) / (w / 2)
    ny = (yy - h / 2) / (h / 2)
    d = np.sqrt(nx * nx * 0.72 + ny * ny) / 1.18
    edge = np.clip((d - 0.35) / 0.65, 0, 1) ** 2.0
    alpha = (edge * 210).astype(np.uint8)
    rgb = np.zeros((h, w, 3), dtype=np.uint8)
    rgb[..., 0] = 255
    rgb[..., 1] = 52
    rgb[..., 2] = 64
    arr = np.dstack([rgb, alpha])
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr, "RGBA").save(path, format="PNG", optimize=True)


def icon_o2(path: Path):
    """氧气图标：青色气泡 + O2。"""
    img, d, n, s = icon_canvas()
    d.ellipse([12 * s, 18 * s, 84 * s, 78 * s], fill=rgb("#123A46") + (255,),
              outline=rgb("#3FD6E0") + (255,), width=5 * s)
    d.ellipse([28 * s, 28 * s, 68 * s, 54 * s], fill=rgb("#2E8FA8") + (110,))
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 40 * s)
        d.text((48 * s, 48 * s), "O2", font=font, anchor="mm", fill=rgb("#EAF2FF") + (255,))
    except Exception:
        d.line([(30 * s, 48 * s), (42 * s, 48 * s)], fill=rgb("#EAF2FF") + (255,), width=6 * s)
        d.line([(54 * s, 40 * s), (66 * s, 40 * s)], fill=rgb("#EAF2FF") + (255,), width=5 * s)
    d.ellipse([24 * s, 24 * s, 34 * s, 34 * s], fill=(255, 255, 255, 120))
    save_icon(img, path)


def icon_signal(path: Path):
    """信号图标：天线 + 三段波纹。"""
    img, d, n, s = icon_canvas()
    d.line([(48 * s, 86 * s), (48 * s, 38 * s)], fill=rgb("#EAF2FF") + (255,), width=6 * s)
    d.line([(30 * s, 86 * s), (66 * s, 86 * s)], fill=rgb("#3FD6E0") + (255,), width=5 * s)
    d.ellipse([42 * s, 26 * s, 54 * s, 38 * s], fill=rgb("#FFB84D") + (255,))
    for i, r in enumerate((22, 34, 46)):
        d.arc([(48 - r) * s, (34 - r) * s, (48 + r) * s, (34 + r) * s],
              205, 335, fill=rgb("#3FD6E0") + (220 - i * 50,), width=4 * s)
    save_icon(img, path)


def scene_hull(path: Path):
    """第 1 关：坠毁的荒漠，暖橙落日 + 沙丘。"""
    img = gradient("#1B1030", "#4B2636")
    img = nebula(img, "#8A3A4A", 41, 0.3, 200, region=(0.0, 0.1, 0.8, 0.6))
    img = starfield(img, 150, 42, 0, 420, 0.6)
    img = glow(img, 160, 330, 260, "#FF9A4D", 0.55)
    img = planet_img_sun(img, 160, 330, 62, "#FFC46A", "#FF7A3D")
    img = planet(img, 520, 180, 52, dict(base="#C98A6A", dark="#5A3040", lit="#FFD2A8",
                                         band="#D9A07A", rim="#FFE8C8"), seed=43, craters=6)
    img = glow(img, 520, 180, 90, "#FFB84D", 0.12)

    def far(p: Pen):
        mountain(p, 560, 70, "#5A2C3A", 44, roughness=0.5)
        mountain(p, 640, 44, "#41202E", 45)

    img = draw_layer(img, far)
    img = glow(img, 160, 470, 300, "#FF8A3D", 0.18)

    def mid(p: Pen):
        mountain(p, 720, 30, "#2A1420", 46)
        # 机身下的沙丘与阴影
        p.ellipse([150, 700, 560, 790], fill="#3A1C2A")
        p.ellipse([170, 714, 540, 776], fill="#462438")
        crashed_ship(p, 350, 696, 1.02, "#523049", "#1A0E18", "#9A5A66", "#FFD27A")
        smoke_plume(p, 380, 650, 9, 47, "#2A1622", 10, 30, 22)
        # 散落碎片与破板
        p.poly([(120, 760), (168, 748), (176, 762), (128, 774)], fill="#43263C", outline="#150A14", width=2)
        p.poly([(520, 744), (570, 756), (562, 772), (512, 760)], fill="#3A2034", outline="#150A14", width=2)
        rocks(p, [(120, 786, 22, 0.5), (520, 792, 16, 0.6), (585, 800, 26, 0.5)], "#24101C", "#150A14")

    img = draw_layer(img, mid)
    img = glow(img, 372, 700, 120, "#FFB84D", 0.35)

    def near(p: Pen):
        mountain(p, 840, 26, "#180A14", 48, roughness=0.35)
        rocks(p, [(-20, 930, 110, 0.45), (610, 915, 90, 0.4)], "#0D050B")

    img = draw_layer(img, near)
    img = vignette(img, 0.55)
    finish(img, 72, path)


def planet_img_sun(img, cx, cy, r, core, halo):
    arr = np.array(img, dtype=np.float32)
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    disc = np.clip((r - d) / 2.0, 0, 1)[..., None]
    c = np.array(rgb(core), dtype=np.float32)
    arr = arr * (1 - disc * 0.85) + c[None, None, :] * disc * 0.85
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def scene_engine(path: Path):
    """第 2 关：火山引擎试车场，熔岩裂缝。"""
    img = gradient("#150A14", "#3A1218")
    img = nebula(img, "#7A1E22", 61, 0.4, 180, region=(0.0, 0.1, 1.0, 0.65))
    img = starfield(img, 110, 62, 0, 400, 0.45)
    img = glow(img, 430, 560, 300, "#FF5A2A", 0.35)
    img = planet(img, 110, 170, 44, dict(base="#7A4A5A", dark="#2A1018", lit="#D98A6A",
                                         band="#8A5060", rim="#FFB08A"), seed=63, craters=2)

    def far(p: Pen):
        p.poly([(-20, 660), (90, 470), (150, 520), (250, 420), (360, 560), (520, 430),
                (660, 620), (660, 980), (-20, 980)], fill="#3A1620", outline="#1E0A10", width=3)
        # 火山口熔岩
        p.poly([(224, 442), (250, 420), (278, 452), (252, 462)], fill="#FF7A3D")
        p.line([(252, 448), (238, 530), (214, 580)], fill="#FF5A2A", width=4)
        p.line([(258, 452), (286, 540), (312, 596)], fill="#FF5A2A", width=3)

    img = draw_layer(img, far)
    img = glow(img, 252, 454, 100, "#FF7A3D", 0.45)
    img = glow(img, 250, 640, 220, "#FF4A1A", 0.16)

    def mid(p: Pen):
        mountain(p, 720, 34, "#22101A", 64)
        # 检修平台与支架
        p.poly([(270, 760), (540, 760), (556, 792), (254, 792)], fill="#2A1620", outline="#120A10", width=3)
        for x in (300, 400, 500):
            p.rect([x - 7, 792, x + 7, 840], fill="#24121C", outline="#100810", width=2)
        # 躺倒的引擎：机身 + 喇叭喷口 + 加强环
        p.poly([(300, 700), (430, 688), (462, 716), (452, 752), (316, 760), (286, 728)],
               fill="#3E2434", outline="#160A12", width=3)
        p.poly([(430, 688), (500, 664), (528, 700), (494, 742), (452, 752), (462, 716)],
               fill="#4A2A3A", outline="#160A12", width=3)
        p.poly([(500, 664), (528, 700), (494, 742), (486, 706)], fill="#24121C")
        # 喷口内壁的熔岩余温
        p.poly([(500, 688), (516, 700), (498, 724), (488, 706)], fill="#FF7A3D")
        for x in (330, 356, 382, 408):
            p.line([(x, 694), (x + 12, 754)], fill="#2A1420", width=3)
        # 管线从平台接到引擎
        p.line([(286, 728), (250, 700), (250, 640), (210, 620)], fill="#3A2230", width=7)
        p.line([(286, 728), (250, 700), (250, 640), (210, 620)], fill="#5A3444", width=2)
        # 警示灯
        p.circle(522, 672, 6, fill="#FFB84D")
        smoke_plume(p, 512, 648, 6, 65, "#2A141E", 10, 26, 16)

    img = draw_layer(img, mid)
    img = glow(img, 522, 672, 90, "#FFB84D", 0.4)

    def near(p: Pen):
        mountain(p, 850, 24, "#160810", 66, roughness=0.35)
        # 熔岩裂缝
        p.line([(-20, 872), (90, 862), (150, 884), (250, 872)], fill="#FF5A2A", width=5)
        p.line([(330, 900), (440, 880), (520, 902), (660, 890)], fill="#FF7A3D", width=4)
        p.line([(90, 862), (150, 884), (250, 872)], fill="#FFD27A", width=2)
        rocks(p, [(-10, 940, 90, 0.4), (600, 930, 80, 0.45)], "#0A0408")

    img = draw_layer(img, near)
    img = glow(img, 360, 880, 220, "#FF5A2A", 0.22)
    img = vignette(img, 0.5)
    finish(img, 64, path)


def scene_cabin(path: Path):
    """第 3 关：冰冻峡谷，极光与冻结的舱段。"""
    img = gradient("#04121F", "#0C3A52")
    img = nebula(img, "#2AC0A8", 81, 0.28, 200, region=(0.1, 0.02, 0.95, 0.4))
    img = starfield(img, 180, 82, 0, 460, 0.7)
    img = planet(img, 520, 150, 60, dict(base="#8AC8D8", dark="#2A5A70", lit="#D8F8FF",
                                         band="#A0DCE8", rim="#FFFFFF"), seed=83, craters=4)
    img = glow(img, 520, 150, 110, "#3FD6E0", 0.18)

    # 极光：几条正弦光带
    def aurora(p: Pen):
        for k, (col, alpha) in enumerate((("#2AD8A0", 70), ("#3FD6E0", 60), ("#8A7BFF", 45))):
            pts = []
            for i in range(25):
                x = -20 + (W + 40) * i / 24
                y = 210 + k * 52 + math.sin(i * 0.55 + k * 1.7) * 34 + math.sin(i * 0.2) * 20
                pts.append((x, y))
            for i in range(24, -1, -1):
                x = -20 + (W + 40) * i / 24
                y = 210 + k * 52 + math.sin(i * 0.55 + k * 1.7) * 34 + math.sin(i * 0.2) * 20 + 26
                pts.append((x, y))
            p.poly(pts, fill=rgb(col) + (alpha,))

    img = draw_layer(img, aurora, blur=3)

    def far(p: Pen):
        p.poly([(-30, 690), (70, 420), (150, 470), (210, 380), (270, 500), (320, 460),
                (380, 560), (430, 470), (510, 540), (670, 470), (670, 1000), (-30, 1000)],
               fill="#0A2A3E", outline="#04141F", width=3)
        # 冰壁高光
        p.line([(70, 420), (86, 560), (70, 700)], fill="#2E7C96", width=4)
        p.line([(210, 380), (228, 540)], fill="#2E7C96", width=3)
        p.line([(430, 470), (446, 600)], fill="#2E7C96", width=3)

    img = draw_layer(img, far)

    def mid(p: Pen):
        # 冻结的舱段
        p.poly([(250, 700), (470, 700), (500, 790), (226, 790)], fill="#1A4A62", outline="#061A28", width=3)
        p.poly([(250, 700), (470, 700), (466, 722), (254, 722)], fill="#2E7C96")
        for i in range(4):
            p.circle(300 + i * 46, 748, 15, fill="#08202E", outline="#061A28", width=3)
            p.circle(300 + i * 46, 748, 15, fill="#FFB84D")
            p.circle(300 + i * 46, 748, 8, fill="#FFE1A8")
        # 冰柱
        for x, h in ((90, 90), (140, 60), (520, 110), (570, 70), (610, 90)):
            p.poly([(x - 14, 790), (x, 790 - h), (x + 14, 790)], fill="#2E7C96", outline="#0A2A3E", width=2)
        mountain(p, 800, 18, "#0A2434", 84)

    img = draw_layer(img, mid)
    img = glow(img, 360, 748, 150, "#FFB84D", 0.3)
    img = glow(img, 360, 748, 60, "#FFE1A8", 0.25)

    def near(p: Pen):
        mountain(p, 850, 22, "#061722", 85, roughness=0.35)
        p.line([(-20, 880), (140, 868), (260, 892), (420, 876), (660, 894)], fill="#2E7C96", width=2)
        rocks(p, [(-20, 940, 80, 0.35), (620, 930, 70, 0.4)], "#030D14")

    img = draw_layer(img, near)
    # 雪
    rng = random.Random(86)
    def snow(p: Pen):
        for _ in range(90):
            x, y = rng.uniform(0, W), rng.uniform(0, H)
            r = rng.choice([1, 1, 2])
            p.circle(x, y, r, fill=(220, 245, 255, rng.randint(90, 200)))
    img = draw_layer(img, snow)
    img = vignette(img, 0.45)
    finish(img, 64, path)


def scene_fuel(path: Path):
    """第 4 关：有毒燃料精炼厂。"""
    img = gradient("#08140F", "#15301F")
    img = nebula(img, "#3A8A4A", 101, 0.35, 170, region=(0.0, 0.15, 1.0, 0.7))
    img = starfield(img, 90, 102, 0, 360, 0.4)
    img = planet(img, 120, 190, 46, dict(base="#6A8A4A", dark="#1A3018", lit="#C8E88A",
                                         band="#7A9A52", rim="#E8FFB0"), seed=103, craters=5)
    img = glow(img, 120, 190, 80, "#4BE38A", 0.12)

    def far(p: Pen):
        # 储罐群
        for cx, cy, rw, rh in ((120, 620, 54, 130), (215, 660, 40, 96), (480, 600, 60, 150),
                               (575, 650, 44, 110)):
            p.rect([cx - rw, cy - rh, cx + rw, cy + rh], fill="#1A3A28", outline="#08150F", width=3)
            p.ellipse([cx - rw, cy - rh - 14, cx + rw, cy - rh + 14], fill="#254A34", outline="#08150F", width=2)
            p.line([(cx - rw + 8, cy - rh + 30), (cx + rw - 8, cy - rh + 30)], fill="#2E5A40", width=2)
            p.line([(cx - rw + 8, cy + rh * 0.35), (cx + rw - 8, cy + rh * 0.35)], fill="#2E5A40", width=2)
        # 桁架塔
        for x in (300, 420):
            for i in range(4):
                y = 700 - i * 40
                p.line([(x, y), (x + 26, y - 20), (x + 26, y + 20)], fill="#244A34", width=2)
                p.line([(x, y), (x, y - 40)], fill="#244A34", width=2)
        # 管道
        p.line([(174, 560), (300, 560), (300, 500), (480, 500)], fill="#2A4A38", width=8)
        p.line([(174, 560), (300, 560), (300, 500), (480, 500)], fill="#3F6A50", width=2)
        p.line([(215, 756), (215, 700), (170, 700), (170, 620)], fill="#2A4A38", width=5)
        # 火炬塔
        p.poly([(340, 700), (360, 700), (356, 430), (344, 430)], fill="#2A2A2A", outline="#0A0A0A", width=2)
        p.poly([(348, 424), (352, 424), (366, 372), (334, 372)], fill="#4BE38A")
        p.poly([(348, 420), (352, 420), (358, 388), (342, 388)], fill="#C8FFE0")

    img = draw_layer(img, far)
    img = glow(img, 350, 424, 120, "#4BE38A", 0.45)
    img = glow(img, 350, 330, 200, "#4BE38A", 0.12)

    def mid(p: Pen):
        mountain(p, 760, 16, "#122A1C", 104)
        # 检修平台与栏杆
        p.rect([0, 780, W, 800], fill="#163424", outline="#08150F", width=2)
        for x in range(0, W + 1, 40):
            p.line([(x, 780), (x, 756)], fill="#1E4A32", width=2)
        p.line([(0, 760), (W, 760)], fill="#1E4A32", width=2)
        # 泄漏的桶与警示灯
        for x, y in ((180, 812), (230, 824), (560, 818)):
            p.rect([x - 18, y - 26, x + 18, y], fill="#2A4A34", outline="#0A150F", width=2)
            p.rect([x - 18, y - 14, x + 18, y - 8], fill="#FFB84D")
        p.circle(470, 760, 6, fill="#FF5A6E")
        # 排气管
        p.line([(420, 780), (420, 700), (460, 700), (460, 660)], fill="#2A4A38", width=6)

    img = draw_layer(img, mid)
    img = glow(img, 470, 760, 90, "#FF5A6E", 0.25)

    # 毒雾
    def fog(p: Pen):
        rng = random.Random(105)
        for _ in range(10):
            cx, cy = rng.uniform(-40, W + 40), rng.uniform(700, 900)
            r = rng.uniform(80, 170)
            p.ellipse([cx - r, cy - 26, cx + r, cy + 26], fill=(60, 200, 100, 26))

    img = draw_layer(img, fog, blur=6)

    def near(p: Pen):
        mountain(p, 870, 14, "#081710", 106, roughness=0.3)
        # 前景铁丝网
        for x in range(-10, W + 20, 34):
            p.line([(x, 900), (x, 830)], fill="#06100A", width=3)
        p.line([(-10, 850), (W + 10, 850)], fill="#06100A", width=2)
        p.line([(-10, 878), (W + 10, 878)], fill="#06100A", width=2)

    img = draw_layer(img, near)
    img = vignette(img, 0.5)
    finish(img, 64, path)


def scene_armor(path: Path):
    """第 5 关：小行星带，悬浮装甲板。"""
    img = gradient("#060B1A", "#101E36")
    img = nebula(img, "#3A5A9A", 121, 0.35, 190, region=(0.0, 0.0, 1.0, 0.6))
    img = starfield(img, 220, 122, 0, H - 100)
    img = planet(img, 500, 220, 120, dict(base="#4A5A7A", dark="#141C2E", lit="#9AB0D8",
                                          band="#56688A", rim="#D8E8FF"), seed=123, ring=True,
                 ring_color="#7A8AB0", band_freq=3.0, craters=8)
    img = glow(img, 500, 220, 200, "#3FD6E0", 0.12)

    def far(p: Pen):
        # 远处小行星
        rocks(p, [(110, 300, 40, 0.9), (210, 240, 18, 0.9), (70, 420, 26, 0.9),
                  (580, 470, 30, 0.9), (420, 330, 14, 0.9)], "#1A2740", "#080F1C")

    img = draw_layer(img, far)

    def mid(p: Pen):
        # 悬浮的装甲板
        plates = (
            (170, 620, 92, 54, -14, "#2A3C58"),
            (420, 560, 110, 62, 10, "#243450"),
            (300, 760, 84, 50, -6, "#20304A"),
        )
        for cx, cy, pw, ph, ang, col in plates:
            a = math.radians(ang)
            pts = []
            for dx, dy in ((-pw, -ph), (pw, -ph), (pw, ph), (-pw, ph)):
                pts.append((cx + dx * math.cos(a) - dy * math.sin(a),
                            cy + dx * math.sin(a) + dy * math.cos(a)))
            p.poly(pts, fill=col, outline="#0A1424", width=3)
            p.line([pts[0], pts[1]], fill="#5A7AA8", width=3)
            for i in (1, 2, 3):
                t = i / 4
                x = pts[0][0] + (pts[1][0] - pts[0][0]) * t
                y = pts[0][1] + (pts[1][1] - pts[0][1]) * t
                p.circle(x, y, 3, fill="#8FA3C8")
        # 警示浮标
        p.line([(540, 700), (540, 620)], fill="#2A3C58", width=3)
        p.circle(540, 612, 7, fill="#FFB84D")

    img = draw_layer(img, mid)
    img = glow(img, 540, 612, 90, "#FFB84D", 0.3)

    def near(p: Pen):
        rocks(p, [(-40, 900, 200, 0.7), (120, 880, 90, 0.6), (660, 890, 190, 0.65)], "#0A101E", "#050A12")

    img = draw_layer(img, near)
    img = vignette(img, 0.5)
    finish(img, 64, path)


def scene_bridge(path: Path):
    """第 6 关：空间站舰桥，霓虹窗。"""
    img = gradient("#0A0A1E", "#1A1038")
    img = nebula(img, "#5A3AA8", 141, 0.38, 200, region=(0.0, 0.0, 1.0, 0.6))
    img = starfield(img, 170, 142, 0, 520, 0.7)
    img = planet(img, 130, 170, 52, dict(base="#5A4A8A", dark="#1A1430", lit="#B0A0E8",
                                         band="#6A5A9A", rim="#E0D8FF"), seed=143, craters=4)
    img = glow(img, 130, 170, 120, "#8A7BFF", 0.15)

    def far(p: Pen):
        # 空间站剪影
        p.rect([0, 560, 640, 700], fill="#140E28")
        for x in range(10, W, 36):
            p.rect([x, 580, x + 22, 620], fill="#1E1640")
            if (x // 36) % 3 == 0:
                p.rect([x + 2, 584, x + 20, 616], fill="#FFB84D")
        # 塔楼
        for cx, top in ((120, 400), (330, 330), (520, 380)):
            p.poly([(cx - 26, 700), (cx + 26, 700), (cx + 16, top), (cx - 16, top)],
                   fill="#160F2E", outline="#080418", width=3)
            window_grid(p, cx - 12, top + 20, 24, 150, 2, 9, "#3FD6E0", 6)
        # 天线
        p.line([(330, 330), (330, 270)], fill="#2A2050", width=3)
        p.circle(330, 264, 5, fill="#FF5A6E")

    img = draw_layer(img, far)
    img = glow(img, 330, 264, 80, "#FF5A6E", 0.3)

    def mid(p: Pen):
        # 舰桥平台
        p.poly([(0, 760), (640, 760), (640, 840), (0, 840)], fill="#120C26", outline="#070312", width=3)
        p.line([(0, 768), (640, 768)], fill="#3FD6E0", width=2)
        # 控制台
        p.poly([(230, 760), (410, 760), (430, 730), (210, 730)], fill="#1A1236", outline="#070312", width=2)
        for i in range(4):
            p.rect([250 + i * 36, 738, 274 + i * 36, 752], fill="#3FD6E0" if i % 2 == 0 else "#8A7BFF")
        # 大雷达
        p.arc([420, 520, 620, 700], 180, 360, fill="#2A2050", width=10)
        p.line([(520, 700), (520, 760)], fill="#2A2050", width=6)

    img = draw_layer(img, mid)
    img = glow(img, 340, 745, 120, "#3FD6E0", 0.25)

    def near(p: Pen):
        # 栏杆
        for x in range(0, W + 1, 64):
            p.line([(x, 900), (x, 840)], fill="#050310", width=3)
        p.line([(0, 846), (W, 846)], fill="#050310", width=4)
        mountain(p, 930, 8, "#050310", 144, roughness=0.2)

    img = draw_layer(img, near)
    img = vignette(img, 0.5)
    finish(img, 64, path)


def scene_life(path: Path):
    """第 7 关：生态花园舱，巨型发光植物。"""
    img = gradient("#031410", "#0A2E26")
    img = nebula(img, "#2AC08A", 161, 0.4, 190, region=(0.0, 0.05, 1.0, 0.62))
    img = starfield(img, 140, 162, 0, 420, 0.55)
    img = planet(img, 520, 160, 54, dict(base="#3A8A6A", dark="#0E2E24", lit="#9AF0C0",
                                         band="#4AA07A", rim="#D8FFE8"), seed=163, craters=4)

    def far(p: Pen):
        # 巨型树冠
        for cx, cy, r in ((90, 560, 110), (250, 520, 140), (500, 540, 120), (620, 600, 90)):
            p.circle(cx, cy, r, fill="#0E3A2C")
            p.circle(cx - r * 0.25, cy - r * 0.2, r * 0.6, fill="#14503A")
        for cx, cy in ((90, 560), (250, 520), (500, 540)):
            p.line([(cx, cy + 60), (cx, 760)], fill="#0C2A22", width=10)

    img = draw_layer(img, far)

    def mid(p: Pen):
        # 温室穹顶
        p.arc([180, 600, 460, 880], 180, 360, fill="#1A5A46", width=8)
        p.arc([200, 620, 440, 860], 180, 360, fill="#3FD6E0", width=2)
        p.line([(180, 740), (180, 800)], fill="#1A5A46", width=8)
        p.line([(460, 740), (460, 800)], fill="#1A5A46", width=8)
        # 藤蔓
        for x, y0, y1 in ((150, 560, 760), (480, 540, 770), (250, 520, 700), (380, 520, 680)):
            p.line([(x, y0), (x - 12, (y0 + y1) / 2), (x + 8, y1)], fill="#1E6A50", width=3)
        # 发光蘑菇
        for x, y, r in ((90, 900, 16), (140, 910, 10), (520, 905, 14), (570, 916, 9)):
            p.rect([x - 3, y - 16, x + 3, y], fill="#2A7A5E")
            p.ellipse([x - r, y - 26, x + r, y - 10], fill="#7AFFC0")
        # 发光孢子 / 植物
        rng = random.Random(164)
        for _ in range(30):
            x, y = rng.uniform(30, W - 30), rng.uniform(640, 880)
            r = rng.uniform(2, 6)
            p.circle(x, y, r, fill=(140, 255, 190, rng.randint(90, 190)))
        # 水面与倒影
        p.ellipse([80, 830, 560, 920], fill="#0A3A32")
        p.ellipse([100, 838, 540, 900], fill="#12604E")
        for i, y in enumerate((850, 866, 882)):
            p.line([(150 + i * 18, y), (490 - i * 24, y)], fill="#3FD6E0", width=1)

    img = draw_layer(img, mid)
    img = glow(img, 320, 760, 220, "#4BE38A", 0.3)
    img = glow(img, 320, 800, 120, "#3FD6E0", 0.18)

    def near(p: Pen):
        mountain(p, 900, 12, "#041410", 165, roughness=0.25)
        rocks(p, [(-20, 950, 90, 0.35), (630, 940, 80, 0.4)], "#020C09")

    img = draw_layer(img, near)
    img = vignette(img, 0.45)
    finish(img, 64, path)


def scene_nav(path: Path):
    """第 8 关：观星台 / 导航阵列，星图与巨碟。"""
    img = gradient("#040A1E", "#0A1A3A")
    img = nebula(img, "#2A6AC8", 181, 0.35, 180, region=(0.0, 0.0, 1.0, 0.65))
    img = starfield(img, 260, 182, 0, 640, 0.9, big_every=10)
    img = planet(img, 105, 250, 70, dict(base="#2A4A8A", dark="#0A1630", lit="#8AB0FF",
                                         band="#34589A", rim="#D8E8FF"), seed=183, ring=True,
                 ring_color="#8FA3C8", band_freq=3.6, craters=6)
    img = glow(img, 105, 250, 150, "#3FD6E0", 0.16)

    # 星座连线
    def const(p: Pen):
        stars = [(420, 120), (470, 190), (430, 260), (520, 300), (560, 210), (610, 260)]
        for a, b in zip(stars, stars[1:]):
            p.line([a, b], fill=(63, 214, 224, 70), width=1)
        for x, y in stars:
            p.circle(x, y, 3, fill="#AFFBFF")

    img = draw_layer(img, const)

    def far(p: Pen):
        mountain(p, 700, 60, "#081228", 184)
        # 巨碟
        p.arc([330, 420, 610, 700], 180, 360, fill="#16284A", width=12)
        p.arc([350, 440, 590, 680], 180, 360, fill="#3FD6E0", width=2)
        p.line([(470, 700), (470, 770)], fill="#16284A", width=10)
        p.line([(400, 760), (540, 760)], fill="#16284A", width=8)
        p.circle(470, 628, 7, fill="#FFB84D")

    img = draw_layer(img, far)
    img = glow(img, 470, 628, 100, "#FFB84D", 0.28)

    def mid(p: Pen):
        # 小天线阵
        for x, top in ((100, 720), (170, 700), (215, 730), (590, 715)):
            p.line([(x, 830), (x, top)], fill="#0C1A34", width=4)
            p.arc([x - 24, top - 18, x + 24, top + 18], 180, 360, fill="#16284A", width=5)
        # 全息星图环
        p.ellipse([180, 730, 460, 830], outline=(63, 214, 224, 120), width=2)
        p.ellipse([220, 748, 420, 812], outline=(63, 214, 224, 80), width=1)
        p.line([(320, 730), (320, 830)], fill=(63, 214, 224, 60), width=1)

    img = draw_layer(img, mid)
    img = glow(img, 320, 780, 140, "#3FD6E0", 0.12)

    def near(p: Pen):
        mountain(p, 880, 22, "#030A18", 185, roughness=0.3)
        rocks(p, [(-20, 950, 100, 0.35), (620, 940, 90, 0.4)], "#02060F")

    img = draw_layer(img, near)
    img = vignette(img, 0.5)
    finish(img, 72, path)


# ---------------------------------------------------------------- 第 9 / 10 章：巢穴与星门


def scene_nest(path: Path):
    """第 9 章：暗潮巢穴，紫色有机洞穴与发光的卵。"""
    img = gradient("#0A0614", "#2A1030")
    img = nebula(img, "#6A2AA8", 241, 0.4, 170, region=(0.0, 0.05, 1.0, 0.65))
    img = starfield(img, 80, 242, 0, 360, 0.4)
    img = glow(img, 320, 620, 300, "#8A3AC8", 0.22)

    def far(p: Pen):
        # 有机尖塔
        for cx, top, w in ((80, 330, 54), (210, 260, 42), (440, 290, 48), (570, 350, 60)):
            p.poly([(cx - w, 820), (cx, top), (cx + w, 820)], fill="#1A0A24", outline="#08040C", width=3)
            p.line([(cx, top + 20), (cx - w * 0.3, 520), (cx - w * 0.5, 760)], fill="#3A1650", width=3)
            p.line([(cx, top + 30), (cx + w * 0.3, 500), (cx + w * 0.4, 760)], fill="#3A1650", width=3)
        # 远处置信光
        p.circle(150, 470, 5, fill="#FF7A3D")
        p.circle(500, 440, 4, fill="#FF7A3D")

    img = draw_layer(img, far)
    img = glow(img, 150, 470, 90, "#FF7A3D", 0.35)
    img = glow(img, 500, 440, 80, "#FF7A3D", 0.28)

    def mid(p: Pen):
        # 洞穴口
        p.poly([(-20, 780), (70, 520), (160, 610), (240, 470), (320, 570), (430, 480),
                (520, 620), (660, 540), (660, 1000), (-20, 1000)], fill="#150820",
               outline="#06030A", width=3)
        # 巨大肋骨
        for i in range(5):
            x = 120 + i * 96
            p.arc([x - 70, 560, x + 70, 800], 180, 360, fill="#3A1A4A", width=9)
        # 发光的卵
        for x, y, r in ((110, 790, 30), (190, 812, 20), (520, 800, 34), (580, 826, 22)):
            p.ellipse([x - r, y - r * 1.2, x + r, y + r * 1.2], fill="#2A0E3A",
                      outline="#5A2470", width=4)
            p.ellipse([x - r * 0.5, y - r * 0.65, x + r * 1.6, y + r * 0.25],
                      fill=(255, 122, 61, 70))
            p.circle(x + r * 0.2, y - r * 0.1, r * 0.16, fill="#FFD27A")
        # 地面黏菌
        p.ellipse([40, 820, 600, 930], fill="#1A0A22")
        for x in range(60, 600, 40):
            p.circle(x, 860 + (x % 3) * 8, 4, fill=(196, 106, 255, 110))

    img = draw_layer(img, mid)
    img = glow(img, 520, 800, 170, "#FF7A3D", 0.35)
    img = glow(img, 320, 840, 220, "#8A3AC8", 0.20)

    def near(p: Pen):
        mountain(p, 900, 18, "#08040C", 243, roughness=0.3)
        rocks(p, [(-30, 950, 120, 0.4), (620, 940, 100, 0.45)], "#040208")

    img = draw_layer(img, near)
    img = vignette(img, 0.55)
    finish(img, 64, path)


def scene_gate(path: Path):
    """第 10 章：归途星门，半埋的巨大环门与风暴天空。"""
    img = gradient("#040A18", "#123A5A")
    img = nebula(img, "#2A6AC8", 261, 0.35, 190, region=(0.0, 0.0, 1.0, 0.65))
    img = starfield(img, 240, 262, 0, 600, 0.9, big_every=12)
    img = planet(img, 120, 210, 60, dict(base="#4A6AA8", dark="#14203A", lit="#A8C8FF",
                                          band="#5A7AB8", rim="#E0F0FF"), seed=263,
                 ring=True, ring_color="#8FA3C8", band_freq=3.2, craters=4)
    img = glow(img, 120, 210, 140, "#3FD6E0", 0.14)

    def far(p: Pen):
        mountain(p, 680, 50, "#081428", 264)
        # 环门
        p.arc([160, 260, 480, 700], 0, 360, fill="#1A3050", width=26)
        p.arc([184, 284, 456, 676], 0, 360, fill="#3FD6E0", width=4)
        p.arc([206, 306, 434, 654], 0, 360, fill="#0A1A30", width=10)
        # 门内星涡
        for i in range(5):
            r = 40 + i * 18
            p.ellipse([320 - r, 480 - r, 320 + r, 480 + r],
                      outline=(63, 214, 224, 40 + i * 18), width=2)
        # 支撑塔
        for x in (90, 550):
            p.poly([(x - 22, 820), (x + 22, 820), (x + 12, 420), (x - 12, 420)],
                   fill="#16284A", outline="#08101E", width=3)
            for y in (460, 540, 620, 700):
                p.line([(x - 14, y), (x + 14, y)], fill="#3FD6E0", width=2)
        p.circle(320, 480, 8, fill="#FFD98A")

    img = draw_layer(img, far)
    img = glow(img, 320, 480, 260, "#3FD6E0", 0.20)
    img = glow(img, 320, 480, 90, "#FFD98A", 0.25)

    def mid(p: Pen):
        mountain(p, 800, 24, "#0A1A2E", 265)
        # 发射平台
        p.poly([(120, 800), (520, 800), (560, 850), (80, 850)], fill="#14263E",
               outline="#060C18", width=3)
        for x in range(120, 540, 48):
            p.line([(x, 800), (x - 8, 850)], fill="#2A4A70", width=3)
        for x in (150, 490):
            p.circle(x, 790, 6, fill="#FFB84D")
        # 接驳船
        p.poly([(280, 760), (360, 760), (390, 790), (370, 812), (270, 812), (250, 790)],
               fill="#D8E8F8", outline="#0A1424", width=3)
        p.poly([(300, 760), (340, 760), (330, 742), (310, 742)], fill="#3FD6E0")
        p.poly([(270, 812), (290, 830), (280, 836), (262, 820)], fill="#FFB84D")
        p.poly([(370, 812), (350, 830), (360, 836), (378, 820)], fill="#FFB84D")

    img = draw_layer(img, mid)
    img = glow(img, 320, 790, 150, "#FFB84D", 0.25)

    def near(p: Pen):
        mountain(p, 900, 20, "#040A14", 266, roughness=0.3)
        rocks(p, [(-30, 950, 110, 0.4), (620, 940, 90, 0.45)], "#02050C")
        # 风暴云
        clouds(p, 120, (30, 60, 100, 50), 267, 8, 80, 160)

    img = draw_layer(img, near, blur=2)
    img = vignette(img, 0.5)
    finish(img, 72, path)


# ---------------------------------------------------------------- 主页 / 地图 / 图鉴


def bg_map(path: Path):
    """关卡选择底图：星图 + 轨道环 + 技术标记，中心留暗给飞船。"""
    img = gradient("#050A16", "#0A1430")
    img = nebula(img, "#1A4A8A", 201, 0.4, 200, region=(0.0, 0.0, 1.0, 0.7))
    img = starfield(img, 170, 202, 0, H, 0.65)
    img = glow(img, 320, 460, 330, "#1A5A7A", 0.22)

    def marks(p: Pen):
        cx, cy = 320, 470
        for r in (150, 235, 320, 405):
            p.ellipse([cx - r * 0.78, cy - r, cx + r * 0.78, cy + r], outline=(63, 214, 224, 34), width=1)
        # 经纬网格
        for i in range(-4, 5):
            y = cy + i * 78
            p.line([(20, y), (W - 20, y)], fill=(63, 214, 224, 12), width=1)
        for i in range(-4, 5):
            x = cx + i * 64
            p.line([(x, 120), (x, H - 120)], fill=(63, 214, 224, 12), width=1)
        # 四角技术角标
        for x, y, sx, sy in ((26, 132, 1, 1), (W - 26, 132, -1, 1), (26, H - 132, 1, -1), (W - 26, H - 132, -1, -1)):
            p.line([(x, y), (x + 34 * sx, y)], fill=(63, 214, 224, 90), width=2)
            p.line([(x, y), (x, y + 22 * sy)], fill=(63, 214, 224, 90), width=2)
        # 上方标题分隔线
        p.line([(70, 865), (570, 865)], fill=(63, 214, 224, 70), width=1)
        p.circle(320, 865, 3, fill=(63, 214, 224, 160))

    img = draw_layer(img, marks)
    img = vignette(img, 0.55)
    finish(img, 64, path)


def bg_codex(path: Path):
    """图鉴底图：深蓝图纸，细网格 + 角落标记。"""
    img = gradient("#060E1C", "#0A1830")

    def grid(p: Pen):
        for x in range(0, W + 1, 32):
            p.line([(x, 0), (x, H)], fill=(63, 214, 224, 14), width=1)
        for y in range(0, H + 1, 32):
            p.line([(0, y), (W, y)], fill=(63, 214, 224, 14), width=1)
        for x in range(0, W + 1, 160):
            p.line([(x, 0), (x, H)], fill=(63, 214, 224, 26), width=1)
        for y in range(0, H + 1, 160):
            p.line([(0, y), (W, y)], fill=(63, 214, 224, 26), width=1)
        # 四角
        for x, y, sx, sy in ((24, 24, 1, 1), (W - 24, 24, -1, 1), (24, H - 24, 1, -1), (W - 24, H - 24, -1, -1)):
            p.line([(x, y), (x + 46 * sx, y)], fill=(63, 214, 224, 110), width=2)
            p.line([(x, y), (x, y + 30 * sy)], fill=(63, 214, 224, 110), width=2)
        # 装饰圆与刻度
        p.ellipse([W / 2 - 250, 250, W / 2 + 250, 750], outline=(63, 214, 224, 22), width=1)
        p.ellipse([W / 2 - 170, 330, W / 2 + 170, 670], outline=(63, 214, 224, 16), width=1)
        for i in range(24):
            a = math.tau * i / 24
            x0 = W / 2 + math.cos(a) * 250
            y0 = 500 + math.sin(a) * 250
            x1 = W / 2 + math.cos(a) * 238
            y1 = 500 + math.sin(a) * 238
            p.line([(x0, y0), (x1, y1)], fill=(63, 214, 224, 30), width=1)

    img = draw_layer(img, grid)
    img = nebula(img, "#1A3A6A", 221, 0.35, 220, region=(0.2, 0.2, 0.9, 0.8))
    img = vignette(img, 0.5)
    finish(img, 48, path)


def bg_board(path: Path):
    """装配板：金属板 + 网格 + 四角铆钉 + 上下警示条（RGBA）。"""
    w, h = 560, 460
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    arr = np.zeros((h, w, 4), dtype=np.float32)
    top, bottom = np.array(rgb("#101C34"), dtype=np.float32), np.array(rgb("#0A1224"), dtype=np.float32)
    t = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    arr[..., :3] = top * (1 - t) + bottom * t
    arr[..., 3] = 158
    img = Image.fromarray(arr.astype(np.uint8), "RGBA")

    layer = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    def L(pts, fill, width=2):
        d.line([(x * SS, y * SS) for x, y in pts], fill=fill, width=width * SS, joint="curve")

    # 网格
    for x in range(20, w, 40):
        L([(x, 10), (x, h - 10)], rgb("#2A4570") + (70,), 1)
    for y in range(20, h, 40):
        L([(10, y), (w - 10, y)], rgb("#2A4570") + (70,), 1)
    # 外框
    d.rounded_rectangle([6 * SS, 6 * SS, (w - 6) * SS, (h - 6) * SS], radius=16 * SS,
                        outline=rgb("#3FD6E0") + (130,), width=2 * SS)
    d.rounded_rectangle([12 * SS, 12 * SS, (w - 12) * SS, (h - 12) * SS], radius=12 * SS,
                        outline=rgb("#2A4570") + (100,), width=1 * SS)
    # 四角 L 标
    for x, y, sx, sy in ((18, 18, 1, 1), (w - 18, 18, -1, 1), (18, h - 18, 1, -1), (w - 18, h - 18, -1, -1)):
        d.line([(x * SS, y * SS), ((x + 26 * sx) * SS, y * SS)], fill=rgb("#3FD6E0") + (170,), width=3 * SS)
        d.line([(x * SS, y * SS), (x * SS, (y + 20 * sy) * SS)], fill=rgb("#3FD6E0") + (170,), width=3 * SS)
    # 铆钉
    for x in range(28, w, 56):
        for y in (28, h - 28):
            d.ellipse([(x - 3) * SS, (y - 3) * SS, (x + 3) * SS, (y + 3) * SS], fill=rgb("#4A6A94") + (180,))
            d.ellipse([(x - 1) * SS, (y - 1) * SS, (x + 1) * SS, (y + 1) * SS], fill=rgb("#A8C8E8") + (150,))
    # 警示条
    for y0 in (0, h - 10):
        for x in range(-20, w + 20, 26):
            d.polygon([(x * SS, y0 * SS), ((x + 13) * SS, y0 * SS),
                       ((x + 26) * SS, (y0 + 10) * SS), ((x + 13) * SS, (y0 + 10) * SS)],
                      fill=rgb("#FFB84D") + (75,))
    small = layer.resize((w, h), Image.LANCZOS)
    return Image.alpha_composite(img, small)


# ---------------------------------------------------------------- UI 面板 / 按钮 / 图标


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def panel_asset(path: Path, tone: str, edge: str, warm: bool = False):
    """96x96 九宫格面板：暗底 + 内发光线 + 四角括号。"""
    n = 96
    img = Image.new("RGBA", (n * 4, n * 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = 4
    base = rgb(tone)
    edge_c = rgb(edge)
    # 纵向渐变填充
    grad = gradient("#000000", "#000000", n * 4, n * 4)
    arr = np.zeros((n * 4, n * 4, 4), dtype=np.uint8)
    top = np.array(mix(base, (255, 255, 255), 0.06), dtype=np.float32)
    bot = np.array(shade(base, 0.72), dtype=np.float32)
    t = np.linspace(0, 1, n * 4, dtype=np.float32)[:, None, None]
    arr[..., :3] = (top[None, None, :] * (1 - t) + bot[None, None, :] * t).astype(np.uint8)
    arr[..., 3] = 246
    img = Image.fromarray(arr, "RGBA")
    d = ImageDraw.Draw(img)
    # 圆角裁切
    mask = Image.new("L", (n * 4, n * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, n * 4 - 1, n * 4 - 1], radius=24 * s, fill=255)
    img.putalpha(mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([1 * s, 1 * s, (n - 1) * s, (n - 1) * s], radius=23 * s,
                        outline=edge_c + (255,), width=2 * s)
    d.rounded_rectangle([5 * s, 5 * s, (n - 5) * s, (n - 5) * s], radius=19 * s,
                        outline=edge_c + (70,), width=1 * s)
    # 顶部高光
    d.line([(18 * s, 7 * s), (78 * s, 7 * s)], fill=(255, 255, 255, 46), width=1 * s)
    # 四角括号
    for x, y, sx, sy in ((7, 7, 1, 1), (n - 7, 7, -1, 1), (7, n - 7, 1, -1), (n - 7, n - 7, -1, -1)):
        d.line([(x * s, y * s), ((x + 15 * sx) * s, y * s)], fill=edge_c + (235,), width=2 * s)
        d.line([(x * s, y * s), (x * s, (y + 13 * sy) * s)], fill=edge_c + (235,), width=2 * s)
    if warm:
        d.line([((n / 2 - 8) * s, 7 * s), ((n / 2 + 8) * s, 7 * s)], fill=rgb("#FFB84D") + (240,), width=2 * s)
    out = img.resize((n, n), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, format="PNG", optimize=True)


def button_asset(path: Path, top: str, bottom: str, edge: str, text_is_dark: bool, radius: int = 22):
    """96x96 九宫格按钮：上亮下暗的斜面 + 描边 + 顶部高光。"""
    n = 96
    s = 4
    arr = np.zeros((n * s, n * s, 4), dtype=np.uint8)
    a = np.array(rgb(top), dtype=np.float32)
    b = np.array(rgb(bottom), dtype=np.float32)
    t = np.linspace(0, 1, n * s, dtype=np.float32)[:, None, None]
    arr[..., :3] = (a[None, None, :] * (1 - t) + b[None, None, :] * t).astype(np.uint8)
    arr[..., 3] = 255
    img = Image.fromarray(arr, "RGBA")
    mask = Image.new("L", (n * s, n * s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, n * s - 1, n * s - 1], radius=radius * s, fill=255)
    img.putalpha(mask)
    d = ImageDraw.Draw(img)
    e = rgb(edge)
    d.rounded_rectangle([1 * s, 1 * s, (n - 1) * s, (n - 1) * s], radius=(radius - 1) * s,
                        outline=e + (255,), width=2 * s)
    # 顶部高光带
    d.rounded_rectangle([7 * s, 5 * s, (n - 7) * s, 18 * s], radius=8 * s,
                        fill=(255, 255, 255, 46 if text_is_dark else 24))
    # 底部暗边
    d.line([(12 * s, (n - 8) * s), ((n - 12) * s, (n - 8) * s)], fill=rgb(edge) + (120,), width=1 * s)
    # 两侧小铆钉
    for x in (10, n - 10):
        d.ellipse([(x - 2) * s, (n / 2 - 2) * s, (x + 2) * s, (n / 2 + 2) * s],
                  fill=(255, 255, 255, 70 if text_is_dark else 40))
    out = img.resize((n, n), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, format="PNG", optimize=True)


def hud_bar(path: Path):
    w, h = 640, 96
    s = 2
    img = Image.new("RGBA", (w * s, h * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(0, 0), (w * s, 0), (w * s, 70 * s), ((w - 26) * s, h * s), (26 * s, h * s), (0, 70 * s)],
              fill=rgb("#081226") + (224,))
    d.line([(26 * s, h * s), ((w - 26) * s, h * s)], fill=rgb("#3FD6E0") + (170,), width=2 * s)
    d.line([(0, 70 * s), (26 * s, h * s)], fill=rgb("#3FD6E0") + (170,), width=2 * s)
    d.line([(w * s, 70 * s), ((w - 26) * s, h * s)], fill=rgb("#3FD6E0") + (170,), width=2 * s)
    for x in range(40, w - 40, 40):
        d.line([(x * s, (h - 6) * s), (x * s, (h - 12) * s)], fill=rgb("#2A6A80") + (120,), width=1 * s)
    out = img.resize((w, h), Image.LANCZOS)
    out.save(path, format="PNG", optimize=True)


# ---------------------------------------------------------------- 图标


def icon_canvas():
    n = 96
    s = 4
    img = Image.new("RGBA", (n * s, n * s), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img), n, s


def save_icon(img, path: Path, n=96, s=4):
    small = img.resize((n, n), Image.LANCZOS)
    arr = np.array(small)
    arr[..., 3] = np.where(arr[..., 3] >= 110, 255, 0)
    # 远离调色板的杂边压回最近的纯色
    out = Image.fromarray(arr, "RGBA")
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, format="PNG", optimize=True)


def icon_star(path: Path, on: bool):
    img, d, n, s = icon_canvas()
    cx, cy, R, r = 48, 50, 34, 15
    pts = []
    for i in range(10):
        a = -math.pi / 2 + math.tau * i / 10
        rr = R if i % 2 == 0 else r
        pts.append(((cx + math.cos(a) * rr) * s, (cy + math.sin(a) * rr) * s))
    if on:
        d.polygon(pts, fill=rgb("#FFC24D") + (255,), outline=rgb("#5A2A08") + (255,), width=3 * s)
        d.polygon([(cx * s, (cy - 16) * s), ((cx + 8) * s, cy * s), (cx * s, (cy + 8) * s),
                   ((cx - 8) * s, cy * s)], fill=(255, 244, 200, 210))
    else:
        d.polygon(pts, fill=rgb("#16233F") + (255,), outline=rgb("#3A5480") + (255,), width=3 * s)
    save_icon(img, path)


def icon_lock(path: Path):
    img, d, n, s = icon_canvas()
    d.rounded_rectangle([22 * s, 44 * s, 74 * s, 84 * s], radius=10 * s,
                        fill=rgb("#1A2946") + (255,), outline=rgb("#8FA3C8") + (255,), width=3 * s)
    d.arc([30 * s, 20 * s, 66 * s, 58 * s], 180, 360, fill=rgb("#8FA3C8") + (255,), width=6 * s)
    d.line([(30 * s, 42 * s), (30 * s, 46 * s)], fill=rgb("#8FA3C8") + (255,), width=6 * s)
    d.line([(66 * s, 42 * s), (66 * s, 46 * s)], fill=rgb("#8FA3C8") + (255,), width=6 * s)
    d.ellipse([43 * s, 56 * s, 53 * s, 66 * s], fill=rgb("#FFB84D") + (255,))
    d.line([(48 * s, 64 * s), (48 * s, 74 * s)], fill=rgb("#FFB84D") + (255,), width=4 * s)
    save_icon(img, path)


def icon_pause(path: Path):
    img, d, n, s = icon_canvas()
    d.rounded_rectangle([28 * s, 22 * s, 42 * s, 74 * s], radius=5 * s, fill=rgb("#EAF2FF") + (255,),
                        outline=rgb("#0A1224") + (255,), width=3 * s)
    d.rounded_rectangle([54 * s, 22 * s, 68 * s, 74 * s], radius=5 * s, fill=rgb("#EAF2FF") + (255,),
                        outline=rgb("#0A1224") + (255,), width=3 * s)
    save_icon(img, path)


def icon_hint(path: Path):
    img, d, n, s = icon_canvas()
    d.ellipse([18 * s, 16 * s, 66 * s, 64 * s], outline=rgb("#EAF2FF") + (255,), width=6 * s)
    d.line([(58 * s, 58 * s), (80 * s, 80 * s)], fill=rgb("#EAF2FF") + (255,), width=9 * s)
    d.ellipse([28 * s, 26 * s, 56 * s, 54 * s], fill=rgb("#1A4A6A") + (255,))
    d.polygon([(42 * s, 28 * s), (46 * s, 40 * s), (58 * s, 44 * s), (46 * s, 48 * s),
               (42 * s, 60 * s), (38 * s, 48 * s), (26 * s, 44 * s), (38 * s, 40 * s)],
              fill=rgb("#3FD6E0") + (255,))
    save_icon(img, path)


def icon_addtime(path: Path):
    img, d, n, s = icon_canvas()
    d.ellipse([14 * s, 20 * s, 74 * s, 80 * s], fill=rgb("#122A46") + (255,),
              outline=rgb("#3FD6E0") + (255,), width=5 * s)
    d.line([(44 * s, 30 * s), (44 * s, 50 * s), (60 * s, 58 * s)], fill=rgb("#EAF2FF") + (255,), width=5 * s)
    d.ellipse([44 * s, 44 * s, 52 * s, 52 * s], fill=rgb("#EAF2FF") + (255,))
    d.line([(70 * s, 26 * s), (86 * s, 26 * s)], fill=rgb("#FFB84D") + (255,), width=6 * s)
    d.line([(78 * s, 18 * s), (78 * s, 34 * s)], fill=rgb("#FFB84D") + (255,), width=6 * s)
    save_icon(img, path)


def icon_assist(path: Path):
    img, d, n, s = icon_canvas()
    # 机械臂 + 扳手
    d.rounded_rectangle([16 * s, 54 * s, 44 * s, 72 * s], radius=8 * s, fill=rgb("#2A4270") + (255,),
                        outline=rgb("#EAF2FF") + (255,), width=4 * s)
    d.line([(38 * s, 62 * s), (60 * s, 46 * s)], fill=rgb("#EAF2FF") + (255,), width=8 * s)
    d.ellipse([54 * s, 30 * s, 80 * s, 52 * s], outline=rgb("#3FD6E0") + (255,), width=6 * s)
    d.line([(62 * s, 46 * s), (72 * s, 36 * s)], fill=rgb("#3FD6E0") + (255,), width=4 * s)
    d.ellipse([24 * s, 30 * s, 34 * s, 40 * s], fill=rgb("#FFB84D") + (255,))
    d.line([(29 * s, 30 * s), (29 * s, 22 * s)], fill=rgb("#FFB84D") + (255,), width=3 * s)
    save_icon(img, path)


def icon_skip(path: Path):
    img, d, n, s = icon_canvas()
    for x in (24, 50):
        d.polygon([(x * s, 20 * s), ((x + 26) * s, 48 * s), (x * s, 76 * s)],
                  fill=rgb("#EAF2FF") + (255,), outline=rgb("#0A1224") + (255,), width=3 * s)
    d.line([(82 * s, 20 * s), (82 * s, 76 * s)], fill=rgb("#3FD6E0") + (255,), width=6 * s)
    save_icon(img, path)


def icon_clock(path: Path):
    img, d, n, s = icon_canvas()
    d.ellipse([16 * s, 16 * s, 80 * s, 80 * s], fill=rgb("#0E2038") + (255,),
              outline=rgb("#3FD6E0") + (255,), width=5 * s)
    d.line([(48 * s, 30 * s), (48 * s, 50 * s), (62 * s, 58 * s)], fill=rgb("#EAF2FF") + (255,), width=5 * s)
    d.ellipse([44 * s, 46 * s, 52 * s, 54 * s], fill=rgb("#FFB84D") + (255,))
    save_icon(img, path)


def icon_chevron(path: Path, direction: int):
    img, d, n, s = icon_canvas()
    if direction < 0:
        pts = [(62 * s, 18 * s), (32 * s, 48 * s), (62 * s, 78 * s)]
    else:
        pts = [(34 * s, 18 * s), (64 * s, 48 * s), (34 * s, 78 * s)]
    d.line(pts, fill=rgb("#EAF2FF") + (255,), width=10 * s, joint="curve")
    save_icon(img, path)


def icon_close(path: Path):
    img, d, n, s = icon_canvas()
    d.line([(26 * s, 26 * s), (70 * s, 70 * s)], fill=rgb("#EAF2FF") + (255,), width=9 * s)
    d.line([(70 * s, 26 * s), (26 * s, 70 * s)], fill=rgb("#EAF2FF") + (255,), width=9 * s)
    save_icon(img, path)


def logo_emblem(path: Path):
    """徽记：六边形护盾 + 火箭 + 轨道环。"""
    n = 256
    s = 2
    img = Image.new("RGBA", (n * s, n * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = 128, 132
    hexp = []
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        hexp.append(((cx + math.cos(a) * 92) * s, (cy + math.sin(a) * 100) * s))
    d.polygon(hexp, fill=rgb("#0C1A33") + (250,), outline=rgb("#3FD6E0") + (255,), width=4 * s)
    inner = []
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        inner.append(((cx + math.cos(a) * 78) * s, (cy + math.sin(a) * 85) * s))
    d.polygon(inner, outline=rgb("#2A6A80") + (180,), width=2 * s)
    # 火箭
    ship = [(cx, cy - 56), (cx + 22, cy - 12), (cx + 18, cy + 26), (cx - 18, cy + 26), (cx - 22, cy - 12)]
    d.polygon([(x * s, y * s) for x, y in ship], fill=rgb("#EAF2FF") + (255,),
              outline=rgb("#0A1224") + (255,), width=3 * s)
    d.polygon([(cx * s, (cy - 42) * s), ((cx + 10) * s, (cy - 10) * s), ((cx - 10) * s, (cy - 10) * s)],
              fill=rgb("#3FD6E0") + (255,))
    d.polygon([((cx - 18) * s, (cy + 6) * s), ((cx - 36) * s, (cy + 30) * s), ((cx - 18) * s, (cy + 26) * s)],
              fill=rgb("#FFB84D") + (255,))
    d.polygon([((cx + 18) * s, (cy + 6) * s), ((cx + 36) * s, (cy + 30) * s), ((cx + 18) * s, (cy + 26) * s)],
              fill=rgb("#FFB84D") + (255,))
    d.polygon([((cx - 8) * s, (cy + 28) * s), (cx * s, (cy + 52) * s), ((cx + 8) * s, (cy + 28) * s)],
              fill=rgb("#FFB84D") + (255,))
    d.ellipse([(cx - 92) * s, (cy - 22) * s, (cx + 92) * s, (cy + 22) * s],
              outline=rgb("#8A7BFF") + (160,), width=2 * s)
    for x, y, r in ((58, 60, 3), (198, 74, 2), (80, 208, 2), (190, 200, 3)):
        d.ellipse([(x - r) * s, (y - r) * s, (x + r) * s, (y + r) * s], fill=rgb("#FFB84D") + (230,))
    out = img.resize((n, n), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, format="PNG", optimize=True)


def emblem(path: Path, system: str):
    """系统徽章：六边形 + 简洁符号。"""
    n = 96
    s = 4
    img = Image.new("RGBA", (n * s, n * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = 48, 48
    hexp = []
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        hexp.append(((cx + math.cos(a) * 38) * s, (cy + math.sin(a) * 40) * s))
    d.polygon(hexp, fill=rgb("#0E1C34") + (255,), outline=rgb("#3FD6E0") + (255,), width=3 * s)
    c = rgb("#EAF2FF") + (255,)
    cy2 = rgb("#3FD6E0") + (255,)
    if system == "hull":
        d.line([(30 * s, 62 * s), (66 * s, 62 * s)], fill=c, width=7 * s)
        d.line([(38 * s, 30 * s), (38 * s, 62 * s)], fill=c, width=6 * s)
        d.line([(58 * s, 30 * s), (58 * s, 62 * s)], fill=c, width=6 * s)
        d.line([(38 * s, 46 * s), (58 * s, 46 * s)], fill=cy2, width=4 * s)
    elif system == "engine":
        d.polygon([(34 * s, 26 * s), (62 * s, 26 * s), (58 * s, 56 * s), (38 * s, 56 * s)],
                  fill=c, outline=rgb("#0A1224") + (255,), width=2 * s)
        d.polygon([(38 * s, 58 * s), (48 * s, 78 * s), (58 * s, 58 * s)], fill=rgb("#FFB84D") + (255,))
        d.line([(42 * s, 32 * s), (54 * s, 32 * s)], fill=rgb("#3FD6E0") + (255,), width=3 * s)
    elif system == "cabin":
        d.rounded_rectangle([26 * s, 24 * s, 70 * s, 72 * s], radius=10 * s, fill=c,
                            outline=rgb("#0A1224") + (255,), width=2 * s)
        d.ellipse([34 * s, 32 * s, 62 * s, 60 * s], fill=rgb("#3FD6E0") + (255,))
        d.ellipse([40 * s, 36 * s, 52 * s, 48 * s], fill=rgb("#AFFBFF") + (255,))
    elif system == "fuel":
        d.rounded_rectangle([28 * s, 30 * s, 68 * s, 74 * s], radius=12 * s, fill=c,
                            outline=rgb("#0A1224") + (255,), width=2 * s)
        d.rectangle([28 * s, 30 * s, 68 * s, 44 * s], fill=rgb("#3FD6E0") + (255,))
        d.polygon([(48 * s, 18 * s), (38 * s, 30 * s), (58 * s, 30 * s)], fill=rgb("#FFB84D") + (255,))
    elif system == "armor":
        d.polygon([(48 * s, 20 * s), (70 * s, 32 * s), (66 * s, 60 * s), (48 * s, 76 * s),
                   (30 * s, 60 * s), (26 * s, 32 * s)], fill=c, outline=rgb("#0A1224") + (255,), width=2 * s)
        d.line([(48 * s, 26 * s), (48 * s, 68 * s)], fill=rgb("#3FD6E0") + (255,), width=3 * s)
    elif system == "bridge":
        d.rounded_rectangle([24 * s, 30 * s, 72 * s, 66 * s], radius=6 * s, fill=c,
                            outline=rgb("#0A1224") + (255,), width=2 * s)
        d.rectangle([30 * s, 36 * s, 66 * s, 56 * s], fill=rgb("#3FD6E0") + (255,))
        d.line([(34 * s, 68 * s), (62 * s, 68 * s)], fill=c, width=4 * s)
        d.line([(48 * s, 66 * s), (48 * s, 74 * s)], fill=c, width=4 * s)
    elif system == "life":
        d.arc([26 * s, 24 * s, 70 * s, 72 * s], 90, 320, fill=rgb("#4BE38A") + (255,), width=8 * s)
        d.line([(48 * s, 48 * s), (62 * s, 74 * s)], fill=rgb("#4BE38A") + (255,), width=4 * s)
        d.ellipse([52 * s, 58 * s, 62 * s, 68 * s], fill=rgb("#AFFBFF") + (255,))
    else:  # nav
        d.arc([24 * s, 24 * s, 72 * s, 60 * s], 180, 360, fill=c, width=7 * s)
        d.line([(48 * s, 44 * s), (48 * s, 74 * s)], fill=c, width=5 * s)
        d.arc([34 * s, 54 * s, 62 * s, 72 * s], 200, 340, fill=rgb("#3FD6E0") + (255,), width=3 * s)
        d.ellipse([60 * s, 22 * s, 72 * s, 34 * s], fill=rgb("#FFB84D") + (255,))
    out = img.resize((n, n), Image.LANCZOS)
    arr = np.array(out)
    arr[..., 3] = np.where(arr[..., 3] >= 100, 255, 0)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr, "RGBA").save(path, format="PNG", optimize=True)


# ---------------------------------------------------------------- 出口


def story_art():
    """剧情插画不单独画：直接从关卡背景裁宽幅；结局图再补一艘起飞的船。"""
    open_crop = Image.open(RES / "bg" / "bg_hull.png").convert("RGB").crop((0, 320, 640, 800))
    open_crop.save(RES / "story" / "story_open.png", format="PNG", optimize=True)

    end_crop = Image.open(RES / "bg" / "bg_nav.png").convert("RGB").crop((0, 300, 640, 780))
    w, h = 640, 480
    layer = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    pen = Pen(ImageDraw.Draw(layer))
    cx, cy, s = 330, 268, 1.0
    # 船体
    pen.poly([(cx, cy - 92), (cx + 26, cy - 30), (cx + 22, cy + 24), (cx - 22, cy + 24),
              (cx - 26, cy - 30)], fill="#EAF2FF", outline="#0A1224", width=3)
    pen.poly([(cx, cy - 70), (cx + 11, cy - 34), (cx - 11, cy - 34)], fill="#3FD6E0")
    pen.poly([(cx - 22, cy - 4), (cx - 44, cy + 28), (cx - 22, cy + 20)], fill="#FFB84D",
             outline="#0A1224", width=2)
    pen.poly([(cx + 22, cy - 4), (cx + 44, cy + 28), (cx + 22, cy + 20)], fill="#FFB84D",
             outline="#0A1224", width=2)
    pen.poly([(cx - 10, cy + 26), (cx, cy + 74), (cx + 10, cy + 26)], fill="#3FD6E0")
    pen.poly([(cx - 5, cy + 26), (cx, cy + 52), (cx + 5, cy + 26)], fill="#AFFBFF")
    small = layer.resize((w, h), Image.LANCZOS)
    end_img = Image.alpha_composite(end_crop.convert("RGBA"), small).convert("RGB")
    end_img = vignette(end_img, 0.35)
    finish(end_img, 64, RES / "story" / "story_end.png")


def main() -> int:
    parser = argparse.ArgumentParser(description="生成游戏美术素材")
    parser.add_argument("--only", default=None, help="只生成指定名字（调试用）")
    args = parser.parse_args()

    tasks = {
        "bg_space": lambda p: scene_home(p),
        "bg_story_home": lambda p: scene_story_home(p),
        "bg_map": bg_map,
        "bg_codex": bg_codex,
        "bg_board": lambda p: bg_board(p).save(p, format="PNG", optimize=True),
        "bg_hull": scene_hull,
        "bg_engine": scene_engine,
        "bg_cabin": scene_cabin,
        "bg_fuel": scene_fuel,
        "bg_armor": scene_armor,
        "bg_bridge": scene_bridge,
        "bg_life": scene_life,
        "bg_nav": scene_nav,
        "bg_nest": scene_nest,
        "bg_gate": scene_gate,
        "alien_stalker": alien_stalker,
        "threat_vignette": threat_vignette,
        "icon_o2": icon_o2,
        "icon_signal": icon_signal,
    }

    for name, fn in tasks.items():
        if args.only and args.only != name:
            continue
        if name in ("bg_space", "bg_hull", "bg_engine", "bg_cabin", "bg_fuel", "bg_armor",
                    "bg_bridge", "bg_life", "bg_nav", "bg_story_home", "bg_nest", "bg_gate"):
            fn(RES / "bg" / f"{name}.png")
        elif name == "bg_map":
            fn(RES / "bg" / "bg_map.png")
        elif name == "bg_codex":
            fn(RES / "bg" / "bg_codex.png")
        elif name == "bg_board":
            fn(RES / "bg" / "bg_board.png")
        elif name in ("alien_stalker", "threat_vignette"):
            fn(RES / "fx" / f"{name}.png")
        elif name in ("icon_o2", "icon_signal"):
            fn(RES / "ui" / f"{name}.png")
        print(f"[art] {name}")

    if args.only:
        return 0

    ui = RES / "ui"
    panel_asset(ui / "panel_frame.png", "#101C36", "#3A5E8C")
    panel_asset(ui / "panel_warm.png", "#2A1B14", "#FFB84D", warm=True)
    panel_asset(ui / "panel_danger.png", "#2A1018", "#FF5A6E")
    button_asset(ui / "btn_primary.png", "#FFD27A", "#EE942E", "#3A2208", True)
    button_asset(ui / "btn_secondary.png", "#1B2C4C", "#0E1830", "#3FD6E0", False)
    button_asset(ui / "btn_danger.png", "#E05060", "#8E1C2A", "#3A0810", False)
    button_asset(ui / "btn_square.png", "#1B2C4C", "#0E1830", "#3FD6E0", False, radius=17)
    hud_bar(ui / "hud_bar.png")
    logo_emblem(ui / "logo_emblem.png")
    icon_star(ui / "icon_star_on.png", True)
    icon_star(ui / "icon_star_off.png", False)
    icon_lock(ui / "icon_lock.png")
    icon_pause(ui / "icon_pause.png")
    icon_hint(ui / "icon_hint.png")
    icon_addtime(ui / "icon_addtime.png")
    icon_assist(ui / "icon_assist.png")
    icon_skip(ui / "icon_skip.png")
    icon_clock(ui / "icon_clock.png")
    icon_chevron(ui / "icon_prev.png", -1)
    icon_chevron(ui / "icon_next.png", 1)
    icon_close(ui / "icon_close.png")
    for s in ("hull", "engine", "cabin", "fuel", "armor", "bridge", "life", "nav"):
        emblem(ui / f"emblem_{s}.png", s)
    story_art()
    print("[art] ui assets")

    total = 0
    for f in RES.rglob("*.png"):
        total += f.stat().st_size
    print(f"[art] res total {total / 1024 / 1024:.2f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
