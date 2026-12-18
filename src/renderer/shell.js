const api = window.shellAPI;

const ICONS = {
  back: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>',
  forward:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg>',
  reload:
    '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16 10a6 6 0 1 1-2.2-4.7"/><path d="M16.2 3.7v3.4h-3.4"/></svg>',
  stop: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
  plus: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  lock: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="9" width="10" height="7" rx="1.6"/><path d="M7.2 9V6.6a2.8 2.8 0 0 1 5.6 0V9"/></svg>',
  info: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="6.4"/><path d="M10 9v4.2"/><circle cx="10" cy="6.5" r=".4" fill="currentColor"/></svg>',
  globe: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="10" cy="10" r="6.4"/><path d="M3.8 10h12.4M10 3.6c3.2 3.6 3.2 9.2 0 12.8-3.2-3.6-3.2-9.2 0-12.8z"/></svg>',
  func: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.5 6h11M4.5 10h11M4.5 14h11"/></svg>',
  gear: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 6.5h6M13 6.5h4M3 13.5h4M11 13.5h6"/><circle cx="11" cy="6.5" r="2"/><circle cx="9" cy="13.5" r="2"/></svg>',
};

const els = {
  profiles: document.getElementById('profiles'),
  addProfile: document.getElementById('btn-add-profile'),
  tabs: document.getElementById('tabs'),
  newtab: document.getElementById('btn-newtab'),
  back: document.getElementById('btn-back'),
  forward: document.getElementById('btn-forward'),
  reload: document.getElementById('btn-reload'),
  omnibox: document.getElementById('omnibox'),
  omniboxForm: document.getElementById('omnibox-form'),
  site: document.getElementById('btn-site'),
  func: document.getElementById('btn-func'),
  stage: document.getElementById('stage'),
  modal: document.getElementById('modal'),
  modalTitle: document.getElementById('modal-title'),
  modalDesc: document.getElementById('modal-desc'),
  modalIcon: document.getElementById('modal-icon'),
  modalWarn: document.getElementById('modal-warn'),
  modalInput: document.getElementById('modal-input'),
  modalHint: document.getElementById('modal-hint'),
  modalCancel: document.getElementById('modal-cancel'),
  modalConfirm: document.getElementById('modal-confirm'),
  settingsBtn: document.getElementById('btn-settings'),
  settings: document.getElementById('settings-layer'),
  settingsClose: document.getElementById('settings-close'),
  openDataDir: document.getElementById('open-data-dir'),
  dataDir: document.getElementById('data-dir-path'),
  profileSettings: document.getElementById('profile-settings'),
  profileSettingsTitle: document.getElementById('profile-settings-title'),
  profileSettingsClose: document.getElementById('profile-settings-close'),
  pfRestoreTabs: document.getElementById('pf-restore-tabs'),
};

// 全局「后台节流」Chromium 开关（全局设置面板）
const GLOBAL_FLAGS = [
  'rendererBackgrounding',
  'backgroundTimerThrottling',
  'occludedWindowsBackgrounding',
  'intensiveWakeUpThrottling',
  'nativeWinOcclusion',
];

// 会话级开关：及它们在全局开关开启时应被禁用的对应项
const PROFILE_FLAGS = [
  {
    key: 'noThrottle',
    id: 'pf-no-throttle',
    blockedBy: ['rendererBackgrounding', 'backgroundTimerThrottling', 'intensiveWakeUpThrottling'],
  },
  { key: 'keepVisible', id: 'pf-keep-visible', blockedBy: ['occludedWindowsBackgrounding', 'nativeWinOcclusion'] },
  { key: 'keepFocus', id: 'pf-keep-focus', blockedBy: [] },
];

const gfSwitches = Object.fromEntries(GLOBAL_FLAGS.map((key) => [key, document.getElementById('gf-' + key)]));
const pfSwitches = Object.fromEntries(PROFILE_FLAGS.map((def) => [def.key, document.getElementById(def.id)]));

let state = null;
let sigProfiles = '';
let sigTabs = '';

els.back.innerHTML = ICONS.back;
els.forward.innerHTML = ICONS.forward;
els.reload.innerHTML = ICONS.reload;
els.newtab.innerHTML = ICONS.plus;
els.settingsBtn.innerHTML = ICONS.gear;
els.func.innerHTML = ICONS.func;

/* ---------------- 渲染 ---------------- */

function apply(next) {
  state = next;
  renderProfiles();
  renderTabs();
  renderNav();
  renderGlobalSettings();
  renderProfileSettings();
}

function renderProfiles(force = false) {
  if (!state) return;

  const sig =
    state.activeProfileId +
    '#' +
    state.profiles.map((p) => `${p.id}|${p.name}`).join('~');
  if (!force && sig === sigProfiles) return;
  sigProfiles = sig;

  const frag = document.createDocumentFragment();

  for (const profile of state.profiles) {
    const active = profile.id === state.activeProfileId;

    const item = document.createElement('div');
    item.className = 'id-item' + (active ? ' is-active' : '');

    const card = document.createElement('button');
    card.className = 'id-card';
    card.title = `${profile.name}　双击重命名`;

    const glyph = document.createElement('span');
    glyph.className = 'id-glyph';
    glyph.textContent = firstGlyph(profile.name);
    card.append(glyph);

    const label = document.createElement('div');
    label.className = 'id-label';
    label.textContent = profile.name;

    item.append(card, label);

    // 热区只覆盖 48x48 的卡片本体：标签与卡片之间的空隙不再响应
    card.addEventListener('click', () => {
      if (!active) api.switchProfile(profile.id);
    });
    card.addEventListener('dblclick', () => openModal('rename', profile.id));
    card.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      api.sessionMenu(profile.id);
    });

    frag.append(item);
  }

  els.profiles.replaceChildren(frag);
}

/** 卡片上显示的字：名字末尾是数字就用数字，否则取首字 */
function firstGlyph(name) {
  const text = String(name || '').trim();
  if (!text) return '?';
  const tail = text.match(/(\d+)\s*$/);
  if (tail) return tail[1].slice(0, 2);
  return text[0].toUpperCase();
}

function renderTabs(force = false) {
  if (!state) return;

  const sig =
    state.activeProfileId +
    '#' +
    state.activeTabId +
    '#' +
    state.tabs.map((t) => `${t.id}|${t.title}|${t.loading}|${t.crashed}|${t.favicon}`).join('~');
  if (!force && sig === sigTabs) return;
  sigTabs = sig;

  const frag = document.createDocumentFragment();

  for (const tab of state.tabs) {
    const active = tab.id === state.activeTabId;
    const el = document.createElement('div');
    el.className = `tab${active ? ' is-active' : ''}${tab.crashed ? ' is-crashed' : ''}`;
    el.title = tab.title || tab.url;
    el.dataset.id = tab.id;

    const fav = document.createElement('span');
    fav.className = 'fav' + (tab.crashed ? ' is-crashed' : '');

    if (tab.loading && !tab.crashed) {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      fav.append(spinner);
    } else if (tab.favicon) {
      const img = document.createElement('img');
      img.src = tab.favicon;
      img.addEventListener('error', () => img.remove());
      fav.append(img);
    }

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || tab.url;

    const close = document.createElement('span');
    close.className = 'tab-close';
    close.textContent = '×';
    close.title = '关闭标签页 (Ctrl+W)';
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      api.closeTab(tab.id);
    });

    el.append(fav, title, close);
    el.addEventListener('click', () => api.selectTab(tab.id));
    el.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        api.closeTab(tab.id);
      }
    });

    frag.append(el);
  }

  els.tabs.replaceChildren(frag);

  // 标签过多时标签条可横向滚动：始终让当前标签出现在可见区
  const activeEl = els.tabs.querySelector('.tab.is-active');
  if (activeEl) {
    const box = els.tabs.getBoundingClientRect();
    const rect = activeEl.getBoundingClientRect();
    if (rect.left < box.left) els.tabs.scrollLeft += rect.left - box.left - 6;
    else if (rect.right > box.right) els.tabs.scrollLeft += rect.right - box.right + 6;
  }
}

function prettyUrl(url) {
  if (!url || url === 'about:blank') return '';
  return url.replace(/\/$/, '');
}

function renderNav() {
  if (!state) return;

  els.back.disabled = !state.nav.canGoBack;
  els.forward.disabled = !state.nav.canGoForward;
  els.reload.innerHTML = state.nav.isLoading ? ICONS.stop : ICONS.reload;
  els.reload.title = state.nav.isLoading ? '停止加载' : '刷新 (Ctrl+R)';

  if (document.activeElement !== els.omnibox) {
    els.omnibox.value = prettyUrl(state.nav.url);
  }

  els.stage.classList.toggle('is-empty', !state.activeTabId);

  const profile = state.profiles.find((p) => p.id === state.activeProfileId);
  els.omnibox.placeholder = profile ? `${profile.name} 内输入网址或搜索` : '输入网址或搜索';

  const url = state.nav.url || '';
  if (/^https:/i.test(url)) {
    els.site.innerHTML = ICONS.lock;
    els.site.className = 'site-btn is-secure';
    els.site.title = '连接安全 · 查看站点信息';
  } else if (/^http:/i.test(url)) {
    els.site.innerHTML = ICONS.info;
    els.site.className = 'site-btn is-insecure';
    els.site.title = '连接不安全 · 查看站点信息';
  } else {
    els.site.innerHTML = ICONS.globe;
    els.site.className = 'site-btn';
    els.site.title = '站点信息';
  }
  els.site.disabled = !/^https?:/i.test(url);
}

/* ---------------- 交互 ---------------- */

els.tabs.addEventListener(
  'wheel',
  (event) => {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      els.tabs.scrollLeft += event.deltaY;
      event.preventDefault();
    }
  },
  { passive: false },
);
els.back.addEventListener('click', () => api.back());
els.forward.addEventListener('click', () => api.forward());
els.reload.addEventListener('click', () => {
  if (state && state.nav.isLoading) api.stop();
  else api.reload();
});
els.newtab.addEventListener('click', () => api.newTab());

els.site.addEventListener('click', () => {
  const rect = els.site.getBoundingClientRect();
  api.sitePanel({ left: rect.left, bottom: rect.bottom });
});

els.func.addEventListener('click', () => {
  const rect = els.func.getBoundingClientRect();
  api.functionMenu({ left: rect.left, bottom: rect.bottom });
});

els.addProfile.addEventListener('click', () => openModal('create'));

els.omniboxForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = els.omnibox.value.trim();
  if (!value) return;
  api.navigate(value);
  els.omnibox.blur();
});

els.omnibox.addEventListener('focus', () => els.omnibox.select());
els.omnibox.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    els.omnibox.blur();
    if (state) els.omnibox.value = prettyUrl(state.nav.url);
  }
});

/* ---------------- 弹窗：新建 / 重命名 / 删除 / 初始化 会话 ---------------- */

const DELETE_COOLDOWN = 5000;

/** 关键信息：会话名、剩余秒数、不可恢复 */
function hot(text) {
  return { t: text, cls: 'hot' };
}

/** 按片段渲染一行混合文本 */
function rich(parent, parts) {
  parent.replaceChildren(
    ...parts.map((part) => {
      const node = document.createElement('span');
      node.textContent = part.t;
      if (part.cls) node.className = part.cls;
      return node;
    }),
  );
}

// 四种模式共用同一套弹窗骨架，只有文案与提交动作不同
const MODAL_COPY = {
  create: {
    title: () => [{ t: '新建会话' }],
    desc: '新会话使用独立目录，Cookie 与站点数据互不可见。',
    warn: null,
    confirm: '创建会话',
    placeholder: '会话名称',
    defaultName: '新建会话',
    hintIdle: () => [{ t: '名称不能为空' }],
  },
  rename: {
    title: () => [{ t: '重命名会话' }],
    desc: '只修改侧栏显示的名称，不会影响该会话已保存的登录状态。',
    warn: null,
    confirm: '保存',
    placeholder: '会话名称',
    hintIdle: () => [{ t: '名称不能为空' }],
  },
  delete: {
    title: (n) => [{ t: '删除会话「' }, hot(n), { t: '」' }],
    desc: '该会话拥有自己独立的登录状态与站点数据。',
    warn: () => [
      { t: '删除后，其中所有网站的登录状态、本地存储与缓存都会被清除，' },
      hot('且无法恢复'),
      { t: '。' },
    ],
    confirm: '删除会话',
    placeholder: '在此输入会话名称',
    hintIdle: (n) => [{ t: '请输入「' }, hot(n), { t: '」以确认删除' }],
    hintMismatch: (n) => [{ t: '名称不匹配，需完整输入「' }, hot(n), { t: '」' }],
    hintCooling: (left) => [{ t: '冷静期内不可删除，剩余 ' }, hot(`${left} 秒`)],
    hintReady: '冷静期已结束，可以删除',
  },
  reset: {
    title: (n) => [{ t: '初始化会话「' }, hot(n), { t: '」' }],
    desc: '会话本身会保留，只清空它保存的全部站点数据。',
    warn: () => [
      { t: '初始化后，该会话内所有网站的登录状态、本地存储与缓存都会被清除，' },
      hot('且无法恢复'),
      { t: '；会话保留，可以继续使用。' },
    ],
    confirm: '初始化会话',
    placeholder: '在此输入会话名称',
    hintIdle: (n) => [{ t: '请输入「' }, hot(n), { t: '」以确认初始化' }],
    hintMismatch: (n) => [{ t: '名称不匹配，需完整输入「' }, hot(n), { t: '」' }],
    hintCooling: (left) => [{ t: '冷静期内不可初始化，剩余 ' }, hot(`${left} 秒`)],
    hintReady: '冷静期已结束，可以初始化',
  },
};

const NAME_MODES = new Set(['create', 'rename']);

let modal = { mode: null, profile: null, deadline: 0, timer: null, confirmEnabled: false };

// 隐藏功能：冷静期内 2 秒连点 6 次，等价于按钮亮起后点击一次
const BURST_LIMIT = 6;
const BURST_WINDOW = 2000;
let clickBurst = [];

// 不用原生 disabled：被禁用的按钮不会派发 click 事件，连点就收不到了
function setConfirmEnabled(enabled) {
  modal.confirmEnabled = !!enabled;
  els.modalConfirm.setAttribute('aria-disabled', enabled ? 'false' : 'true');
}

function resetBurst() {
  clickBurst = [];
}

function registerBlockedClick() {
  if (!modal.mode || NAME_MODES.has(modal.mode)) return;
  // 只在「名称已输对、冷静期正在走」时计数，名称不对时的点击不算数
  if (!modal.deadline) return;
  if (els.modalInput.value.trim() !== modal.profile.name) return;

  const now = Date.now();
  clickBurst = clickBurst.filter((t) => now - t < BURST_WINDOW);
  clickBurst.push(now);

  if (clickBurst.length >= BURST_LIMIT) {
    resetBurst();
    commitModal(true);
  }
}

function stopCooldown() {
  if (modal.timer) {
    clearInterval(modal.timer);
    modal.timer = null;
  }
}

/* ---------------- 浮层背景快照 ----------------
 * 浮层期间内容视图必须摘掉（原生视图会盖住 DOM），摘掉后页面区域就只剩白底。
 * 为了保留「网页还在后面被压暗」的观感：摘之前先截图，铺到 .stage 上做遮罩背景。 */
let overlayToken = 0;

async function captureStageSnapshot() {
  if (els.stage.classList.contains('has-snapshot')) return;
  let dataUrl = null;
  try {
    dataUrl = await api.capturePage();
  } catch {
    dataUrl = null;
  }
  if (!dataUrl) return;
  els.stage.style.backgroundImage = `url("${dataUrl}")`;
  els.stage.classList.add('has-snapshot');
}

function clearStageSnapshot() {
  if (!els.stage.classList.contains('has-snapshot')) return;
  els.stage.classList.remove('has-snapshot');
  els.stage.style.backgroundImage = '';
}

async function openModal(mode, profileId) {
  if (!state) return;
  const copy = MODAL_COPY[mode];
  if (!copy) return;

  const creating = mode === 'create';
  const profile = creating ? null : state.profiles.find((p) => p.id === profileId);
  if (!creating && !profile) return;
  // 默认会话只能初始化，不能删除
  if (mode === 'delete' && profile.builtin) return;

  if (profileSettingsId) closeProfileSettings({ restore: false });
  closeModal({ restore: false });
  // deadline 为 0 表示冷静期尚未开始：必须先把名称输对，才开始计时
  modal = { mode, profile, deadline: 0, timer: null, confirmEnabled: false };
  resetBurst();

  const danger = mode === 'delete' || mode === 'reset';
  els.modalIcon.hidden = !danger;
  els.modalWarn.hidden = !danger;

  rich(els.modalTitle, copy.title(profile ? profile.name : ''));
  els.modalDesc.textContent = copy.desc;
  if (danger) rich(els.modalWarn, copy.warn());

  els.modalInput.value = creating ? copy.defaultName : danger ? '' : profile.name;
  els.modalInput.placeholder = copy.placeholder;
  els.modalConfirm.textContent = copy.confirm;
  els.modalConfirm.classList.toggle('btn-danger', danger);
  els.modal.hidden = false;

  // 原生内容视图绘制在外壳之上，弹窗期间必须先摘下来，否则会被页面盖住；
  // 摘之前先截图，让遮罩背景保持页面内容
  const token = ++overlayToken;
  await captureStageSnapshot();
  if (token !== overlayToken) return;
  api.setContentVisible(false);

  refreshModal();
  els.modalInput.focus();
  if (!danger) els.modalInput.select();
}

/** 冷静期只在名称完全匹配时开始走；改错一个字就清零，改回来重新计时 */
function syncCooldown() {
  if (!modal.mode || NAME_MODES.has(modal.mode)) return;
  const matched = els.modalInput.value.trim() === modal.profile.name;

  if (matched && !modal.deadline) {
    modal.deadline = Date.now() + DELETE_COOLDOWN;
    if (!modal.timer) modal.timer = setInterval(refreshModal, 200);
  } else if (!matched && modal.deadline) {
    modal.deadline = 0;
    stopCooldown();
  }
}

function refreshModal() {
  if (!modal.mode) return;
  const copy = MODAL_COPY[modal.mode];
  const value = els.modalInput.value.trim();
  const name = modal.profile ? modal.profile.name : '';
  const editingId = modal.profile ? modal.profile.id : null;

  // 名称类模式：非空、不与他人重名、确实改了
  if (NAME_MODES.has(modal.mode)) {
    const duplicated = value.length > 0 && state.profiles.some((p) => p.id !== editingId && p.name === value);
    const unchanged = modal.mode === 'rename' && value === name;

    setConfirmEnabled(!!value && !duplicated && !unchanged);
    els.modalHint.className = 'modal-hint';

    if (!value) rich(els.modalHint, copy.hintIdle());
    else if (duplicated) rich(els.modalHint, [{ t: '名称 ' }, hot(value), { t: ' 已被占用，请换一个' }]);
    else if (unchanged) rich(els.modalHint, [{ t: '名称未修改' }]);
    else rich(els.modalHint, []);
    return;
  }

  const matched = value === name;
  const left = modal.deadline ? Math.max(0, Math.ceil((modal.deadline - Date.now()) / 1000)) : 0;
  setConfirmEnabled(matched && left === 0);

  if (!value) {
    els.modalHint.className = 'modal-hint';
    rich(els.modalHint, copy.hintIdle(name));
  } else if (!matched) {
    els.modalHint.className = 'modal-hint';
    rich(els.modalHint, copy.hintMismatch(name));
  } else if (left > 0) {
    els.modalHint.className = 'modal-hint';
    rich(els.modalHint, copy.hintCooling(left));
  } else {
    els.modalHint.className = 'modal-hint is-ready';
    els.modalHint.textContent = copy.hintReady;
  }

  if (left === 0) stopCooldown();
}

function closeModal({ restore = true } = {}) {
  stopCooldown();
  resetBurst();
  modal = { mode: null, profile: null, deadline: 0, timer: null, confirmEnabled: false };
  els.modal.hidden = true;
  overlayToken += 1;
  if (restore) {
    clearStageSnapshot();
    api.setContentVisible(true);
  }
}

async function commitModal(force = false) {
  if (!modal.mode || (!force && !modal.confirmEnabled)) return;

  const { mode, profile } = modal;
  const value = els.modalInput.value.trim();

  if (mode === 'rename') {
    closeModal();
    await api.renameProfile(profile.id, value);
    return;
  }

  // 其余模式都要换会话的标签与内容，先保持内容区隐藏
  closeModal({ restore: false });
  if (mode === 'create') await api.createProfile(value);
  else if (mode === 'reset') await api.resetProfile(profile.id);
  else await api.deleteProfile(profile.id);
  clearStageSnapshot();
  api.setContentVisible(true);
}

els.modalCancel.addEventListener('click', () => closeModal());
els.modalConfirm.addEventListener('click', () => {
  if (modal.confirmEnabled) commitModal();
  else registerBlockedClick();
});
els.modalInput.addEventListener('input', () => {
  resetBurst();
  syncCooldown();
  refreshModal();
});
els.modalInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitModal();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeModal();
  }
});
els.modal.addEventListener('mousedown', (event) => {
  if (event.target === els.modal) closeModal();
});

/* ---------------- 设置面板 ---------------- */

async function openSettings() {
  if (!els.settings.hidden) return;
  if (modal.mode) closeModal({ restore: false });
  if (profileSettingsId) closeProfileSettings({ restore: false });

  els.settings.hidden = false;
  renderGlobalSettings();

  const token = ++overlayToken;
  await captureStageSnapshot();
  if (token !== overlayToken) return;
  api.setContentVisible(false);

  els.dataDir.textContent = '读取中…';
  try {
    // 在反斜杠后插入零宽空格，让长路径优先按目录层级换行
    els.dataDir.textContent = (await api.dataDir()).replace(/\\/g, '\\\u200B');
  } catch {
    els.dataDir.textContent = '无法读取数据目录';
  }
}

function closeSettings({ restore = true } = {}) {
  if (els.settings.hidden) return;
  els.settings.hidden = true;
  overlayToken += 1;
  if (restore) {
    clearStageSnapshot();
    api.setContentVisible(true);
  }
}

els.settingsBtn.addEventListener('click', openSettings);
els.settingsClose.addEventListener('click', closeSettings);
els.openDataDir.addEventListener('click', () => api.openDataDir());
els.settings.addEventListener('mousedown', (event) => {
  if (event.target === els.settings) closeSettings();
});
/* ---------------- 会话设置面板（每个会话独立） ---------------- */

let profileSettingsId = null;

async function openProfileSettings(profileId) {
  if (!state) return;
  const profile = state.profiles.find((p) => p.id === profileId);
  if (!profile) return;

  if (modal.mode) closeModal({ restore: false });
  if (!els.settings.hidden) closeSettings({ restore: false });

  profileSettingsId = profileId;
  els.profileSettingsTitle.textContent = `设置 · ${profile.name}`;
  renderProfileSettings();
  els.profileSettings.hidden = false;

  const token = ++overlayToken;
  await captureStageSnapshot();
  if (token !== overlayToken) return;
  api.setContentVisible(false);
}

// 平台不支持的全局开关：不隐藏，置灰并在该行下方小字说明原因
const GLOBAL_BLOCK_NOTES = {
  nativeWinOcclusion:
    '仅 Windows 支持：Linux 下没有原生窗口遮挡检测这一机制，此开关在 Linux 下不生效。',
};

function renderGlobalSettings() {
  if (!state || !state.globalSettings) return;
  const flags = state.globalSettings.flags || {};
  const isWindows = state.platform === 'win32';
  for (const key of GLOBAL_FLAGS) {
    const el = gfSwitches[key];
    if (!el) continue;
    el.setAttribute('aria-checked', flags[key] ? 'true' : 'false');

    const blocked = key === 'nativeWinOcclusion' && !isWindows;
    const row = el.closest('.setting-row');
    const note = document.getElementById(`block-gf-${key}`);
    if (blocked) {
      el.classList.add('is-blocked');
      el.setAttribute('aria-disabled', 'true');
      if (row) row.classList.add('is-blocked');
      if (note) {
        note.hidden = false;
        note.textContent = GLOBAL_BLOCK_NOTES[key] || '';
      }
    } else {
      el.classList.remove('is-blocked');
      el.removeAttribute('aria-disabled');
      if (row) row.classList.remove('is-blocked');
      if (note) note.hidden = true;
    }
  }
}

function renderProfileSettings() {
  if (!profileSettingsId || !state) return;
  const profile = state.profiles.find((p) => p.id === profileSettingsId);
  if (!profile) return;
  const settings = profile.settings || {};
  const restoreOn = settings.restoreTabs !== false;
  els.pfRestoreTabs.setAttribute('aria-checked', restoreOn ? 'true' : 'false');

  const gflags = (state.globalSettings && state.globalSettings.flags) || {};
  const labels = state.globalLabels || {};

  for (const def of PROFILE_FLAGS) {
    const el = pfSwitches[def.key];
    if (!el) continue;
    el.setAttribute('aria-checked', settings[def.key] ? 'true' : 'false');

    const blockers = def.blockedBy.filter((k) => gflags[k]);
    const row = el.closest('.setting-row');
    const note = document.getElementById('block-' + def.key);
    if (blockers.length) {
      // 全局已启用对应 Chromium 开关：该项由全局接管，置灰不可操作
      el.classList.add('is-blocked');
      el.setAttribute('aria-disabled', 'true');
      if (row) row.classList.add('is-blocked');
      if (note) {
        note.hidden = false;
        note.textContent = `全局设置已启用「${blockers.map((k) => labels[k] || k).join('」「')}」，此项不可操作`;
      }
    } else {
      el.classList.remove('is-blocked');
      el.removeAttribute('aria-disabled');
      if (row) row.classList.remove('is-blocked');
      if (note) note.hidden = true;
    }
  }
}

function closeProfileSettings({ restore = true } = {}) {
  if (!profileSettingsId) return;
  profileSettingsId = null;
  els.profileSettings.hidden = true;
  overlayToken += 1;
  if (restore) {
    clearStageSnapshot();
    api.setContentVisible(true);
  }
}

els.profileSettingsClose.addEventListener('click', () => closeProfileSettings());
els.profileSettings.addEventListener('mousedown', (event) => {
  if (event.target === els.profileSettings) closeProfileSettings();
});
for (const def of PROFILE_FLAGS) {
  const el = pfSwitches[def.key];
  if (!el) continue;
  el.addEventListener('click', () => {
    if (el.getAttribute('aria-disabled') === 'true') return;
    if (!profileSettingsId || !state) return;
    const profile = state.profiles.find((p) => p.id === profileSettingsId);
    if (!profile) return;
    const next = !(profile.settings && profile.settings[def.key]);
    el.setAttribute('aria-checked', next ? 'true' : 'false');
    api.updateProfileSettings(profileSettingsId, { [def.key]: next });
  });
}

for (const key of GLOBAL_FLAGS) {
  const el = gfSwitches[key];
  if (!el) continue;
  el.addEventListener('click', () => {
    if (el.classList.contains('is-blocked')) return;
    if (!state || !state.globalSettings) return;
    const next = !state.globalSettings.flags[key];
    el.setAttribute('aria-checked', next ? 'true' : 'false');
    api.updateGlobalSettings(key, next);
  });
}

els.pfRestoreTabs.addEventListener('click', () => {
  if (!profileSettingsId || !state) return;
  const profile = state.profiles.find((p) => p.id === profileSettingsId);
  if (!profile) return;
  const current = !profile.settings || profile.settings.restoreTabs !== false;
  const next = !current;
  els.pfRestoreTabs.setAttribute('aria-checked', next ? 'true' : 'false');
  api.updateProfileSettings(profileSettingsId, { restoreTabs: next });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (profileSettingsId) closeProfileSettings();
  else if (!els.settings.hidden) closeSettings();
});

api.onState(apply);
api.onFocusOmnibox(() => {
  els.omnibox.focus();
  els.omnibox.select();
});
api.onRenameSession((id) => openModal('rename', id));
api.onDeleteSession((id) => openModal('delete', id));
api.onResetSession((id) => openModal('reset', id));
api.onProfileSettings((id) => openProfileSettings(id));
api.ready().then(apply);
api.onState(apply);
api.onFocusOmnibox(() => {
  els.omnibox.focus();
  els.omnibox.select();
});
api.onRenameSession((id) => openModal('rename', id));
api.onDeleteSession((id) => openModal('delete', id));
api.onResetSession((id) => openModal('reset', id));
api.onProfileSettings((id) => openProfileSettings(id));
api.ready().then(apply);
