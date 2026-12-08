//! StemBox 后端：把 UVR-rs 的分离能力暴露成 Tauri 命令与事件。

mod engine;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

/// 跨命令共享的取消标志
pub struct AppState {
    cancel: Mutex<Option<Arc<AtomicBool>>>,
}

impl AppState {
    fn new() -> Self {
        Self { cancel: Mutex::new(None) }
    }
}

#[derive(Clone, serde::Serialize)]
struct ProgressPayload {
    stage: String,
    completed: usize,
    total: usize,
    windows_completed: usize,
    windows_total: usize,
}

#[derive(Clone, serde::Serialize)]
struct ModelPayload {
    key: String,
    label: String,
    size_mb: u32,
    available: bool,
}

/// 列出内置模型，并标出权重是否已就绪
#[tauri::command]
fn models() -> Result<Vec<ModelPayload>, String> {
    let dir = engine::models_dir();
    engine::AVAILABLE_MODELS
        .iter()
        .map(|key| {
            let info = engine::model_info(key).map_err(|e| e.to_string())?;
            let path = dir.join(info.filename);
            let available = path.is_file();
            Ok(ModelPayload {
                key: key.to_string(),
                label: info.label.to_string(),
                size_mb: (info.size_bytes / 1_000_000) as u32,
                available,
            })
        })
        .collect()
}

/// 下载/校验指定模型权重，返回本地路径
#[tauri::command]
async fn prepare_model(key: String) -> Result<String, String> {
    let path = engine::ensure_model(&key).await.map_err(|e| format!("{e:#}"))?;
    Ok(path.display().to_string())
}

/// 启动一次分离（异步返回，进度与结果走事件）
#[tauri::command]
fn separate(
    input: String,
    output_dir: String,
    model_key: String,
    state: State<AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let input_path = PathBuf::from(&input);
    if !input_path.is_file() {
        return Err("输入文件不存在".into());
    }
    let out_dir = PathBuf::from(&output_dir);

    // 准备权重（可能触发下载；放在后台线程避免卡住 UI）
    let key = model_key.clone();
    let weights = match engine::ensure_model_blocking(&key) {
        Ok(p) => p,
        Err(e) => {
            let _ = app.emit("error", format!("{e:#}"));
            return Err(format!("{e:#}"));
        }
    };

    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = state.cancel.lock() {
        *guard = Some(cancel.clone());
    }

    let input_for_thread = input_path.clone();
    let out_dir_for_thread = out_dir.clone();
    let app_for_thread = app.clone();

    std::thread::Builder::new()
        .name("stembox-separate".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            let result = engine::separate_blocking(
                &input_for_thread,
                &out_dir_for_thread,
                &key,
                &weights,
                cancel.clone(),
                |p| {
                    let payload = ProgressPayload {
                        stage: format!("{:?}", p.stage),
                        completed: p.completed,
                        total: p.total,
                        windows_completed: p.windows_completed,
                        windows_total: p.windows_total,
                    };
                    let _ = app_for_thread.emit("progress", payload);
                },
            );

            match result {
                Ok(files) => {
                    let paths: Vec<String> =
                        files.iter().map(|p| p.display().to_string()).collect();
                    let _ = app.emit("done", paths);
                }
                Err(err) => {
                    let cancelled = cancel.load(Ordering::Relaxed);
                    let _ = app.emit(
                        "error",
                        if cancelled { "已取消".to_string() } else { format!("{err:#}") },
                    );
                }
            }
        })
        .map_err(|e| format!("无法启动分离线程：{e}"))?;

    Ok(())
}

/// 请求取消当前任务
#[tauri::command]
fn cancel(state: State<AppState>) {
    if let Ok(guard) = state.cancel.lock() {
        if let Some(flag) = guard.as_ref() {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

const AUDIO_EXTENSIONS: &[&str] = &["wav", "mp3", "flac", "m4a", "ogg", "aac", "aiff"];

/// 选择输入音频
#[tauri::command]
fn pick_audio(app: AppHandle) -> Result<String, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("音频文件", AUDIO_EXTENSIONS)
        .blocking_pick_file();
    picked
        .map(|h| h.into_path().map_err(|e| e.to_string()))
        .transpose()
        .map_err(|e| e)?
        .map(|p| p.display().to_string())
        .ok_or_else(|| "已取消".to_string())
}

/// 选择输出目录（留空则用输入文件所在目录）
#[tauri::command]
fn pick_output_dir(app: AppHandle) -> Result<String, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    picked
        .map(|h| h.into_path().map_err(|e| e.to_string()))
        .transpose()
        .map_err(|e| e)?
        .map(|p| p.display().to_string())
        .ok_or_else(|| "已取消".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            models,
            prepare_model,
            separate,
            cancel,
            pick_audio,
            pick_output_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
