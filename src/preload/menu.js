const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('menuAPI', {
  pick: (index, subIndex = -1) => ipcRenderer.send('menu:pick', index, subIndex),
  close: () => ipcRenderer.send('menu:close'),
  resize: (size) => ipcRenderer.send('menu:resize', size),
  closePanel: () => ipcRenderer.send('site:close'),
  siteClear: () => ipcRenderer.send('site:clear'),
  sitePermission: (key, allowed) => ipcRenderer.send('site:permission', key, allowed),
  onSiteData: (cb) => ipcRenderer.on('site:data', (_event, data) => cb(data)),
});
