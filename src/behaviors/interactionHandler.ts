export interface InteractionCallbacks {
  onClick(x: number, y: number): void;
  onDoubleClick(x: number, y: number): void;
  onDragStart(x: number, y: number): void;
  onDragEnd(): void;
  onContextMenu(x: number, y: number): void;
}

const DRAG_THRESHOLD_CSS_PX = 5;

export class InteractionHandler {
  private down: { x: number; y: number; sx: number; sy: number; id: number } | null = null;
  private dragging = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly el: HTMLElement,
    private readonly cb: InteractionCallbacks,
  ) {
    const opts = { signal: this.abort.signal };
    el.addEventListener("pointerdown", this.onDown, opts);
    el.addEventListener("pointermove", this.onMove, opts);
    el.addEventListener("pointerup", this.onUp, opts);
    el.addEventListener("pointercancel", this.onCancel, opts);
    el.addEventListener("lostpointercapture", this.onCancel, opts);
    el.addEventListener("dblclick", this.onDbl, opts);
    el.addEventListener("contextmenu", this.onContext, opts);
  }

  get isDragging() {
    return this.dragging;
  }

  dispose() {
    this.abort.abort();
  }

  private local(e: MouseEvent) {
    const dpr = window.devicePixelRatio || 1;
    return { x: e.clientX * dpr, y: e.clientY * dpr };
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = this.local(e);
    this.down = { ...p, sx: e.screenX, sy: e.screenY, id: e.pointerId };
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (!this.down || this.dragging || e.pointerId !== this.down.id) return;
    const moved = Math.hypot(e.screenX - this.down.sx, e.screenY - this.down.sy);
    if (moved >= DRAG_THRESHOLD_CSS_PX) {
      this.dragging = true;
      this.cb.onDragStart(this.down.x, this.down.y);
    }
  };

  private onUp = (e: PointerEvent) => {
    if (!this.down || e.pointerId !== this.down.id) return;
    const { x, y } = this.down;
    this.down = null;
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    if (this.dragging) {
      this.dragging = false;
      this.cb.onDragEnd();
    } else {
      this.cb.onClick(x, y);
    }
  };

  private onCancel = () => {
    if (!this.down) return;
    this.down = null;
    if (this.dragging) {
      this.dragging = false;
      this.cb.onDragEnd();
    }
  };

  private onDbl = (e: MouseEvent) => {
    const p = this.local(e);
    this.cb.onDoubleClick(p.x, p.y);
  };

  private onContext = (e: MouseEvent) => {
    e.preventDefault();
    const p = this.local(e);
    this.cb.onContextMenu(p.x, p.y);
  };
}
