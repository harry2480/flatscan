"""指の写り込みを学習するための合成画像を作る。実際の人の写真は使わない。"""

import glob
from unicodedata import normalize

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H = 192, 256
SCALE = 3  # 細部を描いてから縮める
TEXT = "住まいの熱は壁や屋根床窓を通って外へ出ていく。断熱とは熱の移動を小さくすることである。Scan the page 0123456789"
# 明るい肌から濃い肌まで（RGB）
TONES = np.array(
    [[246, 214, 196], [236, 196, 170], [222, 170, 140], [198, 142, 108], [160, 108, 78], [120, 78, 56], [84, 54, 40], [58, 40, 32]],
    float,
)


def fonts() -> list[str]:
    # macOS のファイル名は濁点が分かれた形なので、そろえてから比べる
    system = [f for f in glob.glob("/System/Library/Fonts/*.ttc") if "ヒラギノ" in normalize("NFC", f)]
    found = system + glob.glob("/usr/share/fonts/**/*CJK*.ttc", recursive=True)
    if not found:
        raise SystemExit("日本語フォントが見つかりません")
    return found


FONTS = fonts()


def paper(rng: np.random.Generator) -> np.ndarray:
    """本文・図・表のあるページ。肌色の図や、縁に残った机も混ぜる"""
    w, h = W * SCALE, H * SCALE
    base = np.array([rng.uniform(215, 252)] * 3) - [0, rng.uniform(0, 8), rng.uniform(0, 28)]
    image = Image.new("RGB", (w, h), tuple(int(v) for v in base))
    draw = ImageDraw.Draw(image)
    size = int(rng.integers(9, 20))
    font = ImageFont.truetype(FONTS[rng.integers(len(FONTS))], size)
    ink = tuple(int(v) for v in rng.integers(10, 90, 3))
    margin = int(rng.uniform(0.03, 0.14) * w)
    if rng.random() < 0.9:
        step = size * rng.uniform(1.35, 2.1)
        vertical = rng.random() < 0.4
        for line in np.arange(margin, (w if vertical else h) - margin, step):
            if rng.random() < 0.08:
                continue
            count = int(((h if vertical else w) - 2 * margin) / size)
            chars = [TEXT[i] for i in rng.integers(len(TEXT), size=count)]
            if vertical:
                for i, c in enumerate(chars):
                    draw.text((line, margin + i * size), c, font=font, fill=ink)
            else:
                draw.text((margin, line), "".join(chars), font=font, fill=ink)
    for _ in range(rng.integers(0, 4)):  # 図・写真・肌色の飾り。縁に接するものも作る
        fw, fh = rng.uniform(0.08, 0.6, 2) * [w, h]
        x, y = rng.uniform(-0.1, 0.9, 2) * [w, h]
        color = TONES[rng.integers(8)] + rng.normal(0, 14, 3) if rng.random() < 0.6 else rng.uniform(20, 240, 3)
        color = tuple(int(v) for v in np.clip(color, 0, 255))
        shape = rng.integers(3)
        box = [x, y, x + fw, y + fh]
        if shape == 0:
            draw.rectangle(box, fill=color, outline=ink)
        elif shape == 1:
            draw.ellipse(box, fill=color)
        else:
            for i in range(6):
                draw.line([x, y + i * fh / 5, x + fw, y + i * fh / 5], fill=ink, width=2)
                draw.line([x + i * fw / 5, y, x + i * fw / 5, y + fh], fill=ink, width=2)
    page = np.asarray(image).astype(np.float32)
    if rng.random() < 0.5:  # 切り抜きの外に残った机
        desk = rng.uniform(20, 200) * np.array([1, rng.uniform(0.7, 1), rng.uniform(0.5, 1)])
        grain = desk + rng.normal(0, 10, (h, 1, 1)) * np.ones((1, w, 3))
        side, depth = rng.integers(4), int(rng.uniform(2, 22))
        view = [np.s_[:, :depth], np.s_[:, -depth:], np.s_[:depth], np.s_[-depth:]][side]
        page[view] = grain[view]
    return page


def finger(page: np.ndarray, mask: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """紙の外から差し込まれた指を 1 本重ねる"""
    h, w = page.shape[:2]
    side = rng.integers(4)
    inward = [0, np.pi, np.pi / 2, -np.pi / 2][side] + rng.normal(0, 0.45)
    radius = rng.uniform(0.025, 0.085) * w
    depth = rng.uniform(0.3, 6) * radius
    along = rng.uniform(0.04, 0.96)
    x = [depth, w - depth, along * w, along * w][side]
    y = [along * h, along * h, depth, h - depth][side]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    c, s = np.cos(inward), np.sin(inward)
    u, v = (xx - x) * c + (yy - y) * s, -(xx - x) * s + (yy - y) * c
    v = v + rng.normal(0, 0.0012) * u**2 / max(radius / 20, 1)  # 指の曲がり
    knuckle = 1 + 0.07 * np.cos(u / radius * rng.uniform(0.9, 1.6) + rng.uniform(0, 6)) + np.clip(-u / radius, 0, 9) * rng.uniform(0, 0.05)
    r = radius * knuckle
    core = np.where(u > 0, np.hypot(u / rng.uniform(0.85, 1.25), v), np.abs(v)) / r
    inside = core < 1

    tone = TONES[rng.integers(8)] * rng.uniform(0.85, 1.12) + rng.normal(0, 6, 3)
    light = rng.uniform(-0.6, 0.6)
    round_ = np.sqrt(np.clip(1 - core**2, 0, 1))
    lum = rng.uniform(0.5, 0.8) + rng.uniform(0.2, 0.5) * round_ + light * 0.35 * v / r
    creases = sum(np.exp(-(((u + k * radius) / (radius * 0.07)) ** 2)) for k in rng.uniform(1, 5, 3))
    texture = cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 1.5) * 0.06
    skin = tone * (lum * (1 - 0.18 * creases) + texture)[..., None]
    if rng.random() < 0.55:  # 爪
        nail = ((u - 0.05 * radius) / (radius * 0.72)) ** 2 + (v / (radius * 0.62)) ** 2 < 1
        tint = tone * 0.6 + np.array([250, 215, 205]) * 0.4 if rng.random() < 0.85 else rng.uniform(40, 250, 3)
        skin = np.where(nail[..., None], tint * (0.7 + 0.35 * round_)[..., None], skin)
    dx, dy = rng.normal(0, 0.4, 2) * radius
    distance = np.hypot(np.maximum(u + dx, 0), v + dy) / r
    shadow = 1 - rng.uniform(0, 0.55) * np.exp(-np.clip(distance - 0.9, 0, None) * rng.uniform(1.5, 5))
    mask |= inside
    return np.where(inside[..., None], skin, page * shadow[..., None])


def sample(seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    page = paper(rng)
    h, w = page.shape[:2]
    mask = np.zeros((h, w), bool)
    if rng.random() < 0.65:
        for _ in range(rng.integers(1, 5)):
            page = finger(page, mask, rng)
    yy, xx = np.mgrid[0:h, 0:w] / max(h, w)
    a, b = rng.normal(0, 0.35, 2)
    light = np.clip(1 + a * (xx - 0.4) + b * (yy - 0.5), 0.45, 1.25) * rng.uniform(0.55, 1.1)
    page = page * light[..., None] * (1 + rng.normal(0, 0.06, 3))
    page = cv2.GaussianBlur(page.astype(np.float32), (0, 0), rng.uniform(0.4, 2.2))
    page = np.clip(page + rng.normal(0, rng.uniform(0.5, 7), page.shape), 0, 255).astype(np.uint8)
    _, data = cv2.imencode(".jpg", page, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(55, 96))])
    page = cv2.resize(cv2.imdecode(data, cv2.IMREAD_COLOR), (W, H), interpolation=cv2.INTER_AREA)
    return page, (cv2.resize(mask.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA) > 0.5).astype(np.uint8)
