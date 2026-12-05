const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { Worker } = require("worker_threads");

const { batchReplaceWithHardlinks } = require("./engine/hardlink-manager");
const { generateHtmlReport, generateCsvReport } = require("./engine/report-generator");

let mainWindow;
let activeWorker = null;

const DATA_DIR = path.join(app.getPath("userData"), "enki-duplicates-data");
const PREFS_FILE = path.join(DATA_DIR, "preferences.json");
const DEFAULT_PREFS = { theme: "dark", language: "en" };

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadJSON(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {}
  return fallback;
}

function saveJSON(filePath, data) {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function createWindow() {
  const prefs = loadJSON(PREFS_FILE, DEFAULT_PREFS);
  const bgColor = prefs.theme === "light" ? "#f8fafc"
    : prefs.theme === "amoled" ? "#000000"
    : prefs.theme === "midnight" ? "#080c14"
    : "#0d1117";

  const iconSvg = path.join(__dirname, "icon.svg");
  const iconRoot = path.join(__dirname, "..", "Enki Duplicates Finder.svg");
  const chosenIcon = fs.existsSync(iconSvg) ? iconSvg : iconRoot;

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 920,
    minHeight: 640,
    title: "Enki Duplicates Finder",
    icon: chosenIcon,
    backgroundColor: bgColor,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    },
    autoHideMenuBar: true
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));

  mainWindow.on("closed", () => {
    if (activeWorker) {
      activeWorker.terminate();
      activeWorker = null;
    }
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// ── IPC Handlers ─────────────────────────────────────────────────────────────

ipcMain.handle("get-prefs", () => loadJSON(PREFS_FILE, DEFAULT_PREFS));
ipcMain.handle("save-prefs", (_e, prefs) => {
  saveJSON(PREFS_FILE, prefs);
  return true;
});

ipcMain.handle("get-i18n", () => {
  return loadJSON(path.join(__dirname, "i18n.json"), {});
});

// Source folder picker (multi-select)
ipcMain.handle("select-source-folders", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory", "multiSelections"],
    title: "Select Folders to Scan for Duplicates"
  });
  if (result.canceled || !result.filePaths.length) return [];
  return result.filePaths;
});

// Master folder picker (single select)
ipcMain.handle("select-master-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
    title: "Select Designated Master Folder (Protected Reference)"
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

// Background Scan Execution via Worker Thread
ipcMain.handle("start-scan", async (_e, { folders, options }) => {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }

  return new Promise((resolve, reject) => {
    const workerScript = path.join(__dirname, "engine", "worker.js");
    activeWorker = new Worker(workerScript);

    activeWorker.on("message", (msg) => {
      if (!mainWindow) return;

      if (msg.type === "progress") {
        mainWindow.webContents.send("scan-progress", msg.data);
      } else if (msg.type === "done") {
        mainWindow.webContents.send("scan-done", msg.results);
        if (activeWorker) {
          activeWorker.terminate();
          activeWorker = null;
        }
        resolve(msg.results);
      } else if (msg.type === "error") {
        mainWindow.webContents.send("scan-error", msg.error);
        if (activeWorker) {
          activeWorker.terminate();
          activeWorker = null;
        }
        reject(new Error(msg.error));
      }
    });

    activeWorker.on("error", (err) => {
      if (mainWindow) mainWindow.webContents.send("scan-error", err.message);
      if (activeWorker) {
        activeWorker.terminate();
        activeWorker = null;
      }
      reject(err);
    });

    activeWorker.on("exit", (code) => {
      if (code !== 0 && activeWorker) {
        reject(new Error(`Worker stopped with exit code ${code}`));
      }
    });

    activeWorker.postMessage({
      type: "start-scan",
      folders,
      options: options || {}
    });
  });
});

ipcMain.handle("cancel-scan", () => {
  if (activeWorker) {
    activeWorker.postMessage({ type: "cancel" });
    setTimeout(() => {
      if (activeWorker) {
        activeWorker.terminate();
        activeWorker = null;
      }
    }, 500);
  }
  return true;
});

// Zero-Data-Loss Trash Handler (Recycle Bin)
ipcMain.handle("trash-items", async (_e, filePaths) => {
  let trashed = 0;
  const errors = [];

  for (const fp of filePaths) {
    try {
      if (fs.existsSync(fp)) {
        await shell.trashItem(fp);
        trashed++;
      }
    } catch (err) {
      errors.push({ path: fp, error: err.message });
    }
  }

  return { trashed, errors };
});

// Advanced NTFS Hardlink Replacer
ipcMain.handle("hardlink-items", async (_e, duplicateGroups) => {
  try {
    return await batchReplaceWithHardlinks(duplicateGroups);
  } catch (err) {
    return { success: false, error: err.message, errors: [err.message] };
  }
});

// Reporting & Exporting
ipcMain.handle("export-report", async (_e, { format, results, defaultName }) => {
  let ext = "csv";
  let filterName = "CSV Document (*.csv)";
  if (format === "json") {
    ext = "json";
    filterName = "JSON (*.json)";
  } else if (format === "html") {
    ext = "html";
    filterName = "HTML Report (*.html)";
  }

  const saveDialog = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName || `enki-duplicates-report.${ext}`,
    filters: [{ name: filterName, extensions: [ext] }]
  });

  if (saveDialog.canceled || !saveDialog.filePath) return false;

  const targetPath = saveDialog.filePath;
  const prefs = loadJSON(PREFS_FILE, DEFAULT_PREFS);

  if (format === "csv") {
    const csvContent = generateCsvReport(results);
    fs.writeFileSync(targetPath, csvContent, "utf-8");
  } else if (format === "json") {
    fs.writeFileSync(targetPath, JSON.stringify(results, null, 2), "utf-8");
  } else if (format === "html") {
    const htmlContent = generateHtmlReport(results, { language: prefs.language });
    fs.writeFileSync(targetPath, htmlContent, "utf-8");
  }

  return true;
});

// Shell conveniences
ipcMain.handle("open-folder", (_e, targetPath) => {
  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      shell.openPath(targetPath);
    } else {
      shell.openPath(path.dirname(targetPath));
    }
  }
});

ipcMain.handle("open-in-explorer", (_e, targetPath) => {
  if (fs.existsSync(targetPath)) {
    shell.showItemInFolder(targetPath);
  }
});
