const path = require("path");

const EXTENSION_FAMILIES = {
  // Archives & Compressed Packages
  ".rar": "archive",
  ".zip": "archive",
  ".7z": "archive",
  ".tar": "archive",
  ".gz": "archive",
  ".bz2": "archive",
  ".xz": "archive",
  ".tgz": "archive",
  ".iso": "archive",

  // Documents & Manuals
  ".pdf": "document",
  ".doc": "document",
  ".docx": "document",
  ".txt": "document",
  ".rtf": "document",
  ".md": "document",
  ".chm": "document",
  ".epub": "document",
  ".mobi": "document",

  // 3D Models
  ".fbx": "3d",
  ".obj": "3d",
  ".blend": "3d",
  ".gltf": "3d",
  ".glb": "3d",
  ".dae": "3d",
  ".max": "3d",
  ".c4d": "3d",
  ".ma": "3d",
  ".mb": "3d",
  ".usd": "3d",
  ".usda": "3d",
  ".usdc": "3d",
  ".usdz": "3d",
  ".stl": "3d",

  // Textures & Images
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".tga": "image",
  ".tif": "image",
  ".tiff": "image",
  ".exr": "image",
  ".hdr": "image",
  ".psd": "image",
  ".bmp": "image",
  ".webp": "image",
  ".svg": "image",
  ".ico": "image",

  // Audio
  ".wav": "audio",
  ".mp3": "audio",
  ".ogg": "audio",
  ".flac": "audio",
  ".aif": "audio",
  ".aiff": "audio",
  ".m4a": "audio",
  ".aac": "audio",

  // Video
  ".mp4": "video",
  ".mov": "video",
  ".avi": "video",
  ".mkv": "video",
  ".webm": "video",
  ".flv": "video",
  ".wmv": "video",

  // Engine Binaries
  ".uasset": "uasset",
  ".umap": "umap",
  ".unitypackage": "unity",

  // Code / Plugins
  ".cpp": "code",
  ".h": "code",
  ".hpp": "code",
  ".cs": "code",
  ".py": "code",
  ".js": "code",
  ".ts": "code",
  ".uplugin": "plugin",
  ".uproject": "project"
};

function getFamily(ext) {
  ext = (ext || "").toLowerCase();
  if (/^\.(00[1-9]|0[1-9][0-9])$/i.test(ext)) return "archive";
  return EXTENSION_FAMILIES[ext] || "other";
}

/**
 * Normalizes filenames to detect revisions, versions, packaging variations,
 * and split archives.
 */
function normalizeSmartAsset(filename) {
  let ext = path.extname(filename).toLowerCase();
  let base = path.basename(filename, ext);

  // Multi-part split archive detection (.001, .002, or part1, part2)
  let isSplit = false;
  let splitIdx = 0;

  // Pattern A: .001, .002, .003
  if (/^\.(00[1-9]|0[1-9][0-9])$/i.test(ext)) {
    isSplit = true;
    splitIdx = parseInt(ext.slice(1), 10);
    const innerExt = path.extname(base).toLowerCase();
    if ([".rar", ".zip", ".7z", ".tar", ".7zip"].includes(innerExt)) {
      base = path.basename(base, innerExt);
    }
  }

  // Pattern B: .part01, _part1, -part002
  const partMatch = base.match(/[._\-\s]part0*([1-9][0-9]*)(_[0-9]+)?$/i);
  if (partMatch) {
    isSplit = true;
    splitIdx = parseInt(partMatch[1], 10);
    base = base.slice(0, partMatch.index);
  }

  // Strip duplicate download suffixes: ' (1)', ' (2)', '_1', '_2'
  base = base.replace(/[\s_]*\([0-9]+\)$/, "");
  base = base.replace(/_([1-9])$/, "");

  // Separate attached UE version markers: e.g. SystemUE51 -> System UE51
  base = base.replace(/([a-zA-Z])(UE\s*[0-9]+)/gi, "$1 $2");
  base = base.replace(/(UE\s*[0-9]+)([a-zA-Z])/gi, "$1 $2");

  // Strip author credits: 'by <Author>', '[Author]', '@Author'
  base = base.replace(/\bby\s+[a-zA-Z0-9_\-.]+\b/gi, " ");
  base = base.replace(/\[[a-zA-Z0-9_\-\s]+\]/g, " ");

  // Extract version if present for UI badge
  let version = "";
  const vMatch = base.match(/(?:[._\-\s]|^)(?:UE|v|version)?[._\-\s]*([0-9]+(?:\.[0-9]+)+|[0-9]+_[0-9]+)\+?(?:[._\-\s]|$)/i);
  if (vMatch) {
    version = vMatch[1].replace(/_/g, ".");
  }

  // Strip version patterns: UE5.1+, UE51, V4, v5.7, 5.3+, 5_3, etc.
  base = base.replace(/(?:^|[._\-\s])(?:UE\s*)[0-9]{2,3}(?:\+)?(?=[._\-\s]|$)/gi, " ");
  base = base.replace(/(?:^|[._\-\s])(?:UE|v|version)[._\-\s]*[0-9]+(?:\.[0-9]+)*\+?(?=[._\-\s]|$)/gi, " ");
  base = base.replace(/(?:^|[._\-\s])[0-9]+(?:\.[0-9]+)+\+?(?=[._\-\s]|$)/gi, " ");
  base = base.replace(/(?:^|[._\-\s])v[0-9]+(?=[._\-\s]|$)/gi, " ");

  // Strip packaging words: Template, Pack, Bundle, Asset, Project, Repack
  base = base.replace(/\b(template|pack|bundle|asset|assets|project|repack|collection)\b/gi, " ");

  // Normalized canonical title
  const title = base
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();

  const family = getFamily(ext);
  const label = title ? title.toUpperCase() : filename.toUpperCase();

  return {
    originalFilename: filename,
    title,
    version,
    isSplit,
    splitIdx,
    family,
    label,
    // Key groups by content family + normalized title.
    // If split archive, parts of DIFFERENT indexes are never false-grouped together;
    // only parts of the same index or non-split assets group together.
    groupKey: family + "::" + title + (isSplit ? "::part" + splitIdx : "")
  };
}

/**
 * Executes Smart Content & Version Matching.
 */
function findSmartDuplicates(files, options = {}, progressCallback = null) {
  const isCancelled = () => !!options.cancelled;
  const assetMap = new Map();

  let processed = 0;
  for (const file of files) {
    if (isCancelled()) return { groups: [], cancelled: true };

    const norm = normalizeSmartAsset(file.filename);
    if (!norm.title || norm.title.length < 3) continue;

    if (!assetMap.has(norm.groupKey)) {
      assetMap.set(norm.groupKey, {
        label: norm.label,
        title: norm.title,
        family: norm.family,
        isSplit: norm.isSplit,
        splitIdx: norm.splitIdx,
        files: []
      });
    }

    assetMap.get(norm.groupKey).files.push({
      ...file,
      version: norm.version,
      isSplit: norm.isSplit,
      splitIdx: norm.splitIdx
    });

    processed++;
    if (progressCallback && processed % 100 === 0) {
      progressCallback({
        phase: "smart_matching",
        scanned: processed,
        total: files.length,
        currentFile: file.filename
      });
    }
  }

  const duplicateGroups = [];
  let groupIndex = 1;

  for (const [, item] of assetMap) {
    if (isCancelled()) return { groups: [], cancelled: true };
    if (item.files.length < 2) continue;

    // Sort files by mtime ascending (oldest first, newest last)
    item.files.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));

    const totalBytes = item.files.reduce((sum, f) => sum + (f.size || 0), 0);
    // Preserving the newest file; all others count as reclaimable wasted bytes
    const newestFile = item.files[item.files.length - 1];
    const wastedBytes = totalBytes - newestFile.size;

    duplicateGroups.push({
      id: "smart_" + groupIndex++,
      mode: "smart",
      label: item.label + (item.isSplit ? ` (Part ${item.splitIdx})` : ""),
      family: item.family,
      isSplit: item.isSplit,
      size: newestFile.size,
      wastedBytes,
      files: item.files.map(f => ({
        filePath: f.filePath,
        filename: f.filename,
        size: f.size,
        mtime: f.mtime,
        version: f.version || "",
        directory: path.dirname(f.filePath),
        isSplit: f.isSplit,
        splitIdx: f.splitIdx
      }))
    });
  }

  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes);

  return { groups: duplicateGroups, cancelled: false };
}

module.exports = {
  findSmartDuplicates,
  normalizeSmartAsset,
  getFamily,
  EXTENSION_FAMILIES
};
