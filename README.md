# StemBox-rs

伴奏 / 人声分离桌面工具。**Rust + Tauri 2**，前端 **React + TypeScript + Vite + shadcn/ui**，
分离引擎为 **[UVR-rs](https://github.com/IronHpc/UVR-rs)**（纯 Rust 实现，直接读取 UVR 原始权重，不需要 Python / PyTorch / ONNX）。

> 这是 StemBox 的重构版，取代旧的 Python（PyQt5 + Python demucs）实现：
> <https://github.com/ryan43705431/StemBox>

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Tauri 2 |
| 后端 | Rust：UVR-rs 推理、进度事件、取消 |
| 前端 | React 19 + TypeScript + Vite 8 |
| UI | Ant Design 6（中文 locale、可换主题） |

## 引擎与模型

内置三个模型（`uvr-core` 的 `ModelSpec`）：

| key | 名称 | 大小 | 输出 |
|---|---|---|---|
| `5hp`（默认） | Karaoke 5-HP | 127 MB | 人声 / 伴奏 |
| `6hp` | Karaoke 6-HP | 127 MB | 人声 / 伴奏 |
| `deecho` | DeEcho / DeReverb | 224 MB | primary / residual |

实测（i5-1135G7，30 秒音频）：5-HP 约 **21 秒**（≈1.4× 实时）。
BS-RoFormer 1296（SDR 最高）在本机 CPU 上约需 20 分钟，**不提供**。

### 权重放哪里

```
~/.local/share/StemBox/models/
├── 5_HP-Karaoke-UVR.pth
├── 6_HP-Karaoke-UVR.pth
└── UVR-DeEcho-DeReverb.pth
```

首次使用若缺权重，应用会尝试自动下载（GitHub Releases，走系统/环境代理）；
若下载失败，按上面的文件名手动放入即可。各文件的 SHA-256 见 UVR-rs 的
`references/targets.json`。

输出固定 WAV，命名为 `<音频名>_vocals.wav` / `<音频名>_instrumental.wav`。

## 开发

NixOS 上 Tauri 需要 WebKitGTK 等系统库，本项目用 devShell 提供：

```bash
nix develop
pnpm install
pnpm tauri dev      # 开发
pnpm tauri build    # 打包
```

非 NixOS 请先装好 [Tauri 前置依赖](https://tauri.app/start/prerequisites/)。

## 结构

```
flake.nix              # devShell：Rust/Node + Tauri Linux 依赖
src/                   # 前端
│   ├── App.tsx         # 主界面（设置 / 生成文件 / 分离详情）
│   ├── lib/tauri.ts    # invoke / 事件封装、进度折算
│   └── main.tsx        # ConfigProvider（中文 + 主题）
└── src-tauri/
    ├── Cargo.toml
    └── src/
        ├── main.rs / lib.rs   # Tauri 命令与事件
        └── engine.rs          # UVR-rs 封装（模型管理/分离/进度/取消）
```

## 许可

代码 MIT（待定）。引擎 UVR-rs 为 MIT；模型权重版权归原发布者。
