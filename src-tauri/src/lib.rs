use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, TitleBarStyle, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

struct RuntimeState {
    port: u16,
    data_root: PathBuf,
    log_path: PathBuf,
}

fn pick_available_port(preferred: u16) -> u16 {
    if TcpListener::bind(("127.0.0.1", preferred)).is_ok() {
        return preferred;
    }
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) {
        if let Ok(addr) = listener.local_addr() {
            return addr.port();
        }
    }
    preferred
}

fn resolve_data_root(app: &AppHandle) -> PathBuf {
    if let Ok(env_root) = std::env::var("STILLWATER_DATA_ROOT") {
        let trimmed = env_root.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            let _ = fs::create_dir_all(&p);
            return p;
        }
    }

    let default_root = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| {
            let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
            PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("com.stillwater.deck")
        });
    let _ = fs::create_dir_all(&default_root);

    // Optional user override file: place an absolute directory path inside
    // ~/Library/Application Support/com.stillwater.deck/data-root.txt
    // to reuse an existing Stillwater Deck workspace directory.
    let pointer_file = default_root.join("data-root.txt");
    if let Ok(raw) = fs::read_to_string(&pointer_file) {
        let candidate = PathBuf::from(raw.trim());
        if candidate.is_dir() {
            return candidate;
        }
    }

    default_root
}

fn resolve_log_path(is_local_edition: bool) -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    let log_dir = PathBuf::from(home)
        .join("Library")
        .join("Logs")
        .join("StillwaterDeck");
    let _ = fs::create_dir_all(&log_dir);
    let log_name = if is_local_edition {
        "server-local.log"
    } else {
        "server.log"
    };
    log_dir.join(log_name)
}

fn resolve_node_binary() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("无法获取可执行文件路径: {e}"))?;
    let exe_dir = exe
        .parent()
        .ok_or_else(|| "无法解析可执行文件目录".to_string())?;

    // Bundled Tauri externalBin on macOS sits right beside main binary in Contents/MacOS/
    let bundled = exe_dir.join("stillwater-node");
    if bundled.is_file() {
        return Ok(bundled);
    }

    // Fallback for `tauri dev` / local cargo run
    let dev_candidates = [
        exe_dir.join("stillwater-node-aarch64-apple-darwin"),
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("stillwater-node-aarch64-apple-darwin"),
    ];
    for c in dev_candidates {
        if c.is_file() {
            return Ok(c);
        }
    }

    Err(format!(
        "未找到内嵌 Node 运行时二进制 (checked {:?})",
        bundled
    ))
}

fn resolve_resource_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let res_dir = app
        .path()
        .resource_dir()
        .map_err(|e| format!("无法定位应用资源目录: {e}"))?;

    let bundled_server = res_dir.join("server").join("index.cjs");
    let bundled_mcp = res_dir.join("server").join("mcp.cjs");
    let bundled_dist = res_dir.join("dist");
    if bundled_server.is_file() && bundled_dist.is_dir() {
        return Ok((bundled_server, bundled_mcp, bundled_dist));
    }

    // Fallback for local dev
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev_server = manifest_dir
        .join("resources")
        .join("server")
        .join("index.cjs");
    let dev_mcp = manifest_dir
        .join("resources")
        .join("server")
        .join("mcp.cjs");
    let dev_dist = manifest_dir
        .parent()
        .unwrap_or(&manifest_dir)
        .join("dist");
    if dev_server.is_file() && dev_dist.is_dir() {
        return Ok((dev_server, dev_mcp, dev_dist));
    }

    Err(format!(
        "未找到内嵌服务端与前端资源 (checked {:?} and {:?})",
        bundled_server, dev_server
    ))
}

fn build_enriched_path() -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let current = std::env::var("PATH").unwrap_or_default();
    let mut parts: Vec<String> = vec![
        "/opt/homebrew/bin".into(),
        "/opt/homebrew/sbin".into(),
        "/usr/local/bin".into(),
        "/usr/bin".into(),
        "/bin".into(),
        "/usr/sbin".into(),
        "/sbin".into(),
    ];
    if !home.is_empty() {
        parts.insert(0, format!("{home}/.npm-global/bin"));
        parts.insert(0, format!("{home}/.local/bin"));
        parts.insert(0, format!("{home}/.cargo/bin"));
    }
    if !current.is_empty() {
        parts.push(current);
    }
    parts.join(":")
}

fn spawn_backend(
    node_bin: &Path,
    server_script: &Path,
    mcp_script: &Path,
    dist_dir: &Path,
    data_root: &Path,
    port: u16,
    log_path: &Path,
    is_local_edition: bool,
) -> Result<Child, String> {
    let stdout_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("无法打开日志文件 {:?}: {e}", log_path))?;
    let stderr_file = stdout_file
        .try_clone()
        .map_err(|e| format!("无法复用日志句柄: {e}"))?;

    let mut cmd = Command::new(node_bin);
    cmd.arg("--no-warnings")
        .arg(server_script)
        .current_dir(data_root)
        .env("NODE_ENV", "production")
        .env("PORT", port.to_string())
        .env("HOST", "127.0.0.1")
        .env("STILLWATER_STANDALONE", "1")
        .env("STILLWATER_DATA_ROOT", data_root)
        .env("STILLWATER_DIST_DIR", dist_dir)
        .env("STILLWATER_MCP_SCRIPT", mcp_script)
        .env("STILLWATER_NODE_BIN", node_bin)
        .env("PATH", build_enriched_path())
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file));

    if is_local_edition {
        cmd.env("STILLWATER_EDITION", "local");
    }

    cmd.spawn()
        .map_err(|e| format!("启动内嵌 Node 服务失败 ({:?}): {e}", node_bin))
}

fn wait_for_health(port: u16, timeout: Duration, child_arc: &Arc<Mutex<Option<Child>>>) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    let addr = format!("127.0.0.1:{port}");
    let request = format!(
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );

    while Instant::now() < deadline {
        if let Ok(mut guard) = child_arc.lock() {
            if let Some(child) = guard.as_mut() {
                if let Ok(Some(status)) = child.try_wait() {
                    return Err(format!("本地服务进程提前退出 (exit: {status})"));
                }
            }
        }

        if let Ok(mut stream) = TcpStream::connect(&addr) {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
            if stream.write_all(request.as_bytes()).is_ok() {
                let mut buf = [0u8; 256];
                if let Ok(n) = stream.read(&mut buf) {
                    let resp = String::from_utf8_lossy(&buf[..n]);
                    if resp.contains("200 OK") {
                        return Ok(());
                    }
                }
            }
        }
        std::thread::sleep(Duration::from_millis(120));
    }

    Err(format!("等待本地服务 http://127.0.0.1:{port}/api/health 超时"))
}

fn shutdown_backend(child_arc: &Arc<Mutex<Option<Child>>>) {
    if let Ok(mut guard) = child_arc.lock() {
        if let Some(mut child) = guard.take() {
            let pid = child.id();
            // Ask Node to close Express cleanly first
            let _ = Command::new("/bin/kill")
                .args(["-TERM", &pid.to_string()])
                .status();

            let deadline = Instant::now() + Duration::from_secs(2);
            while Instant::now() < deadline {
                if let Ok(Some(_)) = child.try_wait() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn open_with_macos(target: &str) {
    let _ = Command::new("/usr/bin/open").arg(target).spawn();
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn should_allow_internal_nav(url: &Url, port: u16) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => {
            let host = url.host_str().unwrap_or("");
            if (host == "127.0.0.1" || host == "localhost") && url.port_or_known_default() == Some(port) {
                return true;
            }
            // Allow Windy radar embed iframe if triggered
            if host == "embed.windy.com" {
                return true;
            }
            false
        }
        _ => false,
    }
}

fn should_use_overlay_titlebar(data_root: &Path) -> bool {
    let store_path = data_root.join("data").join("store.json");
    if let Ok(raw) = fs::read_to_string(store_path) {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
            if parsed["settings"]["macTitlebarStyle"].as_str() == Some("classic") {
                return false;
            }
        }
    }
    true
}

fn build_app_menu(app: &AppHandle, app_display_name: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let open_settings = MenuItem::with_id(app, "open_settings", "工作台设置...", true, Some("CmdOrCtrl+,"))?;
    let open_data = MenuItem::with_id(app, "open_data_dir", "打开数据目录", true, None::<&str>)?;
    let open_browser = MenuItem::with_id(app, "open_in_browser", "在默认浏览器中打开", true, None::<&str>)?;
    let open_log = MenuItem::with_id(app, "open_log_file", "查看服务日志", true, None::<&str>)?;

    let app_submenu = SubmenuBuilder::new(app, app_display_name)
        .about(None)
        .separator()
        .item(&open_settings)
        .separator()
        .item(&open_data)
        .item(&open_browser)
        .item(&open_log)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "编辑")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let reload_item = MenuItem::with_id(app, "reload_page", "刷新页面", true, Some("CmdOrCtrl+R"))?;
    let home_label = format!("回到{app_display_name}首页");
    let home_item = MenuItem::with_id(app, "go_home", &home_label, true, None::<&str>)?;
    let view_submenu = SubmenuBuilder::new(app, "视图")
        .item(&reload_item)
        .item(&home_item)
        .separator()
        .fullscreen()
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .item(&PredefinedMenuItem::close_window(app, Some("隐藏窗口"))?)
        .build()?;

    Menu::with_items(app, &[&app_submenu, &edit_submenu, &view_submenu, &window_submenu])
}

fn build_tray_icon(app: &AppHandle, app_display_name: &str) -> tauri::Result<()> {
    let show_label = format!("显示{app_display_name}主窗口");
    let quit_label = format!("退出{app_display_name}");
    let tooltip_label = format!("{app_display_name} · Stillwater Deck");
    let show_item = MenuItem::with_id(app, "tray_show", &show_label, true, None::<&str>)?;
    let browser_item = MenuItem::with_id(app, "open_in_browser", "在默认浏览器中打开", true, None::<&str>)?;
    let data_item = MenuItem::with_id(app, "open_data_dir", "打开数据目录", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", &quit_label, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let tray_menu = Menu::with_items(app, &[&show_item, &browser_item, &data_item, &sep, &quit_item])?;

    let icon = Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?;

    TrayIconBuilder::with_id("stillwater-tray")
        .icon_templated(icon)
        .tooltip(&tooltip_label)
        .menu(&tray_menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared_child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let cleanup_child = shared_child.clone();

    let app = tauri::Builder::default()
        .setup(move |app| {
            let handle = app.handle().clone();
            let is_local_edition = handle.config().identifier.ends_with(".local");
            let preferred_port: u16 = if is_local_edition { 4319 } else { 4318 };
            let app_display_name = if is_local_edition { "止水台 本地版" } else { "止水台" };
            let edition_badge = if is_local_edition { "本地版" } else { "" };

            let port = pick_available_port(preferred_port);
            let data_root = resolve_data_root(&handle);
            let log_path = resolve_log_path(is_local_edition);

            app.manage(RuntimeState {
                port,
                data_root: data_root.clone(),
                log_path: log_path.clone(),
            });

            if let Ok(menu) = build_app_menu(&handle, app_display_name) {
                let _ = app.set_menu(menu);
            }
            let _ = build_tray_icon(&handle, app_display_name);

            app.on_menu_event(|app_handle, event| {
                let state = app_handle.state::<RuntimeState>();
                match event.id().as_ref() {
                    "tray_show" => show_main_window(app_handle),
                    "open_settings" => {
                        show_main_window(app_handle);
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let _ = win.eval("window.dispatchEvent(new CustomEvent('stillwater:open-settings'))");
                        }
                    }
                    "open_data_dir" => {
                        if let Some(s) = state.data_root.to_str() {
                            open_with_macos(s);
                        }
                    }
                    "open_log_file" => {
                        if let Some(s) = state.log_path.to_str() {
                            open_with_macos(s);
                        }
                    }
                    "open_in_browser" => {
                        open_with_macos(&format!("http://127.0.0.1:{}/", state.port));
                    }
                    "reload_page" => {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let _ = win.eval("window.location.reload()");
                        }
                    }
                    "go_home" => {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{}/", state.port)) {
                                let _ = win.navigate(url);
                            }
                        }
                    }
                    "tray_quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                }
            });

            let use_overlay = should_use_overlay_titlebar(&data_root);
            let init_script = format!(
                "window.__STILLWATER_DESKTOP__ = {{ isDesktop: true, platform: 'macos', overlayTitlebar: {use_overlay}, editionBadge: '{edition_badge}' }}; if (document.documentElement) {{ document.documentElement.dataset.desktopOverlay = '{use_overlay}'; }}"
            );

            let nav_port = port;
            let new_win_port = port;
            let window_title = format!("{app_display_name} · Stillwater Deck");
            let mut win_builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title(&window_title)
            .inner_size(1440.0, 900.0)
            .min_inner_size(1024.0, 680.0)
            .center()
            .resizable(true)
            .initialization_script(&init_script);

            #[cfg(target_os = "macos")]
            if use_overlay {
                win_builder = win_builder
                    .title_bar_style(TitleBarStyle::Overlay)
                    .hidden_title(true);
            }

            let main_window = win_builder
            .on_navigation(move |url| {
                if should_allow_internal_nav(url, nav_port) {
                    true
                } else {
                    if url.scheme() == "http" || url.scheme() == "https" || url.scheme() == "mailto" {
                        open_with_macos(url.as_str());
                    }
                    false
                }
            })
            .on_new_window(move |url, _features| {
                if should_allow_internal_nav(&url, new_win_port) {
                    NewWindowResponse::Allow
                } else {
                    if url.scheme() == "http" || url.scheme() == "https" || url.scheme() == "mailto" {
                        open_with_macos(url.as_str());
                    }
                    NewWindowResponse::Deny
                }
            })
            .build()?;

            // Hide to Dock / Menu Bar when clicking the red close button on macOS
            let win_clone = main_window.clone();
            main_window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win_clone.hide();
                }
            });

            // Boot embedded Node sidecar in background thread and navigate once healthy
            let boot_handle = handle.clone();
            let boot_child = shared_child.clone();
            std::thread::spawn(move || {
                let start_result: Result<(), String> = (|| {
                    let node_bin = resolve_node_binary()?;
                    let (server_script, mcp_script, dist_dir) = resolve_resource_paths(&boot_handle)?;
                    let child = spawn_backend(
                        &node_bin,
                        &server_script,
                        &mcp_script,
                        &dist_dir,
                        &data_root,
                        port,
                        &log_path,
                        is_local_edition,
                    )?;
                    if let Ok(mut guard) = boot_child.lock() {
                        *guard = Some(child);
                    }
                    wait_for_health(port, Duration::from_secs(20), &boot_child)?;
                    Ok(())
                })();

                if let Some(win) = boot_handle.get_webview_window("main") {
                    match start_result {
                        Ok(()) => {
                            if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{port}/")) {
                                let _ = win.navigate(url);
                            }
                        }
                        Err(err_msg) => {
                            let safe_json = serde_json::to_string(&format!(
                                "{err_msg}\n\n日志文件：{}",
                                log_path.display()
                            ))
                            .unwrap_or_else(|_| "\"启动失败\"".into());
                            let _ = win.eval(&format!(
                                "window.__showStartupError && window.__showStartupError({safe_json});"
                            ));
                        }
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Stillwater Deck Tauri application");

    app.run(move |app_handle, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
        }
        RunEvent::Exit => {
            shutdown_backend(&cleanup_child);
        }
        _ => {}
    });
}
