<div align="center">

<img src="public/favicon.svg" alt="Stillwater Deck Logo" width="84" height="84" />

# 止水台 · Stillwater Deck

**人莫鉴于流水，而鉴于止水**

完全运行在自己电脑上的 macOS 个人总控台与 AI 工作台<br/>
*A Local-First, Privacy-First Personal Command Deck & AI Workspace for macOS*

[![Platform](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=flat-square&logo=apple&logoColor=white)](https://github.com/nans94759-sketch/stillwater-deck/releases/latest)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Local First](https://img.shields.io/badge/Privacy-100%25%20Local--First-10B981?style=flat-square)](#隐私与安全设计)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)

[为什么做止水台](#-为什么做止水台) · [AI 功能](#-内置-ai-功能) · [界面截图](#-界面截图) · [全部功能](#-全部功能一览) · [快速开始](#-快速开始) · [隐私与安全](#-隐私与安全设计) · [下载安装包](https://github.com/nans94759-sketch/stillwater-deck/releases/latest)

<br/>

<img src="docs/screenshots/02-overview-light.png" alt="Stillwater Deck Overview Light" width="100%" />

</div>

---

## ✨ 为什么做「止水台」？

写代码或高频用 AI 时，日常工具经常散成一地：任务记在一个地方，Claude Code / Codex / Cursor 的 Skills 和 MCP 配置各放各的目录，好几个 API 中转站谁更便宜、哪个分组倍率低很难放一起对比，常用书签和文章也各处分散。

我做 **止水台（Stillwater Deck）**，就是想把这些每天都要打开的东西收进同一个桌面工具里，同时守住两条底线：

- **数据只留在本机**：所有记录都存在你自己的电脑上（`store.json` 和本地数据库），不需要注册账号，也不会往云端传任何数据。
- **不点授权，绝对不扫盘**：软件刚装好时是一片干净的空白。不会偷偷去翻你的浏览器书签、本机目录、GitHub 或接口配置；所有本地扫描拆成了 **8 个开关**，你勾哪个它才读哪个。
- **桌面端与网页版两用**：基于 Tauri v2 + 内嵌 Node 服务打成独立 `.dmg`（约 42 MB），打开就能用；也可以直接拉源码用浏览器跑。
- **内置 AI 工具和 MCP 支持**：自带 AI 参谋（`⌘J`）、本地知识库问答、各家客户端 MCP 配置同步，也可以通过本地 MCP Server 让外部 AI 客户端读取你勾选的工作台内容。

---

## 🤖 内置 AI 功能

所有需要调用大模型的功能都**只在你手动点击时才会发起请求**，不会在后台自己跑任务或偷偷扣费：

| 功能 | 具体能做什么 |
| :--- | :--- |
| **全局 AI 参谋（`⌘J`）** | 可选 12 个工作台板块作为上下文流式对话，支持 `@专家` 一起讨论；回答里带 `[1]` `[2]` 原文来源标注，也能把建议一键转成**任务 / 备忘 / 长期记忆**。发出去的上下文会自动屏蔽敏感密钥 |
| **专家智库问答 & 阅读器** | 用本地的 `SQLite FTS5 + bge-m3` 对收录文章做检索，支持向某个专家一次提问上百篇文章；打开全屏阅读器可以划线记笔记，也可以随时点 **AI 划重点 / AI 概括 / 问这篇** |
| **AI 一键整理（先看方案再改）** | 支持给软件、书签、Skills、MCP 和视频收藏自动分类并写简介；开始前会先估算要处理多少条、分几批、大概消耗多少 Token，生成对比列表后由你点确认才会写入 |
| **按需生成简报与复盘** | 首页「今日 AI 参谋简报」、每日 RSS 晨报摘要、每周工作总结和本地记账建议，都是什么时候想看什么时候手动点生成 |
| **多模型与本地 Ollama 接入** | 支持 DeepSeek、OpenAI、Gemini、自定义兼容接口，也支持免 Key 的本地 Ollama；填进去的 API Key 只留在本地 `0600` 权限的文件里 |
| **多 Agent 记录与双向 MCP** | 授权后可汇总 Antigravity、Codex、Claude Code、Cursor 等工具的历史会话与项目状态；同时自带本地 MCP Server，方便外部 AI 客户端按权限读取工作台 |

### AI 功能截图

| 🧠 全局 AI 参谋（引用来源 + 一键转任务） | 📖 全屏阅读器（划线批注 + AI 划重点 / 概括 / 提问） |
| :---: | :---: |
| <img src="docs/screenshots/16-ai-assistant.png" alt="Global AI Assistant Drawer" width="100%" /> | <img src="docs/screenshots/17-expert-reader.png" alt="Full-Screen Reader with AI Controls" width="100%" /> |

| 🔍 专家智库（本地检索 + 跨篇问答引用） | ✨ AI 智能分类（先看数量与 Token 估算，确认后再改） |
| :---: | :---: |
| <img src="docs/screenshots/18-expert-ask.png" alt="Expert Ask Hybrid RAG" width="100%" /> | <img src="docs/screenshots/19-ai-organize.png" alt="AI Batch Organize Preview Modal" width="100%" /> |

| 🔑 模型配置（DeepSeek / OpenAI / 本地 Ollama） | 🤖 Agent 来源设置（统一管理各 AI 编程工具会话目录） |
| :---: | :---: |
| <img src="docs/screenshots/20-ai-models.png" alt="AI Model Provider Configuration" width="100%" /> | <img src="docs/screenshots/21-agent-sources.png" alt="Agent Sources Adapter Settings" width="100%" /> |

---

## 📸 界面截图

### 浅色 / 深色主题对比

| ☀️ 浅色模式（总览首页） | 🌙 深色模式（总览首页） |
| :---: | :---: |
| <img src="docs/screenshots/02-overview-light.png" alt="Overview Light Mode" width="100%" /> | <img src="docs/screenshots/03-overview-dark.png" alt="Overview Dark Mode" width="100%" /> |

### 首次打开引导 · 天气与环境 · 隐私开关

<details open>
<summary><b>首次启动：先选所在城市与扫描权限，再进入主界面</b></summary>
<br/>
<p>刚打开时不会默认读取任何私人目录，先让你选好需要开启的 8 项本地权限，再挑一个自己所在的城市（支持全球常见城市快捷选择，也支持中英文搜索全球任意城市或地区）。</p>
<img src="docs/screenshots/01-onboarding.png" alt="First Run Onboarding Modal" width="100%" />
</details>

| 🌤️ 天气与环境（实时实况、穿衣建议与 AQI） | 🔒 工作台设置（8 项本地权限随时开关） |
| :---: | :---: |
| <img src="docs/screenshots/04-weather.png" alt="Weather & Air Quality Module" width="100%" /> | <img src="docs/screenshots/05-privacy-settings.png" alt="Privacy & Scan Authorization Settings" width="100%" /> |

### API 费用对比 · MCP 配置管理 · Skills · 外部 AI 接入

<details open>
<summary><b>把分散的模型比价、各客户端 MCP 配置与本地 Skills 放到一处管理</b></summary>
<br/>

| 💰 API 中转站与模型比价（支持分组倍率与别名识别） | 🔌 MCP 接口中心（多个 AI 客户端配置一键同步/启停） |
| :---: | :---: |
| <img src="docs/screenshots/06-relays.png" alt="API Relay Monitor & Pricing" width="100%" /> | <img src="docs/screenshots/07-mcp-hub.png" alt="MCP Hub Across Clients" width="100%" /> |

| ✨ 本地技能中心（汇总各目录 `SKILL.md`） | 🛡️ 外部 AI 接入（按板块勾选可读取范围） |
| :---: | :---: |
| <img src="docs/screenshots/08-skills.png" alt="Local AI Skills Center" width="100%" /> | <img src="docs/screenshots/15-ai-access.png" alt="External AI MCP Access" width="100%" /> |

</details>

### 知识库 · 任务看板 · 项目进度 · 常用流程

<details open>
<summary><b>记笔记、盯项目进度，顺手把常用方法保存成可勾选清单</b></summary>
<br/>

| 🧠 专家智库（本地混合检索 + 阅读笔记） | ✅ 任务看板（四象限优先级与三列拖拽） |
| :---: | :---: |
| <img src="docs/screenshots/10-experts.png" alt="Experts Knowledge Base & Local RAG" width="100%" /> | <img src="docs/screenshots/11-tasks.png" alt="Tasks Kanban Board" width="100%" /> |

| 📈 项目进度（里程碑与关联任务自动算进度） | 📐 方法论与工作流（直接按步骤勾选的清单模板） |
| :---: | :---: |
| <img src="docs/screenshots/12-projects.png" alt="Project Progress & Milestones" width="100%" /> | <img src="docs/screenshots/13-workflows.png" alt="Methodologies & Workflows SOP" width="100%" /> |

</details>

### 本机工具：软件管理 & 全局搜索 (`⌘K`)

| 📦 软件管理（本机应用分类与快捷启动） | ⌘ 全局搜索（按 `⌘K` 秒搜所有软件、文件与板块） |
| :---: | :---: |
| <img src="docs/screenshots/09-software.png" alt="Software Manager" width="100%" /> | <img src="docs/screenshots/14-command-palette.png" alt="Global Command Palette" width="100%" /> |

---

## 🧩 全部功能一览

| 分类 | 包含板块 | 主要用途 |
| :--- | :--- | :--- |
| **效率与项目** | **总览看板 · 任务看板 · 计划蓝图 · 项目进度 · AI 项目雷达** | 任务拖拽流转（P0–P3 优先级）、OKR 进度滑块、里程碑自动计算；开启授权后可汇总各本地 AI 编程工具的最近对话和项目目录 |
| **知识与记录** | **每日日报 · 每周总结 · 随手备忘 · 视频收藏 · 专家智库 · 方法论** | 每日 RSS 晨报阅读、灵感便签、视频收藏整理、专家文章本地向量检索与批注，以及可反复重置勾选的操作清单 |
| **本机资源** | **软件管理 · 网址导航 · 文件工作区 · 技能中心 · MCP 接口中心** | `/Applications` 应用快速启动、Chrome/Arc/Edge 等书签整合与手动分类、只读目录浏览、统一查看 `SKILL.md` 与同步跨客户端 MCP |
| **账号与费用** | **API 中转站 · GitHub 账号 · 账号台账与接口** | 自动识别多协议中转站余额、分组倍率、别名映射与跨站比价；一键切换全局 `gh` 账号和 git 身份；非敏感账号登记（拦截明文密码与 Key） |
| **记账与运维** | **个人记账 · 云主机监控 · 本地服务 · 网站监控** | 本地导入账单与净资产统计（全程离线计算）、SSH 主机状态检查、本机监听端口识别与安全停服、网站可用性测速 |
| **社媒与天气** | **社媒运营 · 天气与环境 · 全局搜索 (`⌘K`) · AI 参谋 (`⌘J`)** | 账号记录与排期日历（敏感信息走本地加密库存储）、全球城市天气与穿衣/空气质量提示、`⌘K` 快速跳转 |

---

## 🚀 快速开始

### 方式一：直接下载 macOS 安装包（推荐）

前往 [GitHub Releases](https://github.com/nans94759-sketch/stillwater-deck/releases/latest) 下载适用于 Apple Silicon (`arm64`) 的 `.dmg` 安装包，双击打开后把 **止水台.app** 拖进「应用程序」即可。

> **关于首次打开时的安全提示**：目前安装包使用本地 Ad-hoc 签名，还没有经过 Apple 公证（Notarization）。如果打开时系统提示「无法验证开发者」或「已损坏」，在终端执行下面这行命令去掉隔离属性即可正常使用：
> ```bash
> xattr -cr /Applications/止水台.app
> ```

桌面端数据保存在 `~/Library/Application Support/com.stillwater.deck/`，和源码目录彼此独立。

---

### 方式二：拉源码在本地运行

**环境要求**：Node.js `>= 20`（推荐 22 或 24）、`pnpm >= 9`

```bash
# 1. 克隆仓库
git clone https://github.com/nans94759-sketch/stillwater-deck.git
cd stillwater-deck

# 2. 安装依赖
pnpm install

# 3. 启动开发模式（支持热更新）
pnpm dev
```

- 前端页面：`http://127.0.0.1:5178`
- 后端接口：`http://127.0.0.1:4318`

如果想用生产模式长期运行：

```bash
pnpm build
pnpm start
# 或者在 macOS 上直接双击 ./启动面板.command
```

---

### 方式三：自己打包 macOS `.dmg`

需要提前准备好 **Rust 工具链** 和 **Bun**（用来把 Node 后端打成单文件 CJS），并把对应架构的独立 Node 可执行文件放到 `src-tauri/binaries/stillwater-node-aarch64-apple-darwin`（细节见 [prepare-desktop-resources.mjs](scripts/prepare-desktop-resources.mjs)）。

```bash
# 1. 跑一遍类型检查与单元测试
pnpm typecheck && pnpm test

# 2. 构建前后端、签名 .app 并生成 .dmg 安装包
pnpm desktop:build
```

打好的 `.dmg` 会输出在 `src-tauri/target/release/bundle/dmg/`。

---

## 🔒 隐私与安全设计

1. **只监听本机 `127.0.0.1`**：后端服务默认只对本机回环地址开放，不会暴露给局域网或外网。
2. **8 项扫描全部先关后开**：所有扫描接口都会检查 `scanPermissions` 开关，没开启的板块直接返回空列表，不会去读对应目录。
3. **粘贴密码或密钥时自动拦截**：在账号台账、MCP 配置、社媒备注等输入框检测到像 API Key、JWT、GitHub Token 或私钥的内容时会直接拦下；配置的大模型 API Key 和社媒密文也只存在本机 `0600` 权限或加密文件中，并被 `.gitignore` 忽略。
4. **防越界与防 SSRF 检查**：RSS 抓取前会过滤内网和回环 IP 与不安全跳转，本地文件浏览限制在合法路径范围内。

---

## 🛠 技术栈与目录结构

- **前端**：React 19 · TypeScript · Tailwind CSS v4 · HeroUI v3 · Lucide Icons · Vite 6
- **后端**：Express 5 · Node.js · 本地 JSON/SQLite 存储 · MCP Server (`server/mcp.ts`)
- **桌面端**：Tauri v2 (Rust) · 内嵌 Node Sidecar · macOS 透明标题栏与托盘图标
- **测试**：Vitest（`112+` 项测试，覆盖离线检索、加密保险库、SSRF 拦截、可移植性与密钥检查）

```text
stillwater-deck/
├── src/                  # React 19 前端页面、各板块组件与基础 UI
├── server/               # Express 本地后端、系统扫描、MCP Server 与各类适配器
├── shared/               # 前后端共用的类型定义、权限开关与密钥检查规则
├── src-tauri/            # Tauri v2 macOS 桌面外壳与 Sidecar 启动管理
├── scripts/              # 桌面端打包脚本与资源整理脚本
├── tests/                # Vitest 单元测试
└── docs/screenshots/     # README 使用的界面截图
```

---

## 🗺 后续计划

- [ ] 支持自定义扩展板块与工作流导入导出
- [ ] macOS 通用架构（Universal Binary）与自动化公证打包
- [ ] 基于 iCloud 或加密目录的多机同步辅助
- [ ] 支持更多 AI 编程工具与浏览器书签格式

---

## 📄 开源协议

基于 [MIT License](LICENSE) 开源，欢迎提 Issue 或 Pull Request 一起来完善。
