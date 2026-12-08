# 咪咕 × B站全屏滚动弹幕 (`migu-bili-danmaku`)

[![ScriptCat](https://img.shields.io/badge/ScriptCat-国内一键安装-0284c7)](https://scriptcat.org/zh-CN/script-show-page/9448)
[![Greasy Fork](https://img.shields.io/badge/Greasy%20Fork-一键安装-670000?logo=greasyfork&logoColor=white)](https://greasyfork.org/zh-CN/scripts/609329)
[![License: MIT](https://img.shields.io/badge/License-MIT-0284c7.svg)](./LICENSE)
[![Zero Dependency](https://img.shields.io/badge/Dependencies-0-16a34a.svg)](#技术原理)
[![Cross Browser](https://img.shields.io/badge/Browser-Safari%20%7C%20Chrome%20%7C%20Edge%20%7C%20Firefox-475569.svg)](#安装方式全平台全浏览器)

在**咪咕视频网页版**（`/p/pugcLive/*`、`/p/live/*` 等）观看英超、欧冠、NBA 等赛事直播时，无需打开 B 站网页，直接把 **B 站任意二路解说直播间实时弹幕** 与 **咪咕当前页面聊天室实时弹幕** 以从右到左滚动的形式叠加显示在视频画面上，**彻底解决咪咕网页全屏后没有滚动弹幕的问题**。

---

## 核心特性

- **只开咪咕，直连 B 站实时弹幕**  
  填入 B 站房间号或直播间链接即可直连官方 WebSocket，支持普通彩色弹幕与 SC 醒目留言，断线自动重连；无需另外打开 B 站标签页。
- **咪咕聊天室 → 全屏实时滚动弹幕**  
  直接解析咪咕官网 `wsschatpush.miguvideo.com` 实时推送（绕过右侧 Worker `<canvas>` 聊天室限制），即使进入全屏隐藏右侧聊天栏也持续滚动；同时保留 DOM 监听与 **🎯 点选聊天室** 兜底。
- **全平台、全浏览器真全屏滚动**
  - 桌面 **Safari / Chrome / Edge / Firefox / Arc** 与 **iPadOS Safari**：点击右上角 **⛶ 弹幕全屏**（或 `Alt + F`）将“视频 + 弹幕层”父容器一并全屏，彻底避开 Safari 原生 `<video>` 全屏吞掉弹幕的问题。
  - **iPhone Safari**：自动降级为 CSS 铺满视口模式，弹幕照常滚动。
- **看球二路解说专属调优**
  - **B 站防剧透延迟（`0–30s`）**：对齐 B 站解说与咪咕画面的时间差，防止提前剧透进球；
  - 多轨道防重叠调度、同屏上限防刷屏、过滤进场/送礼杂音；
  - 字号、透明度、滚动速度、顶部显示区域（避开球场/比分牌）、`B` / `咪` 来源微标自由开关。

---

## 安装方式（全平台全浏览器）

### 一键安装链接
- **ScriptCat（脚本猫，国内直连推荐）**：[点击安装](https://scriptcat.org/zh-CN/script-show-page/9448)
- **Greasy Fork（油叉）**：[点击安装](https://greasyfork.org/zh-CN/scripts/609329)
- **GitHub Raw 直装**：[点击安装](https://raw.githubusercontent.com/YiHx/migu-bili-danmaku/main/migu-bili-danmaku.user.js)

### 各浏览器推荐管理器

| 平台与浏览器 | 推荐扩展 | 关键配置 |
| :--- | :--- | :--- |
| **macOS / iPadOS / iOS — Safari** | [Userscripts](https://apps.apple.com/app/userscripts/id1463298887)（免费开源）或 Stay / Tampermonkey | 在 Safari 扩展设置中给网站权限选 **「允许所有网站」**（跨域连接 B 站接口必需） |
| **Win / Mac / Linux — Chrome / Edge / Arc** | [Tampermonkey](https://www.tampermonkey.net/) 或 [ScriptCat（脚本猫）](https://docs.scriptcat.org/) | 安装扩展后点上方一键安装链接即可 |
| **Win / Mac / Linux — Firefox** | Tampermonkey / Violentmonkey | 同上 |
| **Android** | Firefox / Edge / Via / Lemur | 安装对应油猴管理器后导入脚本 |

---

## 使用与快捷键

打开任意咪咕直播页后，视频画面右上角会出现半透明控制条（静止 3 秒自动淡化不挡画面）：
1. 点击 **弹幕** 打开面板，输入 B 站直播间号或链接点 **连接**（咪咕聊天室默认自动实时接入）。
2. 点击 **⛶ 弹幕全屏**（推荐代替咪咕自带全屏按钮）即可带双源弹幕真全屏观赛。

| 快捷键 | 功能 |
| :--- | :--- |
| `Alt + F` | 弹幕全屏切换（保留双源滚动弹幕） |
| `Alt + W` | 网页铺满切换 |
| `Alt + D` | 一键显隐弹幕 |
| `Alt + M` | 打开 / 收起控制面板 |

---

## 常见问题（FAQ）

<details>
<summary><b>1. Safari 下点“测试弹幕”正常，但 B 站一直连不上？</b></summary>

Safari 扩展默认可能只放行当前网站，会导致 `GM_xmlhttpRequest` 跨域请求 B 站接口失败。请前往 **Safari 设置 → 扩展 → Userscripts → 编辑网站**，将 **其他网站** 设为 **允许**，刷新咪咕页面即可。
</details>

<details>
<summary><b>2. B 站弹幕比咪咕比赛画面快几秒，总是提前剧透进球怎么办？</b></summary>

打开右上角 **弹幕** 面板，拖动 **「B站延迟(防剧透)」** 滑块（支持 `0–30s`、步长 `0.5s`）对齐两边延迟即可；该延迟仅作用于 B 站弹幕，不影响咪咕聊天室。
</details>

<details>
<summary><b>3. 点咪咕自带全屏按钮后弹幕消失了？</b></summary>

部分浏览器（尤其是 Safari）点原生全屏会直接把裸 `<video>` 交由系统播放器接管，网页弹幕层会被剥离。请改点右上角 **⛶ 弹幕全屏** 或按 **`Alt + F`** 进入容器全屏。
</details>

---

## 技术原理

单文件零外部依赖（不引入任何第三方库）：
- **B 站实时流**：纯 JS 实现 MD5 与 WBI 签名，自动同步浏览器登录 UID / 游客态连接官方 WebSocket，使用浏览器原生 `DecompressionStream('deflate')` 解压 `protover=2` 多包帧。
- **咪咕实时流**：在 `document-start` 阶段被动监听 `wsschatpush.miguvideo.com` 推送的 `PushSvrChat` 帧，使用浏览器原生 `DecompressionStream('gzip')` 解压 + 纯 JS 解析 `LiveBroadcast` Protobuf，无需依赖 DOM 或 `<canvas>`。
- **渲染引擎**：GPU 加速 `Web Animations API`（`translate3d`）+ 速度/间距感知多轨道防重叠调度。

## License

[MIT](./LICENSE) © xuanh08
