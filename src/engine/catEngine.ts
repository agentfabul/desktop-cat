import atlasJson from "../assets/cat/cat-atlas.json";
import atlasUrl from "../assets/cat/cat-atlas.png";
import yarnUrl from "../assets/objects/yarn.png";
import { AnimationController } from "../animations/animationController";
import {
  STATE_RULES,
  dragPose,
  groomPose,
  liePose,
  runPose,
  sitPose,
  sleepPose,
  standPose,
  stretchPose,
  walkPose,
} from "../animations/animationStates";
import { SOURCE_STAND_HEIGHT, SpriteRenderer } from "../animations/spriteRenderer";
import { CursorFollower, CursorTracker } from "../behaviors/cursorFollower";
import { IdleBehavior, type IdleActivity } from "../behaviors/idleBehavior";
import { InteractionHandler } from "../behaviors/interactionHandler";
import { Jump } from "../behaviors/jumpBehavior";
import {
  MovementController,
  clampToDesktop,
  dist,
  isOnScreen,
  monitorAt,
  type BodyMargins,
} from "../behaviors/movementController";
import { YarnPlay } from "../behaviors/yarnPlay";
import { DesktopService, type MenuAction } from "../services/desktopService";
import { loadSettings, subscribeSettings, updateSettings } from "../services/settingsService";
import type { AtlasMeta, PoseDraw, PoseName, YarnDraw } from "../types/animation";
import { CatState, type CatCommand, type MonitorArea, type Vec2 } from "../types/cat";
import type { Settings } from "../types/settings";

const ATLAS = atlasJson as unknown as AtlasMeta;

const BASE_HEIGHT = 120;
const WINDOW_W = 2.7;
const WINDOW_H = 1.6;
const GROUND_PAD = 0.05;
const STRETCH_SECONDS = 2.8;
const POSITION_KEY = "desktop-cat.position.v1";

const AWAKE_STATIONARY = [CatState.IDLE, CatState.SITTING, CatState.GROOMING];
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class CatEngine {
  private readonly desktop = new DesktopService();
  private readonly anim = new AnimationController();
  private readonly idle = new IdleBehavior();
  private readonly cursor = new CursorTracker(() => this.desktop.cursor());
  private readonly follower = new CursorFollower();
  private readonly play = new YarnPlay();
  private move = new MovementController({ x: 0, y: 0 });
  private renderer!: SpriteRenderer;
  private input!: InteractionHandler;
  private settings: Settings = loadSettings();
  private monitors: MonitorArea[] = [];

  private dpr = 1;
  private catH = BASE_HEIGHT;
  private canvasW = 1;
  private canvasH = 1;
  private winPos: Vec2 = { x: 0, y: 0 };
  private facing = 1;

  private activityUntil = 0;
  private then: (() => void) | null = null;
  private onArrive: (() => void) | null = null;
  private jump: Jump | null = null;
  private afterJump: (() => void) | null = null;
  private pendingCommand: CatCommand | null = null;
  private drag: { grab: Vec2; lastX: number; swing: number } | null = null;
  private lookAroundAt = 0;
  private lastTurn = 0;
  private zzzTime = 0;

  private running = false;
  private rafId = 0;
  private timerId = 0;
  private lastTick = 0;
  private lastRender = 0;
  private lastSaved: Vec2 = { x: NaN, y: NaN };
  private lastSaveAt = 0;
  private disposers: (() => void)[] = [];
  private disposed = false;
  private started = false;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  async start() {
    const renderer = await SpriteRenderer.create(this.canvas, atlasUrl, yarnUrl, ATLAS);
    if (this.disposed) return renderer.dispose();
    this.renderer = renderer;
    this.monitors = await this.desktop.monitors();
    if (this.disposed) return;
    await this.applySize();
    if (this.disposed) return;
    this.measure();
    await this.renderer.whenReady();
    if (this.disposed) return;

    this.move = new MovementController(this.restorePosition());
    this.facing = Math.random() < 0.5 ? 1 : -1;
    this.activityUntil = performance.now() + 2500;
    this.placeWindow();

    this.input = new InteractionHandler(this.canvas, {
      onClick: (x, y) => this.onClick(x, y),
      onDoubleClick: () => this.onDoubleClick(),
      onDragStart: (x, y) => this.onDragStart(x, y),
      onDragEnd: () => this.onDragEnd(),
      onContextMenu: () => void this.openMenu(),
    });

    this.anim.onChange((next) => {
      this.then = null;
      this.onArrive = null;
      if (next !== CatState.PLAYING && next !== CatState.JUMPING) this.play.stop();
      if (next !== CatState.FOLLOWING_CURSOR) this.follower.reset();
      if (next === CatState.SLEEPING) this.zzzTime = 0;
    });

    const onResize = () => this.measure();
    window.addEventListener("resize", onResize);
    this.disposers.push(() => window.removeEventListener("resize", onResize));
    this.disposers.push(subscribeSettings((s) => this.applySettings(s)));
    const monitorTimer = window.setInterval(() => void this.refreshMonitors(), 8000);
    this.disposers.push(() => clearInterval(monitorTimer));
    const save = () => this.savePosition(true);
    window.addEventListener("beforeunload", save);
    this.disposers.push(() => window.removeEventListener("beforeunload", save));

    const unlisteners = await Promise.all([
      this.desktop.win.listen<MenuAction>("menu-action", (e) => this.onMenuAction(e.payload)),
      this.desktop.win.listen<string>("tray-action", (e) => this.onTrayAction(e.payload)),
      this.desktop.win.listen<boolean>("cat-visibility", (e) => this.setRunning(e.payload)),
    ]);
    this.disposers.push(...unlisteners);
    if (this.disposed) return this.releaseListeners();

    this.desktop.setIgnoreCursor(true);
    await this.desktop.setAlwaysOnTop(this.settings.alwaysOnTop);
    await this.desktop.show();
    if (this.disposed) return;
    this.started = true;
    void this.desktop.syncTray(this.settings.followCursor, this.settings.clickThrough);
    this.setRunning(true);
  }

  dispose() {
    if (this.disposed) return;
    this.setRunning(false);
    if (this.started) this.savePosition(true);
    this.disposed = true;
    this.input?.dispose();
    this.renderer?.dispose();
    this.releaseListeners();
  }

  private releaseListeners() {
    for (const d of this.disposers) d();
    this.disposers = [];
  }

  private setRunning(on: boolean) {
    if (on === this.running || (on && this.disposed)) return;
    this.running = on;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this.timerId);
    if (on) {
      this.lastTick = performance.now();
      this.rafId = requestAnimationFrame(this.frame);
    }
  }

  private frame = (t: number) => {
    this.rafId = 0;
    if (!this.running) return;
    const fps = this.currentFps();
    if (t - this.lastRender >= 1000 / fps - 2) {
      this.step(t);
      this.lastRender = t;
    }
    this.schedule();
  };

  private schedule() {
    const fps = this.currentFps();
    if (fps >= 45) {
      this.rafId = requestAnimationFrame(this.frame);
    } else {
      this.timerId = window.setTimeout(() => {
        this.rafId = requestAnimationFrame(this.frame);
      }, Math.max(0, 1000 / fps - 6));
    }
  }

  private currentFps() {
    const base = STATE_RULES[this.anim.state].fps;
    const moving = this.move.speed() > this.catH * 0.05 || this.play.alpha > 0;
    if (this.anim.is(CatState.FOLLOWING_CURSOR) && !moving) return 12;
    if (moving) return Math.max(base, 30);
    if (this.anim.fading) return Math.max(base, 24);
    return base;
  }

  private step(now: number) {
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const adt = dt * this.settings.animationSpeed;

    this.cursor.poll(now, this.pollInterval());
    this.anim.update(adt);
    this.idle.tick(dt, this.anim.is(CatState.SLEEPING));

    const pose = this.think(now, dt, adt);
    if (this.anim.state !== CatState.PLAYING && this.play.alpha > 0) this.stepPlayFade(adt);
    this.keepOnScreen();
    this.placeWindow();

    const shown = this.anim.present(pose);
    const anchor = this.anchorLocal();
    this.renderer.draw(anchor, this.catH, shown.current, shown.previous, shown.mix, this.yarnDraw(anchor), {
      active: this.anim.is(CatState.SLEEPING) && this.settings.showZzz,
      time: this.zzzTime,
    });
    this.updatePassThrough();
    this.savePosition(false, now);
  }

  private think(now: number, dt: number, adt: number): PoseDraw {
    const s = this.settings;
    const T = this.anim.stateTime;
    const st = this.anim.state;

    if (s.followCursor && this.anim.is(...AWAKE_STATIONARY) && now >= this.anim.userLockUntil) {
      const target = this.followTarget();
      if (target && dist(this.move.pos, target) > this.catH * 0.9) {
        this.setState(CatState.FOLLOWING_CURSOR, "auto", now);
      }
    }

    switch (st) {
      case CatState.IDLE: {
        if (now >= this.activityUntil && now >= this.anim.userLockUntil) this.chooseIdle(now);
        this.lookAround(now);
        return this.facePose(standPose(T));
      }
      case CatState.SITTING: {
        this.finishWhenDue(now);
        this.lookAtCursor(now);
        return this.facePose(sitPose(T));
      }
      case CatState.GROOMING:
        this.finishWhenDue(now);
        return this.facePose(groomPose(T));
      case CatState.STRETCHING:
        if (T >= STRETCH_SECONDS) this.finish(now);
        return this.facePose(stretchPose(T, STRETCH_SECONDS));
      case CatState.LYING_DOWN:
        this.finishWhenDue(now);
        return this.facePose(liePose(T));
      case CatState.SLEEPING:
        this.zzzTime += adt;
        this.finishWhenDue(now);
        return this.facePose(sleepPose(T));
      case CatState.WALKING:
      case CatState.RUNNING: {
        this.stepMove(dt);
        if (this.move.arrived) {
          const next = this.onArrive;
          this.onArrive = null;
          if (next) next();
          else this.toIdle(now);
        } else if (now >= this.activityUntil) {
          this.toIdle(now);
        }
        return this.gaitPose(T);
      }
      case CatState.FOLLOWING_CURSOR:
        return this.thinkFollow(now, dt, T);
      case CatState.JUMPING:
        return this.thinkJump(now, adt);
      case CatState.PLAYING:
        return this.thinkPlay(now, dt, adt);
      case CatState.DRAGGING:
        return this.thinkDrag(dt, T);
    }
  }

  private thinkFollow(now: number, dt: number, T: number): PoseDraw {
    const s = this.settings;
    const target = this.followTarget();
    if (!s.followCursor || !target) {
      this.toIdle(now);
      return this.facePose(standPose(T));
    }
    const d = this.follower.decide(this.move.pos, target, this.cursor.speed, now, this.catH, this.dpr);
    if (d.mode === "chase") {
      const speed = (d.run ? s.runSpeed : s.walkSpeed) * s.followSpeed * this.dpr;
      this.move.moveTo(d.target, speed);
      this.stepMove(dt);
      return this.gaitPose(T);
    }
    this.move.stop();
    this.stepMove(dt);
    if (this.move.speed() > s.walkSpeed * this.dpr * 0.12) return this.gaitPose(T);
    this.lookAtCursor(now, true);
    if (now - this.cursor.lastMoveAt > 15000 && s.autoIdle && now >= this.anim.userLockUntil) {
      this.chooseIdle(now, true);
    }
    return this.facePose(d.mode === "sit" ? sitPose(T) : standPose(T));
  }

  private thinkJump(now: number, adt: number): PoseDraw {
    const jump = this.jump;
    if (!jump) {
      this.setState(CatState.IDLE, "system", now);
      return this.facePose(standPose(0));
    }
    this.move.place(jump.update(adt));
    const p = jump.pose();
    if (jump.done) {
      this.facing = jump.facing;
      this.jump = null;
      const after = this.afterJump;
      this.afterJump = null;
      if (after) after();
      else this.toIdle(now);
      const pending = this.pendingCommand;
      this.pendingCommand = null;
      if (pending) this.command(pending);
    }
    return p;
  }

  private thinkPlay(now: number, dt: number, adt: number): PoseDraw {
    if (now >= this.activityUntil) {
      this.play.stop();
      this.toIdle(now);
      return this.facePose(sitPose(0));
    }
    const intent = this.stepPlay(adt);
    switch (intent.kind) {
      case "move": {
        const speed = (intent.run ? this.settings.runSpeed * 0.8 : this.settings.walkSpeed * 1.2) * this.dpr;
        this.move.moveTo(intent.target, speed);
        this.stepMove(dt);
        return this.gaitPose(this.anim.stateTime);
      }
      case "pose":
        this.move.place(this.move.pos);
        this.facing = intent.pose.facing;
        return intent.pose;
      case "jump":
        this.startJump(intent.target, 0.4, "play", () => this.setState(CatState.PLAYING, "system", now));
        return this.facePose(sitPose(0));
    }
  }

  private thinkDrag(dt: number, T: number): PoseDraw {
    const drag = this.drag;
    const c = this.cursor.pos;
    if (drag && c) {
      this.move.place({ x: c.x - drag.grab.x, y: c.y - drag.grab.y });
      const vx = dt > 0 ? (this.move.pos.x - drag.lastX) / dt : 0;
      drag.lastX = this.move.pos.x;
      const targetSwing = Math.max(-0.35, Math.min(0.35, (-vx / (this.catH * 12)) * this.facing));
      drag.swing += (targetSwing - drag.swing) * Math.min(1, dt * 8);
    }
    return this.facePose(dragPose(T, drag?.swing ?? 0));
  }

  private chooseIdle(now: number, stationaryOnly = false) {
    const s = this.settings;
    if (!s.autoIdle) {
      this.activityUntil = now + 5000;
      return;
    }
    let plan = this.idle.next(s);
    const moving: IdleActivity[] = ["walk", "dash", "play", "hop"];
    for (let i = 0; i < 6 && stationaryOnly && moving.includes(plan.activity); i++) plan = this.idle.next(s);
    if (stationaryOnly && moving.includes(plan.activity)) plan = { activity: "sit", duration: 8000 };
    this.startActivity(plan.activity, plan.duration, "auto", now);
  }

  private startActivity(activity: IdleActivity, duration: number, source: "auto" | "user", now: number) {
    const lock = source === "user" ? duration : 0;
    const H = this.catH;
    switch (activity) {
      case "look":
        if (this.setState(CatState.IDLE, source, now, lock)) this.activityUntil = now + duration;
        break;
      case "sit":
        this.timed(CatState.SITTING, duration, source, now);
        break;
      case "groom":
        this.timed(CatState.GROOMING, duration, source, now);
        break;
      case "stretch":
        this.timed(CatState.STRETCHING, STRETCH_SECONDS * 1000, source, now);
        break;
      case "lie":
        this.timed(CatState.LYING_DOWN, duration, source, now, () => this.wake(now));
        break;
      case "walk":
        this.goTo(this.randomNearby(2 * H, 8 * H), false, source, now);
        break;
      case "dash":
        this.goTo(this.randomNearby(6 * H, 14 * H), true, source, now);
        break;
      case "sleep":
        this.goToSleep(duration, source, now, source === "auto");
        break;
      case "play":
        this.startPlay(duration, source, now);
        break;
      case "hop":
        this.startJump({ x: this.move.pos.x + this.facing * H * 0.35, y: this.move.pos.y }, 0.45, "stand");
        break;
    }
  }

  private timed(state: CatState, ms: number, source: "auto" | "user" | "system", now: number, then?: () => void) {
    if (!this.setState(state, source, now, source === "user" ? ms : 0)) return false;
    this.move.place(this.move.pos);
    this.activityUntil = now + ms;
    this.then = then ?? null;
    return true;
  }

  private finishWhenDue(now: number) {
    if (now >= this.activityUntil) this.finish(now);
  }

  private finish(now: number) {
    const next = this.then;
    this.then = null;
    if (next) next();
    else this.toIdle(now);
  }

  private toIdle(now: number) {
    if (this.setState(CatState.IDLE, "system", now)) {
      this.move.place(this.move.pos);
      this.activityUntil = now + rand(1500, 4000);
    }
  }

  private goTo(target: Vec2, run: boolean, source: "auto" | "user", now: number, onArrive?: () => void) {
    const state = run ? CatState.RUNNING : CatState.WALKING;
    if (!this.setState(state, source, now, source === "user" ? 20000 : 0)) return;
    const speed = (run ? this.settings.runSpeed : this.settings.walkSpeed) * this.dpr;
    this.move.moveTo(this.clamp(target), speed);
    this.activityUntil = now + 30000;
    this.onArrive = onArrive ?? null;
  }

  private goToSleep(duration: number, source: "auto" | "user", now: number, findSpot: boolean) {
    const settle = () => {
      const t = performance.now();
      this.timed(CatState.LYING_DOWN, 1800, "system", t, () => {
        const t2 = performance.now();
        if (source === "user") this.anim.userLockUntil = t2 + duration;
        this.timed(CatState.SLEEPING, duration, "system", t2, () => this.wake(performance.now()));
      });
      if (source === "user") this.anim.userLockUntil = t + duration;
    };
    if (!findSpot) {
      if (this.setState(CatState.LYING_DOWN, source, now, duration)) settle();
      return;
    }
    const m = monitorAt(this.move.pos, this.monitors);
    if (!m) return settle();
    const spot = this.clamp({ x: this.move.pos.x + rand(-5, 5) * this.catH, y: m.work.y + m.work.h });
    if (dist(spot, this.move.pos) < this.catH * 0.5) return settle();
    this.goTo(spot, false, source, now, settle);
  }

  private wake(now: number) {
    this.anim.userLockUntil = 0;
    this.anim.blink();
    if (!this.timed(CatState.STRETCHING, STRETCH_SECONDS * 1000, "system", now)) this.toIdle(now);
  }

  private startPlay(duration: number, source: "auto" | "user", now: number) {
    if (!this.timed(CatState.PLAYING, duration, source, now)) return;
    this.play.start(this.move.pos, this.facing, this.catH);
    this.idle.note("play");
  }

  private stepPlay(adt: number) {
    const r = this.yarnRadius();
    const half = this.canvasW / 2 - r - 2;
    const m = monitorAt(this.move.pos, this.monitors);
    let min = this.move.pos.x - half;
    let max = this.move.pos.x + half;
    if (m) {
      min = Math.max(min, m.work.x + r);
      max = Math.min(max, m.work.x + m.work.w - r);
    }
    return this.play.update(adt, this.move.pos, this.facing, this.catH, r, this.pawOffset(), { min, max }, (p) =>
      this.clamp(p),
    );
  }

  private stepPlayFade(adt: number) {
    this.stepPlay(adt);
  }

  private startJump(target: Vec2, height: number, takeoff: PoseName, after?: () => void) {
    const now = performance.now();
    const to = this.clamp(target);
    const jump = new Jump({ ...this.move.pos }, to, this.catH * height, takeoff, this.facing);
    if (!this.setState(CatState.JUMPING, "system", now)) return false;
    this.jump = jump;
    this.afterJump = after ?? null;
    this.move.place(this.move.pos);
    return true;
  }

  private onClick(x: number, _y: number) {
    const now = performance.now();
    if (this.anim.is(CatState.SLEEPING, CatState.LYING_DOWN)) {
      this.wake(now);
      return;
    }
    this.faceToward(this.winPos.x + x, now, true);
    this.anim.blink();
    if (this.anim.is(CatState.IDLE)) this.activityUntil = Math.max(this.activityUntil, now + 2500);
  }

  private onDoubleClick() {
    const now = performance.now();
    if (this.anim.is(CatState.DRAGGING, CatState.JUMPING)) return;
    this.anim.userLockUntil = now + 1500;
    this.facing = -this.facing;
    this.startJump({ x: this.move.pos.x + this.facing * this.catH * 0.3, y: this.move.pos.y }, 0.6, "stand");
  }

  private onDragStart(x: number, y: number) {
    const now = performance.now();
    const anchor = this.anchorLocal();
    this.drag = { grab: { x: x - anchor.x, y: y - anchor.y }, lastX: this.move.pos.x, swing: 0 };
    this.jump = null;
    this.afterJump = null;
    this.setState(CatState.DRAGGING, "user", now);
    this.desktop.setIgnoreCursor(false);
  }

  private onDragEnd() {
    const now = performance.now();
    this.drag = null;
    this.setState(CatState.IDLE, "system", now);
    const pos = { ...this.move.pos };
    const safe = this.clamp(pos);
    if (dist(pos, safe) > 2) {
      this.startJump(safe, 0.05, "leap");
    } else {
      this.activityUntil = now + rand(2000, 4000);
    }
    this.anim.userLockUntil = now + 2000;
    this.savePosition(true);
  }

  private async openMenu() {
    const b = this.renderer.poseBounds();
    if (!b) return;
    const rect = { x: this.winPos.x + b.x, y: this.winPos.y + b.y, w: b.w, h: b.h };
    await this.desktop.openMenu(rect, monitorAt(this.move.pos, this.monitors), {
      following: this.settings.followCursor,
      sleeping: this.anim.is(CatState.SLEEPING, CatState.LYING_DOWN),
      clickThrough: this.settings.clickThrough,
      stateLabel: STATE_RULES[this.anim.state].label,
    });
  }

  private onMenuAction(action: MenuAction) {
    if (action === "settings" || action === "exit" || action === "hide") return;
    this.command(action);
  }

  private onTrayAction(action: string) {
    if (action === "follow") this.command("follow");
    else if (action === "summon") this.command("summon");
    else if (action === "click-through") updateSettings({ clickThrough: !this.settings.clickThrough });
  }

  command(cmd: CatCommand) {
    const now = performance.now();
    if (this.anim.is(CatState.JUMPING, CatState.DRAGGING)) {
      this.pendingCommand = cmd;
      return;
    }
    const H = this.catH;
    switch (cmd) {
      case "play":
        this.startPlay(rand(25000, 40000), "user", now);
        break;
      case "walk":
        this.goTo(this.randomNearby(3 * H, 8 * H), false, "user", now);
        break;
      case "run":
        this.goTo(this.randomNearby(8 * H, 16 * H), true, "user", now);
        break;
      case "jump": {
        const c = this.cursor.pos;
        const toCursor = c && dist(c, this.move.pos) < H * 4 && dist(c, this.move.pos) > H * 0.6;
        const target = toCursor ? { x: c.x, y: c.y + H * 0.3 } : { x: this.move.pos.x + this.facing * H * 0.6, y: this.move.pos.y };
        this.anim.userLockUntil = now + 1500;
        this.startJump(target, toCursor ? 0.55 : 0.6, "stand");
        break;
      }
      case "follow": {
        const on = !this.settings.followCursor;
        updateSettings({ followCursor: on });
        this.settings = { ...this.settings, followCursor: on };
        if (on) this.setState(CatState.FOLLOWING_CURSOR, "user", now);
        else this.toIdle(now);
        break;
      }
      case "sit":
        this.timed(CatState.SITTING, 20000, "user", now);
        break;
      case "lie":
        this.timed(CatState.LYING_DOWN, 45000, "user", now, () => this.wake(performance.now()));
        break;
      case "sleep":
        this.goToSleep(5 * 60 * 1000, "user", now, false);
        break;
      case "wake":
        if (this.anim.is(CatState.SLEEPING, CatState.LYING_DOWN)) this.wake(now);
        else {
          this.anim.userLockUntil = 0;
          this.toIdle(now);
        }
        break;
      case "summon": {
        const m = this.monitors[0];
        if (!m) break;
        const center = this.clamp({ x: m.work.x + m.work.w / 2, y: m.work.y + m.work.h * 0.6 });
        this.move.place(center);
        this.anim.blink();
        this.toIdle(now);
        this.savePosition(true);
        break;
      }
    }
  }

  private lookAround(now: number) {
    if (this.lookAtCursor(now)) return;
    if (now >= this.lookAroundAt) {
      if (Math.random() < 0.45) this.facing = -this.facing;
      this.lookAroundAt = now + rand(2000, 5000);
    }
  }

  private lookAtCursor(now: number, always = false): boolean {
    const c = this.cursor.pos;
    if (!c || !this.settings.lookAtCursor) return false;
    const near = dist(c, this.move.pos) < this.catH * 4;
    const recent = now - this.cursor.lastMoveAt < 3000;
    if (!always && !(near && recent)) return false;
    this.faceToward(c.x, now);
    return true;
  }

  private faceToward(x: number, now: number, force = false) {
    const dx = x - this.move.pos.x;
    if (Math.abs(dx) < this.catH * 0.15) return;
    const want = Math.sign(dx);
    if (want !== this.facing && (force || now - this.lastTurn > 450)) {
      this.facing = want;
      this.lastTurn = now;
    }
  }

  private stepMove(dt: number) {
    const H = this.catH;
    this.move.update(dt, H * 6, H * 0.8);
    if (Math.abs(this.move.vel.x) > H * 0.1) this.facing = Math.sign(this.move.vel.x);
  }

  private gaitPose(T: number): PoseDraw {
    const s = this.settings;
    const sp = this.move.speed();
    const walkV = s.walkSpeed * this.dpr;
    const runV = s.runSpeed * this.dpr;
    if (sp < walkV * 0.12) return this.facePose(standPose(T));
    if (sp > (walkV + runV) / 2) return this.facePose(runPose(this.move.travelled / (this.catH * 1.05)));
    const stride = (this.catH * ATLAS.cycles.walkStride) / SOURCE_STAND_HEIGHT;
    return this.facePose(walkPose(this.move.travelled / stride, ATLAS.cycles.walk));
  }

  private facePose(p: PoseDraw): PoseDraw {
    p.facing = this.facing;
    return p;
  }

  private followTarget(): Vec2 | null {
    const c = this.cursor.pos;
    if (!c) return null;
    return this.clamp({ x: c.x, y: c.y + this.catH * 0.35 });
  }

  private margins(): BodyMargins {
    const H = this.catH;
    return { left: H * 0.62, right: H * 0.62, top: H * 1.05, bottom: 0 };
  }

  private clamp(p: Vec2): Vec2 {
    return clampToDesktop(p, this.monitors, this.margins(), this.settings.roamArea === "bottom");
  }

  private keepOnScreen() {
    if (this.anim.is(CatState.DRAGGING, CatState.JUMPING)) return;
    const p = this.clamp(this.move.pos);
    if (Math.abs(p.x - this.move.pos.x) > 0.5 || Math.abs(p.y - this.move.pos.y) > 0.5) {
      this.move.pos = p;
      if (this.move.target) this.move.target = this.clamp(this.move.target);
    }
  }

  private randomNearby(minD: number, maxD: number): Vec2 {
    const a = Math.random() * Math.PI * 2;
    const d = rand(minD, maxD);
    const p = this.clamp({ x: this.move.pos.x + Math.cos(a) * d, y: this.move.pos.y + Math.sin(a) * d * 0.6 });
    if (dist(p, this.move.pos) < minD * 0.5) {
      return this.clamp({ x: this.move.pos.x - Math.cos(a) * d, y: this.move.pos.y - Math.sin(a) * d * 0.6 });
    }
    return p;
  }

  private anchorLocal(): Vec2 {
    return { x: this.canvasW / 2, y: this.canvasH - GROUND_PAD * this.catH };
  }

  private placeWindow() {
    const a = this.anchorLocal();
    this.winPos = { x: Math.round(this.move.pos.x - a.x), y: Math.round(this.move.pos.y - a.y) };
    this.desktop.moveWindow(this.winPos.x, this.winPos.y);
  }

  private async applySize() {
    const baseH = (BASE_HEIGHT * this.settings.catSize) / 100;
    await this.desktop.setLogicalSize(baseH * WINDOW_W, baseH * WINDOW_H).catch(() => undefined);
  }

  private measure() {
    this.dpr = window.devicePixelRatio || 1;
    this.canvasW = Math.max(1, Math.round(window.innerWidth * this.dpr));
    this.canvasH = Math.max(1, Math.round(window.innerHeight * this.dpr));
    this.renderer.resize(this.canvasW, this.canvasH);
    this.catH = ((BASE_HEIGHT * this.settings.catSize) / 100) * this.dpr;
    void this.renderer.setScale(this.catH / SOURCE_STAND_HEIGHT);
  }

  private pollInterval() {
    if (this.anim.is(CatState.DRAGGING)) return 0;
    const c = this.cursor.pos;
    const near = c && dist(c, this.move.pos) < Math.max(this.canvasW, this.canvasH) * 1.2;
    if (near || this.anim.is(CatState.FOLLOWING_CURSOR) || this.settings.followCursor) return 50;
    return this.anim.is(CatState.SLEEPING, CatState.LYING_DOWN) ? 300 : 150;
  }

  private updatePassThrough() {
    if (this.settings.clickThrough) return this.desktop.setIgnoreCursor(true);
    if (this.input.isDragging || this.anim.is(CatState.DRAGGING)) return this.desktop.setIgnoreCursor(false);
    const c = this.cursor.pos;
    if (!c) return;
    const lx = c.x - this.winPos.x;
    const ly = c.y - this.winPos.y;
    const inside = lx >= 0 && ly >= 0 && lx < this.canvasW && ly < this.canvasH;
    this.desktop.setIgnoreCursor(!(inside && this.renderer.hitTest(lx, ly)));
  }

  private yarnRadius() {
    return (ATLAS.yarn.w / 2) * this.renderer.pixelScale;
  }

  private pawOffset(): Vec2 {
    const f = ATLAS.frames.play;
    const s = this.renderer.pixelScale;
    const ballX = ATLAS.yarn.source.x + ATLAS.yarn.w / 2;
    return { x: (ballX - (f.source.x + f.anchorX)) * s, y: 0 };
  }

  private yarnDraw(anchor: Vec2): YarnDraw {
    const b = this.play.ball;
    const r = this.yarnRadius();
    return {
      visible: this.play.alpha > 0,
      x: anchor.x + (b.x - this.move.pos.x),
      y: anchor.y + (b.ground - this.move.pos.y) - r - b.z,
      angle: b.angle,
      alpha: this.play.alpha,
      trail: b.vx >= 0 ? 1 : -1,
    };
  }

  private setState(state: CatState, source: "auto" | "user" | "system", now: number, lockMs = 0) {
    return this.anim.transition(state, source, now, lockMs);
  }

  private applySettings(next: Settings) {
    const prev = this.settings;
    this.settings = next;
    const now = performance.now();
    if (next.catSize !== prev.catSize) void this.applySize();
    if (next.alwaysOnTop !== prev.alwaysOnTop) void this.desktop.setAlwaysOnTop(next.alwaysOnTop);
    if (next.followCursor !== prev.followCursor || next.clickThrough !== prev.clickThrough) {
      void this.desktop.syncTray(next.followCursor, next.clickThrough);
    }
    if (!next.followCursor && this.anim.is(CatState.FOLLOWING_CURSOR)) this.toIdle(now);
    if (next.roamArea === "bottom" && prev.roamArea !== "bottom" && !this.anim.is(CatState.DRAGGING)) {
      this.startJump(this.clamp(this.move.pos), 0.1, "stand");
    }
  }

  private async refreshMonitors() {
    try {
      const list = await this.desktop.monitors();
      if (JSON.stringify(list) === JSON.stringify(this.monitors)) return;
      this.monitors = list;
      if (!isOnScreen(this.move.pos, this.monitors, this.margins())) {
        this.move.place(this.clamp(this.move.pos));
      }
    } catch {
    }
  }

  private restorePosition(): Vec2 {
    try {
      const raw = localStorage.getItem(POSITION_KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<Vec2>;
        if (typeof p.x === "number" && typeof p.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          return this.clamp({ x: p.x, y: p.y });
        }
      }
    } catch {
    }
    const m = this.monitors[0];
    if (!m) return { x: 400, y: 400 };
    return this.clamp({ x: m.work.x + m.work.w - this.catH * 3, y: m.work.y + m.work.h });
  }

  private savePosition(force: boolean, now = performance.now()) {
    if (!force && (now - this.lastSaveAt < 4000 || this.anim.is(CatState.DRAGGING, CatState.JUMPING))) return;
    this.lastSaveAt = now;
    const p = this.move.pos;
    if (Math.abs(p.x - this.lastSaved.x) < 3 && Math.abs(p.y - this.lastSaved.y) < 3) return;
    this.lastSaved = { ...p };
    localStorage.setItem(POSITION_KEY, JSON.stringify({ x: Math.round(p.x), y: Math.round(p.y) }));
  }
}
