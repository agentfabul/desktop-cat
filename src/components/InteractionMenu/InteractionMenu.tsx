import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openSettingsWindow, quitApp, type MenuAction, type MenuContext } from "../../services/desktopService";
import "./InteractionMenu.css";

interface Item {
  action: MenuAction;
  label: string;
  hint?: string;
}

const GROUPS: Item[][] = [
  [
    { action: "play", label: "Play", hint: "Yarn ball" },
    { action: "walk", label: "Walk" },
    { action: "run", label: "Run" },
    { action: "jump", label: "Jump", hint: "Toward cursor" },
    { action: "follow", label: "Follow Cursor" },
  ],
  [
    { action: "sit", label: "Sit" },
    { action: "lie", label: "Lie Down" },
    { action: "sleep", label: "Sleep" },
    { action: "wake", label: "Wake Up" },
  ],
  [
    { action: "settings", label: "Settings" },
    { action: "exit", label: "Exit" },
  ],
];

const EMPTY: MenuContext = { following: false, sleeping: false, clickThrough: false, stateLabel: "" };

export default function InteractionMenu() {
  const [ctx, setCtx] = useState<MenuContext>(EMPTY);
  const listRef = useRef<HTMLDivElement>(null);
  const win = getCurrentWindow();

  const close = useCallback(() => {
    void win.hide();
  }, [win]);

  useEffect(() => {
    let disposed = false;
    const offs: (() => void)[] = [];
    const add = (p: Promise<() => void>) =>
      p.then((off) => (disposed ? off() : offs.push(off))).catch(() => undefined);
    add(
      win.listen<MenuContext>("menu-open", (e) => {
        setCtx(e.payload);
        requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>("button")?.focus());
      }),
    );
    add(
      win.onFocusChanged(({ payload: focused }) => {
        if (!focused) close();
      }),
    );
    return () => {
      disposed = true;
      offs.forEach((off) => off());
    };
  }, [win, close]);

  const run = async (action: MenuAction) => {
    close();
    if (action === "settings") await openSettingsWindow();
    else if (action === "exit") await quitApp();
    else await emitTo("cat", "menu-action", action);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  const isDisabled = (a: MenuAction) => (a === "wake" && !ctx.sleeping) || (a === "sleep" && ctx.sleeping);

  return (
    <div className="menu" role="menu" aria-label="Cat actions" ref={listRef} onKeyDown={onKeyDown}>
      {ctx.stateLabel && <div className="menu__status">{ctx.stateLabel}</div>}
      {GROUPS.map((group, gi) => (
        <div className="menu__group" key={group[0].action}>
          {gi > 0 && <div className="menu__sep" role="separator" />}
          {group.map((item) => {
            const checked = item.action === "follow" && ctx.following;
            return (
              <button
                key={item.action}
                type="button"
                role={item.action === "follow" ? "menuitemcheckbox" : "menuitem"}
                aria-checked={item.action === "follow" ? checked : undefined}
                className={`menu__item${item.action === "exit" ? " menu__item--danger" : ""}`}
                disabled={isDisabled(item.action)}
                onClick={() => void run(item.action)}
              >
                <span className="menu__check" aria-hidden="true">
                  {checked ? "✓" : ""}
                </span>
                <span className="menu__label">{item.label}</span>
                {item.hint && <span className="menu__hint">{item.hint}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
