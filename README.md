# StemBox-rs

伴奏 / 人声分离桌面工具。**Rust + Tauri 2** 后端，**React + TypeScript + Vite** 前端，
界面组件用 **shadcn/ui（Radix）+ Tailwind CSS v4**；分离引擎为
[demucs-rs](https://github.com/nikhilunni/demucs-rs)（HTDemucs v4 的 Rust 实现）。

> 这是 StemBox 的重构版本，取代原 Python（PyQt5 + Python demucs）实现。
> 旧版见 <https://github.com/ryan43705431/StemBox>。

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Tauri 2 |
| 后端 | Rust（demucs-core 推理、rodio 播放，待接） |
| 前端 | React 19 + TypeScript + Vite 8 |
| UI | shadcn/ui（Radix Base）+ Tailwind CSS v4 |
| 引擎 | demucs-rs（Vulkan / CPU 后端） |

## 开发环境

NixOS 上 Tauri 需要 WebKitGTK 等系统库，本项目用 devShell 提供：

```bash
nix develop
pnpm install
pnpm tauri dev
```

非 NixOS 请先按 [Tauri 前置要求](https://tauri.app/start/prerequisites/) 装好依赖。

## 功能规划

- [ ] 选择音频文件，2/4 轨分离（`htdemucs`），可选 `htdemucs_ft`
- [x] 项目骨架（本提交）
- [ ] 真实进度（demucs-rs `ForwardListener`）
- [ ] 结果列表与播放（WAV 输出）
- [ ] 界面打磨

## 许可

代码：MIT（待定）。引擎 demucs-rs 为 Apache-2.0。
