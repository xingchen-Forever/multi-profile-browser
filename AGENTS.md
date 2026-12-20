# AGENTS.md

> 给在这个仓库里干活的 AI 助手看的操作手册。人类向的来龙去脉在 `docs/开发文档.md`。

## 项目速览

Electron 33 的多会话浏览器外壳：一个窗口，左侧 72px 竖栏放会话卡片（每个会话 = `profiles/<id>/` 独立目录，`session.fromPath`），内容是 `WebContentsView`。纯 CommonJS，无打包器、无框架。

```
src/main/
  index.js          启动、单实例、全部 IPC、快捷键、--smoke 自检
  constants.js      CHROME_HEIGHT=88 / RAIL_WIDTH=72（必须与 shell.css 同步）
  paths.js          所有落盘路径
  store.js          JSON 原子读写 / rmrf
  profiles.js       会话注册表：builtin、查重、session.fromPath、目录回收
  tabs.js           TabManager：惰性 WebContentsView、attach/detach、背景节流关闭
  shell-window.js   ShellWindow：快照、持久化、导航、resetProfile、setContentVisible
  context-menu.js   自绘菜单（透明窗口，支持二级菜单；会话卡片菜单 / 功能菜单）
  page-menu.js      网页与地址栏右键菜单（原生 Menu 模板）
  foreground-guard.js 把 renderer/foreground-guard.js 注入页面，实现「保持标签页前台」
  history.js        每会话历史（browser-state/history/<id>.json）
  permissions.js    每会话站点权限覆盖（browser-state/permissions/<id>.json）
  global-settings.js 全局设置（settings.json）：后台节流 Chromium 启动开关 + applyCommandLine()
  internal-pages.js mprofile:// 协议（历史页静态文件 + 历史 JSON 接口）
  site-panel.js     站点信息面板（透明窗口 + site:* IPC）
  tray.js           系统托盘（关闭窗口隐藏到托盘；显示/隐藏/退出菜单）
  assets/tray.png   托盘图标（64×64，非 Windows）
  assets/icon.png   应用图标 1024×1024（Linux 窗口 + 打包；深蓝圆角底 + 紫/薄荷绿双窗口）
  assets/icon.ico   应用图标（Windows 窗口/托盘，多尺寸 16~256）
  assets/icon.svg   应用图标矢量源文件（留档）
design/session-browser/  图标原始素材原件（session-browser.svg/.ico/.png + README.md，勿删；src/main/assets 中是改名/缩放副本）
src/preload/
  shell.js          contextBridge 白名单（window.shellAPI）
  menu.js           contextBridge（window.menuAPI）
src/renderer/
  index.html shell.css shell.js   外壳 UI + 弹窗 + 设置面板
  menu.html  menu.css  menu.js    菜单页面（含右侧 .submenu 二级面板）
  site-panel.html site-panel.css site-panel.js  站点信息面板
  pages/history.html history.css history.js      历史独立页面（经 mprofile:// 提供）
  foreground-guard.js                            页面主世界可见性守卫（由主进程 executeJavaScript 注入）
start.bat           启动器（ASCII / CRLF / 无 BOM）
scripts/pack.js     双平台打包脚本（Windows/Linux 目录 + zip/tar.gz 归档；npm run package:all）
README.md           仓库首页：图标 + 徽章 + 真实截图（docs/images/）+ 功能/下载/源码运行/打包/文档导航
docs/images/        README 真实截图（main-window / settings / session-settings / delete-confirm / site-panel / history / new-session）
docs/demo-site/     README 主窗口截图所用本地示例页（index.html，可 python3 -m http.server 打开复现）
```

## 命令

```bat
start.bat               正常启动（Windows）
start.bat smoke         冒烟自检（独立 userData → smoke/userdata，不碰真实会话）
start.bat smoke-restore 第二阶段：复用 smoke/userdata 重启，验证标签恢复（紧跟 smoke 跑，别清 smoke/）
./start.sh              Linux（Debian）启动；缺 Electron 运行时自动 npm ci
./start.sh smoke       Linux 冒烟（脚本自带 rm -rf smoke）
./start.sh smoke-restore
./start-native-titlebar.sh  上一版窗口模式（系统原生标题栏 + 默认菜单）启动，等价 ./start.sh --native-titlebar，用于卡顿对比
./start.sh --disable-gpu    强制软件合成（无 GPU 服务器对照排查）；未知的 -- 开关都会透传给 Electron
npm run package:all        打包 Windows + Linux 可执行目录与归档到 dist/（@electron/packager；产物不入库）
npm run package:win        仅 Windows：dist/multi-profile-browser-win32-x64/ + .zip
npm run package:linux      仅 Linux：dist/multi-profile-browser-linux-x64/ + .tar.gz
node scripts/pack.js --platform all --zip-dir <目录>   离线打包：目录内放 electron-v33.4.11-<platform>-x64.zip
node scripts/pack.js --platform all --archive-only     只重新生成归档
```

从 bash/git-bash 直接调 Electron 时必须清掉继承的环境变量，否则会退化成纯 Node 并报 `app.getPath` 未定义：

```bash
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe . --smoke
```

npm 装依赖加镜像：`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install`。

## 验证（改完必跑）

`start.bat smoke` 后读 `smoke/state.json`，逐项确认没有被你改坏：

- `isolation`：A 写 Cookie、B 读不到
- `visibility`：`detached` 与 `background` 都是 `visible`
- `guards`：`builtinUndeletable`、`duplicateRejected` 都为 true
- `modal`：五连探 + `contentHidden/contentRestored`
- `burst`、`normal`、`reset`、`create`、`rename`、`settings`、`hit`、`menu`、`relayout`
- `menu.edgeOpaquePixels === 0`（投影没有被窗口裁切）
- `tray`：托盘已创建、菜单项 3 个、`win.close()` 后隐藏未销毁、隐藏期间慢页面仍加载完成、单击托盘恢复显示
- `globalSettings.cmdLinux`：Linux 平台过滤掉 Windows 专有的 `CalculateNativeWinOcclusion`
- `globalSettings`（全局后台节流开关数=5、切换持久化、`commandLineFor` 结果、`blockedRowProbe`：模拟 linux 时 `nativeWinOcclusion` 置灰+说明+点击无效）、`profileSettings`（`noThrottle` 被全局禁用置灰且点击无效；`keepVisible/keepFocus` 可切换并持久化），以及 `start.bat smoke-restore` 产出的 `smoke/restore.json`
- `features`：`menuTemplates`（网页/地址栏右键项）、`historyRecorded/historyIsolated`、`sitePanel`（Cookie 计数与清除后为 0，`clearConfirm` 二次确认）、`permToggle`（位置信息开关 true→false、另一会话不受影响）、`funcMenu`（仅「历史」一项、无二级）、`historyReuse`（重复点历史不新开标签）、`historyDelete`（单条删除）、`historyPage`（mprofile 页面标题/条目/点条目导航）、`tabWidthCheck`（标签宽度随标题不同 + 可滚动）；`visibility.guardOff/guardOn`（前台守卫）

截图在 `smoke/*.png`，可用来看渲染结果。**不要只描述「应该可以」，要报数字。**

## 硬约束（踩过的坑，别重犯）

1. **原生视图盖 DOM**：`WebContentsView` 永远绘制在外壳 DOM 之上。任何要盖在内容区上的 UI（弹窗、设置、HTML 菜单）：
   - 弹窗/设置：先 `await captureStageSnapshot()`（`shell:capture-page` 截当前页铺到 `.stage`，遮罩才有页面背景，不是白底），再 `api.setContentVisible(false)`；关闭时 `clearStageSnapshot()` 后 `attach(tab,{focus:false})`——**必须 focus:false**，否则输入框丢焦点
   - 菜单：只能放独立窗口（`context-menu.js`）或系统原生菜单
2. **禁用按钮收不到 click**：确认按钮用 `aria-disabled` + `modal.confirmEnabled`，不要用原生 `disabled`；HTML 里也不能留 `disabled` 属性（留了按钮永久不可点）。
3. **原生菜单 `popup({x,y})` 是窗口相对坐标**，不是屏幕坐标。传过屏幕坐标 → 菜单飞到页面中间。
4. **改 CSS 用锚点替换，不要按行号切片**（曾把 `.rail-foot` 整段切掉）。
5. **常量双写**：`constants.js` 的 `CHROME_HEIGHT/RAIL_WIDTH` 与 `shell.css` 的 `.chrome`/`.rail` 必须一致；菜单尺寸常量在 `context-menu.js` 与 `menu.css` 同步。
6. **初始化会话顺序**：先 `destroyProfile` 再 `clearStorageData/clearCache/clearAuthCache`；反过来页面会把数据写回。
7. **`resetProfile` 会清标签页**（用户确认符合语义），默认会话只可初始化不可删。
8. `start.bat` 必须保持纯 ASCII、CRLF、无 BOM（cmd 按 OEM 代码页读文件，含中文或 BOM 必炸）；`start.sh` 必须 LF 且保留可执行位（`.gitattributes` 已固定换行：文本 LF、`*.bat` CRLF、`*.sh` LF）。
9. 主进程 `profiles.create/rename` 对空名与重名返回 `null`，渲染层也要拦（双重）。
10. **冒烟重跑前先清理**：失败后 `smoke/userdata` 残留「测试会话」会让下次 `createProfile` 拿到 null 崩溃；必须 `taskkill //F //IM electron.exe` 再 `rm -rf smoke` 再跑。
11. **冒烟里 minimize/hide 不会让 visibilityState 变 hidden**（关开关也一样），`getBackgroundThrottling()` 也不可靠；前台验证看 `window.__kf` 与 `hasFocus`。
12. **HTML id 与 JS 查询名必须两端一致**：曾出现 `pf-noThrottle` vs `pf-no-throttle`，`executeJavaScript` 抛 `Script failed to execute` 并挂到超时。
13. **写中文到命令行/脚本**：bash 里 `node -e "中文"` 会被代码页弄乱，用 UTF-8 文件 + `node <文件>`；git 中文提交用 `git commit -F <utf8 文件>`。
14. **工具层偶发重试**：看到 `Cannot find module <刚删的临时脚本>` 先检查文件是否已生效（改动可能已在第一次执行时落盘），不要盲目重复打补丁。
15. **冒烟对异步操作要轮询，不要固定 wait**：遮罩快照/内容恢复已改为轮询等待（打开最多 3 秒、关闭最多 2 秒）；新增异步断言照此写，避免机器卡顿时偶发误报。
16. **会销毁窗口/触发导航的 `executeJavaScript` 点击不要 await**（菜单项点击、站点面板关闭、历史条目点击）：Promise 可能永不 settle，整轮冒烟挂到超时；用冒烟里的 `fire(wc, code)` 发后即忘 + 等待校验。`runSmoke()` 外层已有 `.catch` 兜底 `app.exit(1)`。
17. **`capturePage()` 偶发 `Current display surface not available for capture`**（新视图首帧未就绪/窗口被遮挡）：截图用冒烟里的 `capture(wc)` 重试封装（30×200ms，异常时 `win.show()+moveTop()`），不要直接 `await wc.capturePage()`。
18. **`hidden` 属性会被作者 CSS 的 `display` 覆盖**：`.setting-row { display:flex }` 使 `row.hidden = true` 无效；隐藏此类行必须配 `.setting-row[hidden]{display:none}`。平台不支持的功能项不要隐藏，统一「置灰（`.is-blocked` + `aria-disabled`，点击 return）+ 行下 `.setting-blocked` 小字说明原因」；冒烟 `globalSettings.blockedRowProbe` 用 `state.platform='linux'` 验证（`#block-gf-nativeWinOcclusion`）。
19. **Linux 隐藏标题栏与菜单**：默认统一 `titleBarStyle:'hidden'` + `titleBarOverlay`，`Menu.setApplicationMenu(null)`；否则 X11 下多出原生标题栏 + File/Edit/View/Window/Help 菜单栏。对比用 `--native-titlebar`（`start-native-titlebar.sh`）恢复上一版原生标题栏+默认菜单，状态记 `windowMode`。
20. **不用环境变量切换功能**：参数一律走命令行（如 `--native-titlebar`、`--smoke`），由 `window-mode.js` / `process.argv` 读取；不要 export 环境变量或写系统环境，避免污染系统。

## 交互规则速查

- **冷静期**：输对名称**那一刻**才开始 5 秒；改错一字清零，改回重新计时；200ms 轮询。
- **隐藏连点**：`deadline` 存在且输入等于名称时，2 秒内点确认钮 6 次 → `commitModal(true)` 直接提交；输入变化、开关弹窗都 `resetBurst()`。
- **重名**：`state.profiles.some(p => p.id !== editingId && p.name === value)` + 主进程。
- **热区**：`click/dblclick/contextmenu` 只绑 `.id-card`；`.id-label` 是 `pointer-events:none`。
- **标签条**：宽度随标题自适应（`flex:0 0 auto; min-width:64; max-width:240`），`overflow-x:auto` + 隐藏滚动条 + 滚轮横滚，激活标签自动滚入视野。
- **历史页右键**：`tabs.js` 对 `mprofile://page/history` 的 `params.linkURL` 弹原生菜单「在新标签页打开 / 复制链接地址 / 删除此记录」；删除走 `history.removeEntry()` + `wc.reload()`。
- **站点面板清除**：按钮需点两次（3 秒内有效，`is-arming` + 文字「确认清除」）。
- **菜单**：三项（重命名会话 / 设置 / 删除会话… 或 初始化会话…），无分割线，行高 26，圆角 6，投影 `0 3px 9px rgba(15,23,42,0.1)`，透明边距 20。
- **功能按钮（地址栏右三道杠）**：`shell:function-menu` → 单级菜单，仅「历史」一项，点击打开 `mprofile://page/history.html`；**已存在该 URL 的标签时直接 `selectTab` 复用**。收藏功能已整体移除（bookmarks.js 已删）。
- **Linux 适配**：Windows 与 Linux（X11 已实测）默认统一 `titleBarStyle:'hidden'` + `titleBarOverlay`，并在 `app.whenReady` 调 `Menu.setApplicationMenu(null)` 去掉默认菜单栏；`--native-titlebar`（`start-native-titlebar.sh`）恢复上一版系统原生标题栏+默认菜单用于卡顿对比（不用环境变量）；`CalculateNativeWinOcclusion` 仅在 win32 生效，全局设置里 Linux 下该行置灰不可点并在行下小字说明原因（不隐藏）；字体栈含 Noto CJK；托盘/透明弹层/Wayland 需 Debian 真机确认（开发文档 §17）；勿把 Windows 的 `node_modules` 带到 Linux（各自 `npm ci`）。
- **托盘驻留**：关闭窗口 = 隐藏到托盘（`isQuitting` 为 false 时 `win.on('close')` 会 `preventDefault` + `hide`）；只有托盘「退出」或 `app.quit()` 才真正退出。`before-quit` 置 `isQuitting` 并 `saveState()`。隐藏窗口不销毁 `WebContentsView`，页面继续加载；是否节流由会话 `noThrottle/keepVisible/keepFocus` 与全局后台节流开关决定。
- **站点面板**：点地址栏前缀图标 → `shell:site-panel` → `site-panel.js` 独立透明窗口；清除只影响该会话该 origin（`clearStorageData({origin})`）。站点权限 6 项可切换（`.mini-switch`）：`site:permission` 写 `permissions.js` 的 per-origin 覆盖值，`applyPolicy` 的 permission handler 按 origin 实时查 `permissions.allowed()`。默认允许：全屏 / 指针锁定 / 写剪贴板；默认拒绝：media / geolocation / notifications。
- **网页/地址栏右键**：原生 Menu，模板在 `page-menu.js`（`buildPageMenuTemplate` / `buildEditMenuTemplate`），挂在 `tabs.js`（wc context-menu）与 `shell-window.js`（外壳 context-menu）。
- **会话设置**：`profile.settings.restoreTabs`（默认 true）。关闭后 `saveState()` 不写该会话的标签、`restore()` 不恢复，启动落回空白标签。新增字段要同步 `profiles.js` 的 `DEFAULT_SETTINGS` + `normalizeSettings()`。
- **后台节流（会话级，三个独立开关）**：`noThrottle`（建视图 `backgroundThrottling:!noThrottle`，切换 `wc.setBackgroundThrottling`）、`keepVisible`、`keepFocus`（`foreground-guard.apply(wc,{visible,focus})`，`dom-ready` 与切换时调用；守卫 `window.__kf` 幂等，用 `window.__kfGuard` 防重）。旧 `keepForeground:true` 会迁移成三个都开。
- **后台节流（全局 Chromium 开关）**：`global-settings.js`，存 `settings.json` 的 `flags`，仅启动时 `applyCommandLine()` 生效（需重启）。键：`rendererBackgrounding / backgroundTimerThrottling / occludedWindowsBackgrounding / intensiveWakeUpThrottling / nativeWinOcclusion`。
- **置灰联动**：全局开启 `rendererBackgrounding|backgroundTimerThrottling|intensiveWakeUpThrottling` → 会话 `pf-no-throttle` 置灰；开启 `occludedWindowsBackgrounding|nativeWinOcclusion` → 会话 `pf-keep-visible` 置灰；`pf-keep-focus` 不置灰。置灰 = `.is-blocked` + `aria-disabled=true` + `#block-<key>` 显示「全局设置已启用「…」，此项不可操作」，点击直接 return。`renderGlobalSettings / renderProfileSettings` 在 `apply()` 里同步。
- **主题**：冰蓝 `--ice:#3a8fb8`，统一，不按会话上色（`color` 字段已删）。

## 常见改动怎么下手

| 想做什么 | 改哪里 |
|---|---|
| 加一个弹窗模式（如「导出」） | `shell.js` 的 `MODAL_COPY` 加一套文案；`openModal/refreshModal/commitModal` 按需分支；`NAME_MODES` 决定是否走名称校验；加对应 preload + IPC |
| 加 IPC 通道 | `index.js` `registerIpc` → `preload/shell.js` 暴露 → 渲染层调用 |
| 加会话右键菜单项 | `context-menu.js` `itemsFor()` 加项；`index.js` 的 `onPick` 分派；渲染层订阅新事件 |
| 改侧栏尺寸 | `constants.js` + `shell.css`（`.rail`/`.id-card`）+ smoke `dom` 断言一起看 |
| 改菜单样式 | `menu.css`；尺寸变动同步 `context-menu.js` 顶部常量与 `measure()` |
| 新增全局设置项 | `index.html` `#settings-layer` 里加 `.setting-row`，需要数据就加 IPC |
| 新增会话设置项 | `profiles.js` 的 `DEFAULT_SETTINGS` + `normalizeSettings()` 校验；`index.html` `#profile-settings` 加行；`shell.js` 的 `renderProfileSettings()` 同步控件状态 |
| 改功能菜单 | `index.js` 的 `shell:function-menu` 里组装 items 与 `onPick`（目前只有 `open-history`）；二级菜单能力仍在 `context-menu.js`/`menu.js`（items 带 `submenu` 即启用） |
| 改网页右键项 | `page-menu.js` 的 `buildPageMenuTemplate`（纯函数，smoke 会断言 labels）；actions 由 `tabs.js` 提供 |
| 改站点面板 | `site-panel.js`（数据 + 窗口）+ `site-panel.{html,css,js}`；新增操作加 `site:*` IPC 并在 `preload/menu.js` 暴露 |
| 增删站点权限项 | `permissions.js` 的 `PERMISSIONS`（key 用 Electron permission 名，如 `geolocation`）；面板会自动多一行开关 |
| 改历史页面 | `src/renderer/pages/history.{html,css,js}`；数据接口在 `internal-pages.js`（`GET /history`、`POST /history/clear`） |
| 改历史字段 | `history.js`；文件在 `paths.js` 的 `historyFile`；历史页经 `mprofile://api/history` 读取 |
| 改托盘菜单 | `tray.js` 的菜单模板与 `getMenuLabels()`；Windows 图标 `assets/icon.ico`、其他 `assets/tray.png`；关闭行为在 `index.js` 的 `close` 拦截与 `isQuitting` |
| 改打包/发布 | `scripts/pack.js`（`npm run package:all` / `package:win` / `package:linux`）；只打 `package.json` + `src/`；产物在 `dist/`（含 `.tar.gz`/`.zip`）不入库；Release 流程见开发文档 §18 |

## 版本控制与文档纪律

- 仓库位于 `C:\IDEA\multi-profile-browser`，主分支 `main`；`smoke/`、`node_modules/` 不入库。远程 `origin`：`https://github.com/xingchen-Forever/multi-profile-browser.git`（推送 `git push origin main`）。
- **不得泄露真实邮箱**：提交作者/提交者必须用 GitHub noreply `xingchen-Forever <76945134+xingchen-Forever@users.noreply.github.com>`；不要用真实邮箱提交或写进仓库文件；推送前检查 `git log --format='%ae'`（及 `%ce`）全为 noreply。
- **每次修改都要提交 git**（2026-12-18 用户明确；不再有「小修可合并」）：完成一次修改 → 更新文档 → 跑 `start.bat smoke`（必要时 `smoke-restore`）→ `git add -A && git commit`。
- **提交描述必须使用中文**，一句话概括 + 可选正文要点；中文提交信息写成 UTF-8 文件再 `git commit -F <文件>`（bash 命令行直接传中文易被 Windows 代码页弄乱）。
- **每次修改都要记录文档**：
  - 在 `docs/变更记录.md` 顶部追加一条（日期 + 标题 + 要点）；
  - 同步 `docs/开发文档.md` 对应章节与 §11 验证表，以及本文件相关规则/改动落点。
- **尽量向前追溯补历史**：建仓前改动已按工作日志回填进 `docs/变更记录.md`，原始日志在 `docs/工作日志/`；发现遗漏继续补入并提交。
- **偏好、历史、踩坑记忆都在仓库里**：偏好见 `docs/开发文档.md` §12，环境/工具/调试踩坑见 §16 与本文件「硬约束」；发现未入库的内容要补进去并提交。
- **每次提交都要同步推送**（2026-12-19 用户明确）：`git commit` 后立即 `git push origin main`，不留未推送的本地提交；推送前检查邮箱，推送后用 `git status -sb`（无 `ahead`）或 `git ls-remote origin refs/heads/main` == `git rev-parse HEAD` 确认；推送失败要重试或告知。本机环境默认 `HTTPS_PROXY=127.0.0.1:58595` 对 GitHub 会 502，仓库已设 `http.proxy=http://127.0.0.1:2080`，推送失败先确认该配置存在并可用。
- 不改写已提交历史：不 `--amend` 已推送提交，不 force push。

## 行为准则

- **只改用户要求的部分**。曾因顺手给右键菜单加图标/高亮/改位置被要求整体回退。要做超出要求的样式或交互调整，先用一句话说明理由与代价再问。
- 需要偏离平台默认方案（例如自绘控件）时：说明为什么原生做不到、代价是什么，等确认或给出回退成本。
- 回复用中文，先给结论与实测数据表，再解释原因；不要堆未验证的「应该」。
- **性能对比用同一页面同一条件**：空白页流畅不代表重型页（如 Bing 主页）也流畅；无 GPU 服务器上页面重绘/合成开销常是主因，别先归咎标题栏或窗口模式（2026-12-19 复测结论）。
- 不引入新依赖（运行时不引依赖；`@electron/packager` 仅 devDependency、只用于打包）；不动 `smoke/userdata` 以外的真实 AppData 数据；测试产物只落在 `smoke/`；`dist/` 为构建产物不入库。
