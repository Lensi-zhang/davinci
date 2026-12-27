mod chat;
mod files;

use chat::ChatState;

#[tauri::command]
fn ping() -> &'static str {
    "pong"
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    // 单实例：第二次启动不新开窗口，只把已有窗口唤起并聚焦
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(ChatState::default())
        .invoke_handler(tauri::generate_handler![
            ping,
            files::write_text_file,
            files::read_text_file,
            files::data_dir,
            chat::chat_stream,
            chat::chat_abort
        ])
        .run(tauri::generate_context!())
        .expect("启动达芬奇失败");
}
