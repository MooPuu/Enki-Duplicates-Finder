const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { computeHeadTailHash } = require("./exact-scanner");

/**
 * Computes a Merkle Tree fingerprint for a directory.
 * Each file in the directory contributes: relativePath + size + headTailHash.
 * Deterministic sorting guarantees identical hashes for identical directory structures and contents.
 */
async function computeFolderFingerprint(dirPath, options = {}, progressCallback = null) {
  const fileEntries = [];
  let totalBytes = 0;

  function walk(currentDir, relativePrefix = "") {
    let dirents;
    try {
      dirents = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const d of dirents) {
      if (options.cancelled) return;
      const full = path.join(currentDir, d.name);
      const rel = path.join(relativePrefix, d.name).replace(/\\/g, "/");

      if (d.isDirectory()) {
        walk(full, rel);
      } else if (d.isFile()) {
        try {
          const stat = fs.statSync(full);
          fileEntries.push({ fullPath: full, relPath: rel, size: stat.size });
          totalBytes += stat.size;
        } catch {}
      }
    }
  }

  walk(dirPath);

  if (fileEntries.length === 0) {
    return null; // Ignore empty directories
  }

  // Sort files deterministically by relative path
  fileEntries.sort((a, b) => a.relPath.localeCompare(b.relPath));

  // Compute fingerprints for each file
  const treeHasher = crypto.createHash("sha256");
  for (const entry of fileEntries) {
    if (options.cancelled) return null;
    let fastHash = "";
    try {
      fastHash = await computeHeadTailHash(entry.fullPath, entry.size);
    } catch {
      fastHash = "err_" + entry.size;
    }
    treeHasher.update(`${entry.relPath}:${entry.size}:${fastHash}\n`);
  }

  const merkleHash = treeHasher.digest("hex");

  return {
    dirPath,
    dirName: path.basename(dirPath),
    merkleHash,
    fileCount: fileEntries.length,
    totalBytes,
    sampleFiles: fileEntries.slice(0, 5).map(f => f.relPath)
  };
}

/**
 * Discovers subdirectories inside source folders and compares directory trees.
 */
async function findDuplicateFolders(rootFolders, options = {}, progressCallback = null) {
  const isCancelled = () => !!options.cancelled;
  const targetDirs = [];

  // Collect candidate directories: either root folders or their subdirectories
  for (const root of rootFolders) {
    if (isCancelled()) return { groups: [], cancelled: true };
    try {
      if (!fs.existsSync(root)) continue;
      targetDirs.push(root);

      const subdirs = fs.readdirSync(root, { withFileTypes: true });
      for (const s of subdirs) {
        if (s.isDirectory()) {
          targetDirs.push(path.join(root, s.name));
        }
      }
    } catch {}
  }

  if (progressCallback) {
    progressCallback({
      phase: "folder_fingerprinting",
      scanned: 0,
      total: targetDirs.length
    });
  }

  const folderFingerprints = [];
  let processed = 0;

  for (const dir of targetDirs) {
    if (isCancelled()) return { groups: [], cancelled: true };
    try {
      const fp = await computeFolderFingerprint(dir, options, progressCallback);
      if (fp && fp.fileCount > 1) { // Only directories with more than 1 file
        folderFingerprints.push(fp);
      }
    } catch {}

    processed++;
    if (progressCallback) {
      progressCallback({
        phase: "folder_fingerprinting",
        scanned: processed,
        total: targetDirs.length,
        currentFile: path.basename(dir)
      });
    }
  }

  // Group by Merkle Hash
  const hashGroups = new Map();
  for (const fp of folderFingerprints) {
    if (!hashGroups.has(fp.merkleHash)) {
      hashGroups.set(fp.merkleHash, []);
    }
    hashGroups.get(fp.merkleHash).push(fp);
  }

  const duplicateGroups = [];
  let groupIndex = 1;

  for (const [hash, group] of hashGroups.entries()) {
    if (group.length > 1) {
      // Eliminate subfolder containment duplicates (e.g. if parent is identical, do not double-report subfolder)
      const filtered = group.filter((item, idx) => {
        return !group.some((other, oIdx) => idx !== oIdx && item.dirPath.startsWith(other.dirPath + path.sep));
      });

      if (filtered.length < 2) continue;

      const singleSize = filtered[0].totalBytes;
      const wastedBytes = singleSize * (filtered.length - 1);

      duplicateGroups.push({
        id: "folder_" + groupIndex++,
        mode: "folder",
        merkleHash: hash,
        size: singleSize,
        wastedBytes,
        label: filtered[0].dirName,
        fileCount: filtered[0].fileCount,
        folders: filtered.map(f => ({
          folderPath: f.dirPath,
          folderName: f.dirName,
          fileCount: f.fileCount,
          totalBytes: f.totalBytes,
          sampleFiles: f.sampleFiles
        }))
      });
    }
  }

  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes);

  return { groups: duplicateGroups, cancelled: false };
}

module.exports = {
  computeFolderFingerprint,
  findDuplicateFolders
};
