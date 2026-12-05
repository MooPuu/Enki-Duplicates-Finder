const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HEAD_TAIL_CHUNK = 64 * 1024; // 64 KB

/**
 * Computes partial hash using the first 64KB and last 64KB + file size.
 * Fast Tier-2 collision rejection.
 */
function computeHeadTailHash(filePath, size) {
  return new Promise((resolve, reject) => {
    if (size <= HEAD_TAIL_CHUNK * 2) {
      // Small file: full MD5
      const hash = crypto.createHash("md5");
      const stream = fs.createReadStream(filePath);
      stream.on("data", chunk => hash.update(chunk));
      stream.on("end", () => resolve(hash.digest("hex")));
      stream.on("error", reject);
      return;
    }

    fs.open(filePath, "r", (err, fd) => {
      if (err) return reject(err);
      const headBuf = Buffer.alloc(HEAD_TAIL_CHUNK);
      const tailBuf = Buffer.alloc(HEAD_TAIL_CHUNK);
      const tailOffset = size - HEAD_TAIL_CHUNK;

      fs.read(fd, headBuf, 0, HEAD_TAIL_CHUNK, 0, (err1) => {
        if (err1) {
          fs.close(fd, () => {});
          return reject(err1);
        }
        fs.read(fd, tailBuf, 0, HEAD_TAIL_CHUNK, tailOffset, (err2) => {
          fs.close(fd, () => {});
          if (err2) return reject(err2);

          const hash = crypto.createHash("md5");
          hash.update(headBuf);
          hash.update(tailBuf);
          hash.update(String(size));
          resolve(hash.digest("hex"));
        });
      });
    });
  });
}

/**
 * Full streaming SHA-256 verification hash.
 * Guarantees 100% bit-for-bit duplicate detection with zero false positives.
 */
function computeFullSha256(filePath, onChunk) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath, { highWaterMark: 128 * 1024 });
    stream.on("data", chunk => {
      hash.update(chunk);
      if (onChunk) onChunk(chunk.length);
    });
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

/**
 * Exact Binary Duplicate Scanner (Tier 1: Size -> Tier 2: Head/Tail MD5 -> Tier 3: SHA-256)
 */
async function findExactDuplicates(files, options = {}, progressCallback = null) {
  const isCancelled = () => !!options.cancelled;

  // Tier 1: Group by exact byte size
  if (progressCallback) progressCallback({ phase: "tier1_size", scanned: 0, total: files.length });

  const sizeMap = new Map();
  for (const f of files) {
    if (isCancelled()) return { groups: [], cancelled: true };
    if (!f.size || f.size <= 0) continue;
    if (!sizeMap.has(f.size)) sizeMap.set(f.size, []);
    sizeMap.get(f.size).push(f);
  }

  // Filter out sizes with only 1 file
  const candidateSizeGroups = [];
  let potentialCandidateCount = 0;
  for (const [size, group] of sizeMap.entries()) {
    if (group.length > 1) {
      candidateSizeGroups.push({ size, files: group });
      potentialCandidateCount += group.length;
    }
  }

  if (progressCallback) {
    progressCallback({
      phase: "tier2_partial_hash",
      scanned: 0,
      total: potentialCandidateCount
    });
  }

  // Tier 2: Head/Tail partial hash
  let processedT2 = 0;
  const t2MatchedGroups = [];

  for (const { size, files: group } of candidateSizeGroups) {
    if (isCancelled()) return { groups: [], cancelled: true };

    const partialHashMap = new Map();
    for (const f of group) {
      if (isCancelled()) return { groups: [], cancelled: true };
      try {
        const pHash = await computeHeadTailHash(f.filePath, size);
        if (!partialHashMap.has(pHash)) partialHashMap.set(pHash, []);
        partialHashMap.get(pHash).push(f);
      } catch {
        // Skip unreadable files
      }
      processedT2++;
      if (progressCallback && processedT2 % 50 === 0) {
        progressCallback({
          phase: "tier2_partial_hash",
          scanned: processedT2,
          total: potentialCandidateCount,
          currentFile: f.filename
        });
      }
    }

    for (const [, pGroup] of partialHashMap) {
      if (pGroup.length > 1) {
        t2MatchedGroups.push(pGroup);
      }
    }
  }

  // Tier 3: Full SHA-256 streaming verification
  const t3CandidateCount = t2MatchedGroups.reduce((acc, g) => acc + g.length, 0);
  if (progressCallback) {
    progressCallback({
      phase: "tier3_sha256",
      scanned: 0,
      total: t3CandidateCount
    });
  }

  let processedT3 = 0;
  const duplicateGroups = [];

  for (const group of t2MatchedGroups) {
    if (isCancelled()) return { groups: [], cancelled: true };

    const fullHashMap = new Map();
    for (const f of group) {
      if (isCancelled()) return { groups: [], cancelled: true };
      try {
        const fullHash = await computeFullSha256(f.filePath);
        f.hash = fullHash;
        if (!fullHashMap.has(fullHash)) fullHashMap.set(fullHash, []);
        fullHashMap.get(fullHash).push(f);
      } catch {
        // Skip inaccessible files
      }
      processedT3++;
      if (progressCallback && processedT3 % 20 === 0) {
        progressCallback({
          phase: "tier3_sha256",
          scanned: processedT3,
          total: t3CandidateCount,
          currentFile: f.filename
        });
      }
    }

    for (const [hash, verifiedGroup] of fullHashMap) {
      if (verifiedGroup.length >= 2) {
        // Sort by mtime ascending (oldest first, newest last)
        verifiedGroup.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
        const fileSize = verifiedGroup[0].size;
        const wastedBytes = fileSize * (verifiedGroup.length - 1);

        duplicateGroups.push({
          id: "exact_" + hash.slice(0, 16),
          mode: "exact",
          hash,
          size: fileSize,
          wastedBytes,
          label: verifiedGroup[0].filename,
          files: verifiedGroup.map(f => ({
            filePath: f.filePath,
            filename: f.filename,
            size: f.size,
            mtime: f.mtime,
            directory: path.dirname(f.filePath),
            hash: f.hash
          }))
        });
      }
    }
  }

  // Sort groups by wasted bytes descending (highest disk recovery first)
  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes);

  return { groups: duplicateGroups, cancelled: false };
}

module.exports = {
  findExactDuplicates,
  computeHeadTailHash,
  computeFullSha256
};
