import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  App as AntdApp,
  Badge,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  List,
  Progress,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { DeleteOutlined, FolderOpenOutlined, PlayCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";

import {
  cancel,
  discard,
  exportSession,
  listenAllDone,
  listenError,
  listenFileDone,
  listenFileError,
  listenProgress,
  listModels,
  percentOf,
  pickAudios,
  pickOutputDir,
  prepareModel,
  separate,
  STAGE_LABELS,
  type FileDone,
  type ModelInfo,
  type Progress as ProgressEvent,
} from "@/lib/tauri";

const { Text, Title } = Typography;

/** 模型的一句话介绍 */
const MODEL_DESCRIPTIONS: Record<string, string> = {
  "5hp": "人声 / 伴奏分离，速度快（默认）",
  "6hp": "人声 / 伴奏分离，另一套权重",
  deecho: "去回声、去混响",
};

const CARD_SHADOW = "0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(15,23,42,0.06)";

type TaskStatus = "pending" | "running" | "done" | "error";

interface Task {
  path: string;
  name: string;
  status: TaskStatus;
  stage: string;
  percent: number;
  outputs: string[];
  message?: string;
}

const STATUS_BADGE: Record<TaskStatus, "default" | "processing" | "success" | "error"> = {
  pending: "default",
  running: "processing",
  done: "success",
  error: "error",
};

const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;

export default function App() {
  const { message } = AntdApp.useApp();
  const audioRef = useRef<HTMLAudioElement>(null);

  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelKey, setModelKey] = useState("5hp");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [exported, setExported] = useState<string[]>([]);
  const [audio, setAudio] = useState<{ path: string; name: string } | null>(null);

  const patchTask = useCallback((name: string, patch: Partial<Task>) => {
    setTasks((list) => list.map((t) => (t.name === name ? { ...t, ...patch } : t)));
  }, []);

  useEffect(() => {
    listModels().then(setModels).catch((e) => message.error(`读取模型失败：${e}`));
  }, [message]);

  useEffect(() => {
    const unProgress = listenProgress((p: ProgressEvent) =>
      patchTask(p.file, {
        status: "running",
        stage: STAGE_LABELS[p.stage] ?? p.stage,
        percent: percentOf(p),
      }),
    );
    const unFileDone = listenFileDone((d: FileDone) =>
      patchTask(d.file, { status: "done", stage: "完成", percent: 100, outputs: d.outputs }),
    );
    const unFileError = listenFileError((d) =>
      patchTask(d.file, { status: "error", stage: "失败", message: d.message }),
    );
    const unAllDone = listenAllDone((d) => {
      setRunning(false);
      setSessionId(d.session_id);
    });
    const unError = listenError((text) => {
      setRunning(false);
      message.error(text);
    });
    return () => {
      unProgress.then((f) => f());
      unFileDone.then((f) => f());
      unFileError.then((f) => f());
      unAllDone.then((f) => f());
      unError.then((f) => f());
    };
  }, [message, patchTask]);

  useEffect(() => {
    if (audio && audioRef.current) audioRef.current.play().catch(() => {});
  }, [audio]);

  async function onAddFiles() {
    try {
      const paths = await pickAudios();
      if (!paths.length) return;
      setTasks((list) => {
        const existing = new Set(list.map((t) => t.path));
        return [
          ...list,
          ...paths
            .filter((p) => !existing.has(p))
            .map((p) => ({
              path: p,
              name: basename(p),
              status: "pending" as TaskStatus,
              stage: "待处理",
              percent: 0,
              outputs: [] as string[],
            })),
        ];
      });
    } catch (e) {
      message.error(String(e));
    }
  }

  async function onStart() {
    if (!tasks.length) {
      message.warning("请先添加音频文件");
      return;
    }
    setExported([]);
    setSessionId(null);
    setTasks((list) =>
      list.map((t) => ({
        ...t,
        status: "pending" as TaskStatus,
        stage: "排队中",
        percent: 0,
        outputs: [],
        message: undefined,
      })),
    );
    setRunning(true);
    try {
      await prepareModel(modelKey);
      const id = await separate(tasks.map((t) => t.path), modelKey);
      setSessionId(id);
    } catch (e) {
      setRunning(false);
      message.error(String(e));
    }
  }

  async function onExport() {
    if (!sessionId) return message.warning("还没有可导出的结果");
    if (!outputDir) return message.warning("请先选择输出目录");
    try {
      const files = await exportSession(sessionId, outputDir);
      setExported(files);
      message.success(`已导出 ${files.length} 个文件`);
    } catch (e) {
      message.error(String(e));
    }
  }

  async function onDiscard() {
    if (sessionId) {
      try {
        await discard(sessionId);
      } catch {
        /* 会话可能已清理 */
      }
    }
    setSessionId(null);
    setTasks([]);
    setExported([]);
    setAudio(null);
  }

  const outputs = tasks.flatMap((t) =>
    t.outputs.map((path) => ({ path, name: basename(path), task: t.name })),
  );
  const doneCount = tasks.filter((t) => t.status === "done").length;

  const card = (
    step: string,
    title: string,
    extra: ReactNode,
    style: CSSProperties,
    body: ReactNode,
  ) => (
    <Card
      size="small"
      title={
        <Flex align="center" gap={8}>
          <Tag color="blue" style={{ margin: 0 }}>
            {step}
          </Tag>
          <Text strong>{title}</Text>
          {extra}
        </Flex>
      }
      style={{ display: "flex", flexDirection: "column", boxShadow: CARD_SHADOW, ...style }}
      styles={{ body: { flex: 1, minHeight: 0, overflow: "auto" } }}
    >
      {body}
    </Card>
  );

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: "#f5f6f8" }}>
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
        <div style={{ flex: 1 }} />
        <Text type="secondary" style={{ fontSize: 12 }}>
          {tasks.length} 个文件 · 已完成 {doneCount}
          {tasks.length > 0 && (
            <Button type="link" size="small" onClick={onDiscard}>
              清空
            </Button>
          )}
        </Text>
      </header>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: 16,
        }}
      >
        {/* 第一行：① 选择音频 ｜ ② 去伴奏处理 */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 16 }}>
          {card(
            "1",
            "选择音频",
            <Button type="primary" size="small" icon={<PlusOutlined />} onClick={onAddFiles}>
              添加文件
            </Button>,
            { width: 340, flexShrink: 0 },
            tasks.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="还没有音频，点右上角添加"
                style={{ margin: "auto", padding: "24px 0" }}
              />
            ) : (
              <List
                size="small"
                dataSource={tasks}
                renderItem={(t) => (
                  <List.Item
                    actions={[
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        key="del"
                        onClick={() =>
                          setTasks((list) => list.filter((x) => x.name !== t.name))
                        }
                      />,
                    ]}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Text ellipsis={{ tooltip: t.path }} style={{ fontSize: 13 }}>
                        {t.name}
                      </Text>
                    </div>
                  </List.Item>
                )}
              />
            ),
          )}

          {card(
            "2",
            "去伴奏处理",
            <Flex gap={8} style={{ marginLeft: "auto" }}>
              <Select
                value={modelKey}
                disabled={running}
                style={{ width: 250 }}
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
              <Button type="primary" disabled={running || tasks.length === 0} onClick={onStart}>
                开始处理
              </Button>
              <Button disabled={!running} onClick={cancel}>
                取消
              </Button>
            </Flex>,
            { flex: 1, minWidth: 0 },
            tasks.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="处理队列会显示在这里"
                style={{ margin: "auto", padding: "24px 0" }}
              />
            ) : (
              <List
                size="small"
                dataSource={tasks}
                renderItem={(t) => (
                  <List.Item>
                    <div style={{ width: "100%", minWidth: 0 }}>
                      <Flex align="center" gap={8}>
                        <Badge status={STATUS_BADGE[t.status]} />
                        <Text ellipsis={{ tooltip: t.path }} style={{ fontSize: 13 }}>
                          {t.name}
                        </Text>
                        <div style={{ flex: 1 }} />
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {t.status === "error" ? t.message ?? "失败" : t.stage}
                        </Text>
                        <Text style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                          {t.status === "done" || t.status === "error" ? "" : `${t.percent}%`}
                        </Text>
                      </Flex>
                      {t.status === "running" && (
                        <Progress percent={t.percent} size="small" status="active" showInfo={false} />
                      )}
                    </div>
                  </List.Item>
                )}
              />
            ),
          )}
        </div>

        {/* 第二行：③ 试听 ｜ ④ 输出 */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 16 }}>
          {card(
            "3",
            "试听输出结果",
            <Text type="secondary" style={{ fontSize: 12, marginLeft: "auto" }}>
              {outputs.length} 个产物
            </Text>,
            { flex: 1, minWidth: 0 },
            <>
              {audio && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: "8px 12px",
                    background: "#fafafa",
                    border: "1px solid #eceef2",
                    borderRadius: 8,
                  }}
                >
                  <Text
                    type="secondary"
                    ellipsis={{ tooltip: audio.name }}
                    style={{ fontSize: 12, display: "block", marginBottom: 2 }}
                  >
                    {audio.name}
                  </Text>
                  <audio
                    ref={audioRef}
                    src={convertFileSrc(audio.path)}
                    controls
                    style={{ width: "100%", height: 36 }}
                  />
                </div>
              )}
              {outputs.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="处理完成后可在这里试听"
                  style={{ margin: "auto", padding: "24px 0" }}
                />
              ) : (
                <List
                  size="small"
                  dataSource={outputs}
                  renderItem={(o) => (
                    <List.Item
                      actions={[
                        <Button
                          type="text"
                          size="small"
                          icon={<PlayCircleOutlined />}
                          key="play"
                          onClick={() => setAudio({ path: o.path, name: o.name })}
                        >
                          试听
                        </Button>,
                      ]}
                    >
                      <div style={{ minWidth: 0 }}>
                        <Text ellipsis={{ tooltip: o.path }} style={{ fontSize: 13 }}>
                          {o.name}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {" "}
                          ← {o.task}
                        </Text>
                      </div>
                    </List.Item>
                  )}
                />
              )}
            </>,
          )}

          {card(
            "4",
            "选择输出路径并输出",
            <Button
              type="primary"
              size="small"
              disabled={!sessionId || running}
              onClick={onExport}
            >
              导出
            </Button>,
            { width: 340, flexShrink: 0 },
            <>
              <Text type="secondary" style={{ fontSize: 12 }}>
                输出目录
              </Text>
              <Space.Compact style={{ width: "100%", marginTop: 6 }}>
                <Input
                  value={outputDir}
                  placeholder="未选择（必选）"
                  title={outputDir}
                  onChange={(e) => setOutputDir(e.target.value)}
                />
                <Button
                  onClick={async () => {
                    try {
                      setOutputDir(await pickOutputDir());
                    } catch (e) {
                      message.error(String(e));
                    }
                  }}
                >
                  选择
                </Button>
              </Space.Compact>

              <div style={{ marginTop: 16 }}>
                {exported.length === 0 ? (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    处理完成后点「导出」，产物会复制到所选目录。
                  </Text>
                ) : (
                  <List
                    size="small"
                    dataSource={exported}
                    renderItem={(p) => (
                      <List.Item
                        actions={[
                          <Button
                            type="text"
                            size="small"
                            icon={<FolderOpenOutlined />}
                            key="open"
                            onClick={() => openPath(p).catch((e) => message.error(String(e)))}
                          >
                            打开
                          </Button>,
                        ]}
                      >
                        <Text ellipsis={{ tooltip: p }} style={{ fontSize: 12 }}>
                          {basename(p)}
                        </Text>
                      </List.Item>
                    )}
                  />
                )}
              </div>
            </>,
          )}
        </div>
      </div>
    </div>
  );
}
