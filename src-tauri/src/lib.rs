//! StemBox 后端：把 UVR-rs 的分离能力暴露成 Tauri 命令与事件。
//!
//! 流程：多选输入 → 批量分离到「会话临时目录」→ 前端试听 → 用户选路径导出。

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
    /// 当前正在处理的文件名
    file: String,
    stage: String,
    completed: usize,
    total: usize,
    windows_completed: usize,
    windows_total: usize,
}

#[derive(Clone, serde::Serialize)]
struct FileDonePayload {
    file: String,
    outputs: Vec<String>,
}

#[derive(Clone, serde::Serialize)]
struct FileErrorPayload {
    file: String,
    message: String,
}

#[derive(Clone, serde::Serialize)]
struct AllDonePayload {
    session_id: String,
    outputs: Vec<String>,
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

/// 批量分离：逐个处理 inputs，产物写入会话临时目录。
///
/// 权重下载走异步运行时（不阻塞任何线程）；推理放在自建线程里跑。
/// 返回会话 id，前端据此试听 / 导出。
#[tauri::command]
async fn separate(
    inputs: Vec<String>,
    model_key: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let valid: Vec<PathBuf> = inputs
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .collect();
    if valid.is_empty() {
        return Err("没有有效的输入文件".into());
    }

    // 准备权重（可能触发下载）：await 在 Tauri 运行时上，不阻塞
    let weights = match engine::ensure_model(&model_key).await {
        Ok(p) => p,
        Err(e) => {
            let _ = app.emit("error", format!("{e:#}"));
            return Err(format!("{e:#}"));
        }
    };

    let session = engine::create_session().map_err(|e| format!("{e:#}"))?;
    let session_id = session
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let session_id_for_return = session_id.clone();

    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = state.cancel.lock() {
        *guard = Some(cancel.clone());
    }

    let key = model_key.clone();
    let app_for_thread = app.clone();

    std::thread::Builder::new()
        .name("stembox-separate".into())
        .stack_size(8 * 1024 * 1024)
        .spawn(move || {
            let mut all_outputs: Vec<String> = Vec::new();

            for input in &valid {
                if cancel.load(Ordering::Relaxed) {
                    break;
                }
                let file_name = input
                    .file_name()
                    .map(|s| s.to_string_lossy().into_owned())
                    .unwrap_or_else(|| input.display().to_string());
                let app_for_file = app_for_thread.clone();

                let result = engine::separate_blocking(
                    input,
                    &session,
                    &key,
                    &weights,
                    cancel.clone(),
                    |p| {
                        let _ = app_for_file.emit(
                            "progress",
                            ProgressPayload {
                                file: file_name.clone(),
                                stage: format!("{:?}", p.stage),
                                completed: p.completed,
                                total: p.total,
                                windows_completed: p.windows_completed,
                                windows_total: p.windows_total,
                            },
                        );
                    },
                );

                match result {
                    Ok(files) => {
                        let outputs: Vec<String> =
                            files.iter().map(|p| p.display().to_string()).collect();
                        let _ = app_for_thread.emit(
                            "file-done",
                            FileDonePayload {
                                file: file_name,
                                outputs: outputs.clone(),
                            },
                        );
                        all_outputs.extend(outputs);
                    }
                    Err(err) => {
                        let message = if cancel.load(Ordering::Relaxed) {
                            "已取消".to_string()
                        } else {
                            format!("{err:#}")
                        };
                        let _ = app_for_thread.emit(
                            "file-error",
                            FileErrorPayload {
                                file: file_name,
                                message,
                            },
                        );
                    }
                }
            }

            let _ = app_for_thread.emit(
                "all-done",
                AllDonePayload {
                    session_id: session_id.clone(),
                    outputs: all_outputs,
                },
            );
        })
        .map_err(|e| format!("无法启动分离线程：{e}"))?;

    Ok(session_id_for_return)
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

/// 把会话产物复制到用户选择的输出目录
#[tauri::command]
fn export(session_id: String, target_dir: String) -> Result<Vec<String>, String> {
    let src = engine::sessions_dir().join(&session_id);
    if !src.is_dir() {
        return Err("会话不存在或已清理".into());
    }
    let dst = PathBuf::from(&target_dir);
    std::fs::create_dir_all(&dst).map_err(|e| format!("无法创建输出目录：{e}"))?;

    let mut copied = Vec::new();
    let entries = std::fs::read_dir(&src).map_err(|e| format!("读取会话失败：{e}"))?;
    for entry in entries {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.extension().and_then(|e| e.to_str()) != Some("wav") {
            continue;
        }
        let Some(name) = path.file_name() else {
            continue;
        };
        let target = dst.join(name);
        std::fs::copy(&path, &target)
            .map_err(|e| format!("复制 {} 失败：{e}", name.to_string_lossy()))?;
        copied.push(target.display().to_string());
    }
    Ok(copied)
}

/// 清理会话临时目录
#[tauri::command]
fn discard(session_id: String) -> Result<(), String> {
    let path = engine::sessions_dir().join(&session_id);
    if path.is_dir() {
        std::fs::remove_dir_all(&path).map_err(|e| format!("清理会话失败：{e}"))?;
    }
    Ok(())
}

const AUDIO_EXTENSIONS: &[&str] = &["wav", "mp3", "flac", "m4a", "ogg", "aac", "aiff"];

/// 选择多个输入音频。
///
/// `blocking_pick_files` 内部会 run_on_main_thread 再原地等待，绝不能在主线程调用，
/// 因此放到 spawn_blocking 里执行。
#[tauri::command]
async fn pick_audios(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("音频文件", AUDIO_EXTENSIONS)
            .blocking_pick_files();
        let files = picked.ok_or_else(|| "已取消".to_string())?;
        let mut paths = Vec::with_capacity(files.len());
        for handle in files {
            paths.push(handle.into_path().map_err(|e| e.to_string())?.display().to_string());
        }
        Ok(paths)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 选择输出目录
#[tauri::command]
async fn pick_output_dir(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app.dialog().file().blocking_pick_folder();
        picked
            .map(|h| h.into_path().map_err(|e| e.to_string()))
            .transpose()
            .map_err(|e| e)?
            .map(|p| p.display().to_string())
            .ok_or_else(|| "已取消".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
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
            export,
            discard,
            pick_audios,
            pick_output_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
