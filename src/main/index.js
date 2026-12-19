const { app, ipcMain, Menu, protocol, shell: electronShell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// --smoke / --smoke-restore 使用独立的 userData，避免自检污染真实使用中的身份目录。
// 必须在 require('./paths') 之前生效：paths 在模块加载时就会读 userData。
const SMOKE = process.argv.includes('--smoke');
const RESTORE_SMOKE = process.argv.includes('--smoke-restore');
const PROJECT_ROOT = path.join(__dirname, '..', '..');

// mprofile:// 内部页面（历史等）：在 app ready 之前声明协议特权
protocol.registerSchemesAsPrivileged([
  { scheme: 'mprofile', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
if (SMOKE || RESTORE_SMOKE) {
  const dir = path.join(PROJECT_ROOT, 'smoke', 'userdata');
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
}

const P = require('./paths');
const profiles = require('./profiles');
const ShellWindow = require('./shell-window');
const { openSessionMenu, openMenu, getOpenMenu } = require('./context-menu');
const history = require('./history');
const { openSitePanel, getOpenSitePanel } = require('./site-panel');
const globalSettings = require('./global-settings');
const { createTray, getTray, getMenuLabels } = require('./tray');
const { isNativeTitlebarMode } = require('./window-mode');

// 全局「后台节流」Chromium 启动开关必须在 app ready 之前生效
globalSettings.applyCommandLine();

let shell = null;
// 只有托盘「退出」或 app.quit() 才真正关闭窗口；普通关闭 = 隐藏到托盘
let isQuitting = false;

// 单实例：同一 userData 目录只允许一个进程，避免两个进程同时写同一批 session 目录
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  fs.mkdirSync(P.systemDir, { recursive: true });
  // Chromium 自身运行数据（默认 session / GPU 缓存）落在 system/，保持 userData 根目录干净
  app.setPath('sessionData', P.systemDir);
  if (process.platform === 'win32') app.setAppUserModelId('com.example.multi-profile-browser');
  bootstrap();
}

function bootstrap() {
  app.on('second-instance', () => {
    if (!shell || !shell.win) return;
    if (shell.win.isMinimized()) shell.win.restore();
    shell.win.show();
    shell.win.focus();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (shell) shell.saveState();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.whenReady().then(async () => {
    // 去掉 Electron 默认应用菜单（File Edit View Window Help）；右键/自绘菜单都是独立模板，不受影响。
    // native 兼容模式仍保留默认菜单，与上一版行为一致，便于卡顿对比。
    if (!isNativeTitlebarMode()) Menu.setApplicationMenu(null);
    profiles.load();
    profiles.sweepPendingDelete();

    shell = new ShellWindow(profiles);
    registerIpc();
    installShortcuts();

    await shell.open();

    // 托盘驻留：关闭窗口改为隐藏，页面继续运行；真正退出走托盘「退出」或 app.quit()
    shell.win.on('close', (event) => {
      if (isQuitting) return;
      event.preventDefault();
      shell.win.hide();
    });
    createTray({
      onShow: () => {
        if (shell.win.isMinimized()) shell.win.restore();
        shell.win.show();
        shell.win.focus();
      },
      onHide: () => shell.win.hide(),
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    if (SMOKE) {
      runSmoke().catch((error) => {
        console.error('[smoke] failed:', error);
        app.exit(1);
      });
    }
    else if (RESTORE_SMOKE) runRestoreSmoke();
  });
}

function registerIpc() {
  ipcMain.handle('shell:ready', () => shell.snapshot());
  ipcMain.handle('shell:new-tab', (_e, url) => shell.newTab(url));
  ipcMain.handle('shell:close-tab', (_e, id) => shell.closeTab(id));
  ipcMain.handle('shell:select-tab', (_e, id) => shell.selectTab(id));
  ipcMain.handle('shell:navigate', (_e, text) => shell.navigate(text));
  ipcMain.handle('shell:back', () => shell.back());
  ipcMain.handle('shell:forward', () => shell.forward());
  ipcMain.handle('shell:reload', () => shell.reload());
  ipcMain.handle('shell:stop', () => shell.stop());
  ipcMain.handle('shell:switch-profile', (_e, id) => shell.switchProfile(id));
  ipcMain.handle('shell:create-profile', (_e, name) => shell.createProfile(name));
  ipcMain.handle('shell:rename-profile', (_e, id, name) => shell.renameProfile(id, name));
  ipcMain.handle('shell:delete-profile', (_e, id) => shell.deleteProfile(id));
  ipcMain.handle('shell:reset-profile', (_e, id) => shell.resetProfile(id));
  ipcMain.handle('shell:update-profile-settings', (_e, id, patch) => shell.updateProfileSettings(id, patch));
  ipcMain.handle('shell:set-content-visible', (_e, visible) => shell.setContentVisible(!!visible));

  // 全局设置：后台节流 Chromium 开关（修改后需重启生效）
  ipcMain.handle('shell:update-global-settings', (_e, key, value) => {
    const next = globalSettings.update(key, value);
    if (next) shell.push();
    return next;
  });

  // 浮层背景：截当前页面给外壳当遮罩背景（摘掉内容视图后仍能看到被压暗的页面）
  ipcMain.handle('shell:capture-page', async () => {
    const wc = shell && shell.activeWc();
    if (!wc) return null;
    try {
      const image = await wc.capturePage();
      if (!image || image.isEmpty()) return null;
      return image.toDataURL();
    } catch {
      return null;
    }
  });

  // 功能按钮（地址栏右侧三道杠）：历史（点击打开独立页面）
  ipcMain.handle('shell:function-menu', (_event, rect) => {
    if (!shell || !shell.win || !shell.activeProfileId) return;
    const [wx, wy] = shell.win.getPosition();
    const left = wx + Math.round((rect && rect.left) || 0);
    const top = wy + Math.round((rect && rect.bottom) || 0) + 2;

    openMenu({
      parent: shell.win,
      left,
      top,
      items: [{ id: 'open-history', label: '历史' }],
      onPick: (id) => {
        if (id === 'open-history') {
          const url = 'mprofile://page/history.html';
          const bucket = shell.tabs.bucket(shell.activeProfileId);
          // 该会话已打开历史页时直接切过去，不重复开新标签
          const existing = bucket.tabs.find((t) => t.url === url);
          if (existing) shell.selectTab(existing.id);
          else shell.newTab(url);
        }
      },
    });
  });

  // 地址栏前缀图标：站点信息面板
  ipcMain.handle('shell:site-panel', async (_event, rect) => {
    if (!shell || !shell.win || !shell.activeProfileId) return;
    const bucket = shell.tabs.bucket(shell.activeProfileId);
    const tab = bucket.tabs.find((t) => t.id === bucket.activeId);
    if (!tab) return;
    const [wx, wy] = shell.win.getPosition();
    const left = wx + Math.round((rect && rect.left) || 0);
    const top = wy + Math.round((rect && rect.bottom) || 0) + 6;
    await openSitePanel({ parent: shell.win, profileId: shell.activeProfileId, url: tab.url, left, top });
  });

  // 设置面板：数据目录位置 + 在系统文件管理器里打开
  ipcMain.handle('shell:data-dir', () => app.getPath('userData'));
  ipcMain.handle('shell:open-data-dir', async () => {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const error = await electronShell.openPath(dir);
    return error || null;
  });

  // 右键菜单：自绘菜单（透明小窗口），跟随光标弹出
  ipcMain.handle('shell:session-menu', (event, profileId) => {
    const profile = profiles.get(profileId);
    if (!profile || !shell || !shell.win) return;

    openSessionMenu({
      parent: shell.win,
      profile,
      onPick: (action) => {
        const send = (channel) => shell.win.webContents.send(channel, profileId);
        if (action === 'rename') send('shell:rename-session');
        else if (action === 'settings') send('shell:open-profile-settings');
        else if (action === 'reset') send('shell:reset-session');
        else if (action === 'delete') send('shell:delete-session');
      },
    });
  });
}

// 快捷键挂在所有 webContents 上：外壳和页面都有焦点时都能用
function installShortcuts() {
  app.on('web-contents-created', (_event, wc) => {
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (!shell) return;

      const mod = process.platform === 'darwin' ? input.meta : input.control;
      const key = String(input.key || '').toLowerCase();
      const stop = () => event.preventDefault();

      if (mod && !input.shift && key === 't') return stop(), shell.newTab();
      if (mod && !input.shift && key === 'w') return stop(), shell.closeTab();
      if (mod && !input.shift && key === 'l') return stop(), shell.focusOmnibox();
      if (mod && key === 'r') return stop(), shell.reload();
      if (key === 'f5') return stop(), shell.reload();
      if (key === 'escape') return shell.stop();

      if (mod && key === 'tab') return stop(), shell.cycleTab(input.shift ? -1 : 1);
      if (input.alt && key === 'arrowleft') return stop(), shell.back();
      if (input.alt && key === 'arrowright') return stop(), shell.forward();

      if (mod && /^[1-9]$/.test(key)) {
        const index = Number(key) - 1;
        const count = shell.tabs.list(shell.activeProfileId).length;
        stop();
        if (index === 8) shell.selectTabIndex(count - 1);
        else shell.selectTabIndex(index);
      }
    });
  });
}

/* --------------------------------------------------------------- */

async function runSmoke() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // 触发「销毁窗口 / 页面跳转」的点击不要 await：窗口被销毁或页面跳走后，
  // executeJavaScript 的 Promise 可能永不 settle，导致冒烟整体卡死到超时
  const fire = (wc, code) => {
    try {
      wc.executeJavaScript(code).catch(() => {});
    } catch {
      /* webContents 已销毁 */
    }
  };
  const out = path.join(PROJECT_ROOT, 'smoke');
  fs.mkdirSync(out, { recursive: true });

  // WebContentsView 的 capturePage 偶发 "Current display surface not available for capture"
  // （新视图未呈现首帧 / 窗口被其他窗口遮挡或未置顶），重试时把窗口提到前面并多等一会
  const capture = async (wc, tries = 30) => {
    let lastError = null;
    for (let i = 0; i < tries; i += 1) {
      try {
        const image = await wc.capturePage();
        if (image && !image.isEmpty()) return image;
        lastError = new Error('capturePage returned empty image');
      } catch (error) {
        lastError = error;
        try {
          shell.win.show();
          shell.win.moveTop();
        } catch {
          /* 窗口已销毁 */
        }
      }
      await wait(200);
    }
    throw lastError || new Error('capturePage failed');
  };

  const page = (title, bg) =>
    'data:text/html;charset=utf-8,' +
    encodeURIComponent(
      `<!doctype html><meta charset="utf-8"><title>${title}</title><style>
        html,body{margin:0;height:100%}
        body{font:14px/1.7 "Segoe UI","Microsoft YaHei",sans-serif;background:${bg};color:#1f2530;
             display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}
        h1{font-size:22px;font-weight:600;margin:0}
        p{margin:0;color:#4b5563}
      </style><h1>${title}</h1><p>Cookie 与站点存储只存在于该身份自己的目录</p>`,
    );

  const builtinId = shell.profiles.all().find((p) => p.builtin).id;

  shell.newTab(page('身份一 / 已登录 A 账号', '#e8f0fe'));
  await wait(600);

  const second = shell.createProfile('测试会话');
  await wait(300);
  shell.newTab(page('身份二 / 已登录 B 账号', '#e7f6ef'));
  await wait(1200);

  const shot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'shell.png'), shot.toPNG());

  const wc = shell.activeWc();
  if (wc) {
    const contentShot = await capture(wc);
    fs.writeFileSync(path.join(out, 'content.png'), contentShot.toPNG());
  }

  // 删除确认弹窗：走生产路径（主进程 -> 渲染进程）
  // 重点验证：冷静期从「名称输对」那一刻才开始，而不是从打开弹窗开始
  shell.win.webContents.send('shell:delete-session', second.id);
  await wait(500);

  const readModal =
    '(() => { const layer = document.getElementById("modal");' +
    ' const btn = document.getElementById("modal-confirm");' +
    ' return { hidden: layer.hidden, disabled: btn.getAttribute("aria-disabled") === "true",' +
    ' title: document.getElementById("modal-title").textContent,' +
    ' hint: document.getElementById("modal-hint").textContent }; })()';

  const fillExpr = (value) =>
    '(() => { const input = document.getElementById("modal-input"); input.value = ' +
    JSON.stringify(value) +
    '; input.dispatchEvent(new Event("input")); return input.value; })()';

  const read = () => shell.win.webContents.executeJavaScript(readModal);
  const fill = (value) => shell.win.webContents.executeJavaScript(fillExpr(value));

  const snapshotExpr =
    '(() => { const s = document.getElementById("stage");' +
    ' return { has: s.classList.contains("has-snapshot"),' +
    ' image: (s.style.backgroundImage || "").includes("data:image/png") }; })()';

  // 快照是异步截图：轮询等 .has-snapshot 出现且内容视图已摘掉（最多 3 秒），
  // 不依赖固定 wait，避免机器卡顿时偶发 has:false 误报
  let snapshotDuring = { has: false, image: false };
  let contentHidden = false;
  for (let i = 0; i < 30; i += 1) {
    snapshotDuring = await shell.win.webContents.executeJavaScript(snapshotExpr);
    contentHidden = shell.tabs.attached.size === 0;
    if (snapshotDuring.has && snapshotDuring.image && contentHidden) break;
    await wait(100);
  }

  const modalEmpty = await read();

  // 输对名称 -> 冷静期此刻开始，按钮仍不可用
  await fill(second.name);
  await wait(300);
  const modalTyped = await read();
  const coolingShot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'modal.png'), coolingShot.toPNG());

  // 等冷静期走完 -> 可用
  await wait(5200);
  const modalReady = await read();

  // 改错一个字 -> 冷静期清零，按钮立即回到禁用
  await fill(`${second.name}x`);
  const modalTypo = await read();

  // 再改回正确名称 -> 重新计时，按钮再次禁用
  await fill(second.name);
  const modalRestart = await read();

  await shell.win.webContents.executeJavaScript('document.getElementById("modal-cancel").click()');
  // 关闭同样是异步 IPC：轮询等内容视图挂回、快照清掉（最多 2 秒）
  let contentRestored = false;
  let snapshotCleared = false;
  for (let i = 0; i < 20; i += 1) {
    if (!contentRestored) contentRestored = shell.tabs.attached.size > 0;
    snapshotCleared = await shell.win.webContents.executeJavaScript(
      '!document.getElementById("stage").classList.contains("has-snapshot")',
    );
    if (contentRestored && snapshotCleared) break;
    await wait(100);
  }

  // 前台伪装（keepVisible / keepFocus）：默认关闭不注入守卫
  shell.updateProfileSettings(builtinId, { noThrottle: true, keepVisible: true, keepFocus: true });
  await wait(250);
  const builtinTab = shell.tabs.list(builtinId).find((t) => t.wc && !t.wc.isDestroyed());
  const detachedVisibility = builtinTab
    ? await builtinTab.wc.executeJavaScript('document.visibilityState')
    : null;

  const activeBefore = shell.tabs.bucket(second.id).activeId;
  shell.newTab(page('第三个标签（切到后台）', '#fff7e6'));
  await wait(500);
  shell.selectTab(activeBefore);
  await wait(300);
  const backgroundTab = shell.tabs
    .list(second.id)
    .find((t) => t.id !== activeBefore && t.wc && !t.wc.isDestroyed());
  const backgroundVisibilityOff = backgroundTab
    ? await backgroundTab.wc.executeJavaScript('document.visibilityState')
    : null;
  const guardProbe =
    '(() => ({ guard: !!window.__kfGuard, flags: window.__kf || null,' +
    ' state: document.visibilityState, hidden: document.hidden, focus: document.hasFocus() }))()';
  // 未开启：不应注入守卫
  const guardOff = backgroundTab ? await backgroundTab.wc.executeJavaScript(guardProbe) : null;

  // 只开 keepVisible + keepFocus：守卫注入，页面恒为前台
  shell.updateProfileSettings(second.id, { keepVisible: true, keepFocus: true });
  await wait(400);
  const guardOn = backgroundTab ? await backgroundTab.wc.executeJavaScript(guardProbe) : null;
  const backgroundVisibilityOn = backgroundTab
    ? await backgroundTab.wc.executeJavaScript('document.visibilityState')
    : null;
  const backgroundVisibility = backgroundVisibilityOn;
  // 无法真的最小化测试，这里用页面侧的自检确认守卫已生效（vis 恒 visible/hidden=false/hasFocus=true）
  const keepFlags = {
    rendererBackgrounding: app.commandLine.hasSwitch('disable-renderer-backgrounding'),
    backgroundTimer: app.commandLine.hasSwitch('disable-background-timer-throttling'),
    occludedWindows: app.commandLine.hasSwitch('disable-backgrounding-occluded-windows'),
    disableFeatures: app.commandLine.getSwitchValue('disable-features'),
  };

  // 隔离验证：给身份一写一条 Cookie，再从身份二读，必须读不到
  const sesA = profiles.sessionFor(shell.profiles.all()[0].id);
  const sesB = profiles.sessionFor(second.id);
  await sesA.cookies.set({
    url: 'https://isolation.test',
    name: 'identity',
    value: 'A',
    expirationDate: Math.floor(Date.now() / 1000) + 3600,
  });
  await sesA.cookies.flushStore();
  const cookieA = await sesA.cookies.get({ url: 'https://isolation.test' });
  const cookieB = await sesB.cookies.get({ url: 'https://isolation.test' });

  // 初始化默认会话：清空站点数据，但会话本身必须保留
  const beforeReset = await sesA.cookies.get({ url: 'https://isolation.test' });
  const resetOk = await shell.resetProfile(builtinId);
  const afterReset = await sesA.cookies.get({ url: 'https://isolation.test' });
  const builtinKept = !!shell.profiles.get(builtinId);

  // 初始化弹窗（默认会话）：同一套流程，只换文案
  shell.win.webContents.send('shell:reset-session', builtinId);
  await wait(500);
  const resetModal = await read();
  const resetShot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'modal-reset.png'), resetShot.toPNG());
  await shell.win.webContents.executeJavaScript('document.getElementById("modal-cancel").click()');
  await wait(250);

  // 重命名：与已有会话重名必须被拦住（渲染层拦截 + 主进程兜底）
  shell.win.webContents.send('shell:rename-session', second.id);
  await wait(350);
  const renameInitial = await read();
  await fill('默认会话');
  const renameDup = await read();
  await fill(second.name);
  const renameSame = await read();
  await fill('工作会话');
  const renameUnique = await read();
  await shell.win.webContents.executeJavaScript('document.getElementById("modal-cancel").click()');
  await wait(250);
  const renameRejectedByMain = profiles.rename(second.id, '默认会话') === null;

  // 新建会话弹窗：默认填入「新建会话」，重名时禁用
  await shell.win.webContents.executeJavaScript('document.getElementById("btn-add-profile").click()');
  await wait(350);
  const createInitial = await shell.win.webContents.executeJavaScript(
    '(() => { const input = document.getElementById("modal-input"); const btn = document.getElementById("modal-confirm");' +
      ' return { value: input.value, disabled: btn.disabled, hint: document.getElementById("modal-hint").textContent }; })()',
  );
  const createShot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'modal-create.png'), createShot.toPNG());
  await fill(second.name);
  const createDuplicate = await read();
  await shell.win.webContents.executeJavaScript('document.getElementById("modal-cancel").click()');
  await wait(250);

  // 设置面板：数据目录条目 + 打开按钮
  await shell.win.webContents.executeJavaScript('document.getElementById("btn-settings").click()');
  await wait(500);
  const settingsState = await shell.win.webContents.executeJavaScript(
    '(() => { const layer = document.getElementById("settings-layer");' +
      ' const path = document.getElementById("data-dir-path").textContent.split(String.fromCharCode(8203)).join("");' +
      ' return { hidden: layer.hidden, path }; })()',
  );
  const settingsShot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'settings.png'), settingsShot.toPNG());

  // 全局「后台节流」开关：点一个，验证持久化与启动参数计算（实际生效需重启）
  const globalSwitchCount = await shell.win.webContents.executeJavaScript(
    'document.querySelectorAll("#settings-layer .switch").length',
  );
  await shell.win.webContents.executeJavaScript(
    'document.getElementById("gf-backgroundTimerThrottling").click()',
  );
  await wait(300);
  const globalState = {
    switches: globalSwitchCount,
    backgroundTimerThrottling: globalSettings.getAll().flags.backgroundTimerThrottling,
    uiChecked: await shell.win.webContents.executeJavaScript(
      'document.getElementById("gf-backgroundTimerThrottling").getAttribute("aria-checked")',
    ),
    platform: process.platform,
    cmd: globalSettings.commandLineFor({
      backgroundTimerThrottling: true,
      intensiveWakeUpThrottling: true,
      nativeWinOcclusion: true,
    }),
    // Linux 上 Windows 专有的 CalculateNativeWinOcclusion 应被忽略
    cmdLinux: globalSettings.commandLineFor(
      { nativeWinOcclusion: true, backgroundTimerThrottling: true },
      'linux',
    ),
    // Windows 专有项在 Linux 下不隐藏：置灰 + 不可点 + 行下说明；切 state.platform 模拟 Linux 验证
    blockedRowProbe: await shell.win.webContents.executeJavaScript(
      `(() => { const el = document.getElementById('gf-nativeWinOcclusion');` +
        ' const row = el.closest(".setting-row"); const note = document.getElementById("block-gf-nativeWinOcclusion");' +
        ' const orig = state.platform; state.platform = "linux"; renderGlobalSettings();' +
        ' const linux = { blocked: el.classList.contains("is-blocked"), aria: el.getAttribute("aria-disabled"),' +
        ' rowBlocked: row.classList.contains("is-blocked"), rowHidden: row.hidden,' +
        ' display: getComputedStyle(row).display, noteHidden: note.hidden, note: note.textContent };' +
        ' el.click(); linux.flagAfterClick = !!(state.globalSettings.flags && state.globalSettings.flags.nativeWinOcclusion);' +
        ' state.platform = orig; renderGlobalSettings();' +
        ' const win = { blocked: el.classList.contains("is-blocked"), aria: el.getAttribute("aria-disabled"),' +
        ' rowHidden: row.hidden, display: getComputedStyle(row).display, noteHidden: note.hidden };' +
        ' return { linux, win }; })()',
    ),
  };
  const settingsShot2 = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'settings-global.png'), settingsShot2.toPNG());

  await shell.win.webContents.executeJavaScript('document.getElementById("settings-close").click()');
  await wait(250);
  const settingsRestored = shell.tabs.attached.size > 0;

  // 重排验证：改变窗口尺寸后，内容视图的 bounds 必须跟着变
  shell.win.setSize(1000, 620);
  await wait(350);
  const viewBounds = shell.tabs.active(shell.activeProfileId).view.getBounds();
  const contentSize = shell.win.getContentSize();

  // 外壳几何：确认侧栏宽度、卡片尺寸与内容区起点一致
  const dom = await shell.win.webContents.executeJavaScript(`(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    };
    return { rail: box('.rail'), card: box('.id-card'), label: box('.id-label'), chrome: box('.chrome') };
  })()`);

  // 默认会话不可删除；重名与空名都要被拒绝
  const builtinUndeletable = shell.deleteProfile(builtinId) === false;
  const duplicateRejected = shell.createProfile(second.name) === null && shell.createProfile('   ') === null;

  // 隐藏功能：冷静期内 2 秒连点 6 次，等价于按钮亮起后点击一次
  const burstProfile = shell.createProfile('连点测试');
  await wait(250);
  shell.win.webContents.send('shell:delete-session', burstProfile.id);
  await wait(350);

  const clickConfirm = () =>
    shell.win.webContents.executeJavaScript('document.getElementById("modal-confirm").click()');

  // 名称不对时连点不计数
  await fill('连点');
  for (let i = 0; i < 6; i += 1) {
    await clickConfirm();
    await wait(50);
  }
  const burstWrongName = !!shell.profiles.get(burstProfile.id);

  // 名称正确：前 5 次不触发，第 6 次才触发
  await fill('连点测试');
  const burstCooling = await read();
  for (let i = 0; i < 5; i += 1) {
    await clickConfirm();
    await wait(70);
  }
  const burstAfterFive = !!shell.profiles.get(burstProfile.id);
  await clickConfirm();
  await wait(600);
  const burstDeleted = !shell.profiles.get(burstProfile.id);
  const burstModalHidden = await shell.win.webContents.executeJavaScript(
    'document.getElementById("modal").hidden',
  );

  // 正常路径：冷却结束后点一次按钮，必须真的删除
  const normalProfile = shell.createProfile('正常删除测试');
  await wait(250);
  shell.win.webContents.send('shell:delete-session', normalProfile.id);
  await wait(300);
  await fill('正常删除测试');
  await wait(5400);
  const normalReady = await read();
  await clickConfirm();
  await wait(500);
  const normalDeleted = !shell.profiles.get(normalProfile.id);

  // 自绘右键菜单：尺寸、渲染、投影是否被窗口裁切、点击回调
  let picked = null;
  const menuProfile = shell.profiles.all().find((p) => !p.builtin);
  const menuWin = openSessionMenu({
    parent: shell.win,
    profile: menuProfile,
    onPick: (id) => {
      picked = id;
    },
  });
  await wait(500);
  const menuBounds = menuWin.getBounds();
  const menuShot = await capture(menuWin.webContents);
  fs.writeFileSync(path.join(out, 'menu.png'), menuShot.toPNG());
  // 最外圈像素若全是透明的，说明投影完整落在窗口内、没有被裁
  const menuSize = menuShot.getSize();
  const menuBitmap = menuShot.toBitmap();
  let edgeOpaque = 0;
  const alphaAt = (px, py) => menuBitmap[(py * menuSize.width + px) * 4 + 3];
  for (let i = 0; i < menuSize.width; i += 1) {
    if (alphaAt(i, 0) > 0) edgeOpaque += 1;
    if (alphaAt(i, menuSize.height - 1) > 0) edgeOpaque += 1;
  }
  for (let i = 0; i < menuSize.height; i += 1) {
    if (alphaAt(0, i) > 0) edgeOpaque += 1;
    if (alphaAt(menuSize.width - 1, i) > 0) edgeOpaque += 1;
  }
  const menuRendered = await menuWin.webContents.executeJavaScript(
    '(() => ({ items: document.querySelectorAll(".item").length,' +
      ' seps: document.querySelectorAll(".sep").length,' +
      ' h: Math.round(document.getElementById("menu").getBoundingClientRect().height) }))()',
  );
  fire(menuWin.webContents, 'document.querySelector(".item").click()');
  await wait(250);
  const menuClosed = getOpenMenu() === null;

  // 右键判定区域：卡片本体命中、下方标签不命中
  const hitProbe = await shell.win.webContents.executeJavaScript(
    '(() => {' +
      ' const card = document.querySelector(".id-card");' +
      ' const c = card.getBoundingClientRect();' +
      ' const hitCard = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);' +
      ' const label = document.querySelector(".id-label");' +
      ' const l = label.getBoundingClientRect();' +
      ' const hitLabel = document.elementFromPoint(l.left + l.width / 2, l.top + l.height / 2);' +
      ' return {' +
      '  cardHitsCard: !!(hitCard && hitCard.closest(".id-card")),' +
      '  labelHitsCard: !!(hitLabel && hitLabel.closest(".id-card")),' +
      '  labelTarget: hitLabel ? hitLabel.className : null' +
      ' }; })()',
  );

  // ---- 新功能：右键菜单模板、历史、功能菜单→历史页、站点面板与权限切换 ----
  const { buildPageMenuTemplate, buildEditMenuTemplate } = require('./page-menu');
  const permissions = require('./permissions');
  const noop = () => {};
  const dummyActions = {
    openTab: noop,
    search: noop,
    copyImage: noop,
    canGoBack: () => true,
    canGoForward: () => false,
    back: noop,
    forward: noop,
    reload: noop,
    currentUrl: () => 'https://x.test/',
    inspect: noop,
  };
  const labels = (tpl) => tpl.filter((i) => i.type !== 'separator').map((i) => i.label);
  const menuTemplates = {
    pageBlank: labels(buildPageMenuTemplate({}, dummyActions)),
    pageLink: labels(buildPageMenuTemplate({ linkURL: 'https://a.test/' }, dummyActions)),
    pageSelection: labels(buildPageMenuTemplate({ selectionText: 'hello world' }, dummyActions)),
    pageEditable: labels(
      buildPageMenuTemplate({ isEditable: true, editFlags: { canCopy: true } }, dummyActions),
    ),
    editEditable: labels(buildEditMenuTemplate({ isEditable: true, editFlags: { canPaste: true } })),
    editSelection: labels(buildEditMenuTemplate({ isEditable: false, selectionText: 'x' })),
  };

  // 本地 HTTP 服务器：走真实导航，验证历史记录、站点面板与权限切换
  const http = require('node:http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><meta charset="utf-8"><title>本地测试页</title><h1>local</h1>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const testUrl = `http://127.0.0.1:${server.address().port}/hello`;
  const testOrigin = new URL(testUrl).origin;

  const historyProfileId = shell.activeProfileId;
  shell.newTab(testUrl);
  await wait(1300);
  const histItems = history.list(historyProfileId, 5);
  const historyRecorded = histItems.some((item) => item.url === testUrl && item.title === '本地测试页');
  const historyIsolated = history.list(second.id, 5).length === 0;

  // 站点面板：Cookie 数量、权限切换（按站点 + 会话生效）
  const testSession = profiles.sessionFor(historyProfileId);
  await testSession.cookies.set({ url: testUrl, name: 'sitecookie', value: '1' });
  await shell.win.webContents.executeJavaScript('document.getElementById("btn-site").click()');
  await wait(900);
  const sitePanel = getOpenSitePanel();
  let siteState = null;
  let permToggle = null;
  if (sitePanel) {
    const shot = await capture(sitePanel.win.webContents);
    fs.writeFileSync(path.join(out, 'site-panel.png'), shot.toPNG());
    siteState = await sitePanel.win.webContents.executeJavaScript(
      '(() => ({ host: document.getElementById("site-host").textContent,' +
        ' cookie: document.getElementById("cookie-sub").textContent,' +
        ' conn: document.getElementById("conn-title").textContent,' +
        ' perms: document.querySelectorAll("#perm-list li").length }))()',
    );

    // 第 5 项是「位置信息」（默认已拒绝）→ 点开关后应允许
    await sitePanel.win.webContents.executeJavaScript(
      'document.querySelectorAll("#perm-list .mini-switch")[4].click()',
    );
    await wait(400);
    const onAllowed = permissions.allowed(historyProfileId, testOrigin, 'geolocation');
    const onSwitch = await sitePanel.win.webContents.executeJavaScript(
      'document.querySelectorAll("#perm-list .mini-switch")[4].getAttribute("aria-checked")',
    );
    const otherSessionUnaffected = permissions.allowed(second.id, testOrigin, 'geolocation');
    const permShot = await capture(sitePanel.win.webContents);
    fs.writeFileSync(path.join(out, 'site-panel-perm.png'), permShot.toPNG());

    // 再点一次恢复拒绝
    await sitePanel.win.webContents.executeJavaScript(
      'document.querySelectorAll("#perm-list .mini-switch")[4].click()',
    );
    await wait(400);
    const offAllowed = permissions.allowed(historyProfileId, testOrigin, 'geolocation');
    permToggle = { onAllowed, onSwitch, otherSessionUnaffected, offAllowed };

    // 清除该站点数据：第一次点击只进入确认态，第二次才真正清除
    await sitePanel.win.webContents.executeJavaScript('document.getElementById("clear-site").click()');
    await wait(300);
    const clearArm = await sitePanel.win.webContents.executeJavaScript(
      '(() => ({ text: document.getElementById("clear-site").textContent,' +
        ' armed: document.getElementById("clear-site").classList.contains("is-arming") }))()',
    );
    const cookiesAfterFirstClick = (await testSession.cookies.get({ url: testUrl })).length;
    await sitePanel.win.webContents.executeJavaScript('document.getElementById("clear-site").click()');
    await wait(600);
    siteState.clearConfirm = {
      armed: clearArm.armed,
      armedText: clearArm.text,
      cookiesAfterFirstClick,
    };
    siteState.cookieAfterClear = (await testSession.cookies.get({ url: testUrl })).length;
    siteState.clearedText = await sitePanel.win.webContents.executeJavaScript(
      'document.getElementById("cookie-sub").textContent',
    );
    fire(sitePanel.win.webContents, 'window.menuAPI.closePanel()');
    await wait(200);
  }

  shell.closeTab();
  await wait(300);

  // 功能菜单：只剩「历史」，点击打开独立页面
  await shell.win.webContents.executeJavaScript('document.getElementById("btn-func").click()');
  await wait(600);
  const funcMenu = getOpenMenu();
  let funcMenuState = null;
  if (funcMenu) {
    funcMenuState = await funcMenu.win.webContents.executeJavaScript(
      '(() => ({ tops: [...document.querySelectorAll("#menu .item .label")].map((e) => e.textContent),' +
        ' arrows: document.querySelectorAll("#menu .item .arrow").length,' +
        ' subHidden: document.getElementById("submenu").hidden }))()',
    );
    fire(funcMenu.win.webContents, 'document.querySelector("#menu .item").click()');
    await wait(1200);
  }
  const funcMenuClosed = getOpenMenu() === null;

  // 再点一次「历史」：应切回已打开的标签，而不是再开新标签
  const tabsAfterFirstOpen = shell.snapshot().tabs.length;
  await shell.win.webContents.executeJavaScript('document.getElementById("btn-func").click()');
  await wait(500);
  const funcMenu2 = getOpenMenu();
  if (funcMenu2) {
    fire(funcMenu2.win.webContents, 'document.querySelector("#menu .item").click()');
    await wait(500);
  }
  const historyReuse = {
    tabsBefore: tabsAfterFirstOpen,
    tabsAfter: shell.snapshot().tabs.length,
    url: shell.activeWc() ? shell.activeWc().getURL() : '',
  };

  const historyWc = shell.activeWc();
  let historyPage = null;
  if (historyWc) {
    const pageShot = await capture(historyWc);
    fs.writeFileSync(path.join(out, 'history.png'), pageShot.toPNG());
    historyPage = await historyWc.executeJavaScript(
      '(() => ({ url: location.href, title: document.title,' +
        ' entries: document.querySelectorAll(".entry").length,' +
        ' first: (document.querySelector(".entry .title") || {}).textContent || "" }))()',
    );
    // 点第一条记录应导航回测试页（会触发页面跳转，不能 await）
    fire(historyWc, 'document.querySelector(".entry").click()');
    await wait(1000);
    const afterNavWc = shell.activeWc();
    historyPage.navUrl = afterNavWc ? afterNavWc.getURL() : '';
    historyPage.navOk = historyPage.navUrl === testUrl;
  }

  // 单条历史删除：加一条记录后删掉测试 URL，其余保留
  history.record(historyProfileId, 'https://second.test/x', '第二条');
  const historyBeforeDelete = history.list(historyProfileId, 20).length;
  const historyRemovedOk = history.removeEntry(historyProfileId, testUrl);
  const historyAfterDeleteList = history.list(historyProfileId, 20);
  const historyDelete = {
    before: historyBeforeDelete,
    removedOk: historyRemovedOk,
    after: historyAfterDeleteList.length,
    remaining: historyAfterDeleteList.map((i) => i.url),
  };

  shell.closeTab();
  await wait(250);
  server.close();

  // 标签宽度随标题内容变化
  shell.newTab(page('短', '#ffffff'));
  await wait(300);
  shell.newTab(page('一个很长很长的标签页标题用来观察宽度变化', '#ffffff'));
  await wait(400);
  const tabWidths = await shell.win.webContents.executeJavaScript(
    '[...document.querySelectorAll(".tab")].map((e) => Math.round(e.getBoundingClientRect().width))',
  );
  const tabWidths2 = await shell.win.webContents.executeJavaScript(
    '(() => { const tabs = document.querySelector(".tabs"); return tabs ? { scrollable: tabs.scrollWidth > tabs.clientWidth + 1 || getComputedStyle(tabs).overflowX } : null; })()',
  );
  shell.closeTab();
  await wait(200);
  shell.closeTab();
  await wait(200);
  const tabWidthCheck = { widths: tabWidths, varies: new Set(tabWidths).size > 1, tabsCss: tabWidths2 };

  // 托盘驻留：关闭窗口 → 隐藏不销毁；隐藏期间新标签的慢页面仍加载完成；托盘单击恢复窗口
  const slowServer = http.createServer((req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><title>后台加载完成</title><h1>slow</h1>');
    }, 700);
  });
  await new Promise((resolve) => slowServer.listen(0, '127.0.0.1', resolve));
  const slowUrl = `http://127.0.0.1:${slowServer.address().port}/slow`;
  shell.newTab(slowUrl);
  await wait(120);
  shell.win.close();
  await wait(250);
  const hiddenByClose = !shell.win.isDestroyed() && !shell.win.isVisible();
  await wait(1100);
  const hiddenWc = shell.activeWc();
  const hiddenTitle = hiddenWc ? hiddenWc.getTitle() : null;
  const hiddenUrl = hiddenWc ? hiddenWc.getURL() : null;
  getTray().emit('click');
  await wait(400);
  const shownByTray = shell.win.isVisible();
  if (!shownByTray) shell.win.show();
  await wait(200);
  shell.closeTab();
  await wait(200);
  slowServer.close();
  const trayState = {
    created: !!getTray(),
    menu: getMenuLabels(),
    closeHidesWindow: hiddenByClose,
    loadedWhileHidden: hiddenUrl === slowUrl && hiddenTitle === '后台加载完成',
    title: hiddenTitle,
    shownByTray,
  };

  // 每会话设置面板：走菜单同一条事件路径打开；全局开关开着时对应项应置灰
  shell.win.webContents.send('shell:open-profile-settings', second.id);
  await wait(400);
  const pfShot = await shell.win.webContents.capturePage();
  fs.writeFileSync(path.join(out, 'profile-settings.png'), pfShot.toPNG());

  const pfProbe =
    '(() => ({ hidden: document.getElementById("profile-settings").hidden,' +
    ' title: document.getElementById("profile-settings-title").textContent,' +
    ' restore: document.getElementById("pf-restore-tabs").getAttribute("aria-checked"),' +
    ' noThrottle: document.getElementById("pf-no-throttle").getAttribute("aria-checked"),' +
    ' noThrottleBlocked: document.getElementById("pf-no-throttle").classList.contains("is-blocked"),' +
    ' noThrottleDisabled: document.getElementById("pf-no-throttle").getAttribute("aria-disabled"),' +
    ' noThrottleNote: document.getElementById("block-noThrottle").textContent,' +
    ' noThrottleNoteHidden: document.getElementById("block-noThrottle").hidden,' +
    ' keepVisible: document.getElementById("pf-keep-visible").getAttribute("aria-checked"),' +
    ' keepVisibleBlocked: document.getElementById("pf-keep-visible").classList.contains("is-blocked"),' +
    ' keepFocus: document.getElementById("pf-keep-focus").getAttribute("aria-checked") }))()';
  const pfBefore = await shell.win.webContents.executeJavaScript(pfProbe);

  // 被全局开关禁用的项：点了也不应变化
  await shell.win.webContents.executeJavaScript('document.getElementById("pf-no-throttle").click()');
  await wait(300);
  const pfBlockedAfterClick = await shell.win.webContents.executeJavaScript(pfProbe);
  const pfNoThrottleSetting = shell.profiles.get(second.id).settings.noThrottle;

  // 可用项正常切换
  await shell.win.webContents.executeJavaScript('document.getElementById("pf-restore-tabs").click()');
  await wait(300);
  const pfAfter = await shell.win.webContents.executeJavaScript(
    'document.getElementById("pf-restore-tabs").getAttribute("aria-checked")',
  );
  await shell.win.webContents.executeJavaScript('document.getElementById("pf-keep-visible").click()');
  await wait(300);
  const pfVisibleAfter = await shell.win.webContents.executeJavaScript(
    'document.getElementById("pf-keep-visible").getAttribute("aria-checked")',
  );
  await shell.win.webContents.executeJavaScript('document.getElementById("pf-keep-focus").click()');
  await wait(300);
  const pfFocusAfter = await shell.win.webContents.executeJavaScript(
    'document.getElementById("pf-keep-focus").getAttribute("aria-checked")',
  );
  const pfPersisted = shell.profiles.get(second.id).settings;
  await shell.win.webContents.executeJavaScript('document.getElementById("profile-settings-close").click()');
  await wait(250);
  const pfRestored = shell.tabs.attached.size > 0;

  // 为重启恢复自检准备：切回默认会话并开一个可辨认的标签
  shell.switchProfile(builtinId);
  await wait(250);
  shell.newTab(page('重启后应恢复', '#eef2ff'));
  await wait(600);

  fs.writeFileSync(
    path.join(out, 'state.json'),
    JSON.stringify(
      {
        snapshot: shell.snapshot(),
        windowMode: isNativeTitlebarMode() ? 'native' : 'overlay',
        storage: Object.fromEntries(shell.profiles.all().map((p) => [p.id, profiles.storagePathFor(p.id)])),
        secondProfileId: second.id,
        names: shell.profiles.all().map((p) => ({ name: p.name, builtin: !!p.builtin })),
        guards: { builtinUndeletable, duplicateRejected },
        modal: {
          empty: modalEmpty,
          typed: modalTyped,
          ready: modalReady,
          typo: modalTypo,
          restarted: modalRestart,
          contentHidden,
          contentRestored,
        },
        isolation: {
          profileA: cookieA.map((c) => `${c.name}=${c.value}`),
          profileB: cookieB.map((c) => `${c.name}=${c.value}`),
        },
        visibility: {
          detached: detachedVisibility,
          background: backgroundVisibility,
          backgroundOff: backgroundVisibilityOff,
          backgroundOn: backgroundVisibilityOn,
          guardOff,
          guardOn,
          flags: keepFlags,
        },
        overlaySnapshot: { during: snapshotDuring, cleared: snapshotCleared },
        tray: trayState,
        reset: {
          ok: resetOk,
          before: beforeReset.map((c) => `${c.name}=${c.value}`),
          after: afterReset.map((c) => `${c.name}=${c.value}`),
          builtinKept,
          modalTitle: resetModal.title,
          modalHint: resetModal.hint,
        },
        relayout: { contentSize, viewBounds },
        settings: { hidden: settingsState.hidden, path: settingsState.path, contentRestored: settingsRestored },
        globalSettings: globalState,
        hit: hitProbe,
        features: {
          menuTemplates,
          historyRecorded,
          historyIsolated,
          sitePanel: siteState,
          permToggle,
          funcMenu: funcMenuState,
          funcMenuClosed,
          historyReuse,
          historyDelete,
          historyPage,
          tabWidthCheck,
        },
        profileSettings: {
          panelHidden: pfBefore.hidden,
          title: pfBefore.title,
          restoreBefore: pfBefore.restore,
          restoreAfter: pfAfter,
          noThrottleBlocked: pfBefore.noThrottleBlocked,
          noThrottleDisabled: pfBefore.noThrottleDisabled,
          noThrottleNote: pfBefore.noThrottleNote,
          noThrottleNoteHidden: pfBefore.noThrottleNoteHidden,
          blockedClickAria: pfBlockedAfterClick.noThrottle,
          blockedClickSetting: pfNoThrottleSetting,
          keepVisibleBefore: pfBefore.keepVisible,
          keepVisibleBlocked: pfBefore.keepVisibleBlocked,
          keepVisibleAfter: pfVisibleAfter,
          keepFocusBefore: pfBefore.keepFocus,
          keepFocusAfter: pfFocusAfter,
          keepVisiblePersisted: pfPersisted.keepVisible,
          keepFocusPersisted: pfPersisted.keepFocus,
          contentRestored: pfRestored,
        },
        menu: {
          width: menuBounds.width,
          height: menuBounds.height,
          rendered: menuRendered,
          edgeOpaquePixels: edgeOpaque,
          picked,
          closed: menuClosed,
        },
        create: { initial: createInitial, duplicate: createDuplicate },
        rename: {
          initial: renameInitial,
          duplicate: renameDup,
          unchanged: renameSame,
          unique: renameUnique,
          rejectedByMain: renameRejectedByMain,
        },
        normal: { readyDisabled: normalReady.disabled, deleted: normalDeleted },
        burst: {
          wrongNameStillThere: burstWrongName,
          coolingDisabled: burstCooling.disabled,
          afterFiveClicksStillThere: burstAfterFive,
          deletedAfterSix: burstDeleted,
          modalHidden: burstModalHidden,
        },
        dom,
      },
      null,
      2,
    ),
    'utf8',
  );

  await wait(200);
  app.quit();
}

/* --------------------------------------------------------------- */

// 第二次启动才跑：验证会话独立设置「重启后自动恢复标签页」确实生效
async function runRestoreSmoke() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const out = path.join(PROJECT_ROOT, 'smoke');
  fs.mkdirSync(out, { recursive: true });
  await wait(900);

  const list = shell.profiles.all();
  const result = {
    activeProfileId: shell.activeProfileId,
    profiles: list.map((profile) => {
      const bucket = shell.tabs.buckets.get(profile.id);
      return {
        name: profile.name,
        builtin: !!profile.builtin,
        restoreTabs: profile.settings.restoreTabs,
        tabCount: bucket ? bucket.tabs.length : 0,
        urls: bucket ? bucket.tabs.map((t) => t.url.slice(0, 60)) : [],
      };
    }),
  };
  fs.writeFileSync(path.join(out, 'restore.json'), JSON.stringify(result, null, 2), 'utf8');
  await wait(150);
  app.quit();
}
