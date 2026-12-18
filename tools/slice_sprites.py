from collections import deque
from pathlib import Path
import json

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "art-source" / "tuxedo-cat-sheet.webp"
OUT_CAT = ROOT / "src" / "assets" / "cat"
OUT_OBJ = ROOT / "src" / "assets" / "objects"

POSES = ["walk_a", "walk_b", "leap", "sleep", "play", "stand"]

def background_mask(rgb: np.ndarray) -> np.ndarray:
    mn = rgb.min(axis=2)
    mx = rgb.max(axis=2)
    candidate = (mn >= 238) & ((mx - mn) <= 9)
    h, w = candidate.shape
    bg = np.zeros_like(candidate)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if candidate[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if candidate[y, x] and not bg[y, x]:
                bg[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and candidate[ny, nx] and not bg[ny, nx]:
                bg[ny, nx] = True
                q.append((ny, nx))
    return bg

def soft_alpha(rgb: np.ndarray, bg: np.ndarray) -> np.ndarray:
    hard = (~bg).astype(np.float32)
    blurred = np.asarray(
        Image.fromarray((hard * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9)),
        dtype=np.float32,
    ) / 255.0
    darkness = np.clip((255.0 - rgb.min(axis=2)) / 40.0, 0.0, 1.0)
    edge = (blurred > 0.02) & (blurred < 0.98)
    alpha = hard.copy()
    alpha[edge] = np.maximum(np.minimum(blurred[edge], 1.0), darkness[edge] * blurred[edge])
    alpha[bg & ~edge] = 0.0
    return np.clip(alpha, 0.0, 1.0)

def unmatte_white(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    out = rgb.astype(np.float32)
    a = alpha[..., None]
    safe = np.maximum(a, 0.05)
    fixed = (out - (1.0 - a) * 255.0) / safe
    mask = (alpha > 0.0) & (alpha < 0.999)
    out[mask] = np.clip(fixed[mask], 0, 255)
    return out

def keep_large_components(mask: np.ndarray, min_area: int) -> np.ndarray:
    h, w = mask.shape
    seen = np.zeros_like(mask)
    out = np.zeros_like(mask)
    for sy, sx in zip(*np.where(mask)):
        if seen[sy, sx]:
            continue
        comp, q = [], deque([(sy, sx)])
        seen[sy, sx] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
        if len(comp) >= min_area:
            ys, xs = zip(*comp)
            out[list(ys), list(xs)] = True
    return out

def keep_largest_component(mask: np.ndarray) -> np.ndarray:
    best = np.zeros_like(mask)
    remaining = mask.copy()
    best_area = 0
    while remaining.any():
        sy, sx = map(int, np.argwhere(remaining)[0])
        comp = np.zeros_like(mask)
        q = deque([(sy, sx)])
        comp[sy, sx] = True
        remaining[sy, sx] = False
        h, w = mask.shape
        while q:
            y, x = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and remaining[ny, nx]:
                        remaining[ny, nx] = False
                        comp[ny, nx] = True
                        q.append((ny, nx))
        area = int(comp.sum())
        if area > best_area:
            best, best_area = comp, area
    return best

def find_eyes(crop: np.ndarray):
    c = crop.astype(np.int32)
    r, g, b, a = c[..., 0], c[..., 1], c[..., 2], c[..., 3]
    blue = (a > 200) & (b > 40) & (b - r > 28) & (b - g > 8)
    blue[int(blue.shape[0] * 0.5) :] = False
    blobs = keep_large_components(blue, min_area=6)
    eyes = []
    seen = np.zeros_like(blobs)
    for sy, sx in zip(*np.where(blobs)):
        if seen[sy, sx]:
            continue
        comp = keep_largest_component(blobs & flood_region(blobs, sy, sx))
        seen |= comp
        ys, xs = np.where(comp)
        eyes.append({
            "x": round(float(xs.mean()), 1), "y": round(float(ys.mean()), 1),
            "rx": round(float(xs.max() - xs.min() + 1) / 2, 1),
            "ry": round(float(ys.max() - ys.min() + 1) / 2, 1),
        })
    merged = []
    for e in eyes:
        for m in merged:
            if abs(m["x"] - e["x"]) < 14 and abs(m["y"] - e["y"]) < 14:
                x0 = min(m["x"] - m["rx"], e["x"] - e["rx"]); x1 = max(m["x"] + m["rx"], e["x"] + e["rx"])
                y0 = min(m["y"] - m["ry"], e["y"] - e["ry"]); y1 = max(m["y"] + m["ry"], e["y"] + e["ry"])
                m.update(x=round((x0 + x1) / 2, 1), y=round((y0 + y1) / 2, 1),
                         rx=round((x1 - x0) / 2, 1), ry=round((y1 - y0) / 2, 1))
                break
        else:
            merged.append(dict(e))
    return merged

def flood_region(mask: np.ndarray, sy: int, sx: int) -> np.ndarray:
    out = np.zeros_like(mask)
    q = deque([(sy, sx)])
    out[sy, sx] = True
    h, w = mask.shape
    while q:
        y, x = q.popleft()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not out[ny, nx]:
                    out[ny, nx] = True
                    q.append((ny, nx))
    return out

def find_spans(profile: np.ndarray, min_gap: int, min_len: int):
    spans, start, gap = [], None, 0
    for i, v in enumerate(profile):
        if v:
            if start is None:
                start = i
            gap = 0
        elif start is not None:
            gap += 1
            if gap >= min_gap:
                end = i - gap
                if end - start >= min_len:
                    spans.append((start, end))
                start, gap = None, 0
    if start is not None:
        end = len(profile) - 1 - gap
        if end - start >= min_len:
            spans.append((start, end))
    return spans

def main():
    rgb = np.asarray(Image.open(SRC).convert("RGB"), dtype=np.int32)
    bg = background_mask(rgb)
    alpha = soft_alpha(rgb, bg)
    color = unmatte_white(rgb, alpha)
    solid = alpha > 0.5

    rows = find_spans(solid.any(axis=1), min_gap=12, min_len=60)
    assert len(rows) == 2, f"expected 2 rows of poses, found {rows}"

    boxes = []
    for (y0, y1) in rows:
        cols = find_spans(solid[y0 : y1 + 1].any(axis=0), min_gap=12, min_len=60)
        assert len(cols) == 3, f"expected 3 poses in row {y0}-{y1}, found {cols}"
        for (x0, x1) in cols:
            sub = solid[y0 : y1 + 1, x0 : x1 + 1]
            ys = np.where(sub.any(axis=1))[0]
            boxes.append((x0, y0 + ys[0], x1, y0 + ys[-1]))

    rgba = np.dstack([color, alpha * 255.0]).round().clip(0, 255).astype(np.uint8)

    px0, py0, px1, py1 = boxes[POSES.index("play")]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    red = (r > 110) & (r - g > 55) & (r - b > 45)
    region = np.zeros_like(red)
    region[py0 : py1 + 1, px0 : px1 + 1] = True
    yarn = keep_large_components(red & region, min_area=400)
    yarn_img = Image.fromarray((yarn * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))
    yarn_grown = (np.asarray(yarn_img) > 0) & region
    reddish = (r - g > 25) & (r - b > 20)
    yarn_final = yarn_grown & (reddish | yarn)

    ys, xs = np.where(yarn_final)
    yx0, yy0, yx1, yy1 = xs.min(), ys.min(), xs.max(), ys.max()
    xx = slice(yx0, yx1 + 1)
    yarn_rgba = rgba[yy0 : yy1 + 1, xx].copy()
    yarn_rgba[..., 3] = np.where(yarn_final[yy0 : yy1 + 1, xx], yarn_rgba[..., 3], 0)
    ball_rows = yarn_final[yy0 : yy1 + 1, xx].sum(axis=1)
    widest = ball_rows.max()
    wide = ball_rows > widest * 0.45
    top = int(np.argmax(wide))
    ball_bottom = top
    while ball_bottom + 1 < len(wide) and wide[ball_bottom + 1]:
        ball_bottom += 1
    ball = yarn_rgba[: ball_bottom + 1]
    bys, bxs = np.where(ball[..., 3] > 30)
    ball = ball[bys.min() : bys.max() + 1, bxs.min() : bxs.max() + 1]
    OUT_OBJ.mkdir(parents=True, exist_ok=True)
    Image.fromarray(ball).save(OUT_OBJ / "yarn.png", optimize=True)

    rgba[..., 3] = np.where(yarn_final, 0, rgba[..., 3])
    zone = np.asarray(
        Image.fromarray((yarn_final * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))
    ) > 0
    rgba[..., 3] = np.where(zone & (rgba[..., 3] < 235), 0, rgba[..., 3])
    play_alpha = rgba[py0 : py1 + 1, px0 : px1 + 1, 3]
    body = keep_largest_component(play_alpha > 8)
    play_alpha[~body] = 0

    a_img = Image.fromarray(rgba[..., 3])
    choked = np.asarray(a_img.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6)))
    rgba[..., 3] = np.minimum(rgba[..., 3], choked)

    pad = 16
    frames = {}
    crops = []
    for name, (x0, y0, x1, y1) in zip(POSES, boxes):
        crop = rgba[y0 : y1 + 1, x0 : x1 + 1]
        a = crop[..., 3] > 8
        ys2, xs2 = np.where(a)
        crop = crop[ys2.min() : ys2.max() + 1, xs2.min() : xs2.max() + 1]
        crops.append((name, crop, x0 + xs2.min(), y0 + ys2.min()))

    atlas_w = sum(c.shape[1] for _, c, _, _ in crops[:3]) + pad * 4
    row_h = [max(c.shape[0] for _, c, _, _ in crops[:3]), max(c.shape[0] for _, c, _, _ in crops[3:])]
    atlas_w = max(atlas_w, sum(c.shape[1] for _, c, _, _ in crops[3:]) + pad * 4)
    atlas_h = row_h[0] + row_h[1] + pad * 3
    atlas = np.zeros((atlas_h, atlas_w, 4), dtype=np.uint8)

    cx, cy = pad, pad
    for i, (name, crop, sx, sy) in enumerate(crops):
        if i == 3:
            cx, cy = pad, pad * 2 + row_h[0]
        h, w = crop.shape[:2]
        atlas[cy : cy + h, cx : cx + w] = crop
        a = crop[..., 3].astype(np.float64)
        foot_x = float((a.sum(axis=0) * np.arange(w)).sum() / a.sum())
        frames[name] = {
            "x": int(cx), "y": int(cy), "w": int(w), "h": int(h),
            "anchorX": round(foot_x, 1), "anchorY": int(h),
            "source": {"x": int(sx), "y": int(sy)},
            "eyes": find_eyes(crop),
        }
        cx += w + pad

    OUT_CAT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(atlas).save(OUT_CAT / "cat-atlas.png", optimize=True)
    meta = {
        "image": "cat-atlas.png",
        "sourceSheet": "art-source/tuxedo-cat-sheet.webp",
        "frames": frames,
        "yarn": {"w": int(ball.shape[1]), "h": int(ball.shape[0]),
                 "source": {"x": int(yx0), "y": int(yy0)}},
    }
    (OUT_CAT / "cat-atlas.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))

if __name__ == "__main__":
    main()
