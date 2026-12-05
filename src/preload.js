const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  getPrefs: () => ipcRenderer.invoke("get-prefs"),
  savePrefs: (p) => ipcRenderer.invoke("save-prefs", p),
  getI18n: () => ipcRenderer.invoke("get-i18n"),

  selectSourceFolders: () => ipcRenderer.invoke("select-source-folders"),
  selectMasterFolder: () => ipcRenderer.invoke("select-master-folder"),

  startScan: (payload) => ipcRenderer.invoke("start-scan", payload),
  cancelScan: () => ipcRenderer.invoke("cancel-scan"),

  trashItems: (paths) => ipcRenderer.invoke("trash-items", paths),
  hardlinkItems: (groups) => ipcRenderer.invoke("hardlink-items", groups),

  exportReport: (payload) => ipcRenderer.invoke("export-report", payload),

  openFolder: (p) => ipcRenderer.invoke("open-folder", p),
  openInExplorer: (p) => ipcRenderer.invoke("open-in-explorer", p),

  onScanProgress: (callback) => {
    ipcRenderer.removeAllListeners("scan-progress");
    ipcRenderer.on("scan-progress", (_event, data) => callback(data));
  },
  onScanDone: (callback) => {
    ipcRenderer.removeAllListeners("scan-done");
    ipcRenderer.on("scan-done", (_event, data) => callback(data));
  },
  onScanError: (callback) => {
    ipcRenderer.removeAllListeners("scan-error");
    ipcRenderer.on("scan-error", (_event, data) => callback(data));
  }
});
