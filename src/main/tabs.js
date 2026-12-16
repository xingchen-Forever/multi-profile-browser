const { Menu, WebContentsView, clipboard, shell: electronShell } = require('electron');
const { CHROME_HEIGHT, RAIL_WIDTH, BLANK_URL, SEARCH_URL } = require('./constants');
const history = require('./history');
const profiles = require('./profiles');
const foregroundGuard = require('./foreground-guard');
const { showPageMenu } = require('./page-menu');

/**
 * 标签管理器：一个窗口内的所有身份的标签都在这里。
 * 关键设计：标签 = 一条数据 + 一个按需创建的 WebContentsView。
 * 未激活过的标签只有数据没有视图，因此不会占用渲染进程（恢复会话时很省内存）。
 */
class TabManager {
  constructor(win, resolveSession, onChange) {
    this.win = win;
    this.resolveSession = resolveSession;
    this.onChange = onChange;
    /** @type {Map<string, {tabs: Tab[], activeId: string|null}>} */
    this.buckets = new Map();
    /** @type {Set<Tab>} 当前挂在窗口上的标签 */
    this.attached = new Set();
    this.seq = 0;
  }

  bucket(profileId) {
    let bucket = this.buckets.get(profileId);
    if (!bucket) {
      bucket = { tabs: [], activeId: null };
      this.buckets.set(profileId, bucket);
    }
    return bucket;
  }

  list(profileId) {
    return this.bucket(profileId).tabs;
  }

  active(profileId) {
    const bucket = this.bucket(profileId);
    return bucket.tabs.find((t) => t.id === bucket.activeId) || null;
  }

  create(profileId, url, { activate = true } = {}) {
    const bucket = this.bucket(profileId);
    const tab = {
      id: `t${++this.seq}`,
      profileId,
      url: url || BLANK_URL,
      title: '',
      favicon: '',
      loading: false,
      crashed: false,
      loaded: false,
      view: null,
      wc: null,
    };
    bucket.tabs.push(tab);
    if (activate) this.select(profileId, tab.id);
    else this.onChange();
    return tab;
  }

  select(profileId, tabId) {
    const bucket = this.bucket(profileId);
    const tab = bucket.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    const prev = this.active(profileId);
    if (prev && prev !== tab) this.detach(prev);

    bucket.activeId = tabId;
    this.attach(tab);
    this.onChange();
  }

  /** 惰性创建视图，只在标签第一次被激活时调用 */
  ensure(tab) {
    if (tab.view && tab.wc && !tab.wc.isDestroyed()) return tab.view;

    const view = new WebContentsView({
      webPreferences: {
        session: this.resolveSession(tab.profileId),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        // 只有开启该会话的「保持标签页前台激活状态」后才不降频：
        // backgroundThrottling=false 时 visibilityState 恒为 visible；
        // 关闭时走浏览器默认行为（切走/隐藏即 hidden，计时器降频）。
        backgroundThrottling: !noThrottle(tab.profileId),
      },
    });

    tab.view = view;
    tab.wc = view.webContents;
    // 双保险：某些版本只在创建时读 webPreferences，再显式设一次
    if (typeof tab.wc.setBackgroundThrottling === 'function') {
      tab.wc.setBackgroundThrottling(false);
    }
    this.wire(tab);
    return view;
  }

  wire(tab) {
    const wc = tab.wc;
    const changed = () => this.onChange();

    // 拦截 window.open / target=_blank，转成本身份的组内标签
    wc.setWindowOpenHandler(({ url }) => {
      this.create(tab.profileId, url, { activate: true });
      return { action: 'deny' };
    });

    wc.on('will-navigate', (event, url) => {
      if (/^(mailto|tel):/i.test(url)) {
        event.preventDefault();
        electronShell.openExternal(url);
      }
    });

    wc.on('page-title-updated', (_e, title) => {
      tab.title = title;
      history.updateTitle(tab.profileId, tab.url, title);
      changed();
    });
    wc.on('page-favicon-updated', (_e, favicons) => {
      tab.favicon = Array.isArray(favicons) && favicons[0] ? favicons[0] : '';
      changed();
    });
    // 每次新文档就绪后，若该会话开启「保持标签页前台激活状态」则注入可见性守卫
    wc.on('dom-ready', () => {
      const flags = guardFlags(tab.profileId);
      if (flags.visible || flags.focus) foregroundGuard.apply(wc, flags);
    });
    wc.on('did-start-loading', () => {
      tab.loading = true;
      tab.crashed = false;
      changed();
    });
    wc.on('did-stop-loading', () => {
      tab.loading = false;
      changed();
    });
    wc.on('did-navigate', (_e, url) => {
      tab.url = url;
      history.record(tab.profileId, url, tab.title);
      changed();
    });
    wc.on('did-navigate-in-page', (_e, url) => {
      tab.url = url;
      history.record(tab.profileId, url, tab.title);
      changed();
    });

    // 网页右键菜单：链接 / 图片 / 选区 / 可编辑区 / 页面空白
    wc.on('context-menu', (_event, params) => {
      // 历史页面：右键某条记录 → 删除此记录
      if (tab.url.startsWith('mprofile://page/history') && params.linkURL) {
        Menu.buildFromTemplate([
          { label: '在新标签页打开', click: () => this.create(tab.profileId, params.linkURL, { activate: true }) },
          { label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) },
          { type: 'separator' },
          {
            label: '删除此记录',
            click: () => {
              history.removeEntry(tab.profileId, params.linkURL);
              if (!wc.isDestroyed()) wc.reload();
            },
          },
        ]).popup({ window: this.win });
        return;
      }

      showPageMenu({
        win: this.win,
        wc,
        params,
        actions: {
          openTab: (url) => this.create(tab.profileId, url, { activate: true }),
          search: (text) => this.create(tab.profileId, SEARCH_URL + encodeURIComponent(text), { activate: true }),
          copyImage: (x, y) => wc.copyImageAt(x, y),
          canGoBack: () => canGoBack(wc),
          canGoForward: () => canGoForward(wc),
          back: () => (wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack()),
          forward: () => (wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward()),
          reload: () => wc.reload(),
          currentUrl: () => wc.getURL(),
          inspect: (x, y) => wc.inspectElement(Math.round(x || 0), Math.round(y || 0)),
        },
      });
    });
    wc.on('render-process-gone', () => {
      tab.loading = false;
      tab.crashed = true;
      changed();
    });
    wc.on('destroyed', () => {
      tab.view = null;
      tab.wc = null;
      tab.loaded = false;
    });
  }

  attach(tab, { focus = true } = {}) {
    this.ensure(tab);
    if (!this.attached.has(tab)) {
      this.win.contentView.addChildView(tab.view);
      this.attached.add(tab);
    }
    this.relayout();
    if (!tab.loaded) {
      tab.loaded = true;
      tab.wc.loadURL(tab.url).catch(() => {});
    }
    if (!focus) return;
    try {
      tab.wc.focus();
    } catch {
      /* 窗口尚未就绪时忽略 */
    }
  }

  detach(tab) {
    if (!tab.view) return;
    if (this.attached.has(tab)) {
      try {
        this.win.contentView.removeChildView(tab.view);
      } catch {
        /* 窗口已销毁 */
      }
      this.attached.delete(tab);
    }
  }

  detachAll(profileId) {
    for (const tab of this.list(profileId)) this.detach(tab);
  }

  close(profileId, tabId) {
    const bucket = this.bucket(profileId);
    const index = bucket.tabs.findIndex((t) => t.id === tabId);
    if (index < 0) return;

    const [tab] = bucket.tabs.splice(index, 1);
    this.detach(tab);
    if (tab.wc && !tab.wc.isDestroyed()) tab.wc.close();

    if (bucket.activeId === tabId) {
      bucket.activeId = null;
      const next = bucket.tabs[Math.min(index, bucket.tabs.length - 1)];
      if (next) this.select(profileId, next.id);
    }
    this.onChange();
  }

  /** 销毁某身份的全部标签（删除身份时调用） */
  destroyProfile(profileId) {
    const bucket = this.buckets.get(profileId);
    if (!bucket) return;
    for (const tab of bucket.tabs) {
      this.detach(tab);
      if (tab.wc && !tab.wc.isDestroyed()) tab.wc.close();
    }
    bucket.tabs.length = 0;
    this.buckets.delete(profileId);
  }

  navigate(profileId, tabId, url) {
    const bucket = this.bucket(profileId);
    const tab = bucket.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    this.ensure(tab);
    tab.url = url;
    tab.loaded = true;
    tab.wc.loadURL(url).catch(() => {});
    if (bucket.activeId !== tabId) this.select(profileId, tabId);
    else this.relayout();
  }

  relayout() {
    if (!this.win || this.win.isDestroyed()) return;
    const [width, height] = this.win.getContentSize();
    const bounds = {
      x: RAIL_WIDTH,
      y: CHROME_HEIGHT,
      width: Math.max(0, width - RAIL_WIDTH),
      height: Math.max(0, height - CHROME_HEIGHT),
    };
    for (const tab of this.attached) {
      if (!tab.view || !tab.wc || tab.wc.isDestroyed()) continue;
      tab.view.setBounds(bounds);
    }
  }
}

/** 把地址栏输入变成可加载的 URL */
function normalizeInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return BLANK_URL;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return text;
  if (/^localhost(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(text)) return `https://${text}`;
  return SEARCH_URL + encodeURIComponent(text);
}

function canGoBack(wc) {
  if (!wc || wc.isDestroyed()) return false;
  if (wc.navigationHistory && typeof wc.navigationHistory.canGoBack === 'function') {
    return wc.navigationHistory.canGoBack();
  }
  return typeof wc.canGoBack === 'function' ? wc.canGoBack() : false;
}

function canGoForward(wc) {
  if (!wc || wc.isDestroyed()) return false;
  if (wc.navigationHistory && typeof wc.navigationHistory.canGoForward === 'function') {
    return wc.navigationHistory.canGoForward();
  }
  return typeof wc.canGoForward === 'function' ? wc.canGoForward() : false;
}

module.exports = { TabManager, normalizeInput, canGoBack, canGoForward };

/** 该会话是否开启「禁止后台节流」 */
function noThrottle(profileId) {
  const profile = profiles.get(profileId);
  return !!(profile && profile.settings && profile.settings.noThrottle);
}

/** 该会话的前台伪装开关 */
function guardFlags(profileId) {
  const profile = profiles.get(profileId);
  const s = (profile && profile.settings) || {};
  return { visible: !!s.keepVisible, focus: !!s.keepFocus };
}
