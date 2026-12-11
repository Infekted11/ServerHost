const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('host', {
  serverIcon: () => ipcRenderer.invoke('icon:get'), chooseServerIcon: () => ipcRenderer.invoke('icon:choose'), removeServerIcon: () => ipcRenderer.invoke('icon:remove'),
  resources: () => ipcRenderer.invoke('resources:get'),
  players: () => ipcRenderer.invoke('players:get'), playerSkin: uuid => ipcRenderer.invoke('players:skin', uuid),
  appearance: () => ipcRenderer.invoke('appearance:get'), saveAppearance: value => ipcRenderer.invoke('appearance:save', value),
  network: () => ipcRenderer.invoke('network:get'), saveNetwork: value => ipcRenderer.invoke('network:save', value), retryForwarding: () => ipcRenderer.invoke('network:retry'),
  listFiles: relative => ipcRenderer.invoke('files:list', relative), readFile: relative => ipcRenderer.invoke('files:read', relative),
  writeFile: (relative, text, version) => ipcRenderer.invoke('files:write', relative, text, version), mkdir: (relative, name) => ipcRenderer.invoke('files:mkdir', relative, name),
  initializePlugin: jar => ipcRenderer.invoke('plugins:initialize', jar),
  plugins: () => ipcRenderer.invoke('plugins:list'),
  onNetwork: callback => ipcRenderer.on('network:state', (_, value) => callback(value)),
  snapshot: () => ipcRenderer.invoke('snapshot'), save: value => ipcRenderer.invoke('save', value),
  start: () => ipcRenderer.invoke('start'), stop: () => ipcRenderer.invoke('stop'),
  command: value => ipcRenderer.invoke('command', value), pick: key => ipcRenderer.invoke('pick', key),
  reveal: key => ipcRenderer.invoke('reveal', key),
  onLog: callback => ipcRenderer.on('server:log', (_, value) => callback(value)),
  onState: callback => ipcRenderer.on('server:state', (_, value) => callback(value)),
});
