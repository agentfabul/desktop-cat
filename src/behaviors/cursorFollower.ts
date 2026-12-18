import type { Vec2 } from "../types/cat";
import { dist } from "./movementController";

export class CursorTracker {
  pos: Vec2 | null = null;
  speed = 0;
  lastMoveAt = 0;
  private lastPoll = -Infinity;
  private inFlight = false;
  private prev: { p: Vec2; t: number } | null = null;

  constructor(private readonly read: () => Promise<Vec2>) {}

  poll(now: number, intervalMs: number) {
    if (this.inFlight || now - this.lastPoll < intervalMs) return;
    this.inFlight = true;
    this.lastPoll = now;
    this.read()
      .then((p) => this.ingest(p, performance.now()))
      .catch(() => undefined)
      .finally(() => (this.inFlight = false));
  }

  ingest(p: Vec2, t: number) {
    if (this.prev) {
      const dt = Math.max(0.001, (t - this.prev.t) / 1000);
      const v = dist(p, this.prev.p) / dt;
      this.speed = this.speed * 0.6 + v * 0.4;
      if (v > 1) this.lastMoveAt = t;
    }
    this.prev = { p, t };
    this.pos = p;
  }
}

export type FollowMode = "chase" | "watch" | "sit";

export interface FollowDecision {
  mode: FollowMode;
  target: Vec2;
  run: boolean;
}

export class CursorFollower {
  private resting = false;
  private restSince = 0;
  private sitAfter = 0;

  reset() {
    this.resting = false;
  }

  decide(cat: Vec2, target: Vec2, cursorSpeed: number, now: number, catH: number, dpr: number): FollowDecision {
    const d = dist(cat, target);
    const resumeDistance = catH * 0.9;
    const stopDistance = catH * 0.35;

    if (this.resting && d > resumeDistance) this.resting = false;
    if (!this.resting && d < stopDistance) {
      this.resting = true;
      this.restSince = now;
      this.sitAfter = 2500 + Math.random() * 3500;
    }
    if (this.resting) {
      return { mode: now - this.restSince > this.sitAfter ? "sit" : "watch", target, run: false };
    }
    const run = d > catH * 4 || cursorSpeed > 1400 * dpr;
    return { mode: "chase", target, run };
  }
}
