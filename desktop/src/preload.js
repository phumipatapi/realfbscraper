const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  listPosts: (filters) => ipcRenderer.invoke("posts:list", filters),
  totalCount: () => ipcRenderer.invoke("posts:count"),
  favoriteCount: () => ipcRenderer.invoke("posts:favoriteCount"),
  aiEnhancedCount: () => ipcRenderer.invoke("posts:aiEnhancedCount"),
  categoryList: () => ipcRenderer.invoke("posts:categories"),
  groupSummary: () => ipcRenderer.invoke("groups:summary"),
  setFavorite: (id, value) => ipcRenderer.invoke("posts:setFavorite", { id, value }),
  clearAll: () => ipcRenderer.invoke("posts:clear"),
  exportCsv: () => ipcRenderer.invoke("export:csv"),
  exportJson: () => ipcRenderer.invoke("export:json"),
  enhanceAll: () => ipcRenderer.invoke("ai:enhance"),
  enhanceSelected: (ids) => ipcRenderer.invoke("ai:enhanceSelected", ids),
  reenhanceAll: () => ipcRenderer.invoke("ai:reenhanceAll"),
  bulkFavorite: (ids, value) => ipcRenderer.invoke("posts:bulkFavorite", { ids, value }),
  bulkDelete: (ids) => ipcRenderer.invoke("posts:bulkDelete", ids),
  getServerInfo: () => ipcRenderer.invoke("server:info"),
  getLastReceivedAt: () => ipcRenderer.invoke("server:lastReceivedAt"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (s) => ipcRenderer.invoke("settings:set", s),
  exportExtension: () => ipcRenderer.invoke("setup:exportExtension"),
  openExtensionsPage: () => ipcRenderer.invoke("setup:openExtensionsPage"),
  openExternal: (url) => ipcRenderer.invoke("setup:openExternal", url),
  onPostsReceived: (cb) => {
    ipcRenderer.on("posts:received", (_e, data) => cb(data));
  },
  onAiProgress: (cb) => {
    ipcRenderer.on("ai:progress", (_e, data) => cb(data));
  },
});
