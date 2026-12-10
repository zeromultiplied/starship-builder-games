#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""新增 32 个零件的程序化原图（与现有零件同一套视觉语言）。

输出到 tools/raw/extra_parts/part_<id>.png（512×512，透明背景），
再交给 tools/process_parts.py 裁切、缩放到 256×256 并生成剪影。

画风约定：
  - 青色主体（#25C8D8）+ 深藏青描边（#0B1B3A）；
  - 橙色（#FF9A2E）只做小面积功能标记；
  - 统一左上高光、右下暗部；所有形状居中，四周留白 >= 40px。
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

CANVAS = 512
SS = 2
OUT = (11, 27, 58, 255)
BASE = (37, 200, 216, 255)
LIGHT = (111, 240, 248, 255)
DARK = (18, 138, 154, 255)
ORANGE = (255, 154, 46, 255)
CREAM = (255, 225, 168, 255)
STEEL = (138, 150, 160, 255)
PURPLE = (122, 94, 178, 255)

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "tools" / "raw" / "extra_parts"


def new_canvas():
    img = Image.new("RGBA", (CANVAS * SS, CANVAS * SS), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def S(v):
    return v * SS


def poly(d, pts, fill=BASE, outline=OUT, width=8):
    d.polygon([(S(x), S(y)) for x, y in pts], fill=fill, outline=outline, width=S(width))


def rr(d, box, radius=18, fill=BASE, outline=OUT, width=8):
    d.rounded_rectangle([S(v) for v in box], radius=S(radius), fill=fill, outline=outline, width=S(width))


def rect(d, box, fill=BASE, outline=OUT, width=8):
    d.rectangle([S(v) for v in box], fill=fill, outline=outline, width=S(width))


def circle(d, cx, cy, r, fill=BASE, outline=OUT, width=8):
    d.ellipse([S(cx - r), S(cy - r), S(cx + r), S(cy + r)], fill=fill, outline=outline, width=S(width))


def ring(d, cx, cy, r0, r1, fill=BASE, outline=OUT, width=8):
    d.ellipse([S(cx - r1), S(cy - r1), S(cx + r1), S(cy + r1)], fill=fill, outline=outline, width=S(width))
    d.ellipse([S(cx - r0), S(cy - r0), S(cx + r0), S(cy + r0)], fill=(0, 0, 0, 0))


def line(d, pts, fill=OUT, width=8):
    d.line([(S(x), S(y)) for x, y in pts], fill=fill, width=S(width), joint="curve")


def gloss(d, cx, cy, rx, ry):
    d.ellipse([S(cx - rx), S(cy - ry), S(cx + rx), S(cy + ry)], fill=(255, 255, 255, 90))


def bolts(d, pts, r=6, fill=STEEL):
    for x, y in pts:
        circle(d, x, y, r, fill=fill, outline=OUT, width=3)


# ---------------------------------------------------------------- 龙骨与船体


def hull_strut(d):
    poly(d, [(150, 390), (330, 170), (376, 210), (196, 430)], fill=BASE)
    poly(d, [(150, 390), (196, 430), (172, 452), (126, 412)], fill=DARK, outline=OUT, width=6)
    poly(d, [(330, 170), (376, 210), (400, 186), (354, 146)], fill=DARK, outline=OUT, width=6)
    circle(d, 173, 417, 20, fill=STEEL)
    circle(d, 377, 193, 20, fill=STEEL)
    circle(d, 173, 417, 8, fill=OUT)
    circle(d, 377, 193, 8, fill=OUT)
    line(d, [(200, 360), (330, 230)], fill=LIGHT, width=6)


def cargo_clamp(d):
    poly(d, [(150, 190), (360, 190), (360, 250), (300, 250), (300, 350), (210, 350),
             (210, 250), (150, 250)] + [(360, 190)], fill=BASE)
    # U 形夹口：用深色挖出内槽
    rect(d, [210, 235, 300, 370], fill=DARK)
    rect(d, [228, 235, 282, 352], fill=(0, 0, 0, 0), outline=OUT, width=0)
    rect(d, [242, 258, 268, 340], fill=(12, 30, 52, 255), outline=OUT, width=4)
    bolts(d, [(172, 210), (338, 210), (190, 330), (320, 330)])
    rect(d, [150, 300, 190, 340], fill=ORANGE, outline=OUT, width=5)
    line(d, [(170, 190), (170, 120)], fill=STEEL, width=12)
    circle(d, 170, 112, 14, fill=ORANGE)


def nose_light(d):
    circle(d, 300, 256, 104, fill=DARK)
    circle(d, 300, 256, 82, fill=CREAM, outline=OUT, width=8)
    circle(d, 300, 256, 48, fill=ORANGE, outline=OUT, width=6)
    circle(d, 282, 238, 14, fill=(255, 255, 255, 150))
    # 灯罩支架
    poly(d, [(196, 256), (120, 196), (120, 316)], fill=BASE, outline=OUT, width=7)
    rect(d, [96, 216, 122, 296], fill=DARK, outline=OUT, width=5)
    # 光束
    poly(d, [(382, 226), (452, 176), (452, 336), (382, 286)], fill=(255, 225, 168, 90), outline=None, width=0)
    bolts(d, [(228, 160), (372, 160), (228, 352), (372, 352)])


def hull_brace(d):
    poly(d, [(150, 390), (150, 310), (310, 150), (390, 150), (390, 230), (230, 390)],
         fill=BASE)
    poly(d, [(150, 310), (150, 390), (230, 390), (230, 330), (190, 330), (190, 310)],
         fill=DARK, outline=OUT, width=6)
    poly(d, [(310, 150), (390, 150), (390, 230), (330, 230), (330, 190), (310, 190)],
         fill=DARK, outline=OUT, width=6)
    for x, y in ((185, 355), (355, 185), (185, 270), (335, 250)):
        circle(d, x, y, 14, fill=STEEL)
        circle(d, x, y, 6, fill=OUT)
    poly(d, [(238, 302), (302, 238), (326, 262), (262, 326)], fill=ORANGE, outline=OUT, width=5)


# ---------------------------------------------------------------- 推进引擎


def plasma_coil(d):
    rr(d, [216, 120, 296, 400], radius=18, fill=DARK)
    rr(d, [238, 140, 274, 380], radius=10, fill=(12, 26, 46, 255))
    for y in range(160, 381, 44):
        rr(d, [184, y, 328, y + 22], radius=10, fill=BASE)
        line(d, [(200, y + 8), (312, y + 8)], fill=LIGHT, width=4)
    circle(d, 256, 256, 44, fill=ORANGE, outline=OUT, width=7)
    circle(d, 242, 242, 14, fill=(255, 255, 255, 160))
    for y in (160, 292):
        rect(d, [176, y - 14, 194, y + 14], fill=STEEL, outline=OUT, width=4)
        rect(d, [318, y - 14, 336, y + 14], fill=STEEL, outline=OUT, width=4)
    bolts(d, [(206, 130), (306, 130), (206, 390), (306, 390)])


def coolant_vent(d):
    rr(d, [130, 140, 382, 372], radius=20, fill=DARK)
    rr(d, [150, 160, 362, 352], radius=12, fill=(12, 30, 50, 255))
    for i in range(6):
        y = 182 + i * 28
        poly(d, [(168, y), (344, y), (330, y + 16), (182, y + 16)], fill=BASE, outline=OUT, width=4)
        line(d, [(190, y + 5), (320, y + 5)], fill=LIGHT, width=3)
    for x, y in ((150, 160), (362, 160), (150, 352), (362, 352)):
        circle(d, x, y, 10, fill=STEEL)
    rect(d, [228, 118, 284, 150], fill=ORANGE, outline=OUT, width=5)


def igniter(d):
    rr(d, [210, 150, 302, 330], radius=14, fill=BASE)
    for y in (190, 230, 270):
        rr(d, [196, y, 316, y + 24], radius=8, fill=DARK)
        line(d, [(208, y + 8), (304, y + 8)], fill=LIGHT, width=4)
    # 电极
    poly(d, [(236, 330), (276, 330), (266, 404), (246, 404)], fill=STEEL)
    poly(d, [(246, 398), (266, 398), (256, 438)], fill=CREAM, outline=OUT, width=4)
    rect(d, [222, 128, 290, 158], fill=DARK)
    rect(d, [240, 108, 272, 132], fill=ORANGE)
    bolts(d, [(216, 164), (296, 164)])


def thrust_deflector(d):
    # 弧形导流板
    poly(d, [(120, 360), (150, 180), (256, 118), (362, 180), (392, 360), (344, 360),
             (322, 214), (256, 172), (190, 214), (168, 360)], fill=BASE)
    poly(d, [(150, 180), (256, 118), (362, 180), (336, 198), (256, 148), (176, 198)],
         fill=LIGHT, outline=OUT, width=5)
    rect(d, [120, 350, 392, 386], fill=DARK, outline=OUT, width=6)
    for x in range(152, 380, 42):
        line(d, [(x, 356), (x, 380)], fill=ORANGE, width=4)
    bolts(d, [(150, 330), (362, 330), (256, 130)])


# ---------------------------------------------------------------- 舷窗与舱门


def bunk_frame(d):
    rect(d, [128, 264, 384, 296], fill=BASE)
    rect(d, [128, 384, 384, 416], fill=BASE)
    rect(d, [128, 296, 160, 384], fill=DARK)
    rect(d, [352, 296, 384, 384], fill=DARK)
    rect(d, [128, 140, 160, 416], fill=BASE)
    rect(d, [352, 140, 384, 416], fill=BASE)
    # 床垫
    rr(d, [164, 242, 348, 268], radius=8, fill=CREAM)
    rr(d, [164, 362, 348, 388], radius=8, fill=CREAM)
    # 爬梯
    line(d, [(216, 296), (216, 384)], fill=STEEL, width=8)
    line(d, [(288, 296), (288, 384)], fill=STEEL, width=8)
    for y in (316, 340, 364):
        line(d, [(216, y), (288, y)], fill=STEEL, width=6)
    bolts(d, [(144, 154), (368, 154), (144, 402), (368, 402)])


def cabin_lamp(d):
    line(d, [(256, 92), (256, 176)], fill=STEEL, width=10)
    poly(d, [(168, 176), (344, 176), (374, 256), (138, 256)], fill=BASE)
    poly(d, [(190, 184), (322, 184), (336, 214), (176, 214)], fill=LIGHT, outline=OUT, width=5)
    circle(d, 256, 286, 44, fill=CREAM, outline=OUT, width=8)
    circle(d, 240, 270, 14, fill=(255, 255, 255, 160))
    for x in (180, 332):
        line(d, [(x, 256), (x, 300)], fill=STEEL, width=6)
    rect(d, [228, 92, 284, 118], fill=DARK)


def view_screen(d):
    rr(d, [116, 148, 396, 356], radius=22, fill=DARK)
    rr(d, [136, 168, 376, 336], radius=12, fill=(12, 34, 52, 255))
    # 屏幕里的星图曲线
    pts = []
    for i in range(24):
        x = 156 + i * 8.4
        y = 252 + math.sin(i * 0.55) * 42
        pts.append((x, y))
    line(d, pts, fill=LIGHT, width=5)
    for x, y in ((176, 220), (244, 180), (304, 250), (352, 202)):
        circle(d, x, y, 5, fill=ORANGE, outline=None, width=0)
    rect(d, [220, 356, 292, 392], fill=STEEL, outline=OUT, width=6)
    rect(d, [176, 392, 336, 414], fill=DARK, outline=OUT, width=5)
    bolts(d, [(136, 168), (376, 168), (136, 336), (376, 336)])


def escape_hatch(d):
    circle(d, 256, 256, 132, fill=DARK)
    circle(d, 256, 256, 112, fill=BASE)
    circle(d, 256, 256, 84, fill=DARK)
    circle(d, 256, 256, 70, fill=(14, 34, 50, 255))
    # 转轮
    ring(d, 256, 256, 22, 34, fill=ORANGE)
    for i in range(4):
        a = math.tau * i / 4 + math.pi / 4
        line(d, [(256 + math.cos(a) * 30, 256 + math.sin(a) * 30),
                 (256 + math.cos(a) * 62, 256 + math.sin(a) * 62)], fill=ORANGE, width=8)
    for i in range(8):
        a = math.tau * i / 8
        circle(d, 256 + math.cos(a) * 122, 256 + math.sin(a) * 122, 7, fill=STEEL)
    rect(d, [360, 300, 392, 344], fill=ORANGE, outline=OUT, width=5)


# ---------------------------------------------------------------- 燃料系统


def fuel_manifold(d):
    rr(d, [150, 170, 362, 342], radius=18, fill=BASE)
    rr(d, [174, 194, 338, 318], radius=10, fill=DARK)
    circle(d, 256, 256, 40, fill=(12, 30, 50, 255), outline=OUT, width=6)
    circle(d, 256, 256, 16, fill=ORANGE)
    # 四根管口
    for x, y, dx, dy in ((150, 190, -44, 0), (362, 190, 44, 0), (150, 322, -44, 0), (362, 322, 44, 0)):
        rr(d, [min(x, x + dx), min(y - 18, y + 18), max(x, x + dx), max(y - 18, y + 18)],
           radius=10, fill=STEEL)
    bolts(d, [(182, 206), (330, 206), (182, 306), (330, 306)])


def level_probe(d):
    rr(d, [236, 116, 276, 380], radius=12, fill=STEEL)
    rr(d, [222, 96, 290, 136], radius=10, fill=DARK)
    rr(d, [222, 360, 290, 418], radius=10, fill=ORANGE)
    # 浮球
    circle(d, 256, 226, 48, fill=BASE)
    circle(d, 240, 210, 14, fill=(255, 255, 255, 120))
    ring(d, 256, 226, 18, 30, fill=DARK)
    # 刻度
    for y in (156, 180, 204, 304, 328):
        line(d, [(278, y), (306, y)], fill=LIGHT, width=4)
    bolts(d, [(244, 376), (268, 376)])


def drain_cock(d):
    rr(d, [170, 150, 342, 262], radius=20, fill=BASE)
    circle(d, 256, 206, 46, fill=DARK)
    ring(d, 256, 206, 16, 28, fill=ORANGE)
    line(d, [(256, 178), (256, 234)], fill=ORANGE, width=8)
    line(d, [(228, 206), (284, 206)], fill=ORANGE, width=8)
    # 出液口
    poly(d, [(256, 262), (300, 262), (322, 340), (234, 340)], fill=STEEL)
    poly(d, [(244, 336), (312, 336), (296, 372), (260, 372)], fill=DARK)
    circle(d, 278, 390, 8, fill=CREAM, outline=OUT, width=3)
    bolts(d, [(186, 168), (326, 168), (186, 244), (326, 244)])


def fuel_filter(d):
    rr(d, [150, 150, 362, 372], radius=24, fill=DARK)
    rr(d, [172, 172, 340, 350], radius=14, fill=BASE)
    for i in range(5):
        line(d, [(190, 190 + i * 34), (322, 190 + i * 34)], fill=DARK, width=10)
        line(d, [(190, 196 + i * 34), (322, 196 + i * 34)], fill=LIGHT, width=3)
    rect(d, [226, 120, 286, 158], fill=ORANGE, outline=OUT, width=5)
    rect(d, [226, 366, 286, 404], fill=STEEL, outline=OUT, width=5)
    bolts(d, [(166, 166), (346, 166), (166, 356), (346, 356)])


# ---------------------------------------------------------------- 装甲外壳


def ablative_tile(d):
    # 六边形装甲瓦
    pts = []
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        pts.append((256 + math.cos(a) * 150, 256 + math.sin(a) * 150))
    poly(d, pts, fill=BASE)
    inner = []
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        inner.append((256 + math.cos(a) * 116, 256 + math.sin(a) * 116))
    poly(d, inner, fill=DARK, outline=OUT, width=5)
    # 裂纹
    line(d, [(220, 170), (246, 226), (222, 268), (260, 320)], fill=ORANGE, width=6)
    line(d, [(246, 226), (292, 214)], fill=ORANGE, width=5)
    line(d, [(222, 268), (178, 284)], fill=ORANGE, width=4)
    for i in range(6):
        a = -math.pi / 2 + math.tau * i / 6
        circle(d, 256 + math.cos(a) * 132, 256 + math.sin(a) * 132, 6, fill=STEEL)


def spike_bumper(d):
    rr(d, [130, 220, 382, 292], radius=14, fill=BASE)
    for x in (160, 216, 272, 328):
        poly(d, [(x, 220), (x + 28, 220), (x + 14, 150)], fill=STEEL)
        poly(d, [(x + 10, 218), (x + 18, 218), (x + 14, 176)], fill=CREAM, outline=None, width=0)
    rr(d, [110, 200, 402, 232], radius=10, fill=DARK)
    for x in (150, 362):
        rect(d, [x - 12, 292, x + 12, 356], fill=STEEL, outline=OUT, width=5)
    bolts(d, [(180, 256), (332, 256), (256, 256)])


def signal_flare(d):
    rr(d, [206, 150, 306, 350], radius=20, fill=BASE)
    rr(d, [226, 170, 286, 250], radius=10, fill=DARK)
    poly(d, [(206, 150), (306, 150), (282, 100), (230, 100)], fill=ORANGE)
    poly(d, [(230, 100), (282, 100), (256, 62)], fill=CREAM)
    for y in (272, 302):
        rect(d, [206, y, 306, y + 16], fill=ORANGE, outline=OUT, width=4)
    rect(d, [224, 330, 288, 366], fill=STEEL, outline=OUT, width=5)
    circle(d, 256, 210, 26, fill=(255, 90, 70, 255), outline=OUT, width=5)
    circle(d, 248, 202, 8, fill=(255, 220, 200, 160))


def armor_rib(d):
    # 弧形装甲肋
    poly(d, [(120, 360), (150, 240), (216, 166), (296, 166), (362, 240), (392, 360),
             (340, 360), (318, 266), (270, 218), (242, 218), (194, 266), (172, 360)], fill=BASE)
    poly(d, [(150, 240), (216, 166), (296, 166), (362, 240), (330, 252), (278, 196),
             (234, 196), (182, 252)], fill=LIGHT, outline=OUT, width=5)
    rect(d, [120, 346, 392, 382], fill=DARK, outline=OUT, width=6)
    for x in (166, 226, 286, 346):
        rect(d, [x - 8, 286, x + 8, 336], fill=ORANGE, outline=OUT, width=3)
    bolts(d, [(140, 364), (372, 364), (256, 176)])


# ---------------------------------------------------------------- 舰桥


def nav_chair(d):
    rr(d, [160, 150, 352, 336], radius=20, fill=BASE)
    rr(d, [184, 176, 328, 306], radius=14, fill=DARK)
    rr(d, [200, 196, 312, 246], radius=10, fill=(24, 48, 80, 255))
    rect(d, [228, 210, 284, 234], fill=PURPLE, outline=OUT, width=4)
    rect(d, [160, 286, 352, 322], fill=BASE)
    rect(d, [206, 336, 306, 366], fill=STEEL, outline=OUT, width=6)
    rect(d, [236, 366, 276, 414], fill=DARK, outline=OUT, width=5)
    rect(d, [186, 400, 326, 422], fill=STEEL, outline=OUT, width=5)
    # 扶手
    for x in (176, 336):
        line(d, [(x, 260), (x, 330)], fill=STEEL, width=8)
    bolts(d, [(300, 168), (300, 210)])


def holo_table(d):
    rr(d, [140, 330, 372, 384], radius=16, fill=BASE)
    rect(d, [218, 384, 294, 438], fill=STEEL, outline=OUT, width=6)
    rect(d, [178, 428, 334, 448], fill=DARK, outline=OUT, width=5)
    # 全息投影
    poly(d, [(182, 330), (330, 330), (360, 170), (152, 170)], fill=(63, 214, 224, 60),
         outline=(63, 214, 224, 150), width=4)
    poly(d, [(214, 330), (298, 330), (318, 198), (194, 198)], fill=(63, 214, 224, 50),
         outline=None, width=0)
    ring(d, 256, 210, 34, 46, fill=(111, 240, 248, 200), outline=OUT, width=4)
    circle(d, 256, 210, 14, fill=ORANGE, outline=OUT, width=4)


def switch_bank(d):
    rr(d, [128, 160, 384, 352], radius=20, fill=BASE)
    rr(d, [148, 180, 364, 332], radius=12, fill=DARK)
    for row in range(2):
        for col in range(3):
            x = 190 + col * 66
            y = 216 + row * 70
            rect(d, [x - 18, y - 26, x + 18, y + 26], fill=STEEL, outline=OUT, width=4)
            rect(d, [x - 7, y - 6, x + 7, y + 22], fill=ORANGE if col % 2 == 0 else LIGHT,
                 outline=OUT, width=3)
    rect(d, [236, 132, 276, 162], fill=ORANGE, outline=OUT, width=4)
    bolts(d, [(150, 184), (362, 184), (150, 328), (362, 328)])


def comm_panel(d):
    rr(d, [130, 148, 382, 364], radius=20, fill=DARK)
    rr(d, [150, 168, 362, 344], radius=12, fill=BASE)
    # 屏幕与波形
    rr(d, [170, 188, 342, 268], radius=8, fill=(12, 34, 52, 255))
    pts = []
    for i in range(20):
        x = 182 + i * 8
        y = 228 + math.sin(i * 0.9) * 24
        pts.append((x, y))
    line(d, pts, fill=LIGHT, width=4)
    # 旋钮
    for x in (196, 256, 316):
        circle(d, x, 306, 22, fill=STEEL)
        circle(d, x, 306, 8, fill=ORANGE)
        line(d, [(x, 306), (x + 10, 292)], fill=OUT, width=4)
    rect(d, [238, 118, 274, 148], fill=STEEL, outline=OUT, width=4)
    bolts(d, [(164, 182), (348, 182), (164, 330), (348, 330)])


# ---------------------------------------------------------------- 维生系统


def hydroponics(d):
    poly(d, [(120, 300), (392, 300), (366, 392), (146, 392)], fill=BASE)
    rect(d, [120, 300, 392, 326], fill=DARK)
    # 水面
    rr(d, [150, 314, 362, 338], radius=8, fill=(63, 214, 224, 180))
    # 植物
    for x in (190, 242, 294, 338):
        line(d, [(x, 314), (x, 238)], fill=(46, 106, 64, 255), width=6)
        circle(d, x - 12, 244, 16, fill=(74, 138, 84, 255), outline=OUT, width=4)
        circle(d, x + 12, 230, 18, fill=(90, 160, 96, 255), outline=OUT, width=4)
        circle(d, x, 214, 14, fill=(120, 190, 120, 255), outline=OUT, width=4)
    # 生长灯
    rect(d, [196, 150, 316, 176], fill=ORANGE, outline=OUT, width=5)
    line(d, [(196, 128), (316, 128)], fill=STEEL, width=6)
    bolts(d, [(136, 312), (376, 312), (158, 380), (354, 380)])


def co2_scrubber(d):
    rr(d, [178, 140, 334, 380], radius=30, fill=BASE)
    circle(d, 256, 256, 58, fill=DARK)
    # 风扇
    for i in range(5):
        a = math.tau * i / 5
        poly(d, [(256 + math.cos(a) * 14, 256 + math.sin(a) * 14),
                 (256 + math.cos(a + 0.5) * 54, 256 + math.sin(a + 0.5) * 54),
                 (256 + math.cos(a - 0.5) * 54, 256 + math.sin(a - 0.5) * 54)], fill=STEEL,
             outline=OUT, width=3)
    circle(d, 256, 256, 12, fill=ORANGE, outline=OUT, width=3)
    for y in (168, 344):
        rr(d, [196, y - 14, 316, y + 14], radius=10, fill=DARK)
        line(d, [(208, y), (304, y)], fill=LIGHT, width=3)
    rect(d, [236, 108, 276, 142], fill=STEEL, outline=OUT, width=4)


def seed_vault(d):
    rr(d, [150, 170, 362, 370], radius=20, fill=BASE)
    rr(d, [172, 192, 340, 348], radius=12, fill=DARK)
    # 种子图案
    circle(d, 256, 268, 56, fill=CREAM, outline=OUT, width=6)
    poly(d, [(256, 268), (224, 224), (256, 206), (288, 224)], fill=(122, 200, 120, 255),
         outline=OUT, width=4)
    line(d, [(256, 268), (256, 316)], fill=(90, 150, 90, 255), width=5)
    # 锁扣
    rect(d, [228, 348, 284, 382], fill=STEEL, outline=OUT, width=5)
    circle(d, 256, 362, 8, fill=ORANGE)
    rect(d, [236, 142, 276, 176], fill=DARK)
    bolts(d, [(172, 192), (340, 192), (172, 348), (340, 348)])


def waste_processor(d):
    rr(d, [140, 160, 372, 352], radius=24, fill=BASE)
    rr(d, [164, 184, 348, 328], radius=14, fill=DARK)
    # 处理槽
    rect(d, [186, 210, 326, 240], fill=(24, 48, 80, 255), outline=OUT, width=4)
    for i in range(3):
        rect(d, [194 + i * 44, 220, 222 + i * 44, 230], fill=ORANGE if i == 1 else LIGHT)
    # 漏斗
    poly(d, [(210, 328), (302, 328), (280, 384), (232, 384)], fill=STEEL)
    rect(d, [232, 384, 280, 410], fill=DARK, outline=OUT, width=4)
    rect(d, [236, 132, 276, 164], fill=ORANGE, outline=OUT, width=4)
    bolts(d, [(164, 184), (348, 184), (164, 328), (348, 328)])


# ---------------------------------------------------------------- 导航与通信


def deep_scanner(d):
    # 抛物面天线
    poly(d, [(150, 210), (362, 210), (326, 320), (186, 320)], fill=BASE)
    d.ellipse([S(150), S(170), S(362), S(260)], fill=LIGHT, outline=OUT, width=S(7))
    d.ellipse([S(184), S(190), S(328), S(240)], fill=(12, 34, 52, 255), outline=OUT, width=S(4))
    line(d, [(256, 230), (256, 110)], fill=STEEL, width=10)
    circle(d, 256, 98, 18, fill=ORANGE, outline=OUT, width=5)
    # 信号波
    for i, r in enumerate((44, 68, 92)):
        d.arc([S(256 - r), S(98 - r), S(256 + r), S(98 + r)], 210, 330,
              fill=(111, 240, 248, 200 - i * 50), width=S(4))
    rect(d, [226, 320, 286, 386], fill=STEEL, outline=OUT, width=6)
    rect(d, [186, 382, 326, 408], fill=DARK, outline=OUT, width=5)


def signal_decoder(d):
    rr(d, [132, 150, 380, 360], radius=22, fill=BASE)
    rr(d, [154, 172, 358, 288], radius=12, fill=(12, 34, 52, 255))
    # 解码波形阶梯
    pts = [(170, 250), (194, 250), (194, 216), (222, 216), (222, 238), (250, 238),
           (250, 196), (278, 196), (278, 230), (306, 230), (306, 208), (342, 208)]
    line(d, pts, fill=ORANGE, width=5)
    for x in (188, 256, 324):
        circle(d, x, 322, 18, fill=STEEL)
        circle(d, x, 322, 6, fill=LIGHT)
    rect(d, [236, 126, 276, 154], fill=STEEL, outline=OUT, width=4)
    bolts(d, [(166, 184), (346, 184), (166, 276), (346, 276)])


def tether_reel(d):
    circle(d, 256, 256, 140, fill=DARK)
    circle(d, 256, 256, 120, fill=BASE)
    circle(d, 256, 256, 46, fill=DARK)
    circle(d, 256, 256, 28, fill=STEEL)
    # 绳圈
    for r in (58, 76, 94, 112):
        d.ellipse([S(256 - r), S(256 - r), S(256 + r), S(256 + r)],
                  outline=(30, 70, 90, 255), width=S(8))
    # 出绳口
    poly(d, [(360, 220), (436, 236), (436, 276), (360, 292)], fill=CREAM, outline=OUT, width=5)
    line(d, [(372, 256), (430, 256)], fill=(90, 70, 50, 255), width=5)
    for i in range(8):
        a = math.tau * i / 8
        circle(d, 256 + math.cos(a) * 130, 256 + math.sin(a) * 130, 7, fill=STEEL)


def star_chart(d):
    rr(d, [154, 320, 358, 384], radius=14, fill=BASE)
    rect(d, [226, 384, 286, 436], fill=STEEL, outline=OUT, width=6)
    rect(d, [184, 428, 328, 450], fill=DARK, outline=OUT, width=5)
    # 投影星图
    poly(d, [(196, 320), (316, 320), (350, 150), (162, 150)], fill=(63, 214, 224, 50),
         outline=(63, 214, 224, 150), width=4)
    stars = [(198, 274), (236, 232), (270, 276), (304, 214), (322, 258), (256, 186)]
    for i, (x, y) in enumerate(stars):
        circle(d, x, y, 5, fill=ORANGE if i % 2 == 0 else LIGHT, outline=None, width=0)
    for a, b in zip(stars, stars[1:]):
        line(d, [a, b], fill=(111, 240, 248, 100), width=2)
    circle(d, 256, 330, 22, fill=DARK, outline=OUT, width=5)
    circle(d, 256, 330, 10, fill=ORANGE)


PARTS = {
    "hull_strut": hull_strut,
    "cargo_clamp": cargo_clamp,
    "nose_light": nose_light,
    "hull_brace": hull_brace,
    "plasma_coil": plasma_coil,
    "coolant_vent": coolant_vent,
    "igniter": igniter,
    "thrust_deflector": thrust_deflector,
    "bunk_frame": bunk_frame,
    "cabin_lamp": cabin_lamp,
    "view_screen": view_screen,
    "escape_hatch": escape_hatch,
    "fuel_manifold": fuel_manifold,
    "level_probe": level_probe,
    "drain_cock": drain_cock,
    "fuel_filter": fuel_filter,
    "ablative_tile": ablative_tile,
    "spike_bumper": spike_bumper,
    "signal_flare": signal_flare,
    "armor_rib": armor_rib,
    "nav_chair": nav_chair,
    "holo_table": holo_table,
    "switch_bank": switch_bank,
    "comm_panel": comm_panel,
    "hydroponics": hydroponics,
    "co2_scrubber": co2_scrubber,
    "seed_vault": seed_vault,
    "waste_processor": waste_processor,
    "deep_scanner": deep_scanner,
    "signal_decoder": signal_decoder,
    "tether_reel": tether_reel,
    "star_chart": star_chart,
}

# 一些本体偏细的零件先垫一块深色安装底板，保证剪影在托盘里够醒目，
# 也让 process_parts 的覆盖率校验通过。
BACKPLATE = {
    "hull_strut": (130, 150, 382, 400),
    "cargo_clamp": (150, 140, 362, 410),
    "nose_light": (120, 140, 392, 390),
    "plasma_coil": (100, 90, 412, 430),
    "igniter": (100, 90, 412, 430),
    "thrust_deflector": (120, 150, 392, 390),
    "cabin_lamp": (176, 150, 336, 340),
    "fuel_manifold": (140, 150, 372, 372),
    "level_probe": (140, 90, 372, 450),
    "drain_cock": (150, 140, 362, 320),
    "spike_bumper": (120, 160, 392, 340),
    "signal_flare": (150, 100, 362, 410),
    "armor_rib": (140, 190, 372, 380),
    "hydroponics": (130, 180, 382, 402),
    "co2_scrubber": (160, 120, 352, 406),
    "deep_scanner": (100, 90, 412, 430),
    "star_chart": (150, 180, 362, 410),
}


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for part_id, fn in PARTS.items():
        img, d = new_canvas()
        plate = BACKPLATE.get(part_id)
        if plate is not None:
            rr(d, list(plate), radius=26, fill=(14, 52, 66, 255))
        fn(d)
        out = img.resize((CANVAS, CANVAS), Image.LANCZOS)
        out.save(OUT_DIR / f"part_{part_id}.png", format="PNG", optimize=True)
        print(f"[part] {part_id}")
    print(f"[part] {len(PARTS)} 张原图 -> {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
