import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
CAT = ROOT / "src" / "assets" / "cat"
BASE_POSES = ["walk_a", "walk_b", "leap", "sleep", "play", "stand"]
PAD = 60
WALK_FRAMES = 10
WALK_SWING = 0.24
WALK_LIFT = 9.0


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def polygon_mask(size, points, blur=2.0):
    w, h = size
    img = Image.new("L", (w, h), 0)
    ImageDraw.Draw(img).polygon([(x + PAD, y + PAD) for x, y in points], fill=255)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(img, dtype=np.float32) / 255.0


def affine(theta=0.0, pivot=(0.0, 0.0), dx=0.0, dy=0.0):
    px, py = pivot[0] + PAD, pivot[1] + PAD
    c, s = math.cos(theta), math.sin(theta)
    to_origin = np.array([[1, 0, -px], [0, 1, -py], [0, 0, 1]], dtype=np.float64)
    rot = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=np.float64)
    back = np.array([[1, 0, px + dx], [0, 1, py + dy], [0, 0, 1]], dtype=np.float64)
    return back @ rot @ to_origin


def warp(premul, matrix):
    inv = np.linalg.inv(matrix)
    coeffs = (inv[0, 0], inv[0, 1], inv[0, 2], inv[1, 0], inv[1, 1], inv[1, 2])
    h, w = premul.shape[:2]
    out = np.zeros_like(premul)
    for ch in range(4):
        img = Image.fromarray(premul[..., ch].astype(np.float32), mode="F")
        out[..., ch] = np.asarray(img.transform((w, h), Image.AFFINE, coeffs, resample=Image.BILINEAR))
    return out


def over(dst, src):
    a = src[..., 3:4]
    return src + dst * (1.0 - a)


def dilate(mask, px):
    if px <= 0:
        return mask
    img = Image.fromarray((mask * 255).astype(np.uint8), mode="L").filter(ImageFilter.MaxFilter(px * 2 + 1))
    return np.asarray(img, dtype=np.float32) / 255.0


def box1d(a, r, axis):
    if r < 1:
        return a
    n = a.shape[axis]
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)


def blur(mask, r):
    k = max(1, int(round(r * 0.9)))
    out = mask.astype(np.float32)
    for _ in range(3):
        out = box1d(box1d(out, k, 0), k, 1)
    return out


def inpaint(premul, hole):
    known = ((1.0 - hole) * (premul[..., 3] > 0.6)).astype(np.float32)
    out = premul.copy()
    todo = hole > 0.5
    for r in (2, 4, 8, 16, 32, 64):
        k = blur(known, r)
        est = np.stack([blur(premul[..., c] * known, r) for c in range(4)], axis=-1)
        ok = todo & (k > 0.02)
        est = est / np.maximum(k, 1e-6)[..., None]
        out[ok] = est[ok]
        todo &= ~ok
        if not todo.any():
            break
    a = np.maximum(out[..., 3:4], 1e-4)
    rgb = out[..., :3] / a
    filled = hole > 0.5
    out[filled, :3] = rgb[filled]
    out[filled, 3] = 1.0
    return out


class Rig:
    def __init__(self, rgba):
        a = rgba.astype(np.float32) / 255.0
        h, w = a.shape[:2]
        self.size = (w + 2 * PAD, h + 2 * PAD)
        padded = np.zeros((h + 2 * PAD, w + 2 * PAD, 4), dtype=np.float32)
        padded[PAD : PAD + h, PAD : PAD + w] = a
        padded[..., :3] *= padded[..., 3:4]
        self.src = padded
        self.parts = []
        self.fills = []

    def grid(self):
        w, h = self.size
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        return xx - PAD, yy - PAD

    def poly(self, points):
        return polygon_mask(self.size, points, blur=0)

    def add(self, name, region, fade, layer, parent=None, grow=2):
        weight = np.clip(blur(dilate(region, grow), 0.8), 0, 1) * fade
        cut = region * (fade >= 0.97)
        self.parts.append({"name": name, "weight": weight.astype(np.float32), "cut": cut, "layer": layer, "parent": parent})

    def fill(self, points):
        self.fills.append(self.poly(points))

    def build_body(self):
        cut = np.zeros(self.src.shape[:2], dtype=np.float32)
        for p in self.parts:
            cut = np.maximum(cut, p["cut"])
        body = self.src * (1.0 - cut)[..., None]
        if self.fills:
            zone = np.zeros_like(cut)
            for f in self.fills:
                zone = np.maximum(zone, f)
            hole = cut * zone * (self.src[..., 3] > 0.5)
            if hole.any():
                body = inpaint(body, hole)
        return body

    def render(self, transforms, extras=None):
        if not hasattr(self, "_body"):
            self._body = self.build_body()
        names = {p["name"]: p for p in self.parts}
        layers = {}
        for p in self.parts:
            own = p["weight"]
            for q in self.parts:
                if q["parent"] == p["name"]:
                    own = own * (1.0 - q["weight"])
            layers[p["name"]] = own

        def world(name):
            m = transforms.get(name, np.eye(3))
            parent = names[name]["parent"]
            return world(parent) @ m if parent else m

        out = np.zeros_like(self.src)
        for p in self.parts:
            if p["layer"] == "back":
                out = over(out, warp(self.src * layers[p["name"]][..., None], world(p["name"])))
        out = over(out, self._body)
        for p in self.parts:
            if p["layer"] == "front":
                out = over(out, warp(self.src * layers[p["name"]][..., None], world(p["name"])))
        if extras:
            out = extras(out)
        return out


def to_rgba8(premul):
    a = premul[..., 3:4]
    rgb = np.where(a > 1e-4, premul[..., :3] / np.maximum(a, 1e-4), 0.0)
    out = np.concatenate([rgb, a], axis=-1)
    return (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)


def trim(rgba, anchor_x, anchor_y):
    ys, xs = np.where(rgba[..., 3] > 6)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return rgba[y0:y1, x0:x1], anchor_x + PAD - x0, anchor_y + PAD - y0, (x0, y0)


def walk_rig(rgba):
    rig = Rig(rgba)
    xx, yy = rig.grid()
    hind = rig.poly([(104, 228), (234, 228), (234, 300), (228, 422), (100, 422), (104, 300)])
    near_front = rig.poly([(278, 236), (348, 236), (348, 422), (282, 422)])
    far_front = rig.poly([(348, 236), (412, 236), (412, 422), (348, 422)])
    tail = rig.poly([(40, 236), (104, 236), (104, 300), (100, 390), (-10, 390), (-10, 300), (30, 300)])
    rig.add("tail", tail, smoothstep(252, 292, yy), "back")
    rig.add("far_front", far_front, smoothstep(250, 290, yy), "back", grow=4)
    rig.add("hind", hind, smoothstep(252, 298, yy), "front")
    rig.add("near_front", near_front, smoothstep(250, 290, yy), "front", grow=1)
    rig.fill([(108, 240), (232, 240), (232, 330), (108, 330)])
    rig.fill([(280, 240), (410, 240), (410, 300), (280, 300)])
    return rig


def walk_leg(phase):
    p = phase % 1.0
    if p < 0.5:
        return 1.0 - 4.0 * p, 0.0
    q = (p - 0.5) / 0.5
    return -math.cos(math.pi * q), math.sin(math.pi * q)


def walk_frames(stand):
    rig = walk_rig(stand)
    pivots = {"hind": (170, 252), "near_front": (318, 238), "far_front": (372, 238)}
    offsets = {"hind": 0.0, "near_front": 0.25, "far_front": 0.75}
    frames = []
    for i in range(WALK_FRAMES):
        ph = i / WALK_FRAMES
        t = {}
        for leg, off in offsets.items():
            reach, lift = walk_leg(ph + off)
            t[leg] = affine(-WALK_SWING * reach, pivots[leg], 0.0, -WALK_LIFT * lift)
        t["tail"] = affine(0.07 * math.sin(2 * math.pi * ph), (96, 252))
        frames.append(rig.render(t))
    radius = 172.0
    stride = 4.0 * radius * math.sin(WALK_SWING)
    return frames, stride


def groom_rig(play):
    rig = Rig(play)
    xx, yy = rig.grid()
    arm = rig.poly([(226, 176), (330, 180), (392, 196), (398, 248), (330, 240), (240, 264), (226, 264)])
    fore = rig.poly([(296, 176), (330, 180), (392, 196), (398, 248), (330, 240), (296, 246)])
    head = rig.poly([(150, 40), (190, -4), (352, -4), (352, 172), (290, 180), (226, 182), (160, 160)])
    head_fade = smoothstep(192, 150, yy) * smoothstep(150, 196, xx)
    rig.add("head", head, head_fade, "front")
    rig.add("arm", arm, smoothstep(224, 256, xx), "front")
    rig.add("fore", fore, smoothstep(292, 306, xx), "front", parent="arm", grow=1)
    rig.fill([(200, 150), (262, 150), (250, 200), (246, 268), (200, 268)])
    rig.fill([(150, 30), (230, 30), (230, 190), (150, 190)])
    return rig


def tongue(out, at, size):
    img = Image.new("L", (out.shape[1], out.shape[0]), 0)
    x, y = at[0] + PAD, at[1] + PAD
    ImageDraw.Draw(img).ellipse([x - size, y - size * 0.6, x + size, y + size * 0.9], fill=255)
    m = np.asarray(img.filter(ImageFilter.GaussianBlur(1.2)), dtype=np.float32)[..., None] / 255.0
    pink = np.array([0.93, 0.52, 0.58, 1.0], dtype=np.float32)
    return out * (1 - m) + pink * m


GROOM_POSES = {
    "groom_0": {"arm": -0.45, "fore": -0.55, "head": 0.03},
    "groom_1": {"arm": -0.62, "fore": -1.55, "head": 0.08, "dx": -42, "dy": 8},
    "groom_2": {"arm": -0.62, "fore": -1.62, "head": 0.12, "dx": -42, "dy": 8, "tongue": True},
    "groom_3": {"arm": -0.85, "fore": -1.95, "head": 0.14, "dx": -36, "dy": -6},
}


def groom_frames(play, eyes):
    rig = groom_rig(play)
    head_pivot = (200, 172)
    frames = {}
    for name, p in GROOM_POSES.items():
        t = {
            "arm": affine(p["arm"], (232, 214), p.get("dx", 0) * 0.5, p.get("dy", 0) * 0.5),
            "fore": affine(p["fore"], (300, 212)),
            "head": affine(p["head"], head_pivot),
        }
        head_m = t["head"]
        mouth = head_m @ np.array([268 + PAD, 152 + PAD, 1.0])
        extras = (lambda o, m=mouth: tongue(o, (m[0] - PAD + 2, m[1] - PAD + 4), 6.5)) if p.get("tongue") else None
        img = rig.render(t, extras)
        moved_eyes = []
        for e in eyes:
            q = head_m @ np.array([e["x"] + PAD, e["y"] + PAD, 1.0])
            moved_eyes.append({**e, "x": float(q[0] - PAD), "y": float(q[1] - PAD)})
        frames[name] = (img, moved_eyes)
    return frames


def pack(frames):
    pad = 16
    max_w = 2600
    order = sorted(frames.items(), key=lambda kv: -kv[1]["img"].shape[0])
    x = y = pad
    row_h = 0
    placed = {}
    for name, f in order:
        h, w = f["img"].shape[:2]
        if x + w + pad > max_w:
            x = pad
            y += row_h + pad
            row_h = 0
        placed[name] = (x, y)
        x += w + pad
        row_h = max(row_h, h)
    atlas = np.zeros((y + row_h + pad, max_w, 4), dtype=np.uint8)
    used_w = 0
    for name, (px, py) in placed.items():
        img = frames[name]["img"]
        h, w = img.shape[:2]
        atlas[py : py + h, px : px + w] = img
        used_w = max(used_w, px + w + pad)
    return atlas[:, :used_w], placed


def main():
    meta = json.loads((CAT / "cat-atlas.json").read_text())
    atlas = np.asarray(Image.open(CAT / meta["image"]).convert("RGBA"))
    base = {}
    for name in BASE_POSES:
        f = meta["frames"][name]
        base[name] = {
            "img": atlas[f["y"] : f["y"] + f["h"], f["x"] : f["x"] + f["w"]].copy(),
            "anchorX": f["anchorX"],
            "anchorY": f["anchorY"],
            "source": f["source"],
            "eyes": f["eyes"],
        }

    frames = dict(base)
    stand = base["stand"]
    walk, stride = walk_frames(stand["img"])
    for i, img in enumerate(walk):
        rgba, ax, ay, _ = trim(to_rgba8(img), stand["anchorX"], stand["anchorY"])
        frames[f"step_{i}"] = {"img": rgba, "anchorX": ax, "anchorY": ay, "source": stand["source"],
                              "eyes": [{**e, "x": e["x"] + ax - stand["anchorX"], "y": e["y"] + ay - stand["anchorY"]} for e in stand["eyes"]]}

    play = base["play"]
    for name, (img, eyes) in groom_frames(play["img"], play["eyes"]).items():
        rgba, ax, ay, _ = trim(to_rgba8(img), play["anchorX"], play["anchorY"])
        frames[name] = {"img": rgba, "anchorX": ax, "anchorY": ay, "source": play["source"],
                        "eyes": [{**e, "x": round(e["x"] + ax - play["anchorX"], 1), "y": round(e["y"] + ay - play["anchorY"], 1)} for e in eyes]}

    packed, placed = pack(frames)
    Image.fromarray(packed).save(CAT / meta["image"], optimize=True)
    out_frames = {}
    for name, f in frames.items():
        px, py = placed[name]
        h, w = f["img"].shape[:2]
        out_frames[name] = {"x": int(px), "y": int(py), "w": int(w), "h": int(h),
                            "anchorX": round(float(f["anchorX"]), 1), "anchorY": round(float(f["anchorY"]), 1),
                            "source": f["source"], "eyes": f["eyes"]}
    meta["frames"] = out_frames
    meta["cycles"] = {"walk": WALK_FRAMES, "walkStride": round(stride, 1)}
    (CAT / "cat-atlas.json").write_text(json.dumps(meta, indent=2))
    print(f"atlas {packed.shape[1]}x{packed.shape[0]}, {len(out_frames)} frames, walk stride {stride:.1f}px")


if __name__ == "__main__":
    main()
