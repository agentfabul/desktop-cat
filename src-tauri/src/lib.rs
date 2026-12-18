use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent, Wry,
};

const CAT: &str = "cat";
const MENU: &str = "menu";
const SETTINGS: &str = "settings";

struct TrayItems {
    toggle: MenuItem<Wry>,
    follow: CheckMenuItem<Wry>,
    click_through: CheckMenuItem<Wry>,
}

fn show_settings_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(SETTINGS) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn apply_cat_visibility(app: &AppHandle, visible: bool) {
    if let Some(cat) = app.get_webview_window(CAT) {
        if visible {
            let _ = cat.show();
        } else {
            let _ = cat.hide();
            if let Some(menu) = app.get_webview_window(MENU) {
                let _ = menu.hide();
            }
        }
    }
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items
            .toggle
            .set_text(if visible { "Hide cat" } else { "Show cat" });
    }
    let _ = app.emit_to(CAT, "cat-visibility", visible);
}

fn cat_is_visible(app: &AppHandle) -> bool {
    app.get_webview_window(CAT)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn open_settings(app: AppHandle) {
    show_settings_window(&app);
}

#[tauri::command]
fn set_cat_visible(app: AppHandle, visible: bool) {
    apply_cat_visibility(&app, visible);
}

#[tauri::command]
fn sync_tray(app: AppHandle, follow: bool, click_through: bool) -> Result<(), String> {
    let items = app.state::<TrayItems>();
    items.follow.set_checked(follow).map_err(|e| e.to_string())?;
    items
        .click_through
        .set_checked(click_through)
        .map_err(|e| e.to_string())?;
    let visible = cat_is_visible(&app);
    items
        .toggle
        .set_text(if visible { "Hide cat" } else { "Show cat" })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "Hide cat", true, None::<&str>)?;
    let follow = CheckMenuItem::with_id(app, "follow", "Follow cursor", true, false, None::<&str>)?;
    let click_through =
        CheckMenuItem::with_id(app, "click-through", "Click-through", true, false, None::<&str>)?;
    let summon = MenuItem::with_id(app, "summon", "Bring cat to screen center", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings...", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Exit", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;

    let menu = Menu::with_items(
        app,
        &[&toggle, &sep1, &follow, &click_through, &summon, &sep2, &settings, &quit],
    )?;

    app.manage(TrayItems {
        toggle,
        follow,
        click_through,
    });

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Desktop Cat")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => apply_cat_visibility(app, !cat_is_visible(app)),
            "follow" | "click-through" | "summon" => {
                let _ = app.emit_to(CAT, "tray-action", event.id.as_ref());
            }
            "settings" => show_settings_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                apply_cat_visibility(tray.app_handle(), true);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            apply_cat_visibility(app, true);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            quit_app,
            open_settings,
            set_cat_visible,
            sync_tray
        ])
        .setup(|app| {
            build_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == SETTINGS || window.label() == MENU {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Desktop Cat");
}
