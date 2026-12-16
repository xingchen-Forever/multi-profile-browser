const { contextBridge, ipcRenderer } = require('electron');

// 外壳 UI 只能通过这层桥与主进程交互，页面内容拿不到这些能力
contextBridge.exposeInMainWorld('shellAPI', {
  ready: () => ipcRenderer.invoke('shell:ready'),
  onState: (cb) => {
    ipcRenderer.on('shell:state', (_event, state) => cb(state));
  },
  onFocusOmnibox: (cb) => {
    ipcRenderer.on('shell:focus-omnibox', () => cb());
  },

  newTab: (url) => ipcRenderer.invoke('shell:new-tab', url),
  closeTab: (id) => ipcRenderer.invoke('shell:close-tab', id),
  selectTab: (id) => ipcRenderer.invoke('shell:select-tab', id),

  navigate: (text) => ipcRenderer.invoke('shell:navigate', text),
  back: () => ipcRenderer.invoke('shell:back'),
  forward: () => ipcRenderer.invoke('shell:forward'),
  reload: () => ipcRenderer.invoke('shell:reload'),
  stop: () => ipcRenderer.invoke('shell:stop'),

  switchProfile: (id) => ipcRenderer.invoke('shell:switch-profile', id),
  createProfile: (name) => ipcRenderer.invoke('shell:create-profile', name),
  renameProfile: (id, name) => ipcRenderer.invoke('shell:rename-profile', id, name),
  deleteProfile: (id) => ipcRenderer.invoke('shell:delete-profile', id),
  resetProfile: (id) => ipcRenderer.invoke('shell:reset-profile', id),
  updateProfileSettings: (id, patch) => ipcRenderer.invoke('shell:update-profile-settings', id, patch),
  sessionMenu: (id) => ipcRenderer.invoke('shell:session-menu', id),
  setContentVisible: (visible) => ipcRenderer.invoke('shell:set-content-visible', visible),
  capturePage: () => ipcRenderer.invoke('shell:capture-page'),
  updateGlobalSettings: (key, value) => ipcRenderer.invoke('shell:update-global-settings', key, value),
  functionMenu: (rect) => ipcRenderer.invoke('shell:function-menu', rect),
  sitePanel: (rect) => ipcRenderer.invoke('shell:site-panel', rect),
  dataDir: () => ipcRenderer.invoke('shell:data-dir'),
  openDataDir: () => ipcRenderer.invoke('shell:open-data-dir'),

  onRenameSession: (cb) => {
    ipcRenderer.on('shell:rename-session', (_event, id) => cb(id));
  },
  onDeleteSession: (cb) => {
    ipcRenderer.on('shell:delete-session', (_event, id) => cb(id));
  },
  onResetSession: (cb) => {
    ipcRenderer.on('shell:reset-session', (_event, id) => cb(id));
  },
  onProfileSettings: (cb) => {
    ipcRenderer.on('shell:open-profile-settings', (_event, id) => cb(id));
  },
});
