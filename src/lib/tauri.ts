import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface ModelInfo {
  key: string;
  label: string;
  size_mb: number;
  available: boolean;
}

/** 单个文件在处理过程中的进度 */
export interface Progress {
  file: string;
  stage: string;
  completed: number;
  total: number;
  windows_completed: number;
  windows_total: number;
}

export interface FileDone {
  file: string;
  outputs: string[];
}

export interface FileError {
  file: string;
  message: string;
}

export interface AllDone {
  session_id: string;
  outputs: string[];
}

export const listModels = () => invoke<ModelInfo[]>("models");

export const prepareModel = (key: string) => invoke<string>("prepare_model", { key });

/** 多选音频文件 */
export const pickAudios = () => invoke<string[]>("pick_audios");

export const pickOutputDir = () => invoke<string>("pick_output_dir");

/** 批量分离，返回会话 id */
export const separate = (inputs: string[], modelKey: string) =>
  invoke<string>("separate", { inputs, modelKey });

export const cancel = () => invoke<void>("cancel");

/** 把会话产物导出到用户目录 */
export const exportSession = (sessionId: string, targetDir: string) =>
  invoke<string[]>("export", { sessionId, targetDir });

/** 清理会话临时目录 */
export const discard = (sessionId: string) => invoke<void>("discard", { sessionId });

/** 把 FileProgress 折算成 0-100 */
export function percentOf(p: Progress): number {
  if (p.windows_total > 0) {
    return Math.min(100, Math.round((p.windows_completed / p.windows_total) * 100));
  }
  if (p.total > 0) return Math.min(100, Math.round((p.completed / p.total) * 100));
  return 0;
}

export const STAGE_LABELS: Record<string, string> = {
  Decode: "读取音频",
  LoadModel: "加载模型",
  Analysis: "分析",
  Inference: "分离中",
  Reconstruction: "重建",
  Encode: "写出",
  Complete: "完成",
};

export const listenProgress = (cb: (p: Progress) => void) =>
  listen<Progress>("progress", (e) => cb(e.payload));

export const listenFileDone = (cb: (d: FileDone) => void) =>
  listen<FileDone>("file-done", (e) => cb(e.payload));

export const listenFileError = (cb: (d: FileError) => void) =>
  listen<FileError>("file-error", (e) => cb(e.payload));

export const listenAllDone = (cb: (d: AllDone) => void) =>
  listen<AllDone>("all-done", (e) => cb(e.payload));

/** 全局错误（权重下载失败等） */
export const listenError = (cb: (text: string) => void) =>
  listen<string>("error", (e) => cb(e.payload));
