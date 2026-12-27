mod chat;

use chat::ChatState;

#[tauri::command]
fn ping() -> &'static str {
    "pong"
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ChatState::default())
        .invoke_handler(tauri::generate_handler![
            ping,
            chat::chat_stream,
            chat::chat_abort
        ])
        .run(tauri::generate_context!())
        .expect("启动达芬奇失败");
}
