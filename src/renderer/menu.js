const menuEl = document.getElementById('menu');
const subEl = document.getElementById('submenu');

// 窗口初始大小就是"只有主菜单"时的尺寸，收起二级菜单时按它还原
const baseSize = { width: window.innerWidth, height: window.innerHeight };

let items = [];
try {
  items = JSON.parse(new URLSearchParams(location.search).get('d') || '[]');
} catch {
  items = [];
}

function makeRow(item, onClick) {
  const el = document.createElement('div');
  el.className = 'item' + (item.danger ? ' danger' : '') + (item.disabled ? ' is-disabled' : '');

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = item.label;
  el.append(label);

  if (item.submenu) {
    const arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '›';
    el.append(arrow);
  }

  if (!item.disabled) el.addEventListener('click', onClick);
  return el;
}

function hideSubmenu() {
  if (subEl.hidden) return;
  subEl.hidden = true;
  window.menuAPI.resize(baseSize);
}

function renderSubmenu(subItems, parentIndex, rowEl) {
  subEl.replaceChildren();
  subItems.forEach((sub, j) => {
    subEl.append(makeRow(sub, () => window.menuAPI.pick(parentIndex, j)));
  });

  subEl.hidden = false;
  subEl.style.left = '0px';
  subEl.style.top = '0px';

  const menuRect = menuEl.getBoundingClientRect();
  const rowRect = rowEl.getBoundingClientRect();
  const left = Math.round(menuRect.right - 1);
  const top = Math.max(20, Math.round(rowRect.top - 4));

  // 先把窗口撑大到能同时放下主菜单和二级菜单，再定位（顺序反了二级菜单会被裁）
  window.menuAPI.resize({
    width: Math.max(baseSize.width, left + subEl.offsetWidth + 20),
    height: Math.max(baseSize.height, top + subEl.offsetHeight + 20),
  });

  subEl.style.left = `${left}px`;
  subEl.style.top = `${top}px`;
}

items.forEach((item, index) => {
  const row = makeRow(item, () => {
    if (item.submenu) return;
    window.menuAPI.pick(index, -1);
  });

  if (item.submenu) {
    row.addEventListener('mouseenter', () => renderSubmenu(item.submenu, index, row));
  } else {
    row.addEventListener('mouseenter', hideSubmenu);
  }

  menuEl.append(row);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.menuAPI.close();
});
