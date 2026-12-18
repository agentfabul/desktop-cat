import type { AtlasMeta, FrameRect, PoseDraw, PoseName, YarnDraw, ZzzDraw } from "../types/animation";
import type { Vec2 } from "../types/cat";

export const SOURCE_STAND_HEIGHT = 418;

const TAU = Math.PI * 2;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
}

export class SpriteRenderer {
  private ctx: CanvasRenderingContext2D;
  private scaled: ImageBitmap | null = null;
  private scaledYarn: ImageBitmap | null = null;
  private scale = 0.3;
  private alpha: Uint8ClampedArray;
  private atlasW: number;
  private lastInverse: DOMMatrix | null = null;
  private lastFrame: FrameRect | null = null;
  private lastYarn: { x: number; y: number; r: number } | null = null;
  private scaling: Promise<void> | null = null;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly atlas: HTMLImageElement,
    private readonly yarnImg: HTMLImageElement,
    readonly meta: AtlasMeta,
  ) {
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: false });
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
    const probe = document.createElement("canvas");
    probe.width = atlas.naturalWidth;
    probe.height = atlas.naturalHeight;
    const pctx = probe.getContext("2d", { willReadFrequently: true })!;
    pctx.drawImage(atlas, 0, 0);
    const data = pctx.getImageData(0, 0, probe.width, probe.height).data;
    this.atlasW = probe.width;
    this.alpha = new Uint8ClampedArray(probe.width * probe.height);
    for (let i = 0, j = 3; i < this.alpha.length; i++, j += 4) this.alpha[i] = data[j];
  }

  static async create(canvas: HTMLCanvasElement, atlasUrl: string, yarnUrl: string, meta: AtlasMeta) {
    const [atlas, yarn] = await Promise.all([loadImage(atlasUrl), loadImage(yarnUrl)]);
    return new SpriteRenderer(canvas, atlas, yarn, meta);
  }

  frame(name: PoseName): FrameRect {
    return this.meta.frames[name];
  }

  get pixelScale() {
    return this.scale;
  }

  setScale(scale: number) {
    if (Math.abs(scale - this.scale) < 1e-4 && this.scaled) return;
    this.scale = scale;
    const w = Math.max(1, Math.round(this.atlas.naturalWidth * scale));
    const h = Math.max(1, Math.round(this.atlas.naturalHeight * scale));
    const yw = Math.max(1, Math.round(this.yarnImg.naturalWidth * scale));
    const yh = Math.max(1, Math.round(this.yarnImg.naturalHeight * scale));
    const job = Promise.all([
      createImageBitmap(this.atlas, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" }),
      createImageBitmap(this.yarnImg, { resizeWidth: yw, resizeHeight: yh, resizeQuality: "high" }),
    ]).then(([a, y]) => {
      if (this.scale !== scale) {
        a.close();
        y.close();
        return;
      }
      this.scaled?.close();
      this.scaledYarn?.close();
      this.scaled = a;
      this.scaledYarn = y;
    });
    this.scaling = job;
    return job;
  }

  get ready() {
    return this.scaled !== null;
  }

  whenReady() {
    return this.scaling ?? Promise.resolve();
  }

  resize(width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(
    anchor: Vec2,
    catH: number,
    current: PoseDraw,
    previous: PoseDraw | null,
    mix: number,
    yarn: YarnDraw,
    zzz: ZzzDraw,
  ) {
    const ctx = this.ctx;
    this.clear();
    if (!this.scaled) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (yarn.visible) this.drawYarn(yarn);
    else this.lastYarn = null;

    if (previous && mix < 1) {
      this.drawPose(anchor, catH, previous, 1 - mix, false);
      this.drawPose(anchor, catH, current, mix, true);
    } else {
      this.drawPose(anchor, catH, current, 1, true);
    }

    if (zzz.active) this.drawZzz(anchor, catH, current.facing, zzz.time);
  }

  private drawPose(anchor: Vec2, catH: number, p: PoseDraw, alpha: number, record: boolean) {
    const ctx = this.ctx;
    const facing = p.facing;
    const f = this.frame(p.pose);
    const s = this.scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(anchor.x + p.offsetX * catH * facing, anchor.y + p.offsetY * catH);
    ctx.scale(facing, 1);
    ctx.rotate(p.rotation);
    ctx.scale(p.scaleX, p.scaleY);
    ctx.translate(-f.anchorX * s, -f.anchorY * s);
    ctx.drawImage(this.scaled!, f.x * s, f.y * s, f.w * s, f.h * s, 0, 0, f.w * s, f.h * s);
    if (p.eyesClosed) this.drawClosedEyes(f, s);
    if (record) {
      this.lastInverse = ctx.getTransform().inverse();
      this.lastFrame = f;
    }
    ctx.restore();
  }

  private drawClosedEyes(f: FrameRect, s: number) {
    const ctx = this.ctx;
    for (const e of f.eyes) {
      const rx = Math.max(e.rx * 1.9, 6) * s;
      const ry = Math.max(e.ry * 1.6, 5) * s;
      const x = e.x * s;
      const y = e.y * s;
      ctx.fillStyle = "#1c1819";
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(120,110,112,0.9)";
      ctx.lineWidth = Math.max(1, 1.6 * s * 3);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - rx * 0.85, y - ry * 0.1);
      ctx.quadraticCurveTo(x, y + ry * 0.65, x + rx * 0.85, y - ry * 0.1);
      ctx.stroke();
    }
  }

  private drawYarn(y: YarnDraw) {
    const ctx = this.ctx;
    const img = this.scaledYarn!;
    const r = img.width / 2;
    ctx.save();
    ctx.globalAlpha = y.alpha;
    ctx.strokeStyle = "#c8141c";
    ctx.lineWidth = Math.max(1.2, r * 0.07);
    ctx.lineCap = "round";
    ctx.beginPath();
    const sx = y.x - y.trail * r * 0.3;
    const sy = y.y + r * 0.85;
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(
      sx - y.trail * r * 0.8, sy + r * 0.35,
      sx - y.trail * r * 1.4, sy - r * 0.05,
      sx - y.trail * r * 2.1, sy + r * 0.12,
    );
    ctx.stroke();
    ctx.translate(y.x, y.y);
    ctx.rotate(y.angle);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
    this.lastYarn = { x: y.x, y: y.y, r };
  }

  private drawZzz(anchor: Vec2, catH: number, facing: number, t: number) {
    const ctx = this.ctx;
    const headX = anchor.x + facing * catH * 0.42;
    const headY = anchor.y - catH * 0.62;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 3; i++) {
      const p = (t / 3.6 + i / 3) % 1;
      const size = catH * (0.09 + 0.07 * p);
      const x = headX + facing * (catH * 0.1 * p + Math.sin((p + i) * TAU) * catH * 0.03);
      const y = headY - catH * 0.55 * p;
      const a = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
      ctx.globalAlpha = Math.max(0, a) * 0.9;
      ctx.font = `600 ${size.toFixed(1)}px "Segoe UI", system-ui, sans-serif`;
      ctx.lineWidth = Math.max(2, size * 0.14);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.fillStyle = "#4a5a78";
      ctx.strokeText("z", x, y);
      ctx.fillText("z", x, y);
    }
    ctx.restore();
  }

  hitTest(x: number, y: number): "cat" | "yarn" | null {
    if (this.lastYarn) {
      const { x: yx, y: yy, r } = this.lastYarn;
      if (Math.hypot(x - yx, y - yy) <= r) return "yarn";
    }
    const inv = this.lastInverse;
    const f = this.lastFrame;
    if (!inv || !f) return null;
    const p = inv.transformPoint(new DOMPoint(x, y));
    const sx = Math.round(p.x / this.scale);
    const sy = Math.round(p.y / this.scale);
    const tol = 3;
    for (let dy = -tol; dy <= tol; dy += tol) {
      for (let dx = -tol; dx <= tol; dx += tol) {
        const fx = sx + dx;
        const fy = sy + dy;
        if (fx < 0 || fy < 0 || fx >= f.w || fy >= f.h) continue;
        if (this.alpha[(f.y + fy) * this.atlasW + (f.x + fx)] > 60) return "cat";
      }
    }
    return null;
  }

  poseBounds(): { x: number; y: number; w: number; h: number } | null {
    const inv = this.lastInverse;
    const f = this.lastFrame;
    if (!inv || !f) return null;
    const m = inv.inverse();
    const s = this.scale;
    const pts = [
      [0, 0],
      [f.w * s, 0],
      [0, f.h * s],
      [f.w * s, f.h * s],
    ].map(([px, py]) => m.transformPoint(new DOMPoint(px, py)));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  dispose() {
    this.scaled?.close();
    this.scaledYarn?.close();
  }
}
