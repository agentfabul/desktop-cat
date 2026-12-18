import { describe, expect, it } from "vitest";
import { AnimationController } from "../animations/animationController";
import { canTransition, groomPose, pose, runPose, standPose, walkPose } from "../animations/animationStates";
import { CursorFollower, CursorTracker } from "../behaviors/cursorFollower";
import { IdleBehavior } from "../behaviors/idleBehavior";
import { Jump } from "../behaviors/jumpBehavior";
import { MovementController, clampToDesktop, isOnScreen, monitorAt } from "../behaviors/movementController";
import { YarnPlay } from "../behaviors/yarnPlay";
import { sanitizeSettings } from "../services/settingsService";
import { CatState, type MonitorArea } from "../types/cat";
import { DEFAULT_SETTINGS } from "../types/settings";

const mon = (x: number, w: number, h: number, name = "m"): MonitorArea => ({
  name,
  scale: 1,
  bounds: { x, y: 0, w, h },
  work: { x, y: 0, w, h: h - 40 },
});

const margins = { left: 50, right: 50, top: 100, bottom: 0 };

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("state machine rules", () => {
  it("lets dragging interrupt anything but only the drop end it", () => {
    for (const s of Object.values(CatState)) expect(canTransition(s, CatState.DRAGGING, "user")).toBe(true);
    expect(canTransition(CatState.DRAGGING, CatState.IDLE, "user")).toBe(false);
    expect(canTransition(CatState.DRAGGING, CatState.IDLE, "system")).toBe(true);
  });

  it("finishes a jump before other states take over", () => {
    expect(canTransition(CatState.JUMPING, CatState.SLEEPING, "user")).toBe(false);
    expect(canTransition(CatState.JUMPING, CatState.IDLE, "system")).toBe(true);
  });

  it("blocks idle choices while a user command is locked in", () => {
    const a = new AnimationController(() => 0.5);
    expect(a.transition(CatState.SITTING, "user", 1000, 5000)).toBe(true);
    expect(a.transition(CatState.WALKING, "auto", 2000)).toBe(false);
    expect(a.transition(CatState.WALKING, "auto", 7000)).toBe(true);
  });

  it("cross-fades on pose changes but not inside the walk cycle", () => {
    const a = new AnimationController(() => 0.5);
    a.present(pose("stand"));
    expect(a.present(pose("sleep")).previous?.pose).toBe("stand");
    const b = new AnimationController(() => 0.5);
    b.present(walkPose(0, 10));
    expect(b.present(walkPose(0.6, 10)).previous).toBeNull();
    expect(b.present(standPose(0)).previous).toBeNull();
  });

  it("cross-fades when the cat turns around", () => {
    const a = new AnimationController(() => 0.5);
    a.present(pose("stand", { facing: 1 }));
    expect(a.present(pose("stand", { facing: -1 })).previous?.facing).toBe(1);
  });

  it("closes the eyes while blinking", () => {
    const a = new AnimationController(() => 0.5);
    a.blink();
    expect(a.present(pose("stand")).current.eyesClosed).toBe(true);
    a.update(0.3);
    expect(a.present(pose("stand")).current.eyesClosed).toBe(false);
  });
});

describe("gait poses", () => {
  it("steps through every frame of the walk cycle in order", () => {
    const seen = Array.from({ length: 10 }, (_, i) => walkPose(i / 10 + 0.01, 10).pose);
    expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => `step_${i}`));
    expect(walkPose(1.05, 10).pose).toBe("step_0");
    expect(walkPose(-0.05, 10).pose).toBe("step_9");
  });

  it("licks and washes while grooming, then rests", () => {
    const frames = new Set(Array.from({ length: 46 }, (_, i) => groomPose(i * 0.1).pose));
    for (const f of ["groom_0", "groom_1", "groom_2", "groom_3", "play"]) expect(frames.has(f as never)).toBe(true);
    expect(groomPose(0.6).eyesClosed).toBe(true);
  });

  it("uses the leap pose for the extended phase of a gallop", () => {
    expect(runPose(0.2).pose).not.toBe("leap");
    expect(runPose(0.8).pose).toBe("leap");
    expect(runPose(0.8).offsetY).toBeLessThan(0);
  });
});

describe("desktop bounds", () => {
  const monitors = [mon(0, 1920, 1080, "a"), mon(1920, 1280, 720, "b")];

  it("keeps a point inside the work area", () => {
    expect(clampToDesktop({ x: 500, y: 500 }, monitors, margins)).toEqual({ x: 500, y: 500 });
  });

  it("pulls an off-screen cat back to the nearest monitor", () => {
    const p = clampToDesktop({ x: -400, y: 2000 }, monitors, margins);
    expect(p).toEqual({ x: 50, y: 1040 });
    expect(isOnScreen(p, monitors, margins)).toBe(true);
  });

  it("handles the gap below a shorter second monitor", () => {
    const p = clampToDesktop({ x: 2500, y: 1000 }, monitors, margins);
    expect(isOnScreen(p, monitors, margins)).toBe(true);
  });

  it("puts the cat on the taskbar edge in bottom mode", () => {
    expect(clampToDesktop({ x: 500, y: 300 }, monitors, margins, true).y).toBe(1040);
  });

  it("finds the monitor under a point", () => {
    expect(monitorAt({ x: 2000, y: 10 }, monitors)?.name).toBe("b");
    expect(monitorAt({ x: 99999, y: 10 }, monitors)?.name).toBe("b");
  });
});

describe("movement", () => {
  it("accelerates smoothly and arrives without overshooting", () => {
    const m = new MovementController({ x: 0, y: 0 });
    m.moveTo({ x: 300, y: 0 }, 100);
    m.update(1 / 60, 600, 80);
    expect(m.speed()).toBeLessThan(20);
    for (let i = 0; i < 60 * 10 && !m.arrived; i++) m.update(1 / 60, 600, 80);
    expect(m.arrived).toBe(true);
    expect(m.pos.x).toBeCloseTo(300, 0);
    expect(m.travelled).toBeGreaterThan(290);
  });
});

describe("jump", () => {
  it("goes up through the air and lands on the target", () => {
    const j = new Jump({ x: 0, y: 500 }, { x: 200, y: 500 }, 80, "stand", 1);
    let minY = 500;
    const poses = new Set<string>();
    for (let i = 0; i < 120 && !j.done; i++) {
      const p = j.update(1 / 60);
      minY = Math.min(minY, p.y);
      poses.add(j.pose().pose);
    }
    expect(j.done).toBe(true);
    expect(minY).toBeLessThan(440);
    expect(j.update(0)).toEqual({ x: 200, y: 500 });
    expect([...poses]).toEqual(["stand", "leap", "walk_a"]);
  });
});

describe("settings", () => {
  it("fills defaults and clamps bad values", () => {
    const s = sanitizeSettings({ catSize: 9999, walkSpeed: "fast", roamArea: "moon", followCursor: true, extra: 1 });
    expect(s.catSize).toBe(220);
    expect(s.walkSpeed).toBe(DEFAULT_SETTINGS.walkSpeed);
    expect(s.roamArea).toBe("anywhere");
    expect(s.followCursor).toBe(true);
    expect("extra" in s).toBe(false);
  });

  it("survives garbage", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(42)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("idle behavior", () => {
  it("never repeats the same activity twice in a row", () => {
    const idle = new IdleBehavior(seeded(7));
    let prev = "";
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const a = idle.next(DEFAULT_SETTINGS).activity;
      expect(a).not.toBe(prev);
      prev = a;
      seen.add(a);
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });

  it("respects disabled behaviours", () => {
    const idle = new IdleBehavior(seeded(3));
    const s = { ...DEFAULT_SETTINGS, randomWalking: false, randomSleeping: false, randomPlaying: false };
    for (let i = 0; i < 300; i++) expect(["walk", "dash", "sleep", "play"]).not.toContain(idle.next(s).activity);
  });

  it("gets sleepier the longer it is awake", () => {
    const idle = new IdleBehavior(seeded(1));
    const fresh = idle.weights(DEFAULT_SETTINGS).sleep;
    idle.tick(1200, false);
    expect(idle.weights(DEFAULT_SETTINGS).sleep).toBeGreaterThan(fresh * 3);
  });
});

describe("cursor following", () => {
  it("chases, runs when far, stops close by and later sits", () => {
    const f = new CursorFollower();
    expect(f.decide({ x: 0, y: 0 }, { x: 300, y: 0 }, 0, 0, 100, 1)).toMatchObject({ mode: "chase", run: false });
    expect(f.decide({ x: 0, y: 0 }, { x: 900, y: 0 }, 0, 0, 100, 1).run).toBe(true);
    expect(f.decide({ x: 0, y: 0 }, { x: 300, y: 0 }, 5000, 0, 100, 1).run).toBe(true);
    expect(f.decide({ x: 0, y: 0 }, { x: 10, y: 0 }, 0, 1000, 100, 1).mode).toBe("watch");
    expect(f.decide({ x: 0, y: 0 }, { x: 10, y: 0 }, 0, 20000, 100, 1).mode).toBe("sit");
    expect(f.decide({ x: 0, y: 0 }, { x: 60, y: 0 }, 0, 20000, 100, 1).mode).toBe("sit");
    expect(f.decide({ x: 0, y: 0 }, { x: 200, y: 0 }, 0, 20000, 100, 1).mode).toBe("chase");
  });

  it("measures cursor speed", () => {
    const t = new CursorTracker(async () => ({ x: 0, y: 0 }));
    t.ingest({ x: 0, y: 0 }, 0);
    t.ingest({ x: 100, y: 0 }, 100);
    expect(t.speed).toBeGreaterThan(300);
    expect(t.lastMoveAt).toBe(100);
  });
});

describe("yarn play", () => {
  it("bats the ball, which rolls away and stays inside the limits", () => {
    const play = new YarnPlay(seeded(11));
    const cat = { x: 500, y: 500 };
    play.start(cat, 1, 100);
    const limits = { min: 300, max: 700 };
    let batted = false;
    for (let i = 0; i < 60 * 8; i++) {
      const intent = play.update(1 / 60, cat, 1, 100, 16, { x: 50, y: 0 }, limits, (p) => p);
      if (intent.kind === "move") {
        cat.x += Math.sign(intent.target.x - cat.x) * Math.min(Math.abs(intent.target.x - cat.x), 3);
      }
      if (Math.abs(play.ball.vx) > 50) batted = true;
      expect(play.ball.x).toBeGreaterThanOrEqual(limits.min);
      expect(play.ball.x).toBeLessThanOrEqual(limits.max);
    }
    expect(batted).toBe(true);
  });
});
