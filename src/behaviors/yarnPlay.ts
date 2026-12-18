import type { PoseDraw } from "../types/animation";
import type { Vec2 } from "../types/cat";
import { pose, sitPose } from "../animations/animationStates";

export type PlayIntent =
  | { kind: "move"; target: Vec2; run: boolean }
  | { kind: "pose"; pose: PoseDraw }
  | { kind: "jump"; target: Vec2 };

type PlayPhase = "approach" | "bat" | "watch";

export interface YarnBall {
  x: number;
  ground: number;
  z: number;
  vx: number;
  vz: number;
  angle: number;
}

export class YarnPlay {
  ball: YarnBall = { x: 0, ground: 0, z: 0, vx: 0, vz: 0, angle: 0 };
  phase: PlayPhase = "approach";
  alpha = 0;
  active = false;
  private t = 0;
  private watchFor = 1;
  private batAt = 0.5;
  private batted = false;
  private run = false;

  constructor(private readonly rand: () => number = Math.random) {}

  start(cat: Vec2, facing: number, catH: number) {
    this.active = true;
    this.ball = {
      x: cat.x + facing * catH * 1.1,
      ground: cat.y,
      z: catH * 0.5,
      vx: 0,
      vz: 0,
      angle: 0,
    };
    this.enter("watch");
    this.watchFor = 0.6;
  }

  stop() {
    this.active = false;
  }

  update(
    dt: number,
    cat: Vec2,
    facing: number,
    catH: number,
    radius: number,
    pawOffset: Vec2,
    limits: { min: number; max: number },
    clamp: (p: Vec2) => Vec2,
  ): PlayIntent {
    this.alpha = this.active ? Math.min(1, this.alpha + dt * 3) : Math.max(0, this.alpha - dt * 1.5);
    this.stepBall(dt, radius, limits, catH);
    if (!this.active) return { kind: "pose", pose: sitPose(this.t) };

    this.t += dt;
    const toBall = Math.sign(this.ball.x - cat.x) || facing;
    const batSpot: Vec2 = clamp({ x: this.ball.x - toBall * pawOffset.x, y: this.ball.ground });

    switch (this.phase) {
      case "approach": {
        const d = Math.abs(cat.x - batSpot.x) + Math.abs(cat.y - batSpot.y);
        if (d < catH * 0.06) {
          this.enter("bat");
          return { kind: "pose", pose: pose("play", { facing: toBall }) };
        }
        return { kind: "move", target: batSpot, run: this.run };
      }
      case "bat": {
        const k = this.t < this.batAt ? 0 : Math.min(1, (this.t - this.batAt) / 0.15);
        if (!this.batted && this.t >= this.batAt) {
          this.batted = true;
          const strength = catH * (0.9 + this.rand() * 1.8);
          this.ball.vx = toBall * strength;
          this.ball.vz = catH * (0.3 + this.rand() * 0.7);
        }
        if (this.t > this.batAt + 0.35) this.enter("watch");
        return {
          kind: "pose",
          pose: pose("play", {
            facing: toBall,
            rotation: 0.05 * Math.sin(Math.PI * k),
            offsetY: 0.01 * Math.sin(Math.PI * k),
          }),
        };
      }
      case "watch": {
        const rolling = Math.abs(this.ball.vx) > catH * 0.08 || this.ball.z > 0.5;
        if (!rolling && this.t > this.watchFor) {
          const dist = Math.abs(cat.x - batSpot.x);
          const r = this.rand();
          if (r < 0.25 && dist < catH * 2.2 && dist > catH * 0.3) {
            this.enter("bat");
            return { kind: "jump", target: batSpot };
          }
          if (r < 0.37) {
            this.enter("watch");
            this.watchFor = 0.8 + this.rand() * 1.6;
          } else {
            this.run = dist > catH * 1.4;
            this.enter("approach");
          }
        }
        return { kind: "pose", pose: { ...sitPose(this.t), facing: toBall } };
      }
    }
  }

  private enter(phase: PlayPhase) {
    this.phase = phase;
    this.t = 0;
    this.batted = false;
    this.batAt = 0.25 + this.rand() * 0.45;
    this.watchFor = 0.5 + this.rand() * 1.2;
  }

  private stepBall(dt: number, radius: number, limits: { min: number; max: number }, catH: number) {
    const b = this.ball;
    if (b.z > 0 || b.vz > 0) {
      b.vz -= catH * 6 * dt;
      b.z += b.vz * dt;
      if (b.z <= 0) {
        b.z = 0;
        b.vz = Math.abs(b.vz) > catH * 0.4 ? -b.vz * 0.35 : 0;
      }
    }
    b.vx *= Math.exp(-1.7 * dt);
    if (Math.abs(b.vx) < 1) b.vx = 0;
    b.x += b.vx * dt;
    if (b.x < limits.min) {
      b.x = limits.min;
      b.vx = Math.abs(b.vx) * 0.5;
    } else if (b.x > limits.max) {
      b.x = limits.max;
      b.vx = -Math.abs(b.vx) * 0.5;
    }
    b.angle += (b.vx * dt) / Math.max(1, radius);
  }
}
