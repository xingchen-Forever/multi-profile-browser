const fs = require('node:fs');

const P = require('./paths');
const { readJson, writeJson } = require('./store');

const MAX_ITEMS = 500;

/** @type {Map<string, {url:string,title:string,time:number}[]>} */
const cache = new Map();

function isRecordable(url) {
  return /^https?:\/\//i.test(url || '');
}

function load(profileId) {
  if (!cache.has(profileId)) {
    const data = readJson(P.historyFile(profileId), { items: [] });
    cache.set(profileId, Array.isArray(data.items) ? data.items : []);
  }
  return cache.get(profileId);
}

function save(profileId) {
  writeJson(P.historyFile(profileId), { items: load(profileId) });
}

/** 记录一次访问；同一 URL 再次访问时提到最前并刷新标题与时间 */
function record(profileId, url, title) {
  if (!isRecordable(url)) return;
  const items = load(profileId);
  const index = items.findIndex((item) => item.url === url);
  const cleanTitle = String(title || '').trim();

  if (index >= 0) {
    const [item] = items.splice(index, 1);
    item.time = Date.now();
    if (cleanTitle) item.title = cleanTitle;
    items.unshift(item);
  } else {
    items.unshift({ url, title: cleanTitle || url, time: Date.now() });
  }

  if (items.length > MAX_ITEMS) items.length = MAX_ITEMS;
  save(profileId);
}

/** 页面标题晚于导航事件到达时，补写最近一条对应 URL 的标题 */
function updateTitle(profileId, url, title) {
  if (!isRecordable(url)) return;
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return;
  const items = load(profileId);
  const item = items.find((entry) => entry.url === url);
  if (!item || item.title === cleanTitle) return;
  item.title = cleanTitle;
  save(profileId);
}

function list(profileId, limit = 20) {
  return load(profileId)
    .slice(0, limit)
    .map((item) => ({ ...item }));
}

/** 删除单条历史（历史页面右键菜单使用） */
function removeEntry(profileId, url) {
  const items = load(profileId);
  const index = items.findIndex((item) => item.url === url);
  if (index < 0) return false;
  items.splice(index, 1);
  save(profileId);
  return true;
}

function clear(profileId) {
  cache.set(profileId, []);
  save(profileId);
}

/** 删除会话时清掉它的历史文件 */
function removeProfile(profileId) {
  cache.delete(profileId);
  fs.rmSync(P.historyFile(profileId), { force: true });
}

module.exports = { record, updateTitle, list, clear, removeEntry, removeProfile, isRecordable };
