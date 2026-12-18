export enum CatState {
  IDLE = "IDLE",
  WALKING = "WALKING",
  RUNNING = "RUNNING",
  JUMPING = "JUMPING",
  PLAYING = "PLAYING",
  SITTING = "SITTING",
  LYING_DOWN = "LYING_DOWN",
  SLEEPING = "SLEEPING",
  FOLLOWING_CURSOR = "FOLLOWING_CURSOR",
  DRAGGING = "DRAGGING",
  GROOMING = "GROOMING",
  STRETCHING = "STRETCHING",
}

export interface Vec2 {
  x: number;
  y: number;
}

export type CatCommand =
  | "play"
  | "walk"
  | "run"
  | "jump"
  | "follow"
  | "sit"
  | "lie"
  | "sleep"
  | "wake"
  | "summon";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MonitorArea {
  name: string;
  scale: number;
  bounds: Rect;
  work: Rect;
}
