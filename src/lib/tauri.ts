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
  if (p.total > 0 && p.windows_total > 0) {
    return Math.min(
      100,
      Math.round(((p.windows_completed * p.total + p.completed) / (p.windows_total * p.total)) * 100),
    );
  }
  if (p.total > 0) return Math.min(100, Math.round((p.completed / p.total) * 100));
  if (p.windows_total > 0) {
    return Math.min(100, Math.round((p.windows_completed / p.windows_total) * 100));
  }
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
