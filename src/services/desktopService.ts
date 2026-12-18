import { invoke } from "@tauri-apps/api/core";
import { emitTo } from "@tauri-apps/api/event";
import {
  LogicalSize,
  PhysicalPosition,
  Window,
  availableMonitors,
  cursorPosition,
  getCurrentWindow,
} from "@tauri-apps/api/window";
import type { MonitorArea, Rect, Vec2 } from "../types/cat";
import type { CatCommand } from "../types/cat";

export const MENU_SIZE = { w: 212, h: 470 };

export interface MenuContext {
  following: boolean;
  sleeping: boolean;
  clickThrough: boolean;
  stateLabel: string;
}

export type MenuAction = CatCommand | "settings" | "exit" | "hide";

export class DesktopService {
  readonly win = getCurrentWindow();
  private lastPos = { x: NaN, y: NaN };
  private ignoring: boolean | null = null;
  private posInFlight = false;
  private queuedPos: Vec2 | null = null;

  async monitors(): Promise<MonitorArea[]> {
    const list = await availableMonitors();
    return list.map((m) => {
      const work = m.workArea ?? { position: m.position, size: m.size };
      return {
        name: m.name ?? "",
        scale: m.scaleFactor,
        bounds: { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height },
        work: { x: work.position.x, y: work.position.y, w: work.size.width, h: work.size.height },
      };
    });
  }

  cursor(): Promise<Vec2> {
    return cursorPosition().then((p) => ({ x: p.x, y: p.y }));
  }

  moveWindow(x: number, y: number) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (rx === this.lastPos.x && ry === this.lastPos.y) return;
    this.lastPos = { x: rx, y: ry };
    if (this.posInFlight) {
      this.queuedPos = { x: rx, y: ry };
      return;
    }
    this.sendPos(rx, ry);
  }

  private sendPos(x: number, y: number) {
    this.posInFlight = true;
    this.win
      .setPosition(new PhysicalPosition(x, y))
      .catch(() => undefined)
      .finally(() => {
        this.posInFlight = false;
        const q = this.queuedPos;
        this.queuedPos = null;
        if (q) this.sendPos(q.x, q.y);
      });
  }

  setLogicalSize(w: number, h: number) {
    return this.win.setSize(new LogicalSize(Math.round(w), Math.round(h)));
  }

  setIgnoreCursor(ignore: boolean) {
    if (this.ignoring === ignore) return;
    this.ignoring = ignore;
    this.win.setIgnoreCursorEvents(ignore).catch(() => {
      this.ignoring = null;
    });
  }

  show() {
    return this.win.show();
  }

  setAlwaysOnTop(on: boolean) {
    return this.win.setAlwaysOnTop(on);
  }

  async openMenu(catRect: Rect, monitor: MonitorArea | null, ctx: MenuContext) {
    const menu = await Window.getByLabel("menu");
    if (!menu) return;
    const scale = monitor?.scale ?? 1;
    const w = MENU_SIZE.w * scale;
    const h = MENU_SIZE.h * scale;
    const gap = 4 * scale;
    const work = monitor?.work ?? { x: 0, y: 0, w: 1e5, h: 1e5 };
    let x = catRect.x + catRect.w + gap;
    if (x + w > work.x + work.w) x = catRect.x - w - gap;
    x = Math.max(work.x, Math.min(work.x + work.w - w, x));
    let y = catRect.y + catRect.h / 2 - h / 2;
    y = Math.max(work.y, Math.min(work.y + work.h - h, y));
    await emitTo("menu", "menu-open", ctx);
    await menu.setPosition(new PhysicalPosition(Math.round(x), Math.round(y)));
    await menu.show();
    await menu.setFocus();
  }

  syncTray(follow: boolean, clickThrough: boolean) {
    return invoke("sync_tray", { follow, clickThrough }).catch(() => undefined);
  }
}

export const openSettingsWindow = () => invoke("open_settings");
export const quitApp = () => invoke("quit_app");
export const setCatVisible = (visible: boolean) => invoke("set_cat_visible", { visible });
