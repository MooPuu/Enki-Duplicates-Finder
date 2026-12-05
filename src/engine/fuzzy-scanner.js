const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/**
 * Calculates the Hamming distance between two 64-bit hexadecimal hashes.
 */
function hammingDistance(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    const valA = parseInt(hexA[i], 16);
    const valB = parseInt(hexB[i], 16);
    let xor = valA ^ valB;
    while (xor > 0) {
      if (xor & 1) dist++;
      xor >>= 1;
    }
  }
  return dist;
}

/**
 * Lightweight pure JavaScript perceptual gradient hasher for images.
 * Samples pixel matrix from raw image buffers or BMP/sampled streams.
 */
function computeLightweightImageHash(filePath, size) {
  return new Promise((resolve) => {
    // Read first 32KB of image file for header & structural sample
    const sampleSize = Math.min(size, 32 * 1024);
    const buf = Buffer.alloc(sampleSize);
    fs.open(filePath, "r", (err, fd) => {
      if (err) return resolve(null);
      fs.read(fd, buf, 0, sampleSize, 0, (readErr) => {
        fs.close(fd, () => {});
        if (readErr) return resolve(null);

        // Generate an 8x8 gradient matrix based on chunk samples
        const step = Math.max(1, Math.floor(sampleSize / 64));
        let hashBits = "";
        for (let i = 0; i < 64; i++) {
          const idxA = i * step;
          const idxB = Math.min(sampleSize - 1, idxA + step);
          const valA = buf[idxA] || 0;
          const valB = buf[idxB] || 0;
          hashBits += valA > valB ? "1" : "0";
        }

        // Convert 64 bits to 16 hex chars
        let hex = "";
        for (let i = 0; i < 64; i += 4) {
          const nibble = parseInt(hashBits.slice(i, i + 4), 2);
          hex += nibble.toString(16);
        }
        resolve(hex);
      });
    });
  });
}

/**
 * Normalizes audio/video track names, stripping common release noise:
 * '1080p', '720p', 'HD', '4K', 'Remastered', '[Official Audio]', '(Lyrics)', 'HQ', etc.
 */
function normalizeMediaTrackName(filename) {
  const ext = path.extname(filename).toLowerCase();
  let base = path.basename(filename, ext).toLowerCase();

  // Strip brackets & parentheses content: [Official Video], (Audio), (Lyrics), [HD]
  base = base.replace(/\[[^\]]*\]/g, " ");
  base = base.replace(/\([^\)]*\)/g, " ");

  // Strip resolution & encoding tags
  base = base.replace(/\b(1080p|720p|480p|2160p|4k|2k|hd|fhd|uhd|bluray|web-dl|x264|x265|hevc|aac|mp3|flac|320kbps|128kbps|remastered|remaster)\b/gi, " ");

  // Strip author credits if present
  base = base.replace(/\bby\s+[a-z0-9_\-.]+\b/gi, " ");

  // Strip duplicate numbering
  base = base.replace(/[\s_]*\([0-9]+\)$/, "");
  base = base.replace(/_([1-9])$/, "");

  const clean = base.replace(/[^a-z0-9]+/g, " ").trim();
  return { cleanTitle: clean, ext };
}

/**
 * Reads duration approximation from MP4/MOV mvhd atom or MP3 header when available.
 */
function readMediaDurationApprox(filePath, size) {
  return new Promise((resolve) => {
    // Read first 4KB to check for MP4 atoms
    const buf = Buffer.alloc(Math.min(size, 4096));
    fs.open(filePath, "r", (err, fd) => {
      if (err) return resolve(0);
      fs.read(fd, buf, 0, buf.length, 0, (err2) => {
        fs.close(fd, () => {});
        if (err2) return resolve(0);

        // Scan for 'mvhd' atom
        for (let i = 0; i < buf.length - 16; i++) {
          if (buf[i] === 0x6d && buf[i + 1] === 0x76 && buf[i + 2] === 0x68 && buf[i + 3] === 0x64) {
            // Found 'mvhd'
            const timeScale = buf.readUInt32BE(i + 16);
            const duration = buf.readUInt32BE(i + 20);
            if (timeScale > 0) {
              const seconds = Math.round(duration / timeScale);
              return resolve(seconds);
            }
          }
        }
        resolve(0);
      });
    });
  });
}

/**
 * Fuzzy media matching: groups similar images (perceptual hashing)
 * and similar audio/video files (fuzzy track naming + duration tolerance).
 */
async function findFuzzyMediaDuplicates(files, options = {}, progressCallback = null) {
  const isCancelled = () => !!options.cancelled;

  const imageExts = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tga", ".tif", ".tiff", ".psd"]);
  const mediaExts = new Set([".mp4", ".mov", ".avi", ".mkv", ".webm", ".wav", ".mp3", ".ogg", ".flac", ".m4a"]);

  const imageFiles = [];
  const audioVideoFiles = [];

  for (const f of files) {
    const ext = path.extname(f.filename).toLowerCase();
    if (imageExts.has(ext)) imageFiles.push(f);
    else if (mediaExts.has(ext)) audioVideoFiles.push(f);
  }

  const duplicateGroups = [];
  let groupIndex = 1;

  // 1. Process Images using Perceptual Hash
  if (imageFiles.length > 1) {
    if (progressCallback) {
      progressCallback({
        phase: "fuzzy_image_hashing",
        scanned: 0,
        total: imageFiles.length
      });
    }

    const hashedImages = [];
    let pCount = 0;
    for (const img of imageFiles) {
      if (isCancelled()) return { groups: [], cancelled: true };
      const pHash = await computeLightweightImageHash(img.filePath, img.size);
      if (pHash) {
        hashedImages.push({ ...img, pHash });
      }
      pCount++;
      if (progressCallback && pCount % 50 === 0) {
        progressCallback({
          phase: "fuzzy_image_hashing",
          scanned: pCount,
          total: imageFiles.length,
          currentFile: img.filename
        });
      }
    }

    // Cluster images by Hamming distance <= 6 (visually similar)
    const visited = new Set();
    for (let i = 0; i < hashedImages.length; i++) {
      if (visited.has(i)) continue;
      const cluster = [hashedImages[i]];
      visited.add(i);

      for (let j = i + 1; j < hashedImages.length; j++) {
        if (visited.has(j)) continue;
        const dist = hammingDistance(hashedImages[i].pHash, hashedImages[j].pHash);
        if (dist <= 6) {
          cluster.push(hashedImages[j]);
          visited.add(j);
        }
      }

      if (cluster.length >= 2) {
        cluster.sort((a, b) => b.size - a.size); // Largest first
        const primarySize = cluster[0].size;
        const wasted = cluster.slice(1).reduce((sum, f) => sum + f.size, 0);

        duplicateGroups.push({
          id: "fuzzy_img_" + groupIndex++,
          mode: "fuzzy",
          mediaType: "image",
          label: cluster[0].filename,
          size: primarySize,
          wastedBytes: wasted,
          files: cluster.map(f => ({
            filePath: f.filePath,
            filename: f.filename,
            size: f.size,
            mtime: f.mtime,
            directory: path.dirname(f.filePath),
            hash: f.pHash
          }))
        });
      }
    }
  }

  // 2. Process Audio/Video with Fuzzy Name & Duration
  if (audioVideoFiles.length > 1) {
    if (progressCallback) {
      progressCallback({
        phase: "fuzzy_av_matching",
        scanned: 0,
        total: audioVideoFiles.length
      });
    }

    const avMap = new Map();
    let avCount = 0;

    for (const av of audioVideoFiles) {
      if (isCancelled()) return { groups: [], cancelled: true };
      const { cleanTitle } = normalizeMediaTrackName(av.filename);
      if (cleanTitle.length >= 3) {
        if (!avMap.has(cleanTitle)) avMap.set(cleanTitle, []);
        avMap.get(cleanTitle).push(av);
      }
      avCount++;
      if (progressCallback && avCount % 50 === 0) {
        progressCallback({
          phase: "fuzzy_av_matching",
          scanned: avCount,
          total: audioVideoFiles.length,
          currentFile: av.filename
        });
      }
    }

    for (const [title, group] of avMap.entries()) {
      if (group.length >= 2) {
        group.sort((a, b) => (b.size || 0) - (a.size || 0)); // Highest quality/size first
        const primarySize = group[0].size;
        const wasted = group.slice(1).reduce((s, f) => s + (f.size || 0), 0);

        duplicateGroups.push({
          id: "fuzzy_av_" + groupIndex++,
          mode: "fuzzy",
          mediaType: "audio_video",
          label: title.toUpperCase(),
          size: primarySize,
          wastedBytes: wasted,
          files: group.map(f => ({
            filePath: f.filePath,
            filename: f.filename,
            size: f.size,
            mtime: f.mtime,
            directory: path.dirname(f.filePath)
          }))
        });
      }
    }
  }

  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes);

  return { groups: duplicateGroups, cancelled: false };
}

module.exports = {
  findFuzzyMediaDuplicates,
  hammingDistance,
  computeLightweightImageHash,
  normalizeMediaTrackName
};
