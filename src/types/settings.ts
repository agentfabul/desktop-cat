export type RoamArea = "anywhere" | "bottom";

export interface Settings {
  followCursor: boolean;
  lookAtCursor: boolean;
  randomWalking: boolean;
  randomSleeping: boolean;
  randomPlaying: boolean;
  autoIdle: boolean;
  walkSpeed: number;
  runSpeed: number;
  followSpeed: number;
  movementFrequency: number;
  catSize: number;
  animationSpeed: number;
  alwaysOnTop: boolean;
  roamArea: RoamArea;
  showZzz: boolean;
  clickThrough: boolean;
  startWithWindows: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  followCursor: false,
  lookAtCursor: true,
  randomWalking: true,
  randomSleeping: true,
  randomPlaying: true,
  autoIdle: true,
  walkSpeed: 70,
  runSpeed: 300,
  followSpeed: 1,
  movementFrequency: 1,
  catSize: 100,
  animationSpeed: 1,
  alwaysOnTop: true,
  roamArea: "anywhere",
  showZzz: true,
  clickThrough: false,
  startWithWindows: false,
};

export const SETTING_RANGES = {
  walkSpeed: { min: 30, max: 160, step: 5 },
  runSpeed: { min: 150, max: 600, step: 10 },
  followSpeed: { min: 0.5, max: 2, step: 0.1 },
  movementFrequency: { min: 0.25, max: 2, step: 0.05 },
  catSize: { min: 50, max: 220, step: 5 },
  animationSpeed: { min: 0.5, max: 2, step: 0.05 },
} as const satisfies Partial<Record<keyof Settings, { min: number; max: number; step: number }>>;
