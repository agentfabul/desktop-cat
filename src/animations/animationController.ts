import { CatState } from "../types/cat";
import type { PoseDraw } from "../types/animation";
import { canTransition, type TransitionSource } from "./animationStates";

const CROSSFADE_SECONDS = 0.18;

export interface PresentedPose {
  current: PoseDraw;
  previous: PoseDraw | null;
  mix: number;
}

type StateListener = (state: CatState, previous: CatState) => void;

export class AnimationController {
  state: CatState = CatState.IDLE;
  stateTime = 0;
  userLockUntil = 0;

  private listeners = new Set<StateListener>();
  private shown: PoseDraw | null = null;
  private fadeFrom: PoseDraw | null = null;
  private fade = 1;
  private nextBlink = 2;
  private blinkLeft = 0;
  private doubleBlink = false;
  private clock = 0;

  constructor(private readonly rand: () => number = Math.random) {}

  onChange(fn: StateListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  is(...states: CatState[]) {
    return states.includes(this.state);
  }

  transition(to: CatState, source: TransitionSource, now: number, lockMs = 0): boolean {
    if (to === this.state) {
      if (source === "user" && lockMs > 0) this.userLockUntil = now + lockMs;
      return true;
    }
    if (!canTransition(this.state, to, source)) return false;
    if (source === "auto" && now < this.userLockUntil) return false;
    const prev = this.state;
    this.state = to;
    this.stateTime = 0;
    if (source === "user") this.userLockUntil = now + lockMs;
    for (const fn of this.listeners) fn(to, prev);
    return true;
  }

  update(dt: number) {
    this.clock += dt;
    this.stateTime += dt;
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / CROSSFADE_SECONDS);

    if (this.blinkLeft > 0) {
      this.blinkLeft -= dt;
      if (this.blinkLeft <= 0 && this.doubleBlink) {
        this.doubleBlink = false;
        this.nextBlink = 0.12;
      }
    } else {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) {
        this.blinkLeft = 0.13;
        this.doubleBlink = this.rand() < 0.2;
        this.nextBlink = 2.2 + this.rand() * 4;
      }
    }
  }

  blink() {
    this.blinkLeft = 0.15;
  }

  get fading() {
    return this.fade < 1;
  }

  get blinking() {
    return this.blinkLeft > 0;
  }

  present(next: PoseDraw): PresentedPose {
    const shown = this.shown;
    const turned = shown !== null && shown.facing !== next.facing;
    if (shown && (turned || (shown.pose !== next.pose && !(shown.cycle && next.cycle)))) {
      this.fadeFrom = shown;
      this.fade = 0;
    }
    const current = { ...next, eyesClosed: next.eyesClosed || this.blinking };
    this.shown = next;
    if (this.fade >= 1) this.fadeFrom = null;
    return { current, previous: this.fadeFrom, mix: this.fade };
  }
}
