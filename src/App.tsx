import { useEffect, useMemo, useRef, useState } from "react";
import { openPath } from "@tauri-apps/plugin-opener";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";

import {
  cancel,
  listen,
  listModels,
  percentOf,
  pickAudio,
  pickOutputDir,
  prepareModel,
  separate,
  STAGE_LABELS,
  type ModelInfo,
  type Progress as ProgressEvent,
} from "@/lib/tauri";

export default function App() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelKey, setModelKey] = useState<string>("5hp");
  const [inputPath, setInputPath] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState("就绪");
  const [percent, setPercent] = useState(0);
  const [results, setResults] = useState<string[]>([]);
  const [message, setMessage] = useState<string>("");

  const resultsRef = useRef<string[]>([]);

  useEffect(() => {
    listModels().then(setModels).catch((e) => setMessage(String(e)));
  }, []);

  useEffect(() => {
    const unProgress = listen<ProgressEvent>("progress", (e) => {
      setPercent(percentOf(e.payload));
      setStage(STAGE_LABELS[e.payload.stage] ?? e.payload.stage);
    });
    const unDone = listen<string[]>("done", (e) => {
      resultsRef.current = e.payload;
      setResults(e.payload);
      setRunning(false);
      setStage("完成");
      setPercent(100);
    });
    const unError = listen<string>("error", (e) => {
      setRunning(false);
      setMessage(e.payload);
    });
    return () => {
      unProgress.then((f) => f());
      unDone.then((f) => f());
      unError.then((f) => f());
    };
  }, []);

  const selected = useMemo(
    () => models.find((m) => m.key === modelKey),
    [models, modelKey],
  );

  async function onStart() {
    if (!inputPath) {
      setMessage("请先选择音频文件");
      return;
    }
    setRunning(true);
    setPercent(0);
    setStage("准备中");
    setMessage("");
    try {
      // 权重缺失时先下载（可能耗时）
      await prepareModel(modelKey);
      await separate(inputPath, outputDir, modelKey);
    } catch (e) {
      setRunning(false);
      setMessage(String(e));
    }
  }

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-[60px] items-center gap-3 border-b border-border px-5">
        <span className="text-[15px] font-semibold tracking-tight">StemBox</span>
        <Badge variant="secondary" className="text-[11px] font-medium">
          v0.1.0 · UVR
        </Badge>
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground">Rust + Tauri</span>
      </header>

      <main className="flex flex-1 gap-4 overflow-hidden p-4">
        {/* 左栏：设置 */}
        <Card className="w-[336px] shrink-0">
          <CardHeader>
            <CardTitle className="text-sm">分离设置</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>输入音频</Label>
              <div className="flex gap-2">
                <Input
                  value={inputPath}
                  placeholder="未选择文件"
                  readOnly
                  className="text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => setInputPath(await pickAudio())}
                >
                  选择
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label>输出目录</Label>
              <div className="flex gap-2">
                <Input
                  value={outputDir}
                  placeholder="默认与输入同目录"
                  onChange={(e) => setOutputDir(e.target.value)}
                  className="text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => setOutputDir(await pickOutputDir())}
                >
                  选择
                </Button>
              </div>
            </div>

            <Separator />

            <div className="space-y-2">
              <Label>模型</Label>
              <Select value={modelKey} onValueChange={setModelKey} disabled={running}>
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m.key} value={m.key} className="text-xs">
                      {m.label}（{m.size_mb} MB）{m.available ? "" : " · 待下载"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selected && !selected.available && (
                <p className="text-[11px] text-muted-foreground">
                  首次使用会自动下载权重（{selected.size_mb} MB）
                </p>
              )}
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{stage}</span>
                <span>{running || percent > 0 ? `${percent}%` : ""}</span>
              </div>
              <Progress value={percent} className="h-1.5" />
            </div>

            <div className="flex gap-2">
              <Button className="flex-1" disabled={running} onClick={onStart}>
                开始分离
              </Button>
              <Button
                variant="outline"
                disabled={!running}
                onClick={() => {
                  cancel();
                  setStage("正在取消…");
                }}
              >
                取消
              </Button>
            </div>

            {message && (
              <p className="text-[11px] leading-relaxed text-destructive">{message}</p>
            )}
          </CardContent>
        </Card>

        {/* 右栏：结果 */}
        <Card className="flex-1">
          <CardHeader>
            <CardTitle className="text-sm">生成文件</CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[calc(100%-8px)]">
              {results.length === 0 ? (
                <p className="pt-8 text-center text-xs text-muted-foreground">
                  还没有产物
                </p>
              ) : (
                <ul className="space-y-2">
                  {results.map((path) => (
                    <li
                      key={path}
                      className="flex items-center gap-3 rounded-md border border-border px-3 py-2"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      <span className="flex-1 truncate text-xs">{path}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openPath(path).catch((e) => setMessage(String(e)))}
                      >
                        打开
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
