/**
 * LUDATOM desktop shell.
 * Loads the web application in a Chromium window (same account, same campaigns).
 * Configure the server with LUDATOM_URL, e.g. LUDATOM_URL=https://ludatom.example.com npm start
 */
const { app, BrowserWindow, Menu, shell, session } = require("electron");
const path = require("node:path");

const APP_URL = process.env.LUDATOM_URL || "http://localhost:3000";

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#14110d",
    title: "LUDATOM",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Microphone is required for WebRTC voice chat.
      permissions: ["media"],
    },
  });

  window.loadURL(APP_URL);

  // Open external links in the default browser instead of the app window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_URL)) return { action: "allow" };
    void shell.openExternal(url);
    return { action: "deny" };
  });

  return window;
}

function buildMenu() {
  const template = [
    {
      label: "LUDATOM",
      submenu: [
        { label: "Recarregar", role: "reload" },
        { label: "Forçar recarregamento", role: "forceReload" },
        { type: "separator" },
        { label: "Fechar", role: "quit" },
      ],
    },
    { label: "Editar", submenu: [{ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    {
      label: "Ver",
      submenu: [
        { role: "togglefullscreen" },
        { label: "Zoom +", role: "zoomIn" },
        { label: "Zoom −", role: "zoomOut" },
        { label: "Zoom padrão", role: "resetZoom" },
        { label: "Ferramentas de desenvolvimento", role: "toggleDevTools" },
      ],
    },
    {
      label: "Ajuda",
      submenu: [
        {
          label: "Documentação",
          click: () => void shell.openExternal(`${APP_URL}/docs`),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  // Allow microphone access for voice chat without an extra prompt loop.
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media" || permission === "notifications");
  });
  buildMenu();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
