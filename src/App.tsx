import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  App as AntdApp,
  Badge,
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Input,
  List,
  Progress,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { FolderOpenOutlined, PlayCircleOutlined } from "@ant-design/icons";
import { openPath } from "@tauri-apps/plugin-opener";

import {
  cancel,
  listenDone,
  listenError,
  listenProgress,
  listModels,
  percentOf,
  pickAudio,
  pickOutputDir,
  prepareModel,
  separate,
  STAGE_LABELS,
  type ModelInfo,
} from "@/lib/tauri";

const { Text, Title } = Typography;

type Status = "idle" | "running" | "done" | "error";

/** 模型的一句话介绍 */
const MODEL_DESCRIPTIONS: Record<string, string> = {
  "5hp": "人声 / 伴奏分离，速度快（默认）",
  "6hp": "人声 / 伴奏分离，另一套权重",
  deecho: "去回声、去混响",
};

function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

const STATUS_META: Record<Status, { badge: "default" | "processing" | "success" | "error"; label: string }> = {
  idle: { badge: "default", label: "就绪" },
  running: { badge: "processing", label: "分离中" },
  done: { badge: "success", label: "完成" },
  error: { badge: "error", label: "失败" },
};

const CARD_SHADOW = "0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(15,23,42,0.06)";

export default function App() {
  const { message } = AntdApp.useApp();

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelKey, setModelKey] = useState("5hp");
  const [inputPath, setInputPath] = useState("");
  const [outputDir, setOutputDir] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [stage, setStage] = useState("就绪");
  const [percent, setPercent] = useState(0);
  const [results, setResults] = useState<string[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [totalSeconds, setTotalSeconds] = useState<number | null>(null);

  const startedAt = useRef<number>(0);
  const timer = useRef<number | null>(null);

  const selected = useMemo(
    () => models.find((m) => m.key === modelKey),
    [models, modelKey],
  );

  const running = status === "running";

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    stopTimer();
    startedAt.current = Date.now();
    setElapsed(0);
    timer.current = window.setInterval(() => {
      setElapsed((Date.now() - startedAt.current) / 1000);
    }, 250);
  }, [stopTimer]);

  useEffect(() => {
    listModels()
      .then(setModels)
      .catch((e) => message.error(`读取模型失败：${e}`));
    return stopTimer;
  }, [message, stopTimer]);

  useEffect(() => {
    const unProgress = listenProgress((p) => {
      setPercent(percentOf(p));
      setStage(STAGE_LABELS[p.stage] ?? p.stage);
    });
    const unDone = listenDone((files) => {
      stopTimer();
      setResults(files);
      setTotalSeconds((Date.now() - startedAt.current) / 1000);
      setStatus("done");
      setStage("完成");
      setPercent(100);
    });
    const unError = listenError((text) => {
      stopTimer();
      setStatus("error");
      setStage(text === "已取消" ? "已取消" : "失败");
    });
    return () => {
      unProgress.then((f) => f());
      unDone.then((f) => f());
      unError.then((f) => f());
    };
  }, [message, stopTimer]);

  async function onStart() {
    if (!inputPath) {
      message.warning("请先选择音频文件");
      return;
    }
    setStatus("running");
    setPercent(0);
    setStage("准备中");
    setResults([]);
    setTotalSeconds(null);
    startTimer();
    try {
      await prepareModel(modelKey);
      await separate(inputPath, outputDir, modelKey);
    } catch (e) {
      stopTimer();
      setStatus("error");
      message.error(String(e));
    }
  }

  const meta = STATUS_META[status];
  const inputName = inputPath.split(/[\\/]/).pop() ?? "";

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: "#f5f6f8" }}>
      {/* 顶栏 */}
      <header
        style={{
          height: 52,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 16px",
          background: "#fff",
          borderBottom: "1px solid #eceef2",
        }}
      >
        <Title level={4} style={{ margin: 0, fontWeight: 600 }}>
          StemBox
        </Title>
        <Tag color="blue" style={{ margin: 0 }}>
          v0.1.0 · UVR
        </Tag>
      </header>

      {/* 主体：铺满剩余高度 */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          gap: 16,
          padding: 16,
        }}
      >
        {/* 左：分离设置 */}
        <Card
          title="分离设置"
          size="small"
          styles={{
            body: { display: "flex", flexDirection: "column", gap: 16, overflow: "auto" },
          }}
          style={{
            width: 340,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            boxShadow: CARD_SHADOW,
          }}
        >
          <div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              输入音频
            </Text>
            <Space.Compact style={{ width: "100%", marginTop: 6 }}>
              <Input value={inputPath} readOnly placeholder="未选择文件" title={inputPath} />
              <Button onClick={async () => setInputPath(await pickAudio())}>选择</Button>
            </Space.Compact>
          </div>

          <div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              输出目录
            </Text>
            <Space.Compact style={{ width: "100%", marginTop: 6 }}>
              <Input
                value={outputDir}
                placeholder="默认与输入同目录"
                title={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
              />
              <Button onClick={async () => setOutputDir(await pickOutputDir())}>选择</Button>
            </Space.Compact>
          </div>

          <div>
            <Text type="secondary" style={{ fontSize: 12 }}>
              模型
            </Text>
            <Select
              value={modelKey}
              disabled={running}
              style={{ width: "100%", marginTop: 6 }}
              onChange={setModelKey}
              options={models.map((m) => ({
                value: m.key,
                label: (
                  <div style={{ lineHeight: 1.35, padding: "2px 0" }}>
                    <div>
                      {m.label}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {" "}
                        {m.size_mb} MB
                      </Text>
                    </div>
                    <div style={{ color: "#8c8c8c", fontSize: 12 }}>
                      {MODEL_DESCRIPTIONS[m.key] ?? ""}
                    </div>
                  </div>
                ) as ReactNode,
              }))}
            />
            <div style={{ marginTop: 6, fontSize: 12, color: "#8c8c8c" }}>
              {selected
                ? MODEL_DESCRIPTIONS[selected.key] ?? ""
                : ""}
              {selected && !selected.available
                ? `（首次使用会自动下载 ${selected.size_mb} MB）`
                : ""}
            </div>
          </div>

          <div style={{ marginTop: "auto", display: "flex", gap: 8 }}>
            <Button type="primary" block disabled={running} onClick={onStart}>
              开始分离
            </Button>
            <Button
              disabled={!running}
              onClick={() => {
                cancel();
                setStage("正在取消…");
              }}
            >
              取消
            </Button>
          </div>
        </Card>

        {/* 右：结果 + 详情 */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <Card
            title="生成文件"
            size="small"
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              boxShadow: CARD_SHADOW,
            }}
            styles={{ body: { flex: 1, minHeight: 0, overflow: "auto" } }}
          >
            {results.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有产物"
                style={{ margin: "auto", padding: "32px 0" }}
              />
            ) : (
              <List
                size="small"
                dataSource={results}
                renderItem={(path) => (
                  <List.Item
                    actions={[
                      <Tooltip title="即将支持" key="play">
                        <Button
                          type="text"
                          size="small"
                          icon={<PlayCircleOutlined />}
                          disabled
                        >
                          播放
                        </Button>
                      </Tooltip>,
                      <Button
                        type="text"
                        size="small"
                        icon={<FolderOpenOutlined />}
                        key="open"
                        onClick={() => openPath(path).catch((e) => message.error(String(e)))}
                      >
                        打开
                      </Button>,
                    ]}
                  >
                    <Text style={{ fontSize: 13 }} ellipsis={{ tooltip: path }}>
                      {path.split(/[\\/]/).pop()}
                    </Text>
                  </List.Item>
                )}
              />
            )}
          </Card>

          <Card
            title="分离详情"
            size="small"
            style={{ flexShrink: 0, boxShadow: CARD_SHADOW }}
          >
            <Flex align="center" gap={12} style={{ marginBottom: 12 }}>
              <Badge status={meta.badge} text={<Text strong>{meta.label}</Text>} />
              <Text type="secondary" style={{ fontSize: 13 }}>
                {stage}
              </Text>
              <div style={{ flex: 1 }} />
              <Text strong style={{ fontSize: 15, fontVariantNumeric: "tabular-nums" }}>
                {percent}%
              </Text>
            </Flex>

            <Progress
              percent={percent}
              status={status === "error" ? "exception" : running ? "active" : "normal"}
            />

            <Descriptions
              size="small"
              column={2}
              style={{ marginTop: 16 }}
              items={[
                { key: "model", label: "模型", children: selected?.label ?? modelKey },
                {
                  key: "time",
                  label: running ? "已用时间" : "总耗时",
                  children: formatDuration(running ? elapsed : (totalSeconds ?? elapsed)),
                },
                { key: "input", label: "输入", children: inputName || "—" },
                {
                  key: "output",
                  label: "输出目录",
                  children: outputDir || "与输入同目录",
                },
                { key: "count", label: "产物数量", children: `${results.length} 个` },
                { key: "engine", label: "引擎", children: "UVR-rs" },
              ]}
            />
          </Card>
        </div>
      </div>
    </div>
  );
}
