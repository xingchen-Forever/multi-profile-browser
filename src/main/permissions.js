const P = require('./paths');
const { readJson, writeJson } = require('./store');

// 站点权限清单：默认策略 + 展示用标签。permission key 与 Electron 的 permission 名称一致。
const PERMISSIONS = [
  { key: 'fullscreen', label: '全屏', allowed: true },
  { key: 'pointerLock', label: '指针锁定', allowed: true },
  { key: 'clipboard-sanitized-write', label: '写入剪贴板', allowed: true },
  { key: 'media', label: '摄像头 / 麦克风', allowed: false },
  { key: 'geolocation', label: '位置信息', allowed: false },
  { key: 'notifications', label: '通知', allowed: false },
];

const DEFAULTS = new Map(PERMISSIONS.map((p) => [p.key, p.allowed]));

/** @type {Map<string, Record<string, Record<string, boolean>>>} */
const cache = new Map();

function load(profileId) {
  if (!cache.has(profileId)) {
    const data = readJson(P.permissionsFile(profileId), { origins: {} });
    cache.set(profileId, data && data.origins && typeof data.origins === 'object' ? data.origins : {});
  }
  return cache.get(profileId);
}

function save(profileId) {
  writeJson(P.permissionsFile(profileId), { origins: load(profileId) });
}

function originOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
}

/** 某会话某站点某权限最终生效值：覆盖优先，否则用默认策略 */
function allowed(profileId, origin, key) {
  const clean = originOf(origin) || origin;
  const override = clean ? load(profileId)[clean] : null;
  if (override && typeof override[key] === 'boolean') return override[key];
  return DEFAULTS.has(key) ? DEFAULTS.get(key) : false;
}

/** 面板展示用：列出全部权限的当前生效值 */
function summaryFor(profileId, origin) {
  return PERMISSIONS.map((p) => ({
    key: p.key,
    label: p.label,
    allowed: allowed(profileId, origin, p.key),
    defaultAllowed: p.allowed,
  }));
}

/** 写入某个站点的权限覆盖值 */
function setPermission(profileId, origin, key, value) {
  const clean = originOf(origin);
  if (!clean || !DEFAULTS.has(key)) return null;
  const origins = load(profileId);
  const entry = origins[clean] || (origins[clean] = {});
  entry[key] = !!value;
  save(profileId);
  return summaryFor(profileId, clean);
}

function removeProfile(profileId) {
  cache.delete(profileId);
  const fs = require('node:fs');
  fs.rmSync(P.permissionsFile(profileId), { force: true });
}

module.exports = {
  PERMISSIONS,
  originOf,
  allowed,
  summaryFor,
  setPermission,
  removeProfile,
};
