#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use reqwest::{Client, Method, StatusCode};
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, PhysicalPosition, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const API: &str = "https://api.przemai.pl";
const MAX_RESPONSE: usize = 2 * 1024 * 1024;

#[derive(Default)]
struct Session {
    generation: u64,
    token: Option<String>,
}

struct Backend {
    client: Client,
    session: Mutex<Session>,
}

fn allow_panel(window: &WebviewWindow) -> Result<(), String> {
    (window.label() == "panel").then_some(()).ok_or("PANEL_ONLY".into())
}

fn thread_path(id: &str) -> Result<String, String> {
    if !id.is_empty() && id.len() <= 128 && id.bytes().all(|b|
        b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        Ok(format!("/api/chat/{id}"))
    } else { Err("INVALID_THREAD".into()) }
}

impl Backend {
    async fn request(&self, method: Method, path: &str, token: Option<&str>, payload: Option<Value>)
        -> Result<Value, String> {
        let mut req = self.client.request(method, format!("{API}{path}"));
        if let Some(token) = token { req = req.bearer_auth(token); }
        if let Some(payload) = payload { req = req.json(&payload); }
        let mut response = req.send().await.map_err(|_| "NETWORK_ERROR")?;
        if response.status() == StatusCode::UNAUTHORIZED { return Err("UNAUTHORIZED".into()); }
        if response.status() == StatusCode::FORBIDDEN { return Err("FORBIDDEN".into()); }
        if response.status() == StatusCode::TOO_MANY_REQUESTS { return Err("LIMIT".into()); }
        if !response.status().is_success() { return Err("BACKEND_UNAVAILABLE".into()); }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "NETWORK_ERROR")? {
            if bytes.len() + chunk.len() > MAX_RESPONSE { return Err("RESPONSE_TOO_LARGE".into()); }
            bytes.extend_from_slice(&chunk);
        }
        let data: Value = serde_json::from_slice(&bytes).map_err(|_| "INVALID_RESPONSE")?;
        if data.get("success").and_then(Value::as_bool) == Some(false) || !data.is_object() {
            return Err("INVALID_RESPONSE".into());
        }
        Ok(data)
    }

    async fn authorized(&self, method: Method, path: &str, payload: Option<Value>) -> Result<Value, String> {
        let (generation, token) = {
            let session = self.session.lock().map_err(|_| "SESSION")?;
            (session.generation, session.token.clone().ok_or("UNAUTHORIZED")?)
        };
        let result = self.request(method, path, Some(&token), payload).await;
        let mut session = self.session.lock().map_err(|_| "SESSION")?;
        if session.generation != generation { return Err("UNAUTHORIZED".into()); }
        if result.as_ref().is_err_and(|err| err == "UNAUTHORIZED") { session.token = None; }
        result
    }
}

#[tauri::command]
async fn login(window: WebviewWindow, state: State<'_, Backend>, email: String, password: String)
    -> Result<(), String> {
    allow_panel(&window)?;
    if email.is_empty() || email.len() > 254 || password.is_empty() || password.len() > 1024 {
        return Err("INVALID_CREDENTIALS".into());
    }
    let generation = {
        let mut session = state.session.lock().map_err(|_| "SESSION")?;
        session.generation += 1;
        session.token = None;
        session.generation
    };
    let data = state.request(Method::POST, "/api/auth/login", None,
        Some(json!({ "email": email, "password": password }))).await?;
    let token = data.get("token").and_then(Value::as_str).filter(|t| !t.is_empty() && t.len() <= 8192)
        .ok_or("INVALID_RESPONSE")?;
    let mut session = state.session.lock().map_err(|_| "SESSION")?;
    if session.generation != generation { return Err("UNAUTHORIZED".into()); }
    session.token = Some(token.to_owned());
    Ok(())
}

#[tauri::command]
fn logout(window: WebviewWindow, state: State<'_, Backend>) -> Result<(), String> {
    allow_panel(&window)?;
    let mut session = state.session.lock().map_err(|_| "SESSION")?;
    session.generation += 1;
    session.token = None;
    Ok(())
}

#[tauri::command]
async fn conversations(window: WebviewWindow, state: State<'_, Backend>) -> Result<Value, String> {
    allow_panel(&window)?;
    state.authorized(Method::GET, "/api/chat", None).await
}

#[tauri::command]
async fn thread(window: WebviewWindow, state: State<'_, Backend>, id: String) -> Result<Value, String> {
    allow_panel(&window)?;
    state.authorized(Method::GET, &thread_path(&id)?, None).await
}

#[tauri::command]
async fn send(window: WebviewWindow, state: State<'_, Backend>, message: String, request_id: String,
    conversation_id: Option<String>, organization_id: Option<String>) -> Result<Value, String> {
    allow_panel(&window)?;
    thread_path(&request_id)?;
    if let Some(id) = &conversation_id { thread_path(id)?; }
    if let Some(id) = &organization_id { thread_path(id)?; }
    if message.trim().is_empty() || message.chars().count() > 12000 { return Err("INVALID_MESSAGE".into()); }
    state.authorized(Method::POST, "/api/chat", Some(json!({
        "message": message, "requestId": request_id, "conversationId": conversation_id,
        "organizationId": organization_id
    }))).await
}

fn toggle(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        if panel.is_visible().unwrap_or(false) { let _ = panel.hide(); }
        else { let _ = panel.show(); let _ = panel.set_focus(); }
    }
}

#[tauri::command]
fn toggle_panel(app: AppHandle) { toggle(&app); }

fn place_windows(app: &AppHandle) {
    let Some(panel) = app.get_webview_window("panel") else { return };
    let Ok(Some(monitor)) = panel.primary_monitor() else { return };
    let area = monitor.work_area();
    if let Ok(size) = panel.outer_size() {
        let _ = panel.set_position(PhysicalPosition::new(
            area.position.x + area.size.width.saturating_sub(size.width) as i32, area.position.y));
    }
    if let Some(bubble) = app.get_webview_window("bubble") {
        if let Ok(size) = bubble.outer_size() {
            let _ = bubble.set_position(PhysicalPosition::new(
                area.position.x + area.size.width.saturating_sub(size.width + 16) as i32,
                area.position.y + area.size.height.saturating_sub(size.height + 16) as i32));
        }
    }
}

fn main() {
    let client = Client::builder().https_only(true).redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(35)).build().expect("HTTPS client");
    let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
    tauri::Builder::default()
        .manage(Backend { client, session: Mutex::new(Session::default()) })
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(move |app, key, event| {
            if *key == shortcut && event.state == ShortcutState::Pressed { toggle(app); }
        }).build())
        .setup(move |app| {
            let show = MenuItem::with_id(app, "toggle", "Pokaż lub ukryj panel", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Zakończ", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            TrayIconBuilder::new().tooltip("PrzemAI Desktop")
                .icon(Image::from_bytes(include_bytes!("../icons/icon.png"))?)
                .menu(&menu).on_menu_event(|app, event| match event.id().as_ref() {
                    "toggle" => toggle(app), "quit" => app.exit(0), _ => {}
                }).build(app)?;
            if app.global_shortcut().register(shortcut).is_err() {
                eprintln!("Global shortcut unavailable; use the bubble or tray.");
            }
            place_windows(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::Resized(_) if window.label() == "panel" && window.is_minimized().unwrap_or(false) => {
                let _ = window.hide();
                let _ = window.unminimize();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![login, logout, conversations, thread, send, toggle_panel])
        .run(tauri::generate_context!()).expect("PrzemAI Desktop startup");
}

#[cfg(test)]
mod tests {
    use super::thread_path;
    #[test]
    fn only_safe_ids_can_be_added_to_the_api_path() {
        assert_eq!(thread_path("telegram_123-test").unwrap(), "/api/chat/telegram_123-test");
        for bad in ["", "../auth", "https://example.org", "a?token=b", "%2f", "ż"] {
            assert!(thread_path(bad).is_err());
        }
    }
}
