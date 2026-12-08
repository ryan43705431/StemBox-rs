import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface ModelInfo {
  key: string;
  label: string;
  size_mb: number;
  available: boolean;
}

export interface Progress {
  stage: string;
  completed: number;
  total: number;
  windows_completed: number;
  windows_total: number;
}

export const listModels = () => invoke<ModelInfo[]>("models");

export const prepareModel = (key: string) => invoke<string>("prepare_model", { key });

export const separate = (
  input: string,
  outputDir: string,
  modelKey: string,
) => invoke<void>("separate", { input, outputDir, modelKey });

export const cancel = () => invoke<void>("cancel");

export const pickAudio = () => invoke<string>("pick_audio");
export const pickOutputDir = () => invoke<string>("pick_output_dir");

/** 把 FileProgress 折算成 0-100 */
export function percentOf(p: Progress): number {
  // VR 模型按窗口上报（completed == windows_completed，total == windows_total）；
  // RoFormer 按 chunk 上报。两者取「占比大」的那个口径。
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

export { listen };

/** 进度事件 */
export const listenProgress = (cb: (p: Progress) => void) =>
  listen<Progress>("progress", (e) => cb(e.payload));

/** 完成事件：产物路径列表 */
export const listenDone = (cb: (files: string[]) => void) =>
  listen<string[]>("done", (e) => cb(e.payload));

/** 错误 / 取消事件 */
export const listenError = (cb: (text: string) => void) =>
  listen<string>("error", (e) => cb(e.payload));
