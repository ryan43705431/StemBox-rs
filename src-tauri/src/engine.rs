//! UVR-rs 引擎封装：模型管理、分离、进度与取消。
//!
//! UVR-rs（MIT）是纯 Rust 实现，直接读取 UVR 原始权重，不需要 ONNX/PyTorch。

use std::ops::ControlFlow;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use uvr_runtime::file_task::{separate_file, FileProgress, ModelSpec};
use uvr_runtime::model_catalog::ModelInfo;
use uvr_runtime::model_store::{self, Availability, DownloadOptions, DownloadSource};

/// 本机可用的模型（`1296` / BS-RoFormer 因 CPU 过慢不提供）
pub const AVAILABLE_MODELS: [&str; 3] = ["5hp", "6hp", "deecho"];

pub fn models_dir() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".local/share/StemBox/models")
}

pub fn sessions_dir() -> PathBuf {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".cache/StemBox/sessions")
}

/// 新建一个会话目录（存放本轮分离产物，试听后再导出）
pub fn create_session() -> Result<PathBuf> {
    let base = sessions_dir();
    std::fs::create_dir_all(&base).context("无法创建会话目录")?;
    let id = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .context("系统时间异常")?
        .as_millis();
    let dir = base.join(id.to_string());
    std::fs::create_dir_all(&dir).context("无法创建会话目录")?;
    Ok(dir)
}

pub fn model_info(key: &str) -> Result<ModelInfo> {
    ModelInfo::from_key(key).with_context(|| format!("未知模型：{key}"))
}

/// 返回可用权重的路径；缺失或不完整时自动下载并校验。
pub async fn ensure_model(key: &str) -> Result<PathBuf> {
    let info = model_info(key)?;
    let dir = models_dir();
    std::fs::create_dir_all(&dir).context("无法创建模型目录")?;
    let path = dir.join(info.filename);

    if matches!(
        model_store::inspect(info, &dir, |_| ControlFlow::Continue(()))?,
        Availability::Ready
    ) {
        return Ok(path);
    }

    eprintln!("[stembox] 下载模型 {}（{:.0} MB）…", info.filename, info.size_bytes as f64 / 1e6);
    let out = model_store::download(
        info,
        &dir,
        &DownloadOptions {
            source: DownloadSource::GitHub,
            proxy: None, // 走系统/环境代理
            replace_invalid: true,
        },
        |_| ControlFlow::Continue(()),
    )
    .await
    .context("模型下载失败：可手动把权重放到模型目录（见 README）")?;

    Ok(out.path)
}

/// 在调用方线程里执行分离；`cancel` 置位即停止，进度通过 `on_progress` 上报。
///
/// 返回统一命名后的产物：`<音频名>_vocals.wav` / `<音频名>_instrumental.wav`。
pub fn separate_blocking(
    input: &Path,
    output_dir: &Path,
    key: &str,
    weights: &Path,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(FileProgress),
) -> Result<Vec<PathBuf>> {
    let spec = ModelSpec::from_key(key).context("未知模型")?;
    std::fs::create_dir_all(output_dir).context("无法创建输出目录")?;

    let out = separate_file(spec, weights, input, output_dir, |p| {
        if cancel.load(Ordering::Relaxed) {
            return ControlFlow::Break(());
        }
        on_progress(p);
        ControlFlow::Continue(())
    })?;

    let stem = input
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "output".to_string());

    let mut renamed = Vec::with_capacity(out.paths.len());
    for (path, kind) in out.paths.iter().zip(out.kinds.iter()) {
        let suffix = match *kind {
            "vocals" | "primary" => "vocals",
            _ => "instrumental",
        };
        let target = output_dir.join(format!("{stem}_{suffix}.wav"));
        if path != &target {
            if std::fs::rename(path, &target).is_err() {
                std::fs::copy(path, &target).with_context(|| "复制产物失败")?;
                let _ = std::fs::remove_file(path);
            }
        }
        renamed.push(target);
    }
    Ok(renamed)
}
