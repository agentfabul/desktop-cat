import { emit, listen } from "@tauri-apps/api/event";
import { DEFAULT_SETTINGS, SETTING_RANGES, type Settings } from "../types/settings";

const STORAGE_KEY = "desktop-cat.settings.v1";
const CHANGE_EVENT = "settings-changed";

type Listener = (settings: Settings) => void;

export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const def = DEFAULT_SETTINGS[key];
    const value = src[key];
    if (typeof def === "boolean" && typeof value === "boolean") {
      (out as unknown as Record<string, unknown>)[key] = value;
    } else if (typeof def === "number" && typeof value === "number" && Number.isFinite(value)) {
      const range = (SETTING_RANGES as Record<string, { min: number; max: number }>)[key];
      (out as unknown as Record<string, unknown>)[key] = range
        ? Math.min(range.max, Math.max(range.min, value))
        : value;
    } else if (key === "roamArea" && (value === "anywhere" || value === "bottom")) {
      out.roamArea = value;
    }
  }
  return out;
}

export function loadSettings(): Settings {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return sanitizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: Settings): Settings {
  const clean = sanitizeSettings(next);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  void emit(CHANGE_EVENT, clean).catch(() => undefined);
  return clean;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  return saveSettings({ ...loadSettings(), ...patch });
}

export function resetSettings(): Settings {
  return saveSettings({ ...DEFAULT_SETTINGS });
}

export function subscribeSettings(listener: Listener): () => void {
  let last = JSON.stringify(loadSettings());
  const deliver = (s: Settings) => {
    const text = JSON.stringify(s);
    if (text === last) return;
    last = text;
    listener(s);
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) deliver(loadSettings());
  };
  window.addEventListener("storage", onStorage);
  let unlisten: (() => void) | null = null;
  let disposed = false;
  listen<unknown>(CHANGE_EVENT, (e) => deliver(sanitizeSettings(e.payload)))
    .then((fn) => (disposed ? fn() : (unlisten = fn)))
    .catch(() => undefined);
  return () => {
    disposed = true;
    window.removeEventListener("storage", onStorage);
    unlisten?.();
  };
}
