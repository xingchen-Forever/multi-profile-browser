const path = require('node:path');
const { BrowserWindow, ipcMain, screen } = require('electron');

const profiles = require('./profiles');
const permissions = require('./permissions');

const PANEL_WIDTH = 320;
const PAD = 20; // 透明窗口留给投影的边距

let current = null;

async function collect(ses, url, profileId) {
  const u = new URL(url);
  let cookieCount = 0;
  try {
    cookieCount = (await ses.cookies.get({ url: u.origin })).length;
  } catch {
    cookieCount = 0;
  }
  return {
    host: u.host,
    url,
    origin: u.origin,
    secure: u.protocol === 'https:',
    cookieCount,
    permissions: permissions.summaryFor(profileId, u.origin),
  };
}

/** 地址栏前缀图标点开的站点信息面板（单站点管理） */
async function openSitePanel({ parent, profileId, url, left, top }) {
  closeSitePanel();
  if (!url || !/^https?:\/\//i.test(url)) return null;

  const ses = profiles.sessionFor(profileId);
  const data = await collect(ses, url, profileId);

  const width = PANEL_WIDTH + PAD * 2;
  const area = screen.getDisplayNearestPoint({ x: Math.round(left), y: Math.round(top) }).workArea;
  let x = Math.round(left) - PAD;
  let y = Math.round(top) - PAD;
  x = Math.min(Math.max(x, area.x), area.x + area.width - width);

  const win = new BrowserWindow({
    parent,
    width,
    height: 320,
    x,
    y,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'menu.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  current = { win, parent, profileId, origin: data.origin };

  await win.loadFile(path.join(__dirname, '..', 'renderer', 'site-panel.html'), {
    query: { d: JSON.stringify(data) },
  });
  if (win.isDestroyed()) return null;

  // 按内容高度收紧窗口
  const panelHeight = await win.webContents.executeJavaScript(
    'Math.ceil(document.getElementById("panel").getBoundingClientRect().height)',
  );
  const height = Math.min(area.height, panelHeight + PAD * 2);
  if (y + height - PAD > area.y + area.height) y = area.y + area.height - height + PAD;
  y = Math.max(y, area.y);
  win.setBounds({ x, y, width, height });

  win.show();
  win.focus();

  win.on('blur', () => {
    if (current && current.win === win) closeSitePanel();
  });
  win.on('closed', () => {
    if (current && current.win === win) current = null;
  });

  return win;
}

function closeSitePanel() {
  if (!current) return;
  const { win } = current;
  current = null;
  if (!win.isDestroyed()) win.destroy();
}

ipcMain.on('site:close', () => closeSitePanel());

ipcMain.on('site:clear', async () => {
  if (!current) return;
  const { win, profileId, origin } = current;
  const ses = profiles.sessionFor(profileId);
  try {
    await ses.clearStorageData({ origin });
    await ses.clearCache();
  } catch {
    /* 清理失败也把最新状态回传 */
  }
  if (!win.isDestroyed()) {
    const data = await collect(ses, `${origin}/`, profileId);
    data.cleared = true;
    win.webContents.send('site:data', data);
  }
});

ipcMain.on('site:permission', async (_event, key, allowed) => {
  if (!current) return;
  const { win, profileId, origin } = current;
  const summary = permissions.setPermission(profileId, origin, key, allowed);
  if (!summary) return;
  if (!win.isDestroyed()) {
    const ses = profiles.sessionFor(profileId);
    const data = await collect(ses, `${origin}/`, profileId);
    win.webContents.send('site:data', data);
  }
});

function getOpenSitePanel() {
  return current;
}

module.exports = { openSitePanel, closeSitePanel, getOpenSitePanel, collect };
