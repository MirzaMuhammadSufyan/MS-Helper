const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('msHelper', {
  getExtensionInfo: () => ipcRenderer.invoke('extension:get-info'),
  openExtensionFolder: () => ipcRenderer.invoke('extension:open-folder'),
  launchBrowserWithExtension: () => ipcRenderer.invoke('browser:launch-with-extension'),
  openExtensionsPage: () => ipcRenderer.invoke('browser:open-extensions-page'),
  getPaths: () => ipcRenderer.invoke('paths:user-data'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
});
