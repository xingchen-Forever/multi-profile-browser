const { BrowserWindow, Menu } = require('electron');
const path = require('node:path');

const { TabManager, normalizeInput, canGoBack, canGoForward } = require('./tabs');
const { showEditMenu } = require('./page-menu');
const { readJson, writeJson } = require('./store');
const { CHROME_HEIGHT, BLANK_URL } = require('./constants');
const P = require('./paths');
const history = require('./history');
const permissions = require('./permissions');
const foregroundGuard = require('./foreground-guard');
const globalSettings = require('./global-settings');
const { isNativeTitlebarMode } = require('./window-mode');

/**
 * 外壳窗口：一个 BrowserWindow 承载自绘 chrome，
 * 内容区由若干 WebContentsView 叠加，同一时刻只有一个挂在窗口上。
 */
class ShellWindow {
  constructor(profiles) {
    this.profiles = profiles;
    this.win = null;
    this.tabs = null;
    this.activeProfileId = null;
    this.pushTimer = null;
    this.saveTimer = null;
  }

  async open() {
    // 标题栏双模式：默认 hidden + titleBarOverlay（Windows 与 Linux X11 同一套）；
    // 启动参数 --native-titlebar 时恢复上一版行为：系统原生标题栏（用于卡顿对比，不用环境变量）
    const windowChrome = isNativeTitlebarMode()
      ? {}
      : {
          titleBarStyle: 'hidden',
          titleBarOverlay: { color: '#eceef2', symbolColor: '#3f4653', height: 44 },
        };

    this.win = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 760,
      minHeight: 480,
      backgroundColor: '#eceef2',
      // 应用图标（session-browser）：Windows 用多尺寸 ICO，Linux 用 PNG；不再显示 Electron 默认图标
      ...(process.platform === 'win32'
        ? { icon: path.join(__dirname, 'assets', 'icon.ico') }
        : process.platform === 'linux'
          ? { icon: path.join(__dirname, 'assets', 'icon.png') }
          : {}),
      ...windowChrome,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'shell.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });

    this.tabs = new TabManager(
      this.win,
      (profileId) => this.profiles.sessionFor(profileId),
      () => this.schedulePush(),
    );

    // 地址栏、弹窗输入框等外壳内可编辑控件的右键菜单
    this.win.webContents.on('context-menu', (_event, params) => {
      showEditMenu(this.win, params);
    });

    this.win.on('resize', () => this.tabs.relayout());
    this.win.on('closed', () => {
      this.win = null;
    });
    this.win.webContents.on('did-finish-load', () => this.push());

    await this.win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
    this.restore();
    return this.win;
  }

  /* ---------------- 状态 ---------------- */

  snapshot() {
    const profiles = this.profiles.all();
    if (!this.activeProfileId) {
      return {
        chromeHeight: CHROME_HEIGHT,
        platform: process.platform,
        profiles,
        globalSettings: globalSettings.getAll(),
        globalLabels: globalSettings.LABELS,
        activeProfileId: null,
        tabs: [],
        activeTabId: null,
        nav: { url: '', canGoBack: false, canGoForward: false, isLoading: false },
      };
    }

    const bucket = this.tabs.bucket(this.activeProfileId);
    const activeTab = bucket.tabs.find((t) => t.id === bucket.activeId) || null;
    const wc = activeTab && activeTab.wc && !activeTab.wc.isDestroyed() ? activeTab.wc : null;

    return {
      chromeHeight: CHROME_HEIGHT,
      platform: process.platform,
      profiles: this.profiles.all(),
      globalSettings: globalSettings.getAll(),
      globalLabels: globalSettings.LABELS,
      activeProfileId: this.activeProfileId,
      tabs: bucket.tabs.map((t) => ({
        id: t.id,
        title: t.title || t.url,
        url: t.url,
        favicon: t.favicon,
        loading: t.loading,
        crashed: t.crashed,
      })),
      activeTabId: bucket.activeId,
      nav: {
        url: wc ? wc.getURL() : activeTab ? activeTab.url : '',
        canGoBack: canGoBack(wc),
        canGoForward: canGoForward(wc),
        isLoading: !!(activeTab && activeTab.loading),
      },
    };
  }

  push() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.webContents.send('shell:state', this.snapshot());
  }

  schedulePush() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      this.push();
      this.scheduleSave();
    }, 60);
  }

  /* ---------------- 持久化 ---------------- */

  scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveState();
    }, 800);
  }

  saveState() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const data = { activeProfileId: this.activeProfileId };
    for (const profile of this.profiles.all()) {
      // 关闭了「重启后自动恢复标签页」的会话不写入标签，避免以后重新打开时冒出旧标签
      if (!profile.settings.restoreTabs) continue;
      const bucket = this.tabs.buckets.get(profile.id);
      if (!bucket) continue;
      data[profile.id] = {
        tabs: bucket.tabs.map((t) => ({ url: t.url, title: t.title })),
        activeIndex: Math.max(0, bucket.tabs.findIndex((t) => t.id === bucket.activeId)),
      };
    }
    writeJson(P.tabsState, data);
  }

  restore() {
    const saved = readJson(P.tabsState, {});
    const profiles = this.profiles.all();

    for (const profile of profiles) {
      // 该会话关闭了自动恢复：跳过，启动后由 activateProfile 落回一个空白标签
      if (!profile.settings.restoreTabs) continue;
      const record = saved[profile.id];
      if (!record || !Array.isArray(record.tabs) || record.tabs.length === 0) continue;
      const bucket = this.tabs.bucket(profile.id);
      for (const item of record.tabs) {
        if (!item || !item.url) continue;
        // activate: false —— 只恢复数据，视图等第一次激活时再创建
        this.tabs.create(profile.id, item.url, { activate: false });
      }
      const idx = Math.min(Math.max(0, record.activeIndex || 0), bucket.tabs.length - 1);
      bucket.activeId = bucket.tabs[idx] ? bucket.tabs[idx].id : null;
    }

    const fallback = profiles[0].id;
    const initial = saved.activeProfileId && this.profiles.get(saved.activeProfileId) ? saved.activeProfileId : fallback;
    this.activateProfile(initial, { silent: true });
  }

  /* ---------------- 身份（分组） ---------------- */

  activateProfile(profileId, { silent = false } = {}) {
    if (!this.profiles.get(profileId)) return;

    const previous = this.activeProfileId;
    if (previous && previous !== profileId) {
      const prevTab = this.tabs.active(previous);
      if (prevTab) this.tabs.detach(prevTab);
      this.tabs.detachAll(previous);
    }

    this.activeProfileId = profileId;
    const bucket = this.tabs.bucket(profileId);

    if (bucket.tabs.length === 0) {
      this.tabs.create(profileId, BLANK_URL);
    } else {
      const target = bucket.activeId || bucket.tabs[0].id;
      this.tabs.select(profileId, target);
    }

    if (!silent) this.schedulePush();
  }

  switchProfile(profileId) {
    if (profileId === this.activeProfileId) return;
    this.activateProfile(profileId);
  }

  createProfile(name) {
    const profile = this.profiles.create(name);
    if (!profile) return null;
    this.activateProfile(profile.id);
    return profile;
  }

  renameProfile(profileId, name) {
    const profile = this.profiles.rename(profileId, name);
    this.push();
    return profile;
  }

  /** 更新某个会话的独立设置（如 restoreTabs） */
  updateProfileSettings(profileId, patch) {
    const profile = this.profiles.updateSettings(profileId, patch);
    if (!profile) return null;
    // 关掉自动恢复后，立即把该会话已保存的标签清掉，避免下次又恢复出来
    if (!profile.settings.restoreTabs) this.saveState();
    // 「保持标签页前台激活状态」对已打开的页面立即生效
    for (const tab of this.tabs.list(profileId)) {
      if (tab.wc && !tab.wc.isDestroyed()) {
        tab.wc.setBackgroundThrottling(!profile.settings.noThrottle);
        foregroundGuard.apply(tab.wc, {
          visible: profile.settings.keepVisible,
          focus: profile.settings.keepFocus,
        });
      }
    }
    this.push();
    return profile;
  }

  deleteProfile(profileId) {
    const profile = this.profiles.get(profileId);
    // 默认会话只能初始化，不可删除
    if (!profile || profile.builtin) return false;

    const wasActive = profileId === this.activeProfileId;
    this.tabs.destroyProfile(profileId);
    this.profiles.remove(profileId);
    history.removeProfile(profileId);
    permissions.removeProfile(profileId);

    if (wasActive) {
      this.activeProfileId = null;
      const rest = this.profiles.all();
      if (rest.length > 0) this.activateProfile(rest[0].id);
    }
    this.saveState();
    this.push();
    return true;
  }

  /**
   * 初始化会话：只清空该会话保存的站点数据，会话本身与它的目录都保留。
   * 用于默认会话（不可删除），也可给任何会话用。
   */
  async resetProfile(profileId) {
    const profile = this.profiles.get(profileId);
    if (!profile) return false;

    const wasActive = this.activeProfileId === profileId;

    // 1. 先销毁该会话的全部标签，避免清理过程中页面又把数据写回去
    this.tabs.destroyProfile(profileId);

    // 2. 清空存储、缓存与 HTTP 认证信息
    const ses = this.profiles.sessionFor(profileId);
    try {
      await ses.clearStorageData();
      await ses.clearCache();
      await ses.clearAuthCache();
    } catch {
      /* 清理失败不阻断：会话本身仍在，可以再初始化一次 */
    }

    // 3. 当前会话被清空后落回一个空白标签
    if (wasActive) {
      this.activeProfileId = null;
      this.activateProfile(profileId);
    }

    this.saveState();
    this.push();
    return true;
  }

  /** 弹窗期间把原生内容视图摘下来，否则它会把外壳 DOM 盖住 */
  setContentVisible(visible) {
    if (!this.activeProfileId) return;
    const bucket = this.tabs.bucket(this.activeProfileId);
    const tab = bucket.tabs.find((t) => t.id === bucket.activeId);
    if (!tab) return;
    if (visible) this.tabs.attach(tab, { focus: false });
    else this.tabs.detach(tab);
  }

  /* ---------------- 标签 ---------------- */

  newTab(url) {
    this.tabs.create(this.activeProfileId, url || BLANK_URL, { activate: true });
  }

  closeTab(tabId) {
    const bucket = this.tabs.bucket(this.activeProfileId);
    const target = tabId || bucket.activeId;
    if (!target) return;
    this.tabs.close(this.activeProfileId, target);
    if (this.tabs.bucket(this.activeProfileId).tabs.length === 0) this.newTab();
  }

  selectTab(tabId) {
    this.tabs.select(this.activeProfileId, tabId);
  }

  cycleTab(delta) {
    const bucket = this.tabs.bucket(this.activeProfileId);
    if (bucket.tabs.length < 2) return;
    const current = bucket.tabs.findIndex((t) => t.id === bucket.activeId);
    const next = (current + delta + bucket.tabs.length) % bucket.tabs.length;
    this.tabs.select(this.activeProfileId, bucket.tabs[next].id);
  }

  selectTabIndex(index) {
    const bucket = this.tabs.bucket(this.activeProfileId);
    const tab = bucket.tabs[index];
    if (tab) this.tabs.select(this.activeProfileId, tab.id);
  }

  /* ---------------- 导航 ---------------- */

  navigate(input) {
    const url = normalizeInput(input);
    const bucket = this.tabs.bucket(this.activeProfileId);
    const tab = bucket.tabs.find((t) => t.id === bucket.activeId);
    if (!tab) {
      this.tabs.create(this.activeProfileId, url);
      return;
    }
    this.tabs.navigate(this.activeProfileId, tab.id, url);
  }

  activeWc() {
    const bucket = this.tabs.bucket(this.activeProfileId);
    const tab = bucket.tabs.find((t) => t.id === bucket.activeId);
    if (!tab) return null;
    if (!tab.wc || tab.wc.isDestroyed()) return null;
    return tab.wc;
  }

  back() {
    const wc = this.activeWc();
    if (canGoBack(wc)) wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack();
  }

  forward() {
    const wc = this.activeWc();
    if (canGoForward(wc)) wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward();
  }

  reload() {
    const wc = this.activeWc();
    if (!wc) return;
    wc.reload();
  }

  stop() {
    const wc = this.activeWc();
    if (wc) wc.stop();
  }

  focusOmnibox() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.webContents.focus();
    this.win.webContents.send('shell:focus-omnibox');
  }
}

module.exports = ShellWindow;
