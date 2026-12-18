import { useEffect, useId, useState, type ReactNode } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { disable as disableAutostart, enable as enableAutostart, isEnabled as autostartEnabled } from "@tauri-apps/plugin-autostart";
import { useSettings } from "../../hooks/useSettings";
import { quitApp, setCatVisible } from "../../services/desktopService";
import { SETTING_RANGES, type RoamArea, type Settings } from "../../types/settings";
import "./SettingsPanel.css";

type NumericKey = keyof typeof SETTING_RANGES;
type BooleanKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

interface RowProps {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}

function Toggle({
  k,
  label,
  hint,
  settings,
  update,
  onToggle,
}: RowProps & { k: BooleanKey; label: string; hint?: string; onToggle?: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="row">
      <label htmlFor={id} className="row__text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={settings[k]}
        onChange={(e) => (onToggle ? onToggle(e.target.checked) : update({ [k]: e.target.checked } as Partial<Settings>))}
      />
    </div>
  );
}

function Slider({
  k,
  label,
  format,
  settings,
  update,
}: RowProps & { k: NumericKey; label: string; format: (v: number) => string }) {
  const id = useId();
  const r = SETTING_RANGES[k];
  return (
    <div className="row row--slider">
      <label htmlFor={id} className="row__text">
        <span>{label}</span>
      </label>
      <output htmlFor={id}>{format(settings[k])}</output>
      <input
        id={id}
        type="range"
        min={r.min}
        max={r.max}
        step={r.step}
        value={settings[k]}
        onChange={(e) => update({ [k]: Number(e.target.value) } as Partial<Settings>)}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel__section">
      <h2>{title}</h2>
      <div className="panel__card">{children}</div>
    </section>
  );
}

export default function SettingsPanel() {
  const { settings, update, reset } = useSettings();
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    autostartEnabled()
      .then((on) => {
        if (on !== settings.startWithWindows) update({ startWithWindows: on });
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  const setAutostart = async (on: boolean) => {
    setAutostartError(null);
    try {
      if (on) await enableAutostart();
      else await disableAutostart();
      update({ startWithWindows: await autostartEnabled() });
    } catch (err) {
      setAutostartError(`Could not change start-up setting: ${String(err)}`);
    }
  };

  const row = { settings, update };
  const roamId = useId();
  const px = (v: number) => `${Math.round(v)} px/s`;
  const times = (v: number) => `${v.toFixed(2)}×`;

  return (
    <main className="panel">
      <header className="panel__header">
        <h1>Desktop Cat</h1>
        <p>Changes apply right away and are saved on this PC.</p>
      </header>

      <Section title="Behavior">
        <Toggle {...row} k="followCursor" label="Follow the cursor" hint="Walks or runs after your pointer" />
        <Toggle {...row} k="lookAtCursor" label="Look at the cursor" hint="Turns toward the pointer when it is near" />
        <Toggle {...row} k="autoIdle" label="Automatic idle behavior" hint="Lets the cat decide what to do on its own" />
        <Toggle {...row} k="randomWalking" label="Random walking" />
        <Toggle {...row} k="randomSleeping" label="Random naps" />
        <Toggle {...row} k="randomPlaying" label="Random playing" />
      </Section>

      <Section title="Movement">
        <Slider {...row} k="walkSpeed" label="Walking speed" format={px} />
        <Slider {...row} k="runSpeed" label="Running speed" format={px} />
        <Slider {...row} k="followSpeed" label="Cursor-following speed" format={times} />
        <Slider {...row} k="movementFrequency" label="Movement frequency" format={times} />
      </Section>

      <Section title="Appearance">
        <Slider {...row} k="catSize" label="Cat size" format={(v) => `${Math.round(v)}%`} />
        <Slider {...row} k="animationSpeed" label="Animation speed" format={times} />
        <Toggle {...row} k="alwaysOnTop" label="Always on top" hint="Keep the cat above other windows" />
        <Toggle {...row} k="showZzz" label="Show Zzz while sleeping" />
        <Toggle {...row} k="clickThrough" label="Click-through" hint="Mouse ignores the cat. Turn off from the tray icon." />
        <div className="row">
          <label htmlFor={roamId} className="row__text">
            <span>Desktop position</span>
            <small>Where the cat may roam</small>
          </label>
          <select
            id={roamId}
            value={settings.roamArea}
            onChange={(e) => update({ roamArea: e.target.value as RoamArea })}
          >
            <option value="anywhere">Anywhere on screen</option>
            <option value="bottom">Along the taskbar</option>
          </select>
        </div>
        <div className="row">
          <span className="row__text">
            <span>Lost the cat?</span>
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              void setCatVisible(true);
              void emitTo("cat", "menu-action", "summon");
              setNotice("The cat is back in the middle of your main screen.");
            }}
          >
            Bring to center
          </button>
        </div>
      </Section>

      <Section title="System">
        <Toggle {...row} k="startWithWindows" label="Start with Windows" onToggle={(on) => void setAutostart(on)} />
        {autostartError && <p className="panel__error" role="alert">{autostartError}</p>}
        <div className="row">
          <span className="row__text">
            <span>Minimize to system tray</span>
            <small>Click the tray icon to bring the cat back</small>
          </span>
          <button type="button" className="btn" onClick={() => void setCatVisible(false)}>
            Hide cat
          </button>
        </div>
        <div className="row">
          <span className="row__text">
            <span>Reset settings</span>
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              reset();
              void disableAutostart().catch(() => undefined);
              setNotice("Settings restored to defaults.");
            }}
          >
            Reset
          </button>
        </div>
        <div className="row">
          <span className="row__text">
            <span>Exit application</span>
          </span>
          <button type="button" className="btn btn--danger" onClick={() => void quitApp()}>
            Exit
          </button>
        </div>
      </Section>

      <div className="panel__toast" role="status" aria-live="polite">
        {notice}
      </div>
    </main>
  );
}
