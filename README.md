# 咪咕 × B站全屏滚动弹幕 (`migu-bili-danmaku`)

单文件全平台、全浏览器油猴脚本：在咪咕视频网页版（`/p/pugcLive/*`、`/p/live/*` 等）观看体育赛事直播时，无需打开 B 站标签页，即可直接把 **B 站任意解说直播间弹幕** 与 **咪咕当前页面聊天室消息** 变成全屏从右到左滚动弹幕。

## 功能特点

- **只开咪咕直连 B 站弹幕**：输入 B 站房间号或直播间链接即可直连官方 WebSocket（内置纯 JS MD5 + WBI 签名 + 浏览器原生 `DecompressionStream` 解压，免登录、零外部依赖、断线自动重连）。
- **咪咕聊天室转全屏滚动弹幕**：自动识别聊天室并监听新消息；若咪咕页面改版，可点面板里的 **🎯 点选聊天室** 一键重新绑定并记住。
- **全浏览器真全屏滚动**：
  - 桌面 **Safari / Chrome / Edge / Firefox** 与 **iPadOS Safari**：通过播放器右上角 **⛶ 弹幕全屏**（或 `Alt + F`）将“视频 + 弹幕层”父容器一并全屏，彻底解决 Safari 原生全屏吞弹幕、咪咕全屏弹幕不滚动的问题。
  - **iPhone Safari**：自动降级为 CSS 满屏铺满视口，保证弹幕持续滚动。
- **看球专属调优**：B 站防剧透延迟缓冲（`0–30s`）、多轨道防重叠算法、进球瞬间防刷屏同屏上限、字号/透明度/速度/顶部显示区域可调。

## 安装方式（全平台全浏览器）

本项目无构建步骤、无冗余依赖，直接导入根目录的 [`migu-bili-danmaku.user.js`](./migu-bili-danmaku.user.js) 即可：

### 1. macOS / iPadOS / iOS — Safari（推荐免费开源方案）
1. 在 App Store 安装免费开源扩展 **[Userscripts](https://apps.apple.com/app/userscripts/id1463298887)**（或 **Stay** / **Tampermonkey**）。
2. 打开 Safari → **设置 → 扩展**，勾选启用 **Userscripts**，并允许其访问 `miguvideo.com`。
3. 在 Userscripts 扩展设置里，将脚本目录指向本仓库文件夹（或新建脚本粘贴 `migu-bili-danmaku.user.js` 内容并保存）。
4. 刷新咪咕比赛网页，播放器右上角会出现半透明的 **弹幕 ｜ ⛶ 弹幕全屏** 浮条。

### 2. Chrome / Edge / Firefox / Arc（macOS / Windows / Linux）
1. 安装 **Tampermonkey（篡改猴）** 或 **Violentmonkey（暴力猴）** 扩展。
2. 新建脚本，粘贴 `migu-bili-danmaku.user.js` 全部内容并保存（或直接拖入浏览器安装）。
3. 打开或刷新咪咕直播页即可使用。

## 快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Alt + F` | 弹幕全屏切换（推荐代替咪咕自带全屏） |
| `Alt + W` | 网页铺满切换 |
| `Alt + D` | 一键显隐弹幕 |
| `Alt + M` | 打开 / 收起控制面板 |
