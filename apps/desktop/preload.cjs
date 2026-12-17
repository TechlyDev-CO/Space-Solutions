const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("station", async (key, payload) => {
  const response = await ipcRenderer.invoke("station", key, payload);
  if (response.error) throw Error(response.error);
  return response.value;
});
contextBridge.exposeInMainWorld("onRendering", (callback) => {
  ipcRenderer.on("rendering", (_event, active) => callback(active));
});
