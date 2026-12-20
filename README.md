<div align="center">
  <img src="design/session-browser/session-browser.png" width="120" alt="多会话浏览器图标" />
  <h1>多会话浏览器 · Multi Profile Browser</h1>
  <p>每个会话拥有独立的真实 Profile 目录（Cookie / 存储 / 权限 / 历史），全部托管在同一个窗口里。</p>
  <p>
    <a href="https://github.com/xingchen-Forever/multi-profile-browser/releases/tag/v0.1.0"><img src="https://img.shields.io/badge/release-v0.1.0-2f6df6?style=flat-square" alt="release v0.1.0" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-10b981?style=flat-square" alt="platform" />
    <img src="https://img.shields.io/badge/Electron-33.4.11-4f46e5?style=flat-square" alt="electron" />
    <img src="https://img.shields.io/badge/runtime%20deps-0-64748b?style=flat-square" alt="zero runtime deps" />
  </p>
</div>

![主窗口](docs/images/main-window.png)

> 截图中的页面为仓库自带的本地演示页 [`docs/demo-site/index.html`](docs/demo-site/index.html)，界面与功能均为真实运行画面（`python3 -m http.server 8765 --directory docs/demo-site` 后访问 `http://127.0.0.1:8765/` 即可复现）。

## 这是什么

多会话浏览器是一个基于 Electron 的多身份浏览器外壳：可以同时创建多个互相隔离的会话（工作、个人、测试账号……），每个会话使用独立的 Chromium Profile 目录，数据互不可见；所有会话的标签、地址栏、站点面板、历史与设置统一收拢在一个窗口内，适合需要并行登录多个账号、隔离站点数据、或长期保持某些页面在线的场景。

界面采用自绘外壳（标签条、地址栏、侧栏、右键菜单、弹窗与遮罩），Windows 与 Linux X11 使用同一套外观；运行时零第三方依赖，打包产物自带 Electron，无需安装 Node.js。

## 功能特性

- **多会话隔离**：每个会话独立目录、独立 Cookie / Local Storage / 缓存 / 权限 / 历史；支持新建、重命名、重置、复制、删除（输入名称确认 + 5 秒冷静期，避免误删登录态）。
- **标签与导航**：单窗口多标签、跨会话标签切换、关闭后恢复标签、地址栏搜索/直达 URL、前进后退/刷新/停止、标签宽度自适应与滚动。
- **历史记录**：按会话独立保存，提供独立历史页：搜索、单条删除、清空当前会话历史。
- **站点信息与权限**：站点面板展示当前站点来源、Cookie/站点数据概况，并可清除站点数据（二次确认）；摄像头/麦克风、地理位置、通知、剪贴板、全屏、指针锁定等权限按「会话 × 站点」分别开关。
- **后台节流控制**：
  - 全局：5 个 Chromium 启动开关（禁止渲染进程后台降级、禁止后台定时器节流、禁止遮挡窗口后台化、禁止强化唤醒节流、禁止原生窗口遮挡检测），写入设置后重启生效；
  - 会话级：`noThrottle`（关闭后台节流）、`keepVisible`（保持页面可见）、`keepFocus`（保持页面聚焦），与全局开关有置灰联动；Linux 下 `CalculateNativeWinOcclusion` 这种 Windows 专有项会置灰并注明原因。
- **托盘驻留**：关闭窗口默认隐藏到托盘，页面在后台继续运行；托盘菜单支持「显示主窗口 / 隐藏到托盘 / 退出」。
- **自绘菜单与浮层**：会话卡片右键菜单、网页右键菜单、编辑菜单、功能菜单（历史）、站点面板；弹窗/面板打开时以当前页面截图作为遮罩背景。
- **窗口外观**：默认隐藏系统标题栏 + `titleBarOverlay` 窗口按钮；支持 `--native-titlebar` 切回系统原生标题栏 + 默认菜单用于对比；Windows 使用多尺寸 ICO，Linux 使用 PNG 应用图标。
- **Chromium 开关透传**：启动脚本与可执行文件都支持 `--disable-gpu`、`--enable-logging` 等开关（如无 GPU 服务器上的排查）。

## 界面截图

| 设置 · 全局后台节流 | 会话设置（置灰联动） |
| --- | --- |
| ![设置](docs/images/settings.png) | ![会话设置](docs/images/session-settings.png) |

| 删除会话（冷静期确认） | 站点信息与权限 |
| --- | --- |
| ![删除确认](docs/images/delete-confirm.png) | ![站点面板](docs/images/site-panel.png) |

| 会话历史独立页 | 新建会话 |
| --- | --- |
| ![历史](docs/images/history.png) | ![新建会话](docs/images/new-session.png) |

## 下载与运行

首个版本见 [Releases · v0.1.0](https://github.com/xingchen-Forever/multi-profile-browser/releases/tag/v0.1.0)：

| 平台 | 产物 | 使用方式 |
| --- | --- | --- |
| Windows x64 | [`multi-profile-browser-win32-x64.zip`](https://github.com/xingchen-Forever/multi-profile-browser/releases/download/v0.1.0/multi-profile-browser-win32-x64.zip) | 解压后双击 `multi-profile-browser.exe`（未签名，SmartScreen 可能提示） |
| Linux x64（Debian） | [`multi-profile-browser-linux-x64.tar.gz`](https://github.com/xingchen-Forever/multi-profile-browser/releases/download/v0.1.0/multi-profile-browser-linux-x64.tar.gz) | `tar xzf` 后运行 `./multi-profile-browser` |

**Linux 说明**

- 系统依赖：`sudo apt install -y fonts-noto-cjk libgtk-3-0 libnss3 libasound2 libgbm1 libxss1`
- 若报 `chrome-sandbox` 权限错误：`sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`（或临时 `--no-sandbox`，不推荐长期使用）
- 已在 Debian X11 验证基础使用；GNOME 托盘需要 `gnome-shell-extension-appindicator`；Wayland 下透明浮层定位仍待验证
- 无 GPU 的服务器上，Bing 等重型页面会因页面重绘开销而卡顿（空白页正常），可尝试 `./multi-profile-browser --disable-gpu`
- 数据目录：`~/.config/multi-profile-browser`

**Windows 说明**

- 数据目录：`%APPDATA%\multi-profile-browser`
- 托盘图标使用多尺寸 ICO，关闭窗口后应用驻留托盘

## 从源码运行

需要 Node.js 20+ 与 npm；`node_modules/` 不入库，Linux 上首次运行会按 `package-lock.json` 自动下载 Linux 版 Electron。

```bash
npm ci

# Windows
start.bat                 # 启动
start.bat smoke           # 冒烟自检（独立数据目录 smoke/userdata）
start.bat smoke-restore   # 复用 smoke/userdata 验证重启恢复

# Linux（Debian）
chmod +x start.sh
./start.sh                # 启动（缺 Electron 运行时自动 npm ci）
./start.sh smoke          # 冒烟（脚本自带 rm -rf smoke）
./start.sh --disable-gpu  # 其余 -- 开头的 Chromium 开关原样透传
./start.sh --native-titlebar   # 上一版窗口模式：系统原生标题栏 + 默认菜单
./start-native-titlebar.sh     # 等价写法

# 通用
npm start
npm run smoke
```

## 打包可执行程序

打包脚本 `scripts/pack.js` 同时支持 Windows 与 Linux，产物位于 `dist/`（已 `.gitignore`，不入库）：

```bash
npm run package:all      # Windows + Linux 目录与归档
npm run package:win      # dist/multi-profile-browser-win32-x64/ + .zip
npm run package:linux    # dist/multi-profile-browser-linux-x64/ + .tar.gz

# 可选参数
node scripts/pack.js --platform all --zip-dir <目录>    # 离线：目录内放 electron-v33.4.11-<platform>-x64.zip
node scripts/pack.js --platform all --no-archive        # 只打目录
node scripts/pack.js --platform all --archive-only      # 只重新生成归档
```

- 只打包运行时需要的 `package.json` + `src/` 到 `resources/app/`，不包含 docs / scripts / smoke / design / node_modules；
- `@electron/packager` 仅作为 devDependency 用于打包，应用运行时零第三方依赖；
- Linux `tar.gz` 由脚本显式写入权限位（目录 / 可执行文件 / `*.so*` 为 755，其余 644），解压即可运行。

## 快捷键

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl+T` / `Ctrl+W` | 新建 / 关闭标签 |
| `Ctrl+L` | 聚焦地址栏 |
| `Ctrl+R` / `F5` | 刷新 |
| `Esc` | 停止加载 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 下一个 / 上一个标签 |
| `Alt+←` / `Alt+→` | 后退 / 前进 |
| `Ctrl+1`…`Ctrl+8`、`Ctrl+9` | 选中第 N 个 / 最后一个标签 |

## 项目结构

```text
src/
  main/                 主进程：窗口外壳、标签管理、会话/权限/历史/全局设置、托盘、自绘菜单、站点面板
  preload/              contextBridge 白名单（shellAPI / menuAPI）
  renderer/             外壳 UI（标签条、地址栏、侧栏、弹窗、设置面板）、菜单、站点面板、历史页
  main/assets/          应用图标（icon.png / icon.ico / icon.svg / tray.png）
design/session-browser/ 图标原始素材（session-browser.svg / .ico / .png，原文件名原字节归档）
scripts/pack.js         双平台打包与归档脚本
docs/                   开发文档、变更记录、工作日志、README 截图（docs/images/）与演示站点（docs/demo-site/）
start.bat / start.sh    启动脚本（Windows / Linux）
AGENTS.md               协作规则与开发踩坑速查
```

## 文档

- [开发文档](docs/开发文档.md)：功能口径、设计约定、数据与协议、验证清单、开发偏好、环境与踩坑、Linux 适配、打包与发布
- [变更记录](docs/变更记录.md)：按时间倒序的完整改动历史
- [工作日志](docs/工作日志/)：建仓前的逐日原始记录
- [AGENTS.md](AGENTS.md)：硬约束、命令、常见改动落点
- [图标素材说明](design/session-browser/README.md)：原始素材与运行时资源映射
- [演示站点](docs/demo-site/index.html)：README 主窗口截图所用的本地示例页

## 已知限制

- Linux 版目前重点验证 Debian X11；Wayland 下透明浮层（自绘菜单 / 站点面板）的定位与部分桌面环境的托盘行为尚未完整验证；
- 无 GPU 服务器上重型页面（如 Bing 主页）的卡顿来自页面重绘/合成开销，与标题栏/窗口模式无关；
- Windows 构建未做代码签名；
- 删除会话会清空该会话的登录态与站点数据，且不可恢复（界面有名称确认与 5 秒冷静期）。
