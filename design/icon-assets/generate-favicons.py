#!/usr/bin/env python3
"""把 1024 源图生成为 web / dash 的 favicon、PWA 图标与界面内 logo。

用法（在仓库根目录）：python3 design/icon-assets/generate-favicons.py
依赖：Pillow（pip install pillow）

- web 用 icon-1024-final.png（深色底 + 琥珀星）
- dash 用 icon-1024-dash-final.png（蓝底 + 米色星）
两者前缀须唯一（'/favicon.ico' 等路径相同），所以各自写进各自项目的 public/。
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSETS = Path(__file__).resolve().parent

# 项目 -> 源图；铺底颜色从源图顶部中间取像素，避免 iOS/PWA 透明铺白。
SOURCES = {
    'web': 'icon-1024-final.png',
    'dash': 'icon-1024-dash-final.png',
}


def flush(src: Image.Image, size: int, background: tuple[int, int, int]) -> Image.Image:
    """铺底色版本（apple-touch / PWA 不允许透明）。"""
    canvas = Image.new('RGBA', (size, size), background + (255,))
    canvas.alpha_composite(src.resize((size, size), Image.LANCZOS))
    return canvas


def write(app: str, filename: str) -> None:
    src = Image.open(ASSETS / filename).convert('RGBA')
    background = src.getpixel((src.width // 2, 10))[:3]
    target = ROOT / app / 'public'
    target.mkdir(parents=True, exist_ok=True)

    for size in (16, 32):
        src.resize((size, size), Image.LANCZOS).save(target / f'favicon-{size}x{size}.png')
    src.resize((256, 256), Image.LANCZOS).save(
        target / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)]
    )
    flush(src, 180, background).convert('RGB').save(target / 'apple-touch-icon.png')
    for size in (192, 512):
        flush(src, size, background).convert('RGB').save(target / f'icon-{size}.png')
    src.resize((128, 128), Image.LANCZOS).save(target / 'logo-mark.png')
    print(f'wrote {target.relative_to(ROOT)} from {filename} bg={background}')


for app, filename in SOURCES.items():
    write(app, filename)
