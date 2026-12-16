const { session } = require('electron');
const fs = require('node:fs');

const P = require('./paths');
const { readJson, writeJson, rmrf } = require('./store');
const permissions = require('./permissions');
const internalPages = require('./internal-pages');

const BUILTIN_NAME = '默认会话';

// 每个会话独立的设置；新增字段加在这里并在 normalizeSettings 里校验类型
const DEFAULT_SETTINGS = {
  restoreTabs: true,
  // 后台节流相关（均为独立开关）：定时器降频 / 页面可见性伪装 / 焦点伪装
  noThrottle: false,
  keepVisible: false,
  keepFocus: false,
};

function normalizeSettings(raw) {
  const settings = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    if (typeof raw.restoreTabs === 'boolean') settings.restoreTabs = raw.restoreTabs;
    if (typeof raw.noThrottle === 'boolean') settings.noThrottle = raw.noThrottle;
    if (typeof raw.keepVisible === 'boolean') settings.keepVisible = raw.keepVisible;
    if (typeof raw.keepFocus === 'boolean') settings.keepFocus = raw.keepFocus;
    // 旧版笼统开关 keepForeground：开启过的迁移为三个都开
    if (raw.keepForeground === true) {
      settings.noThrottle = true;
      settings.keepVisible = true;
      settings.keepFocus = true;
    }
  }
  return settings;
}

/** @type {{id:string,name:string,builtin?:boolean}[]} */
let list = [];
/** @type {Map<string, Electron.Session>} */
const sessions = new Map();

function load() {
  const saved = readJson(P.profilesJson, null);

  // 兼容 v1 的纯数组格式
  const raw = Array.isArray(saved) ? saved : saved && Array.isArray(saved.profiles) ? saved.profiles : [];
  list = raw.filter((p) => p && p.id && p.name);

  if (list.length === 0) {
    list = [{ id: 'main', name: BUILTIN_NAME, builtin: true, settings: { ...DEFAULT_SETTINGS } }];
  } else {
    // 迁移：确保有且只有一个 builtin，并把旧默认名换成新默认名
    if (!list.some((p) => p.builtin)) {
      const target = list.find((p) => p.id === 'main') || list[0];
      target.builtin = true;
    }
    for (const p of list) {
      if (p.builtin && p.name === '默认身份') p.name = BUILTIN_NAME;
      // 颜色已统一为冰蓝，旧数据里的 color 字段清掉
      delete p.color;
    }
  }

  // 补齐会话设置（旧数据没有 settings 字段）
  for (const p of list) {
    p.settings = normalizeSettings(p.settings);
  }

  save();
  return list;
}

function save() {
  writeJson(P.profilesJson, { version: 3, profiles: list });
}

function all() {
  return list.map((p) => ({ ...p, settings: { ...normalizeSettings(p.settings) } }));
}

function get(id) {
  return list.find((p) => p.id === id) || null;
}

function isDeletable(id) {
  const profile = get(id);
  return !!profile && !profile.builtin;
}

function create(name) {
  const next = String(name || '').trim();
  if (!next) return null;
  // 会话名不可重复
  if (list.some((p) => p.name === next)) return null;

  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const profile = { id, name: next, settings: { ...DEFAULT_SETTINGS } };
  list.push(profile);
  save();
  fs.mkdirSync(P.profileDir(id), { recursive: true });
  return profile;
}

function rename(id, name) {
  const profile = get(id);
  if (!profile) return null;
  const next = String(name || '').trim();
  if (!next) return null;
  // 改名同样不允许与他人重名
  if (list.some((p) => p.id !== id && p.name === next)) return null;
  profile.name = next;
  save();
  return { ...profile };
}

/** 合并更新某个会话的设置，只接受已知字段并矫正类型 */
function updateSettings(id, patch) {
  const profile = get(id);
  if (!profile) return null;
  profile.settings = normalizeSettings({ ...profile.settings, ...(patch || {}) });
  save();
  return { ...profile, settings: { ...profile.settings } };
}

function remove(id) {
  const idx = list.findIndex((p) => p.id === id);
  if (idx < 0) return false;
  // 默认会话只能初始化，不允许删除
  if (list[idx].builtin) return false;

  list.splice(idx, 1);
  save();
  sessions.delete(id);

  const pending = readJson(P.pendingDelete, []);
  if (!pending.includes(id)) pending.push(id);
  writeJson(P.pendingDelete, pending);
  return true;
}

// 启动时回收上一次被删除、但当时仍被文件句柄占用的目录
function sweepPendingDelete() {
  const pending = readJson(P.pendingDelete, []);
  if (!Array.isArray(pending) || pending.length === 0) return;
  const failed = [];
  for (const id of pending) {
    if (rmrf(P.profileDir(id))) failed.push(id);
  }
  writeJson(P.pendingDelete, failed);
}

// 每个会话的权限策略：按「会话 + 站点」查 permissions 的覆盖值，没覆盖就用默认策略
function applyPolicy(ses, profileId) {
  const decide = (url, permission) => {
    const origin = permissions.originOf(url);
    return permissions.allowed(profileId, origin, permission);
  };

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL ? wc.getURL() : '') || '';
    callback(decide(url, permission));
  });

  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    const url = requestingOrigin || (wc && wc.getURL ? wc.getURL() : '') || '';
    return decide(url, permission);
  });
}

/**
 * 取得该身份对应的 Session。一个身份 = 一个目录 = 一套 Cookie/存储/缓存。
 * session.fromPath 在较老版本不存在，退化为 persist 分区（隔离等价，只是目录不可选）。
 */
function sessionFor(id) {
  const cached = sessions.get(id);
  if (cached) return cached;

  const dir = P.profileDir(id);
  fs.mkdirSync(dir, { recursive: true });

  const ses =
    typeof session.fromPath === 'function'
      ? session.fromPath(dir)
      : session.fromPartition(`persist:${id}`);

  applyPolicy(ses, id);
  internalPages.attach(ses, id);
  sessions.set(id, ses);
  return ses;
}

function storagePathFor(id) {
  const ses = sessions.get(id);
  if (!ses) return null;
  try {
    return ses.getStoragePath();
  } catch {
    return null;
  }
}

module.exports = {
  load,
  save,
  all,
  get,
  isDeletable,
  create,
  rename,
  updateSettings,
  remove,
  sweepPendingDelete,
  sessionFor,
  storagePathFor,
  BUILTIN_NAME,
  DEFAULT_SETTINGS,
};
