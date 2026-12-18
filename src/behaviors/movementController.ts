import type { MonitorArea, Rect, Vec2 } from "../types/cat";

export interface BodyMargins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function allowedRect(work: Rect, m: BodyMargins): Rect {
  let x0 = work.x + m.left;
  let x1 = work.x + work.w - m.right;
  let y0 = work.y + m.top;
  let y1 = work.y + work.h - m.bottom;
  if (x1 < x0) x0 = x1 = work.x + work.w / 2;
  if (y1 < y0) y0 = y1 = work.y + work.h - m.bottom;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const inside = (p: Vec2, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

function project(p: Vec2, r: Rect): Vec2 {
  return {
    x: Math.min(r.x + r.w, Math.max(r.x, p.x)),
    y: Math.min(r.y + r.h, Math.max(r.y, p.y)),
  };
}

export function monitorAt(p: Vec2, monitors: MonitorArea[]): MonitorArea | null {
  let best: MonitorArea | null = null;
  let bestD = Infinity;
  for (const m of monitors) {
    if (inside(p, m.bounds)) return m;
    const d = dist(p, project(p, m.bounds));
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

export function clampToDesktop(
  p: Vec2,
  monitors: MonitorArea[],
  margins: BodyMargins,
  bottomOnly = false,
): Vec2 {
  if (monitors.length === 0) return p;
  let best = p;
  let bestD = Infinity;
  for (const m of monitors) {
    const r = allowedRect(m.work, margins);
    const q = project(p, r);
    if (bottomOnly) q.y = r.y + r.h;
    const d = dist(p, q);
    if (d < 0.5) return q;
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

export function isOnScreen(p: Vec2, monitors: MonitorArea[], margins: BodyMargins): boolean {
  return monitors.some((m) => inside(p, allowedRect(m.work, margins)));
}

export function randomPointOn(
  m: MonitorArea,
  margins: BodyMargins,
  rand: () => number,
  bottomOnly = false,
): Vec2 {
  const r = allowedRect(m.work, margins);
  return { x: r.x + rand() * r.w, y: bottomOnly ? r.y + r.h : r.y + rand() * r.h };
}

export class MovementController {
  pos: Vec2;
  vel: Vec2 = { x: 0, y: 0 };
  target: Vec2 | null = null;
  maxSpeed = 0;
  travelled = 0;
  arrived = true;

  constructor(start: Vec2) {
    this.pos = { ...start };
  }

  moveTo(target: Vec2, speed: number) {
    this.target = { ...target };
    this.maxSpeed = speed;
    this.arrived = false;
  }

  stop() {
    this.target = null;
    this.arrived = true;
  }

  place(p: Vec2) {
    this.pos = { ...p };
    this.vel = { x: 0, y: 0 };
  }

  speed() {
    return Math.hypot(this.vel.x, this.vel.y);
  }

  update(dt: number, accel: number, arriveRadius: number) {
    let desired: Vec2 = { x: 0, y: 0 };
    if (this.target) {
      const dx = this.target.x - this.pos.x;
      const dy = this.target.y - this.pos.y;
      const d = Math.hypot(dx, dy);
      if (d < 1.5 && this.speed() < accel * 0.05) {
        this.pos = { ...this.target };
        this.vel = { x: 0, y: 0 };
        this.target = null;
        this.arrived = true;
      } else {
        const s = d < arriveRadius ? this.maxSpeed * Math.max(0.15, d / arriveRadius) : this.maxSpeed;
        desired = { x: (dx / d) * s, y: (dy / d) * s };
      }
    }
    const ax = desired.x - this.vel.x;
    const ay = desired.y - this.vel.y;
    const a = Math.hypot(ax, ay);
    const maxDv = accel * dt;
    if (a > maxDv) {
      this.vel.x += (ax / a) * maxDv;
      this.vel.y += (ay / a) * maxDv;
    } else {
      this.vel.x = desired.x;
      this.vel.y = desired.y;
    }
    const stepX = this.vel.x * dt;
    const stepY = this.vel.y * dt;
    this.pos.x += stepX;
    this.pos.y += stepY;
    this.travelled += Math.hypot(stepX, stepY);
  }
}
