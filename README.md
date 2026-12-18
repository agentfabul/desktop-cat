# Desktop Cat

A black-and-white tuxedo cat that lives on your Windows 10/11 desktop. It walks, runs, jumps, plays with a red yarn ball, follows your cursor, sits, lies down, grooms, stretches and sleeps — drawn entirely from your original watercolor artwork.

Built with Tauri 2 (Rust), React 19, TypeScript and HTML5 Canvas.

## Download and install

1. Open the [latest release](https://github.com/agentfabul/desktop-cat/releases/latest).
2. Download **`DesktopCat_1.1.0_x64-setup.exe`** and run it. It installs for your user only, so no admin rights are needed.
3. Windows SmartScreen may say "Windows protected your PC" because the app is not code-signed. Click **More info → Run anyway**.
4. The cat appears on your desktop and a cat icon is added to the system tray.

Prefer no installer? Download **`desktop-cat.exe`** from the same release and run it directly (requires the Microsoft Edge WebView2 Runtime, which Windows 10/11 already include).

To uninstall, use **Settings → Apps → Installed apps → Desktop Cat → Uninstall**.

## Where the build output goes

After building from source (see below), the installer is at:

```
src-tauri\target\release\bundle\nsis\Desktop Cat_1.1.0_x64-setup.exe
```

It installs for the current user only (no admin rights needed). The portable executable is `src-tauri\target\release\desktop-cat.exe`.

## Using the cat

| Action | What happens |
|---|---|
| Left-click the cat | It looks toward the cursor and blinks (wakes it if asleep) |
| Double-click | Playful jump, turning around mid-air |
| Drag | Pick it up and carry it; it lands where you drop it |
| Move the cursor near it | It turns to look at the cursor |
| Move the cursor far away | Follows it, if "Follow the cursor" is on |
| Right-click | Menu: Play, Walk, Run, Jump, Follow Cursor, Sit, Lie Down, Sleep, Wake Up, Settings, Exit |
| Tray icon (left-click) | Shows the cat again |
| Tray icon (right-click) | Show/hide, Follow cursor, Click-through, Bring cat to screen center, Settings, Exit |

Only the painted cat catches the mouse; the transparent area around it lets clicks pass through to the desktop. With **Click-through** on, the cat ignores the mouse entirely; turn it off again from the tray icon.

Settings (behaviour, speeds, size, animation speed, always-on-top, roam area, start with Windows, reset) are saved locally and apply immediately.

## Build from source

Requirements (one-time):

```powershell
winget install --id Rustlang.Rustup
```

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

Node.js 20 or newer is also required. Then, in this folder:

```powershell
npm install
```

```powershell
npm run app:dev
```

```powershell
npm run app:build
```

Other scripts:

```powershell
npm test
```

```powershell
npm run typecheck
```

```powershell
npm run sprites
```

`npm run sprites` re-cuts `art-source/tuxedo-cat-sheet.webp` into `src/assets/cat/cat-atlas.png` and then builds the walking and grooming frames (needs Python with Pillow and NumPy).

## How it works

- **Window**: one small transparent, borderless, always-on-top, non-focusable window that travels with the cat. Pixel-accurate hit testing toggles click-through so only the cat is clickable.
- **Artwork**: `tools/slice_sprites.py` removes the paper background, separates the yarn ball from the play pose, finds the eyes for blinking, and packs the six poses into an atlas with ground anchors so every pose shares one scale and floor line.
- **Walking and grooming**: `tools/rig_frames.py` cuts the legs, tail, head and front paw out of the original painting and turns them at the hips, shoulders, neck and elbow. That makes a 10-frame walk cycle where the feet stay planted while the body moves forward, and a grooming loop where the cat licks its paw and washes its face. The gaps the moved parts leave are filled from the surrounding fur.
- **Animation**: a finite state machine (`IDLE, WALKING, RUNNING, JUMPING, PLAYING, SITTING, LYING_DOWN, SLEEPING, FOLLOWING_CURSOR, DRAGGING, GROOMING, STRETCHING`) with conflict rules, cross-fades between poses and when turning, blinking, breathing, a stride-synced walk cycle, a gallop, and jumps with anticipation, flight and landing.
- **Behaviour**: weighted random idle choices that never repeat back-to-back, an energy level that makes naps likelier over time, cursor following with walk/run selection, and yarn play (bat, watch, chase, pounce).
- **Multi-monitor**: the cat stays inside monitor work areas, can cross between screens, is rescued if a monitor is unplugged, and remembers its position.
- **Performance**: no React re-renders after start-up; frame rate adapts per state (8 fps asleep, 30–60 fps moving); cursor polling slows down when the cursor is far away or the cat sleeps; window moves and click-through changes are de-duplicated.

## Project layout

```
src/
  animations/   animationController.ts, animationStates.ts, spriteRenderer.ts
  behaviors/    cursorFollower.ts, movementController.ts, idleBehavior.ts,
                interactionHandler.ts, jumpBehavior.ts, yarnPlay.ts
  components/   CatCharacter/, InteractionMenu/, SettingsPanel/
  engine/       catEngine.ts
  hooks/        useCatEngine.ts, useSettings.ts
  services/     settingsService.ts, desktopService.ts
  types/        cat.ts, animation.ts, settings.ts
  assets/       cat/cat-atlas.png + .json, objects/yarn.png
src-tauri/
  src/lib.rs    tray, window lifecycle, single instance, autostart
  tauri.conf.json
tools/slice_sprites.py
tools/rig_frames.py
art-source/     original sprite sheet and icon source
```

## License

[MIT](LICENSE) © 2026 agentfabul
