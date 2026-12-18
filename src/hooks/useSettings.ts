import { useCallback, useEffect, useState } from "react";
import { loadSettings, resetSettings, subscribeSettings, updateSettings } from "../services/settingsService";
import type { Settings } from "../types/settings";

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings);

  useEffect(() => subscribeSettings(setSettings), []);

  const update = useCallback((patch: Partial<Settings>) => setSettings(updateSettings(patch)), []);
  const reset = useCallback(() => setSettings(resetSettings()), []);

  return { settings, update, reset };
}
