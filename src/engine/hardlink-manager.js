const fs = require("fs");
const path = require("path");

/**
 * Checks if two paths are located on the same drive/volume.
 * NTFS Hardlinks are strictly valid only within the same volume.
 */
function areOnSameVolume(pathA, pathB) {
  try {
    const rootA = path.parse(path.resolve(pathA)).root.toUpperCase();
    const rootB = path.parse(path.resolve(pathB)).root.toUpperCase();
    if (rootA !== rootB) return false;

    const statA = fs.statSync(pathA);
    const statB = fs.statSync(pathB);
    return statA.dev === statB.dev;
  } catch {
    return false;
  }
}

/**
 * Safely replaces a duplicate target file with an NTFS hardlink pointing to masterPath.
 * Atomic backup and rollback ensures zero data loss if hardlinking fails.
 */
function replaceWithHardlink(masterPath, targetPath) {
  if (!fs.existsSync(masterPath)) {
    throw new Error(`Master reference file does not exist: ${masterPath}`);
  }
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Target file to replace does not exist: ${targetPath}`);
  }
  if (path.resolve(masterPath) === path.resolve(targetPath)) {
    throw new Error("Cannot hardlink a file to itself.");
  }
  if (!areOnSameVolume(masterPath, targetPath)) {
    throw new Error("NTFS Hardlinks can only be created between files on the SAME drive volume.");
  }

  const statMaster = fs.statSync(masterPath);
  const statTarget = fs.statSync(targetPath);

  if (statMaster.size !== statTarget.size) {
    throw new Error("File size mismatch. Hardlink replacement aborted for safety.");
  }

  // Backup target file temporarily
  const tempBackup = targetPath + `.__enkibak_${Date.now()}`;
  fs.renameSync(targetPath, tempBackup);

  try {
    // Create NTFS hardlink: targetPath now points directly to master file's MFT record
    fs.linkSync(masterPath, targetPath);

    // Hardlink established successfully; delete temporary backup
    fs.unlinkSync(tempBackup);

    return {
      success: true,
      masterPath,
      targetPath,
      freedBytes: statTarget.size
    };
  } catch (linkError) {
    // Rollback: restore original file from backup
    try {
      if (fs.existsSync(tempBackup)) {
        fs.renameSync(tempBackup, targetPath);
      }
    } catch {}
    throw new Error(`Failed to create hardlink: ${linkError.message}`);
  }
}

/**
 * Batch hardlink deduplication on verified duplicate groups.
 */
async function batchReplaceWithHardlinks(duplicateGroups) {
  let replacedCount = 0;
  let freedBytes = 0;
  const errors = [];
  const log = [];

  for (const group of duplicateGroups) {
    if (!group.files || group.files.length < 2) continue;

    // Master file is the first file (or designated keeper)
    const master = group.files[0];
    const duplicates = group.files.slice(1);

    for (const dup of duplicates) {
      try {
        const res = replaceWithHardlink(master.filePath, dup.filePath);
        replacedCount++;
        freedBytes += res.freedBytes;
        log.push(res);
      } catch (err) {
        errors.push({
          master: master.filePath,
          target: dup.filePath,
          error: err.message
        });
      }
    }
  }

  return {
    success: errors.length === 0,
    replacedCount,
    freedBytes,
    errors,
    log
  };
}

module.exports = {
  areOnSameVolume,
  replaceWithHardlink,
  batchReplaceWithHardlinks
};
