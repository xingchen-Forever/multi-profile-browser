const path = require('node:path');
const { BrowserWindow, ipcMain, screen } = require('electron');

// 尺寸与 src/renderer/menu.css 对齐
const MENU_WIDTH = 150; // 菜单本体（含 1px 边框）
const PAD = 20; // 透明窗口四周留给投影的边距：模糊(9)扩散约 13px + 偏移 4，取 20 足够
const PAD_IN = 4; // 菜单内边距，让悬浮圆角有呼吸空间
const ROW_H = 26; // 比原生菜单矮，接近侧栏卡片的比例
const BORDER = 1;

/**
 * 当前打开的菜单。left/top 是菜单面板左上角的屏幕坐标（不是窗口坐标），
 * 展开二级菜单时窗口会向右向下变大，但面板左上角保持不动。
 */
let current = null;

function itemsFor(profile) {
  const items = [
    { id: 'rename', label: '重命名会话' },
    { id: 'settings', label: '设置' },
  ];
  // 默认会话不可删除，只能初始化（清空数据、保留会话本身）
  if (profile.builtin) items.push({ id: 'reset', label: '初始化会话…', danger: true });
  else items.push({ id: 'delete', label: '删除会话…', danger: true });
  return items;
}

function measure(items) {
  // 上下投影边距 + 上下边框 + 上下内边距 + 行
  return {
    width: MENU_WIDTH + PAD * 2,
    height: PAD * 2 + BORDER * 2 + PAD_IN * 2 + ROW_H * items.length,
  };
}

function boundsFor(left, top, width, height) {
  const area = screen.getDisplayNearestPoint({ x: Math.round(left), y: Math.round(top) }).workArea;
  let x = Math.round(left) - PAD;
  let y = Math.round(top) - PAD;
  x = Math.min(Math.max(x, area.x), area.x + area.width - width);
  y = Math.min(Math.max(y, area.y), area.y + area.height - height);
  return { x, y, width, height };
}

/**
 * 通用自绘菜单：透明无边框小窗口，放在内容视图之上。
 * 不用原生 Menu：Windows 11 原生菜单的字号/行高/悬浮样式都由系统绘制，压不下来。
 * 不做在外壳 DOM 里：内容区的 WebContentsView 是原生子视图，会盖住外壳 DOM。
 */
function openMenu({ parent, left, top, items, onPick }) {
  closeSessionMenu();

  const base = measure(items);
  const bounds = boundsFor(left, top, base.width, base.height);

  const win = new BrowserWindow({
    parent,
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false, // 投影由 CSS 绘制，留在透明边距里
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

  current = { win, items, onPick, parent, left, top, base };

  win
    .loadFile(path.join(__dirname, '..', 'renderer', 'menu.html'), {
      query: { d: JSON.stringify(items) },
    })
    .then(() => {
      if (win.isDestroyed()) return;
      win.show();
      win.focus();
    });

  win.on('blur', () => {
    if (current && current.win === win) closeSessionMenu();
  });
  win.on('closed', () => {
    if (current && current.win === win) current = null;
  });

  return win;
}

/** 会话卡片右键菜单：跟随光标弹出 */
function openSessionMenu({ parent, profile, onPick }) {
  const cursor = screen.getCursorScreenPoint();
  return openMenu({ parent, left: cursor.x, top: cursor.y, items: itemsFor(profile), onPick });
}

function closeSessionMenu() {
  if (!current) return;
  const { win } = current;
  current = null;
  if (!win.isDestroyed()) win.destroy();
}

// 二级菜单展开/收起时由渲染层请求改变窗口大小（保持菜单面板左上角不动）
ipcMain.on('menu:resize', (_event, size) => {
  if (!current || !size) return;
  const width = Math.max(current.base.width, Math.min(1400, Math.round(size.width || 0)));
  const height = Math.max(current.base.height, Math.min(1600, Math.round(size.height || 0)));
  current.win.setBounds(boundsFor(current.left, current.top, width, height));
});

ipcMain.on('menu:pick', (_event, index, subIndex) => {
  if (!current) return;
  const { items, onPick, parent } = current;
  let item = items[index];
  if (item && Array.isArray(item.submenu) && Number.isInteger(subIndex) && subIndex >= 0) {
    item = item.submenu[subIndex];
  }
  closeSessionMenu();
  // 菜单关闭后把焦点还给主窗口，否则后续弹窗里的输入框拿不到键盘焦点
  if (parent && !parent.isDestroyed()) {
    parent.show();
    parent.focus();
  }
  if (item && item.id && onPick && !item.disabled) onPick(item.id);
});

ipcMain.on('menu:close', () => closeSessionMenu());

function getOpenMenu() {
  return current;
}

module.exports = { openMenu, openSessionMenu, closeSessionMenu, getOpenMenu, itemsFor, measure };
