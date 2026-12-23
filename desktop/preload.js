/**
 * Minimal, safe preload bridge. The renderer is the regular LUDATOM web app, so no
 * Node APIs are exposed — only a marker and a version string.
 */
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("ludatomDesktop", {
  isDesktop: true,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
});
