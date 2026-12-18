import type { PoseDraw, PoseName } from "../types/animation";
import type { Vec2 } from "../types/cat";
import { pose } from "../animations/animationStates";

type JumpPhase = "crouch" | "air" | "land";

const CROUCH = 0.17;
const LAND = 0.2;

export class Jump {
  phase: JumpPhase = "crouch";
  private t = 0;
  readonly airTime: number;
  readonly facing: number;

  constructor(
    readonly from: Vec2,
    readonly to: Vec2,
    private readonly height: number,
    private readonly takeoffPose: PoseName,
    facing: number,
  ) {
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    this.airTime = Math.min(0.8, 0.42 + d / (height * 9 + 1));
    this.facing = Math.abs(to.x - from.x) > 2 ? Math.sign(to.x - from.x) : facing;
  }

  get done() {
    return this.phase === "land" && this.t >= LAND;
  }

  update(dt: number): Vec2 {
    this.t += dt;
    if (this.phase === "crouch" && this.t >= CROUCH) {
      this.phase = "air";
      this.t -= CROUCH;
    }
    if (this.phase === "air" && this.t >= this.airTime) {
      this.phase = "land";
      this.t -= this.airTime;
    }
    if (this.phase === "crouch") return { ...this.from };
    if (this.phase === "land") return { ...this.to };
    const p = this.t / this.airTime;
    const ease = p;
    return {
      x: this.from.x + (this.to.x - this.from.x) * ease,
      y: this.from.y + (this.to.y - this.from.y) * ease - 4 * this.height * p * (1 - p),
    };
  }

  pose(): PoseDraw {
    const f = this.facing;
    if (this.phase === "crouch") {
      const k = Math.sin((Math.PI / 2) * Math.min(1, this.t / CROUCH));
      return pose(this.takeoffPose, { offsetY: 0.025 * k, scaleY: 1 - 0.035 * k, rotation: 0.03 * k, facing: f });
    }
    if (this.phase === "air") {
      const p = this.t / this.airTime;
      return pose("leap", { rotation: -0.16 + 0.3 * p, offsetY: -0.08, facing: f });
    }
    const k = 1 - Math.min(1, this.t / LAND);
    return pose("walk_a", { scaleY: 1 - 0.03 * k, offsetY: 0.01 * k, facing: f });
  }
}
