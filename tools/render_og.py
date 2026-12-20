"""Social preview card (public/og.jpg, 1200x630): the world map, the emblem and the site's name.

Run from the repo root with tools/.venv: python -I tools/render_og.py
Uses Georgia from the Windows fonts folder.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1200, 630
INK = (22, 18, 13)
BONE = (236, 226, 204)
ASH = (176, 164, 142)
GILT = (201, 164, 92)
FONTS = Path("C:/Windows/Fonts")

card = Image.new("RGB", (W, H), INK)

# World map, darkened, filling the right side.
world = Image.open(ROOT / "public/maps/world.webp").convert("RGB")
scale = H * 1.25 / world.height
world = world.resize((round(world.width * scale), round(world.height * scale)), Image.LANCZOS)
world = Image.blend(world, Image.new("RGB", world.size, INK), 0.45)
x0, y0 = W - world.width + 120, (H - world.height) // 2
card.paste(world, (x0, y0))

# Fade the map into the ink on the left, where the text sits.
fade = Image.new("L", (W, H), 0)
fd = ImageDraw.Draw(fade)
for x in range(W):
    t = min(1.0, max(0.0, (900 - x) / 320))
    fd.line([(x, 0), (x, H)], fill=round(255 * t))
card = Image.composite(Image.new("RGB", (W, H), INK), card, fade.filter(ImageFilter.GaussianBlur(8)))

emblem = Image.open(ROOT / "public/art/emblem.webp").convert("RGBA").resize((150, 150), Image.LANCZOS)
card.paste(emblem, (80, 92), emblem)

d = ImageDraw.Draw(card)
title = ImageFont.truetype(str(FONTS / "georgia.ttf"), 76)
sub = ImageFont.truetype(str(FONTS / "georgia.ttf"), 34)
small = ImageFont.truetype(str(FONTS / "georgiai.ttf"), 26)
d.text((80, 270), "Queen\u2019s Collect", font=title, fill=BONE)
d.line([(82, 372), (420, 372)], fill=GILT, width=2)
d.text((80, 396), "Every Queen\u2019s Domain collectible", font=sub, fill=BONE)
d.text((80, 440), "you\u2019re missing, on a map.", font=sub, fill=BONE)
d.text((80, 520), "queenscollect.com", font=small, fill=GILT)
d.text((80, 556), "Reads your save in the browser \u00b7 interactive map for console", font=small, fill=ASH)

card.save(ROOT / "public/og.jpg", quality=86, optimize=True, progressive=True)

# Square PNG icons for search results and home screens (Google and iOS want PNG).
src = Image.open(ROOT / "public/art/emblem.webp").convert("RGBA")
for size, name in [(192, "icon-192.png"), (512, "icon-512.png")]:
    src.resize((size, size), Image.LANCZOS).save(ROOT / "public" / name, optimize=True)
apple = Image.new("RGBA", (180, 180), INK + (255,))
e = src.resize((156, 156), Image.LANCZOS)
apple.paste(e, (12, 12), e)
apple.convert("RGB").save(ROOT / "public/apple-icon.png", optimize=True)
print("wrote og.jpg, icon-192.png, icon-512.png, apple-icon.png")
