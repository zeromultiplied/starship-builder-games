#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""程序化生成 32 个新增零件的原图（洋红背景，供 process_parts.py 抠图）。

只生成 tools/raw/extra_parts 下的原图，不直接写 assets：
    python tools/gen_parts_extra.py
    python tools/process_parts.py --in tools/raw/extra_parts --out assets/game/res/parts

画风对齐现有零件：厚描边、青色主体、橙色高光、深色铆钉。
每个零件带一块深色底板，保证细长零件（管线、舷梯）也有足够的剪影覆盖率。
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 512
BG = (255, 0, 255, 255)
NAVY = (20, 32, 60, 255)
NAVY_LIGHT = (42, 69, 112, 255)
CYAN = (64, 214, 224, 255)
CYAN_DARK = (23, 127, 146, 255)
ORANGE = (255, 150, 60, 255)
ORANGE_DARK = (150, 78, 22, 255)
STEEL = (120, 140, 165, 255)
STEEL_DARK = (70, 86, 110, 255)
WHITE = (234, 242, 255, 255)
DARK = (10, 18, 34, 255)

OUT = Path(__file__).resolve().parent / "raw" / "extra_parts"


def new_canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (SIZE, SIZE), BG)
    return img, ImageDraw.Draw(img)


def stroke_rect(draw: ImageDraw.ImageDraw, box, radius=28, fill=CYAN, outline=NAVY, width=10):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def bolt(draw: ImageDraw.ImageDraw, x, y, r=8):
    draw.ellipse((x - r, y - r, x + r, y + r), fill=DARK)
    draw.ellipse((x - r + 2, y - r + 2, x + r - 2, y + r - 2), fill=NAVY_LIGHT)


def backplate(draw: ImageDraw.ImageDraw, inset=70):
    """深色底板：保证管线、梯子这类细零件也有足够的剪影。"""
    stroke_rect(draw, (inset, inset, SIZE - inset, SIZE - inset), radius=44, fill=(14, 24, 44, 255), outline=NAVY, width=8)


def pipe(draw: ImageDraw.ImageDraw, points, width=46, color=STEEL):
    draw.line(points, fill=NAVY, width=width + 18, joint="curve")
    draw.line(points, fill=color, width=width, joint="curve")
    draw.line(points, fill=WHITE, width=8, joint="curve")
    for x, y in (points[0], points[-1]):
        draw.ellipse((x - width // 2 - 10, y - width // 2 - 10, x + width // 2 + 10, y + width // 2 + 10),
                     fill=NAVY)
        draw.ellipse((x - width // 2, y - width // 2, x + width // 2, y + width // 2), fill=CYAN_DARK)


def grille(draw: ImageDraw.ImageDraw, box, rows=5, cols=7):
    x0, y0, x1, y1 = box
    for r in range(rows):
        for c in range(cols):
            x = x0 + (c + 0.5) * (x1 - x0) / cols
            y = y0 + (r + 0.5) * (y1 - y0) / rows
            draw.ellipse((x - 7, y - 7, x + 7, y + 7), fill=NAVY)


# ---------------------------------------------------------------- 各零件画法

def draw_hull_brace(d):
    backplate(d)
    d.line([(120, 400), (256, 120), (392, 400)], fill=NAVY, width=58, joint="curve")
    d.line([(120, 400), (256, 120), (392, 400)], fill=CYAN, width=38, joint="curve")
    for i in range(5):
        t = i / 4
        x = 256 + (392 - 256) * t - (392 - 120) * t
        y = 120 + (400 - 120) * t
        bolt(d, x, y)


def draw_hull_strut(d):
    backplate(d)
    stroke_rect(d, (180, 96, 332, 416), radius=24, fill=STEEL, width=9)
    for y in (150, 200, 250, 300, 350):
        d.line((196, y, 316, y), fill=NAVY, width=9)
        bolt(d, 186, y, 6)
        bolt(d, 326, y, 6)


def draw_cargo_clamp(d):
    backplate(d)
    d.arc((120, 120, 392, 392), 200, 340, fill=NAVY, width=54)
    d.arc((120, 120, 392, 392), 200, 340, fill=ORANGE, width=34)
    stroke_rect(d, (230, 300, 282, 420), radius=16, fill=STEEL, width=8)
    d.line((166, 250, 210, 300), fill=NAVY, width=22)
    d.line((166, 250, 210, 300), fill=CYAN, width=12)


def draw_nose_light(d):
    backplate(d)
    stroke_rect(d, (196, 160, 316, 400), radius=26, fill=STEEL_DARK, width=9)
    d.ellipse((150, 110, 362, 270), fill=NAVY)
    d.ellipse((164, 124, 348, 256), fill=(255, 236, 160, 255))
    d.ellipse((206, 166, 306, 214), fill=WHITE)
    bolt(d, 210, 352)
    bolt(d, 302, 352)


def draw_igniter(d):
    backplate(d)
    stroke_rect(d, (160, 120, 352, 260), radius=24, fill=STEEL, width=9)
    d.polygon([(230, 260), (282, 260), (256, 400)], fill=NAVY)
    d.polygon([(242, 270), (270, 270), (256, 380)], fill=ORANGE)
    for x in (190, 256, 322):
        d.ellipse((x - 16, 168, x + 16, 200), fill=CYAN)
    bolt(d, 180, 226, 6)
    bolt(d, 332, 226, 6)


def draw_plasma_coil(d):
    backplate(d)
    for i, x in enumerate((150, 206, 262, 318, 374)):
        color = CYAN if i % 2 == 0 else ORANGE
        d.ellipse((x - 34, 120, x + 34, 392), outline=NAVY, width=24)
        d.ellipse((x - 34, 120, x + 34, 392), outline=color, width=12)
    d.line((150, 120, 374, 120), fill=NAVY, width=18)
    d.line((150, 392, 374, 392), fill=NAVY, width=18)


def draw_coolant_vent(d):
    backplate(d)
    stroke_rect(d, (140, 130, 372, 382), radius=26, fill=STEEL, width=9)
    grille(d, (166, 156, 346, 356), rows=5, cols=6)
    for y in (104, 408):
        stroke_rect(d, (160, y - 26, 352, y + 26), radius=14, fill=CYAN_DARK, width=8)


def draw_thrust_deflector(d):
    backplate(d)
    d.polygon([(120, 170), (392, 220), (392, 300), (120, 350)], fill=NAVY)
    d.polygon([(136, 190), (376, 234), (376, 286), (136, 330)], fill=STEEL)
    for i in range(4):
        x = 176 + i * 56
        d.line((x, 210, x, 310), fill=NAVY, width=8)
    bolt(d, 152, 260)
    bolt(d, 360, 260)


def draw_bunk_frame(d):
    backplate(d, 60)
    stroke_rect(d, (110, 110, 402, 402), radius=22, fill=STEEL_DARK, width=9)
    for y in (186, 326):
        stroke_rect(d, (134, y - 34, 378, y + 34), radius=16, fill=CYAN, width=8)
        d.line((156, y, 356, y), fill=WHITE, width=7)
    d.line((110, 256, 402, 256), fill=NAVY, width=10)
    for x in (120, 392):
        d.line((x, 120, x, 392), fill=NAVY, width=10)


def draw_cabin_lamp(d):
    backplate(d)
    d.ellipse((150, 110, 362, 322), fill=NAVY)
    d.ellipse((170, 130, 342, 302), fill=(255, 236, 170, 255))
    d.ellipse((212, 172, 300, 260), fill=WHITE)
    stroke_rect(d, (236, 300, 276, 412), radius=12, fill=STEEL, width=8)
    for i in range(4):
        a = math.radians(60 + i * 20)
        x = 256 + math.cos(a) * 150
        y = 216 + math.sin(a) * 150
        d.ellipse((x - 10, y - 10, x + 10, y + 10), fill=ORANGE)


def draw_escape_hatch(d):
    backplate(d)
    stroke_rect(d, (126, 126, 386, 386), radius=30, fill=STEEL_DARK, width=10)
    stroke_rect(d, (158, 158, 354, 354), radius=22, fill=CYAN, width=9)
    d.line((256, 158, 256, 354), fill=NAVY, width=10)
    d.ellipse((206, 220, 306, 292), fill=ORANGE, outline=NAVY, width=8)
    bolt(d, 180, 180, 6)
    bolt(d, 332, 180, 6)
    bolt(d, 180, 332, 6)
    bolt(d, 332, 332, 6)


def draw_view_screen(d):
    backplate(d)
    stroke_rect(d, (120, 140, 392, 372), radius=22, fill=NAVY, width=10)
    stroke_rect(d, (150, 170, 362, 342), radius=12, fill=(18, 44, 74, 255), width=6)
    for i in range(3):
        d.ellipse((190 + i * 52, 216, 222 + i * 52, 248), fill=WHITE if i == 0 else CYAN)
    d.line((166, 300, 346, 300), fill=CYAN_DARK, width=8)
    stroke_rect(d, (236, 372, 276, 420), radius=10, fill=STEEL, width=7)


def draw_fuel_filter(d):
    backplate(d)
    stroke_rect(d, (150, 120, 362, 392), radius=34, fill=CYAN, width=10)
    for y in range(170, 370, 36):
        d.line((168, y, 344, y), fill=CYAN_DARK, width=12)
    d.ellipse((206, 194, 306, 294), fill=NAVY, outline=ORANGE, width=10)
    bolt(d, 172, 148, 6)
    bolt(d, 340, 148, 6)


def draw_fuel_manifold(d):
    backplate(d)
    pipe(d, [(120, 256), (200, 256), (200, 150), (340, 150)], width=36)
    pipe(d, [(200, 256), (200, 360), (340, 360)], width=36)
    pipe(d, [(340, 150), (392, 150)], width=36)
    pipe(d, [(340, 360), (392, 360)], width=36)
    bolt(d, 120, 256, 7)
    bolt(d, 392, 150, 7)
    bolt(d, 392, 360, 7)


def draw_drain_cock(d):
    backplate(d)
    stroke_rect(d, (160, 120, 300, 300), radius=22, fill=STEEL, width=9)
    d.line((230, 300, 230, 392), fill=NAVY, width=34)
    d.line((230, 300, 230, 392), fill=CYAN_DARK, width=20)
    d.line((230, 250, 360, 250), fill=NAVY, width=26)
    d.line((230, 250, 360, 250), fill=ORANGE, width=14)
    d.ellipse((340, 214, 392, 286), fill=NAVY)
    d.ellipse((350, 224, 382, 276), fill=ORANGE)


def draw_level_probe(d):
    backplate(d)
    d.line((256, 110, 256, 400), fill=NAVY, width=30)
    d.line((256, 110, 256, 400), fill=STEEL, width=18)
    for i in range(6):
        y = 150 + i * 46
        d.ellipse((228, y - 12, 284, y + 12), fill=CYAN if i < 3 else CYAN_DARK)
    d.ellipse((196, 356, 316, 420), fill=NAVY)
    d.ellipse((214, 370, 298, 406), fill=ORANGE)


def draw_ablative_tile(d):
    backplate(d)
    for row in range(3):
        for col in range(3):
            x = 120 + col * 100
            y = 120 + row * 100
            color = (200, 90, 40, 255) if (row + col) % 2 == 0 else (150, 60, 30, 255)
            stroke_rect(d, (x, y, x + 88, y + 88), radius=12, fill=color, width=6)
            bolt(d, x + 16, y + 16, 5)


def draw_armor_rib(d):
    backplate(d)
    for x in (160, 256, 352):
        d.line((x, 110, x, 402), fill=NAVY, width=54)
        d.line((x, 110, x, 402), fill=STEEL, width=34)
    for y in (150, 256, 362):
        d.line((120, y, 392, y), fill=NAVY, width=24)
        d.line((120, y, 392, y), fill=CYAN, width=12)
        for x in (160, 256, 352):
            bolt(d, x, y, 9)


def draw_spike_bumper(d):
    backplate(d)
    d.ellipse((150, 150, 362, 362), fill=NAVY)
    d.ellipse((172, 172, 340, 340), fill=CYAN_DARK)
    for i in range(8):
        a = math.radians(i * 45)
        x1 = 256 + math.cos(a) * 96
        y1 = 256 + math.sin(a) * 96
        x2 = 256 + math.cos(a) * 170
        y2 = 256 + math.sin(a) * 170
        d.line((x1, y1, x2, y2), fill=NAVY, width=30)
        d.line((x1, y1, x2, y2), fill=ORANGE, width=16)
    d.ellipse((226, 226, 286, 286), fill=NAVY)
    d.ellipse((240, 240, 272, 272), fill=WHITE)


def draw_tether_reel(d):
    backplate(d)
    d.ellipse((130, 130, 382, 382), fill=NAVY)
    d.ellipse((152, 152, 360, 360), fill=STEEL)
    d.ellipse((196, 196, 316, 316), fill=NAVY_LIGHT)
    for i in range(6):
        a = math.radians(i * 60)
        d.line((256, 256, 256 + math.cos(a) * 82, 256 + math.sin(a) * 82), fill=NAVY, width=12)
    d.arc((130, 130, 382, 382), 20, 160, fill=ORANGE_DARK, width=16)
    bolt(d, 256, 256, 12)


def draw_comm_panel(d):
    backplate(d)
    stroke_rect(d, (116, 130, 396, 382), radius=22, fill=STEEL_DARK, width=10)
    for row in range(3):
        for col in range(5):
            x = 160 + col * 48
            y = 180 + row * 58
            d.ellipse((x - 12, y - 12, x + 12, y + 12), fill=ORANGE if (row + col) % 3 == 0 else CYAN)
    d.line((150, 344, 362, 344), fill=NAVY, width=8)


def draw_holo_table(d):
    backplate(d)
    stroke_rect(d, (120, 300, 392, 400), radius=20, fill=STEEL, width=9)
    d.polygon([(170, 300), (342, 300), (300, 160), (212, 160)], fill=(40, 120, 150, 255),
              outline=NAVY, width=6)
    for i in range(4):
        d.line((190 + i * 24, 292, 218 + i * 24, 172), fill=CYAN, width=5)
    d.line((212, 160, 300, 160), fill=WHITE, width=6)
    bolt(d, 150, 350, 7)
    bolt(d, 362, 350, 7)


def draw_nav_chair(d):
    backplate(d)
    stroke_rect(d, (190, 120, 322, 300), radius=26, fill=CYAN_DARK, width=9)
    stroke_rect(d, (170, 280, 342, 360), radius=18, fill=STEEL, width=9)
    d.line((256, 360, 256, 420), fill=NAVY, width=26)
    d.line((200, 420, 312, 420), fill=NAVY, width=22)
    d.line((200, 420, 312, 420), fill=STEEL, width=12)
    d.line((214, 180, 298, 180), fill=CYAN, width=10)
    d.line((214, 236, 298, 236), fill=CYAN, width=10)


def draw_switch_bank(d):
    backplate(d)
    stroke_rect(d, (140, 130, 372, 382), radius=20, fill=NAVY_LIGHT, width=9)
    for row in range(4):
        for col in range(4):
            x = 176 + col * 54
            y = 172 + row * 56
            d.line((x, y + 16, x, y - 16), fill=NAVY, width=14)
            d.ellipse((x - 10, y - 30, x + 10, y - 10), fill=ORANGE if (row + col) % 2 else CYAN)
    bolt(d, 160, 360, 6)
    bolt(d, 352, 360, 6)


def draw_co2_scrubber(d):
    backplate(d)
    stroke_rect(d, (140, 120, 372, 392), radius=40, fill=CYAN, width=10)
    d.ellipse((190, 170, 322, 302), fill=NAVY)
    d.ellipse((210, 190, 302, 282), fill=CYAN_DARK)
    for i in range(3):
        d.arc((180 - i * 6, 330 - i * 4, 332 + i * 6, 420 + i * 4), 200, 340, fill=NAVY, width=10)


def draw_hydroponics(d):
    backplate(d)
    stroke_rect(d, (120, 290, 392, 400), radius=18, fill=STEEL, width=9)
    for i in range(3):
        x = 176 + i * 80
        d.line((x, 290, x, 190), fill=NAVY, width=10)
        d.ellipse((x - 26, 140, x + 26, 200), fill=(76, 200, 120, 255), outline=NAVY, width=6)
        d.ellipse((x - 12, 120, x + 12, 156), fill=(76, 200, 120, 255), outline=NAVY, width=5)
    d.line((140, 340, 372, 340), fill=CYAN, width=10)


def draw_seed_vault(d):
    backplate(d)
    stroke_rect(d, (150, 110, 362, 402), radius=30, fill=STEEL_DARK, width=10)
    d.ellipse((196, 150, 316, 270), fill=NAVY, outline=CYAN, width=10)
    for i in range(3):
        d.arc((186, 290 + i * 26, 326, 356 + i * 26), 200, 340, fill=CYAN, width=8)
    d.ellipse((226, 190, 286, 230), fill=ORANGE)


def draw_waste_processor(d):
    backplate(d)
    stroke_rect(d, (130, 130, 382, 382), radius=24, fill=STEEL, width=10)
    d.ellipse((180, 160, 332, 312), fill=NAVY)
    for i in range(4):
        a = math.radians(i * 90 + 45)
        d.line((256, 236, 256 + math.cos(a) * 66, 236 + math.sin(a) * 66), fill=CYAN, width=16)
    stroke_rect(d, (150, 330, 362, 372), radius=12, fill=CYAN_DARK, width=7)


def draw_deep_scanner(d):
    backplate(d)
    d.arc((130, 110, 382, 362), 200, 340, fill=NAVY, width=44)
    d.arc((130, 110, 382, 362), 200, 340, fill=CYAN, width=26)
    d.line((256, 236, 256, 400), fill=NAVY, width=26)
    d.line((256, 236, 256, 400), fill=STEEL, width=14)
    for i in range(3):
        d.arc((160 + i * 30, 150 + i * 20, 352 - i * 30, 300 - i * 10), 200, 340, fill=WHITE, width=5)


def draw_signal_decoder(d):
    backplate(d)
    stroke_rect(d, (130, 130, 382, 382), radius=22, fill=NAVY_LIGHT, width=9)
    points = [(170, 300), (206, 260), (238, 300), (270, 200), (306, 260), (342, 180)]
    d.line(points, fill=CYAN, width=12, joint="curve")
    for x, y in points:
        d.ellipse((x - 9, y - 9, x + 9, y + 9), fill=ORANGE)
    d.line((170, 350, 342, 350), fill=STEEL, width=10)


def draw_signal_flare(d):
    backplate(d)
    stroke_rect(d, (196, 220, 316, 410), radius=20, fill=STEEL_DARK, width=9)
    d.polygon([(256, 80), (196, 230), (316, 230)], fill=NAVY)
    d.polygon([(256, 108), (212, 220), (300, 220)], fill=ORANGE)
    d.ellipse((236, 150, 276, 190), fill=WHITE)
    d.line((196, 260, 316, 260), fill=NAVY, width=12)


def draw_star_chart(d):
    backplate(d)
    stroke_rect(d, (130, 140, 382, 372), radius=20, fill=(18, 34, 62, 255), width=10)
    for x, y in ((180, 200), (230, 250), (280, 190), (330, 280), (210, 320), (300, 330)):
        d.ellipse((x - 6, y - 6, x + 6, y + 6), fill=WHITE)
    d.line((180, 200, 230, 250, 280, 190, 330, 280), fill=CYAN, width=5)
    d.line((210, 320, 300, 330), fill=CYAN, width=5)
    stroke_rect(d, (226, 372, 286, 420), radius=10, fill=STEEL, width=7)


PARTS = {
    "hull_brace": draw_hull_brace,
    "hull_strut": draw_hull_strut,
    "cargo_clamp": draw_cargo_clamp,
    "nose_light": draw_nose_light,
    "igniter": draw_igniter,
    "plasma_coil": draw_plasma_coil,
    "coolant_vent": draw_coolant_vent,
    "thrust_deflector": draw_thrust_deflector,
    "bunk_frame": draw_bunk_frame,
    "cabin_lamp": draw_cabin_lamp,
    "escape_hatch": draw_escape_hatch,
    "view_screen": draw_view_screen,
    "fuel_filter": draw_fuel_filter,
    "fuel_manifold": draw_fuel_manifold,
    "drain_cock": draw_drain_cock,
    "level_probe": draw_level_probe,
    "ablative_tile": draw_ablative_tile,
    "armor_rib": draw_armor_rib,
    "spike_bumper": draw_spike_bumper,
    "tether_reel": draw_tether_reel,
    "comm_panel": draw_comm_panel,
    "holo_table": draw_holo_table,
    "nav_chair": draw_nav_chair,
    "switch_bank": draw_switch_bank,
    "co2_scrubber": draw_co2_scrubber,
    "hydroponics": draw_hydroponics,
    "seed_vault": draw_seed_vault,
    "waste_processor": draw_waste_processor,
    "deep_scanner": draw_deep_scanner,
    "signal_decoder": draw_signal_decoder,
    "signal_flare": draw_signal_flare,
    "star_chart": draw_star_chart,
}


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    for part_id, painter in PARTS.items():
        img, draw = new_canvas()
        painter(draw)
        img.save(OUT / f"part_{part_id}.png", format="PNG", optimize=True)
    print(f"[parts] 生成 {len(PARTS)} 个零件原图 -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
