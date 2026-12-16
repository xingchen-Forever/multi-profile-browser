const { app } = require('electron');
const path = require('node:path');

// userData 根目录（Chromium 意义上的 "User Data"）。
// 注意：Electron 只有一个 profile，其根目录就是 userData 本身；
// 多身份靠 session.fromPath() 各自指向一个子目录来模拟 Chrome 的 L2 profile。
const root = app.getPath('userData');

module.exports = {
  root,
  // 存放 Chromium 自身运行数据（默认 session、GPU 缓存），避免污染 userData 根目录
  systemDir: path.join(root, 'system'),
  profilesJson: path.join(root, 'profiles.json'),
  settingsFile: path.join(root, 'settings.json'),
  stateDir: path.join(root, 'browser-state'),
  tabsState: path.join(root, 'browser-state', 'tabs.json'),
  pendingDelete: path.join(root, 'browser-state', 'pending-delete.json'),
  // 每个会话独立的历史与权限覆盖
  historyFile: (id) => path.join(root, 'browser-state', 'history', `${id}.json`),
  permissionsFile: (id) => path.join(root, 'browser-state', 'permissions', `${id}.json`),
  profileDir: (id) => path.join(root, 'profiles', id),
};
