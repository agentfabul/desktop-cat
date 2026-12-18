import { CatState } from "../types/cat";
import type { GroomPose, PoseDraw, PoseName } from "../types/animation";

export type TransitionSource = "user" | "auto" | "system";

export interface StateRule {
  fps: number;
  label: string;
}

export const STATE_RULES: Record<CatState, StateRule> = {
  [CatState.IDLE]: { fps: 15, label: "Looking around" },
  [CatState.WALKING]: { fps: 30, label: "Walking" },
  [CatState.RUNNING]: { fps: 40, label: "Running" },
  [CatState.JUMPING]: { fps: 50, label: "Jumping" },
  [CatState.PLAYING]: { fps: 30, label: "Playing" },
  [CatState.SITTING]: { fps: 10, label: "Sitting" },
  [CatState.LYING_DOWN]: { fps: 8, label: "Lying down" },
  [CatState.SLEEPING]: { fps: 8, label: "Sleeping" },
  [CatState.FOLLOWING_CURSOR]: { fps: 30, label: "Following the cursor" },
  [CatState.DRAGGING]: { fps: 60, label: "Being carried" },
  [CatState.GROOMING]: { fps: 15, label: "Grooming" },
  [CatState.STRETCHING]: { fps: 24, label: "Stretching" },
};

export function canTransition(from: CatState, to: CatState, source: TransitionSource): boolean {
  if (to === CatState.DRAGGING) return source === "user";
  if (from === CatState.DRAGGING) return source === "system";
  if (from === CatState.JUMPING) return source === "system";
  return true;
}

const TAU = Math.PI * 2;

export function pose(name: PoseName, extra: Partial<PoseDraw> = {}): PoseDraw {
  return {
    pose: name,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    eyesClosed: false,
    facing: 1,
    cycle: false,
    ...extra,
  };
}

const breathe = (t: number, period: number, depth: number) => 1 + depth * Math.sin((TAU * t) / period);

export function standPose(t: number): PoseDraw {
  return pose("stand", { scaleY: breathe(t, 3.2, 0.006), cycle: true });
}

export function walkPose(phase: number, frames: number): PoseDraw {
  const p = phase - Math.floor(phase);
  const index = Math.floor(p * frames) % frames;
  return pose(`step_${index}`, {
    offsetY: -0.006 * (1 - Math.cos(4 * Math.PI * p)),
    rotation: 0.006 * Math.sin(TAU * p),
    cycle: true,
  });
}

export function runPose(phase: number): PoseDraw {
  const stride = Math.floor(phase);
  const frac = phase - stride;
  if (frac < 0.42) {
    return pose(stride % 2 === 0 ? "walk_b" : "walk_a", {
      offsetY: -0.01 * Math.sin((Math.PI * frac) / 0.42),
      rotation: 0.03,
      cycle: true,
    });
  }
  const air = (frac - 0.42) / 0.58;
  return pose("leap", {
    offsetY: -0.07 - 0.08 * Math.sin(Math.PI * air),
    rotation: -0.06 + 0.1 * air,
    cycle: true,
  });
}

export function sitPose(t: number): PoseDraw {
  return pose("play", { scaleY: breathe(t, 3.4, 0.006) });
}

const GROOM_LOOP = 4.6;

function groomFrame(t: number): { name: PoseName; closed: boolean } {
  const u = t % GROOM_LOOP;
  if (u < 0.35) return { name: "groom_0", closed: false };
  if (u < 2.15) {
    const lick = Math.floor((u - 0.35) / 0.2) % 2 === 1;
    return { name: lick ? "groom_2" : "groom_1", closed: lick };
  }
  if (u < 3.35) {
    const wash = Math.floor((u - 2.15) / 0.3) % 2 === 0;
    return { name: wash ? "groom_3" : "groom_1", closed: true };
  }
  if (u < 3.7) return { name: "groom_0", closed: false };
  return { name: "play", closed: false };
}

export function groomPose(t: number): PoseDraw {
  const f = groomFrame(t);
  return pose(f.name as GroomPose | "play", {
    scaleY: breathe(t, 3.4, 0.005),
    eyesClosed: f.closed,
    cycle: t > 0.2,
  });
}

export function stretchPose(t: number, duration: number): PoseDraw {
  const p = Math.min(1, t / duration);
  const lean = p < 0.3 ? p / 0.3 : p > 0.75 ? (1 - p) / 0.25 : 1;
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * lean);
  return pose(lean > 0.15 ? "walk_a" : "stand", {
    rotation: 0.07 * eased,
    offsetY: 0.02 * eased,
    eyesClosed: lean > 0.6,
  });
}

export function liePose(t: number): PoseDraw {
  return pose("sleep", { scaleY: breathe(t, 3.6, 0.01) });
}

export function sleepPose(t: number): PoseDraw {
  return pose("sleep", { scaleY: breathe(t, 4.4, 0.015), scaleX: breathe(t, 4.4, 0.004) });
}

export function dragPose(t: number, swing: number): PoseDraw {
  return pose("leap", { rotation: swing + 0.04 * Math.sin(TAU * t * 0.9), offsetY: 0.05 });
}
