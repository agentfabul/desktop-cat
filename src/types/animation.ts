export type PoseName = "walk_a" | "walk_b" | "leap" | "sleep" | "play" | "stand";

export interface EyeSpot {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
  source: { x: number; y: number };
  eyes: EyeSpot[];
}

export interface AtlasMeta {
  image: string;
  frames: Record<PoseName, FrameRect>;
  yarn: { w: number; h: number; source: { x: number; y: number } };
}

export interface PoseDraw {
  pose: PoseName;
  offsetX: number;
  offsetY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  eyesClosed: boolean;
  facing: number;
  cycle: boolean;
}

export interface YarnDraw {
  visible: boolean;
  x: number;
  y: number;
  angle: number;
  alpha: number;
  trail: number;
}

export interface ZzzDraw {
  active: boolean;
  time: number;
}
