const path = require('node:path');
const { Tray, Menu, nativeImage } = require('electron');

let tray = null;

/**
 * 系统托盘：单击显示主窗口；右键菜单里可显示 / 隐藏到托盘 / 退出。
 * 关闭窗口不会退出应用（见 index.js 的 close 拦截），只有托盘「退出」或 app.quit 才真正结束。
 */
function createTray({ onShow, onHide, onQuit }) {
  if (tray) return tray;

  // 托盘图标：Windows 用多尺寸 ICO（含 16/20/24… 小尺寸更清晰），Linux 用 64×64 PNG
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'tray.png';
  const image = nativeImage.createFromPath(path.join(__dirname, 'assets', iconFile));
  tray = new Tray(image);
  tray.setToolTip('多会话浏览器');

  const menu = Menu.buildFromTemplate([
    { label: '显示主窗口', click: () => onShow() },
    { label: '隐藏到托盘', click: () => onHide() },
    { type: 'separator' },
    { label: '退出', click: () => onQuit() },
  ]);
  tray.setContextMenu(menu);

  // Windows 上单击托盘图标直接显示窗口
  tray.on('click', () => onShow());
  return tray;
}

function getTray() {
  return tray;
}

function getMenuLabels() {
  return tray ? ['显示主窗口', '隐藏到托盘', '退出'] : [];
}

module.exports = { createTray, getTray, getMenuLabels };
