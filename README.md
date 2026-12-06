<div align="center">

<img src="public/favicon.svg" alt="Stillwater Deck Logo" width="84" height="84" />

# 止水台 · Stillwater Deck

**人莫鉴于流水，而鉴于止水**

本地优先、零静默扫描的 macOS 个人数字中枢与 AI 工作台<br/>
*A Local-First, Privacy-First Personal Command Deck & AI Workspace for macOS*

[![Platform](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=flat-square&logo=apple&logoColor=white)](https://github.com/nans94759-sketch/stillwater-deck/releases/latest)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Local First](https://img.shields.io/badge/Privacy-100%25%20Local--First-10B981?style=flat-square)](#隐私与安全架构)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)

[为什么做止水台](#-为什么做止水台) · [AI 能力](#-ai-原生能力全景) · [界面预览](#-界面实拍) · [功能矩阵](#-功能模块全景) · [快速开始](#-快速开始) · [隐私架构](#-隐私与安全架构) · [下载安装包](https://github.com/nans94759-sketch/stillwater-deck/releases/latest)

<br/>

<img src="docs/screenshots/02-overview-light.png" alt="Stillwater Deck Overview Light" width="100%" />

</div>

---

## ✨ 为什么做「止水台」？

开发者、独立创作者与高频 AI 使用者的日常工具高度割裂：**任务散落在看板、Skills 分布在多个 Agent 目录、MCP 配置分散在不同客户端、中转站额度与分组倍率难以比价、书签和环境工具各处孤立**。

**止水台（Stillwater Deck）** 将这些高频工作流收敛为一个安静、可控、完全运行在你自己电脑上的个人数字总控台：

- **100% Local-First，数据不出本机**：核心数据以原子写入保存于本机 `store.json` 与独立 SQLite/加密库，零云端账号绑定，零遥测上传。
- **默认零静默扫描（Opt-In Only）**：全新安装首次打开**不会**偷读你的书签、目录、GitHub 或凭证。所有本地扫描能力拆分为 **8 项独立授权开关**，按需勾选才接入。
- **原生 macOS 桌面应用 + 无缝 Web 模式**：基于 Tauri v2 + 内嵌 Node Sidecar 打包为独立 `.dmg`（~42 MB），支持原生菜单栏托盘与透明毛玻璃标题栏，也支持源码一键启动浏览器版本。
- **AI & MCP 原生工作台**：内置跨客户端 MCP 配置同步、本地混合 RAG 检索（FTS5 + 向量）、AI 参谋（`⌘J`）与只读/受控 MCP Server 协议接口。

---

## 🤖 AI 原生能力全景

止水台内置了完整、可控、**零后台静默扣费**的本地 AI 工作流引擎，覆盖日常问答决策、知识库检索、批量资产整理与多端 Agent 双向打通：

| AI 能力 | 核心机制与亮点 |
| :--- | :--- |
| **全局 AI 参谋（`⌘J`）** | 跨 12 个工作台板块按域检索与流式对话，支持 `@专家` 召唤、内联 `[1]` `[2]` 原文溯源跳转、以及一键将 AI 建议转化为**任务 / 备忘录 / 长期记忆**；对话上下文自动执行密钥脱敏 |
| **专家智库本地混合 RAG & 阅读器** | 内置 `SQLite FTS5 + bge-m3` 离线混合向量检索，支持跨百篇文章「向 TA 提问」、全屏阅读批注、以及单篇 **AI 划重点 / AI 概括 / 问这篇** |
| **一键 AI 智能整理（Dry-Run 预览）** | 覆盖本机软件、网址书签、AI Skills、MCP 与视频收藏；执行前先展示**待处理数、分批请求数与预估 Token**，生成完整提案后再由用户确认应用 |
| **按需 AI 简报与复盘** | 首页「今日 AI 参谋简报」、每日 RSS 晨报摘要、每周工作总结与本地财务建议，全部遵循**手动触发**原则，绝不后台偷跑流量与费用 |
| **多模型与本地 Ollama 无缝切换** | 支持 DeepSeek、OpenAI、Gemini、自定义 OpenAI 兼容端点及免 API Key 的本地 Ollama；API Key 仅保存在本机 `0600` 权限独立文件中 |
| **多 Agent 雷达与双向 MCP Hub** | 统一读取 Antigravity、Codex、Claude Code、Cursor 等本地会话目录，并自带只读/受控写入的本地 MCP Server，让外部 AI 客户端安全读取你的工作台 |

### AI 功能实拍

| 🧠 全局 AI 参谋（跨板块溯源 + 一键转任务） | 📖 全屏阅读器（划线批注 + AI 划重点 / 概括 / 提问） |
| :---: | :---: |
| <img src="docs/screenshots/16-ai-assistant.png" alt="Global AI Assistant Drawer" width="100%" /> | <img src="docs/screenshots/17-expert-reader.png" alt="Full-Screen Reader with AI Controls" width="100%" /> |

| 🔍 专家智库（本地混合 RAG 跨篇提问与原文引用） | ✨ AI 智能分类（Dry-Run 批量预算预览与确认） |
| :---: | :---: |
| <img src="docs/screenshots/18-expert-ask.png" alt="Expert Ask Hybrid RAG" width="100%" /> | <img src="docs/screenshots/19-ai-organize.png" alt="AI Batch Organize Dry-Run Modal" width="100%" /> |

| 🔑 多模型接入（DeepSeek / OpenAI / 本地 Ollama） | 🤖 Agent 来源配置（多 AI 客户端会话目录适配） |
| :---: | :---: |
| <img src="docs/screenshots/20-ai-models.png" alt="AI Model Provider Configuration" width="100%" /> | <img src="docs/screenshots/21-agent-sources.png" alt="Agent Sources Adapter Settings" width="100%" /> |

---

## 📸 界面实拍

### 浅色 / 深色双主题对比

| ☀️ 浅色模式（总览看板） | 🌙 深色模式（总览看板） |
| :---: | :---: |
| <img src="docs/screenshots/02-overview-light.png" alt="Overview Light Mode" width="100%" /> | <img src="docs/screenshots/03-overview-dark.png" alt="Overview Dark Mode" width="100%" /> |

### 首次启动授权引导 · 全球城市气象 · 细粒度隐私控制台

<details open>
<summary><b>首次启动：最小授权引导 &amp; 全球城市实时检索</b></summary>
<br/>
<p>拒绝“一打开就满屏扫数据”。首次启动直接展示 8 项本地读取授权开关（明确标注低敏感 / 含本地账号配置），内置全球主要城市目录并结合 Open-Meteo 实时地理编码，支持一键快捷切换或中英文搜索全球任意城市与地区。</p>
<img src="docs/screenshots/01-onboarding.png" alt="First Run Onboarding Modal" width="100%" />
</details>

| 🌤️ 天气与环境监测（多源容灾 + AQI） | 🔒 工作台设置（8 项本地权限随时启停） |
| :---: | :---: |
| <img src="docs/screenshots/04-weather.png" alt="Weather & Air Quality Module" width="100%" /> | <img src="docs/screenshots/05-privacy-settings.png" alt="Privacy & Scan Authorization Settings" width="100%" /> |

### AI 生态中枢：API 中转站比价 · MCP 接口中心 · 技能中心 · 外部 AI 接入

<details open>
<summary><b>一站打通模型成本、跨客户端 MCP 配置与本地 Skills 资产</b></summary>
<br/>

| 💰 中转站与模型比价（支持分组倍率与别名还原） | 🔌 MCP 接口中心（7 大 AI 客户端配置一键同步） |
| :---: | :---: |
| <img src="docs/screenshots/06-relays.png" alt="API Relay Monitor & Pricing" width="100%" /> | <img src="docs/screenshots/07-mcp-hub.png" alt="MCP Hub Across Clients" width="100%" /> |

| ✨ 本地技能中心（跨目录聚合 `SKILL.md`） | 🛡️ 外部 AI 接入（模块级只读授权与本地 MCP） |
| :---: | :---: |
| <img src="docs/screenshots/08-skills.png" alt="Local AI Skills Center" width="100%" /> | <img src="docs/screenshots/15-ai-access.png" alt="External AI MCP Access" width="100%" /> |

</details>

### 知识与效率：专家智库本地 RAG · 任务看板 · 项目进度 · 方法论与 SOP

<details open>
<summary><b>从个人知识向量库到任务、里程碑与可执行工作流闭环</b></summary>
<br/>

| 🧠 专家智库（本地 `bge-m3` 混合 RAG + 全屏批注） | ✅ 任务看板（四象限优先级与三列拖拽流转） |
| :---: | :---: |
| <img src="docs/screenshots/10-experts.png" alt="Experts Knowledge Base & Local RAG" width="100%" /> | <img src="docs/screenshots/11-tasks.png" alt="Tasks Kanban Board" width="100%" /> |

| 📈 项目进度（里程碑与关联任务自动汇总） | 📐 方法论与工作流 SOP（可勾选模板沉淀） |
| :---: | :---: |
| <img src="docs/screenshots/12-projects.png" alt="Project Progress & Milestones" width="100%" /> | <img src="docs/screenshots/13-workflows.png" alt="Methodologies & Workflows SOP" width="100%" /> |

</details>

### 本机工作台：软件管理 & 全局命令面板 (`⌘K`)

| 📦 软件管理（AI 智能分类与一键启动） | ⌘ 全局命令面板（跨模块毫秒级检索直达） |
| :---: | :---: |
| <img src="docs/screenshots/09-software.png" alt="Software Manager" width="100%" /> | <img src="docs/screenshots/14-command-palette.png" alt="Global Command Palette" width="100%" /> |

---

## 🧩 功能模块全景

| 领域 | 模块 | 核心能力 |
| :--- | :--- | :--- |
| **效能推进** | **总览看板 · 任务看板 · 计划蓝图 · 项目进度 · AI 项目雷达** | 任务流转（P0–P3 优先级、今日待办/进行中/已完成）、季度与周度 OKR 关键结果、里程碑进度追踪；授权后可汇总主流本地 AI 编程助手历史会话与项目目录 |
| **知识与记录** | **每日日报 · 随手备忘 · 专家智库 · 方法论与工作流** | 离线/RSS 每日简报与执行总结、置顶便签与标签检索、Markdown 文章阅读与本地 RAG 混合检索、可复用的 SOP 检查清单 |
| **资源与工具** | **软件管理 · 网址导航 · 文件工作区 · 技能中心 · MCP Hub** | 本机 `/Applications` 一键启动、多浏览器书签整合与自定义分类导航、安全只读目录浏览、统一管理多客户端 `SKILL.md` 与跨客户端 MCP Server 配置同步 |
| **账号与 AI 成本** | **API 中转站比价 · GitHub 账号切换 · 账号台账与接口** | 自动探测多种主流 API 中转协议（余额/模型分组倍率/跨站实付比价/别名映射）、`gh` 多账号一键切换与系统身份联动、非敏感台账元数据管理（内置明文密钥拦截，绝不存储明文密码） |
| **资产与运维** | **个人记账 · 云主机监控 · 本地端口服务 · 网站监控** | 本地账单解析与净资产视图（全本机离线计算）、SSH 主机探测与端口服务安全启停、站点可用性与延迟监测 |
| **社媒与环境** | **社媒运营中枢 · 天气与环境 · 全局搜索 (`⌘K`) · AI 参谋 (`⌘J`)** | 账号矩阵与内容排期日历（内置 AES-256-GCM 加密保险库）、全球多城市天气与穿衣/空气质量建议、毫秒级全局命令面板 |

---

## 🚀 快速开始

### 方式一：下载 macOS 独立桌面版（推荐）

前往 [GitHub Releases](https://github.com/nans94759-sketch/stillwater-deck/releases/latest) 下载适用于 Apple Silicon (`arm64`) 的 `.dmg` 安装包，双击挂载后将 **止水台.app** 拖入「应用程序」目录即可。

> **macOS 首次打开提示说明**：开源安装包当前采用本地 Ad-hoc 签名，尚未经过 Apple 公证（Notarization）。如果系统提示「无法验证开发者」或「已损坏」，请在终端执行一次以下命令移除隔离属性后重新打开：
> ```bash
> xattr -cr /Applications/止水台.app
> ```

桌面端数据独立保存在 `~/Library/Application Support/com.stillwater.deck/`，与源码开发目录互不干扰。

---

### 方式二：从源码运行（Web / 开发模式）

**环境要求**：Node.js `>= 20`（推荐 22/24）、`pnpm >= 9`

```bash
# 1. 克隆仓库
git clone https://github.com/nans94759-sketch/stillwater-deck.git
cd stillwater-deck

# 2. 安装依赖
pnpm install

# 3. 启动前后端热更新开发模式
pnpm dev
```

- 开发前端地址：`http://127.0.0.1:5178`
- 后端 API 地址：`http://127.0.0.1:4318`

或者构建生产版本直接启动：

```bash
pnpm build
pnpm start
# 或双击macOS快捷脚本 ./启动面板.command
```

---

### 方式三：自行构建 macOS `.dmg` 安装包

构建独立桌面安装包需要 **Rust 工具链** 与 **Bun**（用于将 Node 服务端打包为单文件 CJS），以及放置独立 Node 二进制至 `src-tauri/binaries/stillwater-node-aarch64-apple-darwin`（参见 [prepare-desktop-resources.mjs](scripts/prepare-desktop-resources.mjs)）。

```bash
# 1. 运行类型检查与全量测试
pnpm typecheck && pnpm test

# 2. 构建前端、服务端单文件包、签名 .app 并生成压缩 .dmg
pnpm desktop:build
```

打包产物位于 `src-tauri/target/release/bundle/dmg/`。

---

## 🔒 隐私与安全架构

1. **严格仅绑定本机回环**：Express 后端服务默认仅监听 `127.0.0.1`，不对外网或局域网暴露端口。
2. **8 项最小权限网关**：后端路由与启动接口均受 `scanPermissions` 开关控制，未授权的域直接返回空列表与 `disabledByPermission: true`，不会触碰磁盘。
3. **明文密钥主动拦截（Secret Guard）**：账号台账、MCP 配置写入、社媒备注与外部接口前后端均内置密钥特征识别，拦截误粘贴的明文 API Key、JWT、GitHub Token 与私钥片段；外部模型密钥与社媒凭据仅以 `0600` 权限或加密保险库形式保存在本地忽略目录中。
4. **SSRF 与路径安全校验**：对每日日报 RSS/Atom 抓取与本地文件浏览实施私网/回环 IP 拦截、重定向验证及目录越界检查。

---

## 🛠 技术栈与目录结构

- **Frontend**：React 19 · TypeScript · Tailwind CSS v4 · HeroUI v3 · Lucide Icons · Vite 6
- **Backend**：Express 5 · Node.js · 原子持久化 (`store.json`) · 原生 MCP Server (`server/mcp.ts`)
- **Desktop**：Tauri v2 (Rust) · Embedded Node Sidecar · macOS Overlay Titlebar & Tray Icon
- **Testing**：Vitest（`112+` 单元测试覆盖便携性、离线 RAG、加密保险库、SSRF 防护与城市检索）

```text
stillwater-deck/
├── src/                  # React 19 前端页面、模块组件与 UI 原语
├── server/               # Express 本地 API、系统扫描、MCP Server 与各类适配器
├── shared/               # 前后端共享类型定义、权限模型与密钥拦截规则
├── src-tauri/            # Tauri v2 macOS 原生外壳、托盘与 Sidecar 生命周期管理
├── scripts/              # 桌面端资源整理与签名 DMG 构建脚本
├── tests/                # Vitest 单元测试与可移植性零残留扫描
└── docs/screenshots/     # README 实拍展示截图
```

---

## 🗺 Roadmap

- [ ] 支持自定义插件模块与外部工作流导入导出
- [ ] macOS 通用架构（Universal Binary）与自动签名公证流水线
- [ ] iCloud / 本地加密目录同步辅助工具
- [ ] 更丰富的第三方 AI 编程工具与浏览器书签适配器

---

## 📄 License

本项目基于 [MIT License](LICENSE) 开源。欢迎提交 Issue 或 Pull Request 一起打磨这个本地优先的数字工作台。
