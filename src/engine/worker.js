const { parentPort } = require("worker_threads");
const fs = require("fs");
const path = require("path");

const { findExactDuplicates } = require("./exact-scanner");
const { findSmartDuplicates } = require("./smart-scanner");
const { findDuplicateFolders } = require("./folder-scanner");
const { findFuzzyMediaDuplicates } = require("./fuzzy-scanner");

const SKIP_EXTENSIONS = new Set([
  ".dll", ".sys", ".tmp", ".ini", ".cfg", ".lnk"
]);

const SKIP_DIR_NAMES = new Set([
  "$recycle.bin", "system volume information", "node_modules", ".git"
]);

let cancelFlag = false;

function collectFiles(folders, options = {}, progressCallback = null) {
  const files = [];
  const minSize = options.minSize || 0;
  const maxSize = options.maxSize || Infinity;
  const isRecursive = options.recursive !== false;
  const filterExts = options.fileTypes && options.fileTypes.length > 0
    ? new Set(options.fileTypes.map(e => e.toLowerCase().replace(/^\./, "")))
    : null;
  const excludeFolders = options.excludeFolders && options.excludeFolders.length > 0
    ? new Set(options.excludeFolders.map(f => f.toLowerCase().trim()))
    : null;
  const excludeExts = options.excludeExts && options.excludeExts.length > 0
    ? new Set(options.excludeExts.map(e => e.toLowerCase().trim().replace(/^\./, "")))
    : null;

  let scannedFolders = 0;

  function walk(dir, isRoot = false) {
    if (cancelFlag) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (cancelFlag) return;
      const full = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        const lowerName = entry.name.toLowerCase();
        if (excludeFolders && excludeFolders.has(lowerName)) continue;
        if (!SKIP_DIR_NAMES.has(lowerName)) {
          scannedFolders++;
          if (progressCallback && scannedFolders % 25 === 0) {
            progressCallback({ phase: "collecting", scanned: files.length, currentFolder: full });
          }
          if (isRoot || isRecursive) {
            walk(full, false);
          }
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const rawExt = ext.replace(/^\./, "");

        if (excludeExts && excludeExts.has(rawExt)) continue;

        if (!SKIP_EXTENSIONS.has(ext)) {
          if (filterExts && !filterExts.has(rawExt)) continue;

          try {
            const stat = fs.statSync(full);
            if (stat.size >= minSize && stat.size <= maxSize && stat.size > 0) {
              files.push({
                filePath: full,
                filename: entry.name,
                size: stat.size,
                mtime: stat.mtimeMs
              });
            }
          } catch {}
        }
      }
    }
  }

  for (const folder of folders) {
    if (cancelFlag) break;
    walk(folder, true);
  }

  return files;
}

parentPort.on("message", async (msg) => {
  if (msg.type === "cancel") {
    cancelFlag = true;
    return;
  }

  if (msg.type === "start-scan") {
    cancelFlag = false;
    const { folders, options } = msg;

    try {
      const mode = options.mode || "exact";

      const sendProgress = (prog) => {
        parentPort.postMessage({ type: "progress", data: prog });
      };

      if (mode === "folder") {
        // Mode 3: Directory Tree Merkle Mode
        const { groups, cancelled } = await findDuplicateFolders(folders, { cancelled: cancelFlag }, sendProgress);
        const totalWasted = groups.reduce((acc, g) => acc + (g.wastedBytes || 0), 0);
        parentPort.postMessage({
          type: "done",
          results: {
            mode: "folder",
            groups,
            cancelled,
            stats: {
              foldersScanned: folders.length,
              duplicateGroups: groups.length,
              totalDuplicates: groups.reduce((acc, g) => acc + g.folders.length, 0),
              wastedBytes: totalWasted
            }
          }
        });
        return;
      }

      // Modes 1, 2, 4: File Collection
      sendProgress({ phase: "collecting", scanned: 0, currentFolder: folders[0] || "" });
      const allFiles = collectFiles(folders, options, sendProgress);

      if (cancelFlag) {
        parentPort.postMessage({ type: "done", results: { groups: [], cancelled: true, stats: {} } });
        return;
      }

      let scanResult = { groups: [], cancelled: false };

      if (mode === "exact") {
        scanResult = await findExactDuplicates(allFiles, { cancelled: cancelFlag }, sendProgress);
      } else if (mode === "smart") {
        scanResult = findSmartDuplicates(allFiles, { cancelled: cancelFlag }, sendProgress);
      } else if (mode === "fuzzy") {
        scanResult = await findFuzzyMediaDuplicates(allFiles, { cancelled: cancelFlag }, sendProgress);
      }

      const groups = scanResult.groups || [];
      const totalDuplicates = groups.reduce((sum, g) => sum + (g.files ? g.files.length : 0), 0);
      const wastedBytes = groups.reduce((sum, g) => sum + (g.wastedBytes || 0), 0);

      parentPort.postMessage({
        type: "done",
        results: {
          mode,
          groups,
          cancelled: scanResult.cancelled || cancelFlag,
          stats: {
            totalFiles: allFiles.length,
            filesScanned: allFiles.length,
            duplicateGroups: groups.length,
            totalDuplicates,
            wastedBytes
          }
        }
      });
    } catch (err) {
      parentPort.postMessage({
        type: "error",
        error: err.message || String(err)
      });
    }
  }
});
