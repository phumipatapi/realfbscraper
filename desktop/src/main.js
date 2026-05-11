const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const db = require("./db");
const server = require("./server");
const ai = require("./ai");

const SERVER_PORT = 8787;
let mainWindow = null;
let settingsCache = null;

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function loadSettings() {
  if (settingsCache) return settingsCache;
  try {
    settingsCache = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
  } catch (_) {
    settingsCache = { openaiKey: "", openaiModel: "gpt-4o-mini", firstRunDone: false };
  }
  return settingsCache;
}

function getBundledExtensionPath() {
  // Packaged: process.resourcesPath/extension. Dev: ./resources/extension or ../extension
  const candidates = [
    path.join(process.resourcesPath || "", "extension"),
    path.join(__dirname, "..", "resources", "extension"),
    path.join(__dirname, "..", "..", "extension"),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c) && fs.existsSync(path.join(c, "manifest.json"))) return c;
  }
  return null;
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(s, d);
    else fs.copyFileSync(s, d);
  }
}

function saveSettings(s) {
  settingsCache = { ...loadSettings(), ...s };
  fs.writeFileSync(settingsPath(), JSON.stringify(settingsCache, null, 2));
  return settingsCache;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    center: true,
    show: false,
    title: "FB Real Estate Collector",
    backgroundColor: "#f6f7fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.focus();
    if (process.platform === "darwin") app.dock && app.dock.show();
  });
  mainWindow.webContents.on("did-fail-load", (_e, code, desc) => {
    console.error("[main] did-fail-load", code, desc);
  });
  mainWindow.webContents.on("render-process-gone", (_e, details) => {
    console.error("[main] render-process-gone", details);
  });
}

app.whenReady().then(async () => {
  try {
    db.init(app.getPath("userData"));
    const cleaned = db.cleanBadLocations();
    if (cleaned > 0) console.log(`[main] cleaned ${cleaned} bad locations on startup`);
  } catch (e) {
    console.error("[main] db.init failed", e);
    dialog.showErrorBox("Database error", String(e && e.message ? e.message : e));
  }

  try {
    await server.start({
      port: SERVER_PORT,
      onPosts: (result) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("posts:received", result);
        }
      },
    });
  } catch (e) {
    console.error("[main] server.start failed", e);
    dialog.showErrorBox(
      "Server already running",
      `Port ${SERVER_PORT} กำลังถูกใช้อยู่ — ปิด app เก่าก่อนเปิดใหม่\n\n${e && e.message ? e.message : e}`
    );
  }

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
  });
}).catch((e) => {
  console.error("[main] startup error", e);
  dialog.showErrorBox("Startup error", String(e && e.message ? e.message : e));
});

process.on("uncaughtException", (err) => {
  console.error("[main] uncaughtException", err);
  try { dialog.showErrorBox("Uncaught error", String(err && err.stack ? err.stack : err)); } catch (_) {}
});

app.on("window-all-closed", () => {
  server.stop();
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("posts:list", (_e, filters) => db.listPosts(filters || {}));
ipcMain.handle("posts:count", () => db.totalCount());
ipcMain.handle("posts:favoriteCount", () => db.favoriteCount());
ipcMain.handle("posts:aiEnhancedCount", () => db.aiEnhancedCount());
ipcMain.handle("posts:categories", () => db.categoryList());
ipcMain.handle("posts:setFavorite", (_e, { id, value }) => db.setFavorite(id, value));
ipcMain.handle("posts:clear", async () => {
  const r = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: ["Cancel", "Delete all"],
    defaultId: 0,
    cancelId: 0,
    message: "Delete all collected posts?",
    detail: "This cannot be undone.",
  });
  if (r.response === 1) { db.clearAll(); return { ok: true }; }
  return { ok: false };
});

ipcMain.handle("server:info", () => ({ port: SERVER_PORT, url: `http://127.0.0.1:${SERVER_PORT}` }));

ipcMain.handle("settings:get", () => {
  const s = loadSettings();
  return {
    openaiKey: s.openaiKey || "",
    openaiModel: s.openaiModel || "gpt-4o-mini",
    firstRunDone: !!s.firstRunDone,
  };
});
ipcMain.handle("settings:set", (_e, s) => saveSettings(s || {}));

ipcMain.handle("setup:exportExtension", async () => {
  const src = getBundledExtensionPath();
  if (!src) return { ok: false, error: "ไม่พบไฟล์ extension ใน app bundle" };
  const r = await dialog.showOpenDialog(mainWindow, {
    title: "เลือกที่บันทึก extension",
    defaultPath: app.getPath("desktop"),
    properties: ["openDirectory", "createDirectory"],
    buttonLabel: "บันทึกที่นี่",
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
  const dest = path.join(r.filePaths[0], "fb-real-estate-extension");
  try {
    if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
    copyDirSync(src, dest);
    shell.showItemInFolder(dest);
    return { ok: true, path: dest };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});

ipcMain.handle("setup:openExtensionsPage", () => {
  shell.openExternal("chrome://extensions");
  return { ok: true };
});

ipcMain.handle("setup:openExternal", (_e, url) => {
  if (typeof url === "string" && /^https?:|^chrome:/.test(url)) shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle("groups:summary", () => db.groupSummary());
ipcMain.handle("server:lastReceivedAt", () => db.lastReceivedAt());

async function runEnhance(targets) {
  const s = loadSettings();
  if (!s.openaiKey) return { ok: false, error: "ใส่ OpenAI API key ใน Settings ก่อน" };
  if (!targets.length) return { ok: true, applied: 0, total: 0 };
  let applied = 0;
  try {
    const results = await ai.enhancePosts(targets, {
      apiKey: s.openaiKey,
      model: s.openaiModel,
      onProgress: (done, total) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("ai:progress", { done, total });
        }
      },
    });
    for (const t of targets) {
      const r = results.get(t.id);
      if (r) { db.applyAiResult(t.id, r); applied++; }
    }
    return { ok: true, applied, total: targets.length };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e), applied };
  }
}

ipcMain.handle("ai:enhance", async () => runEnhance(db.getPostsForEnhance(50)));
ipcMain.handle("ai:enhanceSelected", async (_e, ids) => runEnhance(db.getPostsByIds(ids || [])));
ipcMain.handle("ai:reenhanceAll", async () => {
  const all = db.getAllPostsForReenhance(2000);
  if (!all.length) return { ok: true, applied: 0, total: 0 };
  const r = await dialog.showMessageBox(mainWindow, {
    type: "question",
    buttons: ["Cancel", `Re-enhance ${all.length}`],
    defaultId: 0, cancelId: 0,
    message: `Re-enhance ทั้งหมด ${all.length} โพสต์ด้วย AI?`,
    detail: `ใช้ ${Math.ceil(all.length / 5)} API calls (~$${((all.length * 0.0002).toFixed(3))} for gpt-4o-mini)`,
  });
  if (r.response !== 1) return { ok: false, cancelled: true };
  return runEnhance(all);
});

ipcMain.handle("posts:bulkFavorite", (_e, { ids, value }) => db.bulkSetFavorite(ids || [], !!value));
ipcMain.handle("posts:bulkDelete", async (_e, ids) => {
  const list = ids || [];
  if (!list.length) return { ok: true, deleted: 0 };
  const r = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: ["Cancel", `Delete ${list.length}`],
    defaultId: 0, cancelId: 0,
    message: `ลบ ${list.length} โพสต์ที่เลือก?`,
    detail: "การกระทำนี้ย้อนกลับไม่ได้",
  });
  if (r.response !== 1) return { ok: false, cancelled: true };
  return db.bulkDelete(list);
});

ipcMain.handle("export:csv", async () => exportFile("csv"));
ipcMain.handle("export:json", async () => exportFile("json"));

async function exportFile(kind) {
  const posts = db.listPosts({ limit: 100000 });
  const r = await dialog.showSaveDialog(mainWindow, {
    title: `Export ${kind.toUpperCase()}`,
    defaultPath: `fb-real-estate-posts-${new Date().toISOString().slice(0,10)}.${kind}`,
    filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
  });
  if (r.canceled || !r.filePath) return { ok: false, cancelled: true };

  if (kind === "json") {
    fs.writeFileSync(r.filePath, JSON.stringify({ exportedAt: new Date().toISOString(), posts }, null, 2));
  } else {
    const headers = [
      "id", "fingerprint", "group_url", "post_url", "author", "author_url",
      "posted_at", "timestamp_text", "scraped_at",
      "listing_type", "property_type", "project_name", "price_text", "price_number", "price_unit",
      "bedrooms", "bathrooms", "size_text", "size_sqm",
      "location_text", "contact_text", "is_broker", "is_owner_direct",
      "confidence", "categories", "ai_enhanced", "image_count", "images", "raw_text",
    ];
    const csvEsc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const lines = [headers.join(",")];
    for (const p of posts) {
      lines.push(headers.map((h) => {
        let v = p[h];
        if (h === "categories") v = (p.categories || []).join("|");
        if (h === "images") v = (p.images || []).map((im) => im.src).join("|");
        return csvEsc(v);
      }).join(","));
    }
    fs.writeFileSync(r.filePath, lines.join("\n"));
  }
  shell.showItemInFolder(r.filePath);
  return { ok: true, path: r.filePath, count: posts.length };
}
