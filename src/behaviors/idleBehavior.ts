import type { Settings } from "../types/settings";

export type IdleActivity =
  | "look"
  | "sit"
  | "walk"
  | "dash"
  | "groom"
  | "stretch"
  | "lie"
  | "sleep"
  | "play"
  | "hop";

export interface IdlePlan {
  activity: IdleActivity;
  duration: number;
}

type Rand = () => number;

const between = (rand: Rand, a: number, b: number) => a + rand() * (b - a);

export class IdleBehavior {
  private history: IdleActivity[] = [];
  energy = 1;

  constructor(private readonly rand: Rand = Math.random) {}

  tick(dtSeconds: number, sleeping: boolean) {
    const rate = sleeping ? 1 / 90 : -1 / 900;
    this.energy = Math.min(1, Math.max(0, this.energy + rate * dtSeconds));
  }

  weights(s: Settings): Record<IdleActivity, number> {
    const f = s.movementFrequency;
    const tired = 1 - this.energy;
    const w: Record<IdleActivity, number> = {
      look: 3,
      sit: 3,
      walk: s.randomWalking ? 4 * f : 0,
      dash: s.randomWalking ? 0.5 * f : 0,
      groom: 1.6,
      stretch: 1,
      lie: 1.4 + tired,
      sleep: s.randomSleeping ? 0.4 + tired * 5 : 0,
      play: s.randomPlaying ? 1.2 * (0.5 + this.energy) : 0,
      hop: 0.7 * f,
    };
    const [last, ...earlier] = this.history;
    if (last) w[last] = 0;
    for (const a of earlier) w[a] *= 0.4;
    return w;
  }

  next(s: Settings): IdlePlan {
    const w = this.weights(s);
    const entries = Object.entries(w) as [IdleActivity, number][];
    const total = entries.reduce((sum, [, v]) => sum + v, 0);
    let roll = this.rand() * total;
    let activity: IdleActivity = "look";
    for (const [a, v] of entries) {
      if (v <= 0) continue;
      roll -= v;
      if (roll <= 0) {
        activity = a;
        break;
      }
    }
    this.history = [activity, ...this.history].slice(0, 3);
    return { activity, duration: this.durationFor(activity, s) };
  }

  note(activity: IdleActivity) {
    this.history = [activity, ...this.history].slice(0, 3);
  }

  private durationFor(a: IdleActivity, s: Settings): number {
    const k = 1 / Math.max(0.25, s.movementFrequency);
    const r = this.rand;
    switch (a) {
      case "look":
        return between(r, 3000, 7000) * k;
      case "sit":
        return between(r, 6000, 15000) * k;
      case "groom":
        return between(r, 4000, 8000);
      case "stretch":
        return 2800;
      case "lie":
        return between(r, 12000, 30000) * k;
      case "sleep":
        return between(r, 40000, 150000);
      case "play":
        return between(r, 15000, 35000);
      case "walk":
      case "dash":
        return 20000;
      case "hop":
        return 1500;
    }
  }
}
