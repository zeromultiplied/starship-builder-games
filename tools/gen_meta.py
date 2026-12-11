#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给 assets/ 下缺少 .meta 的新资源补一份元数据（UUID 唯一）。

只处理 .png / .wav / .ts，已有 .meta 的文件一律跳过。
图片按目录决定 hasAlpha：parts / ui / fx 保留透明通道，bg / story 不需要。

用法：python tools/gen_meta.py
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"

IMAGE_VER = "1.0.27"
TEXTURE_SUB_ID = "6c48a"


def image_meta(path: Path) -> dict:
    uid = str(uuid.uuid4())
    rel = path.as_posix()
    has_alpha = any(f"/{folder}/" in rel for folder in ("parts", "ui", "fx"))
    return {
        "ver": IMAGE_VER,
        "importer": "image",
        "imported": True,
        "uuid": uid,
        "files": [".json", ".png"],
        "subMetas": {
            TEXTURE_SUB_ID: {
                "importer": "texture",
                "uuid": f"{uid}@{TEXTURE_SUB_ID}",
                "displayName": path.stem,
                "id": TEXTURE_SUB_ID,
                "name": "texture",
                "userData": {
                    "wrapModeS": "repeat",
                    "wrapModeT": "repeat",
                    "minfilter": "linear",
                    "magfilter": "linear",
                    "mipfilter": "none",
                    "anisotropy": 0,
                    "isUuid": True,
                    "imageUuidOrDatabaseUri": uid,
                    "visible": False,
                },
                "ver": "1.0.22",
                "imported": True,
                "files": [".json"],
                "subMetas": {},
            }
        },
        "userData": {
            "type": "texture",
            "fixAlphaTransparencyArtifacts": False,
            "hasAlpha": has_alpha,
            "redirect": f"{uid}@{TEXTURE_SUB_ID}",
        },
    }


def audio_meta() -> dict:
    return {
        "ver": "1.0.0",
        "importer": "audio-clip",
        "imported": True,
        "uuid": str(uuid.uuid4()),
        "files": [".json", ".wav"],
        "subMetas": {},
        "userData": {"downloadMode": 0},
    }


def script_meta() -> dict:
    return {
        "ver": "4.0.24",
        "importer": "typescript",
        "imported": True,
        "uuid": str(uuid.uuid4()),
        "files": [],
        "subMetas": {},
        "userData": {},
    }


def main() -> int:
    created = 0
    for path in sorted(ASSETS.rglob("*")):
        if not path.is_file() or path.suffix not in (".png", ".wav", ".ts"):
            continue
        meta = path.with_suffix(path.suffix + ".meta")
        if meta.exists():
            continue
        if path.suffix == ".png":
            data = image_meta(path)
        elif path.suffix == ".wav":
            data = audio_meta()
        else:
            data = script_meta()
        meta.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        created += 1
        print(f"[meta] + {meta.relative_to(ROOT)}")
    print(f"[meta] 共补 {created} 个 .meta")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
