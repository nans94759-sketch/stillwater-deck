import type { ScannedApp } from '../shared/types.js';

export const APP_CATEGORY_ORDER = [
  'AI 工具',
  '开发工具',
  '浏览器',
  '效率办公',
  '设计与创意',
  '沟通协作',
  '影音娱乐',
  '实用工具',
  '系统内置',
] as const;

export function guessAppCategory(appName: string, source: ScannedApp['source']): string {
  if (source === '/System/Applications') {
    return '系统内置';
  }
  const lower = appName.toLowerCase();
  if (
    /antigravity|claude|chatgpt|doubao|豆包|千问|扣子|kimi|cursor|codex|autoglm|ollama|cherry|deepseek|gemini|grok|workbuddy|teamily|ima\.copilot|pinokio|promptflow|mineru|lovart|openwork|agivar|skills-manager|cuadriver|^cue$|^memo$|^muse$/.test(
      lower
    )
  ) {
    return 'AI 工具';
  }
  if (/ego lite|chrome|safari|firefox|\barc\b|edge|brave|comet|\bdia\b|比特浏览器|qqbrowser/.test(lower)) {
    return '浏览器';
  }
  if (
    /xcode|android studio|visual studio code|\bvscode\b|terminal|iterm|warp|docker|postman|github|tableplus|dbeaver|pycharm|intellij|webstorm|codebuddy|cc switch|opencode|responsively|cockpit tools|^parall$/.test(
      lower
    )
  ) {
    return '开发工具';
  }
  if (
    /figma|blender|sketch|photoshop|illustrator|canva|\brive\b|open design|picview|pixpin|screen studio|videofusion|\bobs\b/.test(
      lower
    )
  ) {
    return '设计与创意';
  }
  if (
    /obsidian|notion|语雀|wps|marktext|mindnode|xmind|be focused|pomotroid|\bbob\b|raycast|有道|eudic|讯飞听见|微信读书|z-library|cajviewer|baidunetdisk|\bquark\b|xcal|aicoin|^path$/.test(
      lower
    )
  ) {
    return '效率办公';
  }
  if (
    /哔哩哔哩|bilibili|芒果tv|iina|汽水音乐|neteasemusic|lx-music|popcorn|乐播投屏|spotify|\bvlc\b/.test(
      lower
    )
  ) {
    return '影音娱乐';
  }
  if (
    /clash|bluetile|v2ray|tailscale|speedtest|todesk|uuremote|landrop|syncthing|keka|mac mouse fix|menuist|capsomnia|appcrypt|\blulu\b|tencent lemon|activation tool|^vial$/.test(
      lower
    )
  ) {
    return '实用工具';
  }
  if (
    /wechat|微信|企业微信|feishu|飞书|\blark\b|slack|discord|telegram|zoom|tencentmeeting|腾讯会议|dingtalk|钉钉|\bqq\b|zalo|rednote/.test(
      lower
    )
  ) {
    return '沟通协作';
  }
  return '实用工具';
}

const APP_DESCRIPTIONS: Record<string, string> = {
  // AI 工具
  Antigravity: 'Google AI Agent IDE，多智能体协同开发与自动化',
  ChatGPT: 'OpenAI 桌面端，日常问答、写作与多模态检索',
  Claude: 'Anthropic 桌面端，长文档分析、代码与架构推演',
  豆包: '字节跳动 AI 助手网页应用，日常对话与资料检索',
  扣子: '字节 Coze 桌面端，搭建和调试 AI Bot 与工作流',
  千问: '阿里通义千问网页应用，中文问答与长文处理',
  Agivar: '带远程桌面控制能力的 AI 桌面智能体客户端',
  AutoGLM: '智谱 AI 桌面智能体，自动化执行电脑与网页任务',
  CuaDriver: 'TryCUA 电脑操控驱动，为 AI 提供键鼠视觉操作能力',
  Cue: 'Manus 出品的桌面 AI Agent 客户端，委派复杂任务',
  Cursor: 'AI 原生代码编辑器，支持多文件编辑与智能补全',
  'DeepSeek Harness': 'DeepSeek Agent 桌面工作台，驱动插件与多模型协同',
  DoubaoWork: '豆包办公协同桌面端，面向工作场景的 AI 助手',
  Gemini: 'Google Gemini 原生桌面端，多模态对话与深度推理',
  'Grok Bot': 'xAI Grok 桌面客户端，实时信息检索与智能对话',
  'ima.copilot': '腾讯 ima 知识库 AI 助手，整理文档并问答检索',
  KimiCU: 'Kimi Computer-Use 桌面控制代理，无障碍树操作应用',
  LovartManager: 'Lovart AI 创意设计平台的桌面端管理器',
  Memo: '基于本地 Whisper 的音视频语音转文字与字幕工具',
  MinerU: 'OpenDataLab 高精度 PDF 与文档转 Markdown 解析器',
  Muse: 'Meta 语音驱动 AI 桌面助手，管理消息、邮件与笔记',
  Ollama: '本地大语言模型运行环境，一键拉取和离线推理模型',
  OpenWork: '开源 AI Agent 协作桌面工作台',
  Pinokio: '本地 AI 开源项目一键安装与运行管理器',
  PromptFlow: 'AI 提示词收藏、分类与快速复用管理器',
  'skills-manager': '本地 AI Agent Skills 统一管理与备份工具',
  'Teamily AI': '多角色 AI 团队协作与对话客户端',
  'WorkBuddy AI': '腾讯出品的 AI 办公与研发协同桌面助手',

  // 开发工具
  'Android Studio': 'Google 官方 Android 应用开发与模拟器调试 IDE',
  'CC Switch': 'Claude Code / Codex 等 AI 编程工具配置与中转切换器',
  'Cockpit Tools': 'AI IDE 多账号配额监控与驾驶舱辅助工具',
  'CodeBuddy CN': '腾讯云 AI 代码助手与国产化编程 IDE',
  Docker: '容器化构建、编排与本地服务运行环境',
  OpenCode: '开源 AI 编程桌面客户端，终端与代码辅助开发',
  Parall: 'macOS 应用多开与独立配置文件启动器',
  PyCharm: 'JetBrains 专业 Python 集成开发环境',
  ResponsivelyApp: '多设备尺寸同屏预览的响应式网页调试浏览器',
  'Visual Studio Code': '微软轻量全能代码编辑器，插件生态丰富',
  Xcode: 'Apple 官方 iOS / macOS 开发与模拟器联调 IDE',

  // 浏览器
  'ego lite': 'Citro Labs 轻量工作区浏览器，支持书签与任务空间',
  'Google Chrome': '主力 Chromium 浏览器，网页调试与插件最全',
  Safari: 'Apple 原生浏览器，省电流畅且支持网页转 App',
  Comet: 'Perplexity 出品的 AI 原生搜索与智能浏览浏览器',
  比特浏览器: '多账号环境隔离的防关联指纹浏览器',
  QQBrowser: '腾讯 QQ 浏览器 Mac 版，内置网页与文档工具',

  // 效率办公
  Obsidian: '本地 Markdown 双向链接知识库与个人第二大脑',
  语雀: '蚂蚁集团出品的云端知识库与结构化文档协作工具',
  wpsoffice: '金山 WPS 办公套件，处理文档、表格与演示文稿',
  MarkText: '所见即所得的开源轻量 Markdown 写作编辑器',
  MindNode: '简洁直观的 macOS 思维导图与灵感梳理工具',
  'Be Focused': '极简番茄钟计时器，专注工作与休息节奏管理',
  Pomotroid: '高颜值桌面番茄工作法计时器',
  Bob: 'macOS 划词翻译、截图 OCR 与多引擎查词神器',
  网易有道翻译: '多语种划词翻译、文档翻译与词典工具',
  EuDic: '欧路词典，支持离线扩充词库与专业外语查词',
  讯飞听见同传: '科大讯飞实时语音转写与跨语言同声传译工具',
  微信读书: '微信读书桌面端，沉浸阅读电子书与同步划线笔记',
  'Z-Library': '电子书检索与文献资料下载桌面客户端',
  CAJViewer: '中国知网官方 CAJ / PDF 学术论文阅读器',
  BaiduNetdisk: '百度网盘桌面客户端，大文件同步与云端下载',
  Quark: '夸克桌面端，云盘资源管理与快速搜索工具',
  xCal: '支持日历与提醒事项同步的轻量日程管理工具',
  AiCoin: '数字资产行情盯盘、K 线分析与快讯桌面端',
  Path: '块状编辑的个人笔记与长期目标记录工具',

  // 设计与创意
  Figma: '在线协作 UI/UX 界面设计与原型制作工具',
  Blender: '开源专业 3D 建模、渲染与动画制作套件',
  Rive: '实时交互矢量动画与状态机设计编辑器',
  'Open Design': '开源桌面设计稿查看与矢量设计工具',
  Picview: '轻量极速的 macOS 看图与图片浏览工具',
  PixPin: '截图、贴图、长截图、GIF 录屏与 OCR 全能工具',
  'Screen Studio': '自动平滑缩放的高质感 macOS 产品演示录屏工具',
  'VideoFusion-macOS': '剪映专业版，视频剪辑、字幕识别与特效合成',
  OBS: '开源专业的屏幕录制、推流与多场景直播软件',

  // 沟通协作
  WeChat: '微信桌面版，日常即时沟通与文件收发',
  企业微信: '企业内部办公沟通、审批与客户联系工具',
  Lark: '飞书桌面端，即时消息、多维表格与云文档协作',
  QQ: '腾讯 QQ 桌面版，社群交流与大文件传输',
  Telegram: '轻量高速加密即时通讯，常用作频道与机器人通知',
  Zalo: '越南主流即时通讯软件，方便对接越南本地用户',
  TencentMeeting: '腾讯会议，高清音视频会议与屏幕共享',
  rednote: '小红书桌面端，浏览笔记与运营内容参考',

  // 影音娱乐
  哔哩哔哩: 'B 站桌面客户端，观看教程、技术分享与视频娱乐',
  芒果TV: '芒果 TV 桌面端，综艺与影视剧在线观看',
  IINA: '专为 macOS 打造的开源现代全能本地视频播放器',
  汽水音乐: '抖音旗下音乐客户端，歌单推荐与日常听歌',
  NeteaseMusic: '网易云音乐桌面端，听歌与歌单收藏',
  'lx-music-desktop': '洛雪音乐开源桌面端，多音源聚合听歌工具',
  popcorn: 'GoingBus 流媒体桌面客户端，集中访问合租影音服务',
  乐播投屏: '无线投屏工具，将手机或电脑画面投射到大屏',

  // 实用工具
  'Clash Verge': '开源 Clash 内核网络代理与分流规则管理工具',
  Bluetile: '基于 Clash 内核的网络代理桌面客户端',
  v2rayN: '多协议网络代理与节点路由管理工具',
  Tailscale: '零配置组网 VPN，安全直连多台内网设备与服务器',
  Speedtest: 'Ookla 官方网络测速工具，测试上下行带宽与延迟',
  ToDesk: '低延迟跨平台远程桌面控制软件',
  UURemote: '网易 UU 远程桌面，高清低延迟远程操控电脑',
  LANDrop: '跨平台局域网极速传文件工具，无需数据线',
  Syncthing: '去中心化点对点文件夹实时同步工具',
  Keka: 'macOS 经典全格式压缩与解压缩工具',
  'Mac Mouse Fix': '增强普通外接鼠标的平滑滚动与侧键手势映射',
  Menuist: '访达右键菜单增强工具，快速新建文件与打开终端',
  Capsomnia: 'macOS 轻量防休眠与键盘状态辅助工具',
  'Cisdem AppCrypt': '给指定 macOS 应用加锁与屏蔽分心网站的工具',
  LuLu: 'Objective-See 开源出站防火墙，监控陌生程序联网',
  'Tencent Lemon': '腾讯柠檬清理，扫描缓存垃圾与卸载应用残留',
  'Activation Tool': 'Screen Studio 配套本地授权激活辅助工具',
  Vial: '开源 QMK 机械键盘可视化实时改键与宏配置工具',

  // 系统内置
  'App Store': 'Apple 官方应用商店，下载和更新正版软件',
  Apps: 'macOS 系统应用启动器，集中浏览所有已安装软件',
  Automator: 'macOS 内置自动化流程编排工具，批量处理文件',
  Books: 'Apple 图书，阅读 EPUB 电子书与 PDF 文献',
  Calculator: '系统计算器，支持基础、科学、程序员与单位换算',
  Calendar: 'Apple 日历，同步日程安排与会议提醒',
  Chess: 'macOS 系统自带 3D 国际象棋小游戏',
  Clock: '世界时钟、闹钟、秒表与倒计时器',
  Contacts: 'Apple 通讯录，管理联系人信息并跨设备同步',
  Dictionary: '系统内置多语种词典与百科释义查询',
  FaceTime: 'Apple 生态高清音视频通话与屏幕共享',
  FindMy: '查找我的设备与 AirTag 定位追踪',
  'Font Book': '字体册，管理系统已安装字体与预览字形',
  Freeform: '无边记，无限画布白板，适合草图与头脑风暴',
  Games: 'Apple 游戏中心，集中管理本机与 Arcade 游戏',
  Home: '家庭 App，控制 HomeKit 智能家居设备',
  'Image Capture': '图像捕捉，从相机、手机或扫描仪直接导入素材',
  'Image Playground': 'Apple Intelligence 原生创意图片生成工具',
  'iPhone Mirroring': 'iPhone 镜像，在 Mac 桌面直接无线操控手机',
  Journal: '手记，记录日常随笔、照片与个人复盘',
  Mail: 'Apple 邮件客户端，集中收发多账号电子邮件',
  Maps: 'Apple 地图，路线规划与地点检索',
  Messages: '信息，收发 iMessage 与同步手机短信验证码',
  'Mission Control': '调度中心，一览所有打开窗口与虚拟桌面',
  Music: 'Apple Music 音乐播放与本地曲库管理',
  News: 'Apple News 新闻资讯聚合阅读',
  Notes: '备忘录，iCloud 实时同步的轻量文字与手写笔记',
  Passwords: 'Apple 密码，安全托管账号密码、通行密钥与验证码',
  Phone: '电话，配合 iPhone 接打电话与查看通话记录',
  'Photo Booth': '大头贴拍照与趣味滤镜摄像头工具',
  Photos: '照片，管理 iCloud 图库、相册与基础修图',
  Podcasts: '播客，订阅收听音频节目与访谈',
  Preview: '预览，极速打开图片与 PDF 并支持批注签名',
  'QuickTime Player': '系统播放器，支持快速录屏、录音与视频剪裁',
  Reminders: '提醒事项，跨设备同步待办清单与定时提醒',
  Shortcuts: '快捷指令，一键串联系统动作与自动化脚本',
  Siri: 'Apple 语音助手，快速查天气、设提醒与控系统',
  'Siri AI': 'Apple Intelligence 智能交互辅助入口',
  Stickies: '桌面便签，随手把临时信息贴在屏幕上',
  Stocks: '股市，关注自选股行情与财经新闻',
  'System Settings': '系统设置，配置网络、权限、显示与外观选项',
  TextEdit: '文本编辑，轻量级纯文本与富文本编辑器',
  'Time Machine': '时间机器，整机增量备份与历史版本恢复',
  Tips: '提示，查看 macOS 新功能与实用操作技巧',
  TV: 'Apple TV 影视库与流媒体播放',
  VoiceMemos: '语音备忘录，快速录音并自动跨设备同步',
  Weather: 'Apple 天气，查看实时气温、降水与空气质量',
};

export function guessAppDescription(appName: string, source: ScannedApp['source']): string {
  const exact = APP_DESCRIPTIONS[appName];
  if (exact) return exact;
  if (source === '/System/Applications') {
    return 'macOS 系统自带原生应用';
  }
  const category = guessAppCategory(appName, source);
  return `${category}应用，点击即可快速启动`;
}
