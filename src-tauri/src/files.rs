use std::fs;
use std::path::PathBuf;

use tauri::Manager;

/// 读取上限：备份/参考文本都是小文件，超过 32 MB 多半是选错文件
const MAX_READ_BYTES: u64 = 32 * 1024 * 1024;

/// 把文本写到用户通过系统对话框选定的路径（桌面端导出 txt / 备份 JSON）
#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|err| format!("创建目录失败：{err}"))?;
        }
    }
    fs::write(&target, contents.as_bytes()).map_err(|err| format!("写入文件失败：{err}"))
}

/// 读取用户选定的文本文件（桌面端恢复备份）
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    let target = PathBuf::from(&path);
    let meta = fs::metadata(&target).map_err(|err| format!("读取文件失败：{err}"))?;
    if meta.len() > MAX_READ_BYTES {
        return Err(format!(
            "文件过大（{} MB），请选择 32 MB 以内的备份或文本",
            meta.len() / 1024 / 1024
        ));
    }
    fs::read_to_string(&target).map_err(|err| format!("读取文件失败：{err}"))
}

/// 本地数据目录：WebView 的 IndexedDB 就落在这里，用于设置页展示
#[tauri::command]
pub fn data_dir(app: tauri::AppHandle) -> Result<String, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|err| format!("无法获取数据目录：{err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("davinci-files-{}-{}", std::process::id(), name))
    }

    #[test]
    fn writes_and_reads_roundtrip() {
        let path = temp_path("roundtrip/备份.txt");
        let text = "第一行\n第二行：带中文与 emoji 🙂\n";
        write_text_file(path.to_string_lossy().to_string(), text.to_string()).expect("写入应当成功");
        let read = read_text_file(path.to_string_lossy().to_string()).expect("读取应当成功");
        assert_eq!(read, text);
        let _ = fs::remove_dir_all(path.parent().expect("有父目录"));
    }

    #[test]
    fn reports_missing_file() {
        let path = temp_path("missing.json");
        let error = read_text_file(path.to_string_lossy().to_string()).expect_err("不存在的文件应当报错");
        assert!(error.contains("读取文件失败"));
    }
}
