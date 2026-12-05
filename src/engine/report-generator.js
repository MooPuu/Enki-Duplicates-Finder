const fs = require("fs");
const path = require("path");

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}

function generateHtmlReport(scanResults, options = {}) {
  const { stats, groups, mode } = scanResults;
  const lang = options.language || "en";
  const isRtl = lang === "ar";
  const generatedAt = new Date().toLocaleString(isRtl ? "ar-SA" : "en-US");

  let svgLogo = "";
  try {
    const svgPath = path.join(__dirname, "..", "icon.svg");
    if (fs.existsSync(svgPath)) {
      svgLogo = fs.readFileSync(svgPath, "utf-8");
      // Scale down SVG if needed
      svgLogo = svgLogo.replace(/width="[0-9]+"/, 'width="48"').replace(/height="[0-9]+"/, 'height="48"');
    }
  } catch {}

  const rowsHtml = (groups || []).map((g, idx) => {
    const isFolder = g.mode === "folder";
    const items = isFolder ? g.folders : g.files;
    const itemsHtml = (items || []).map((item, i) => {
      const p = isFolder ? item.folderPath : item.filePath;
      const s = isFolder ? item.totalBytes : item.size;
      const d = item.mtime ? new Date(item.mtime).toLocaleDateString() : "";
      const isMaster = i === 0;
      return `
        <tr class="${isMaster ? 'master-row' : ''}">
          <td style="font-family:monospace;font-size:11px;">${p}</td>
          <td>${formatBytes(s)}</td>
          <td>${d}</td>
          <td><span class="badge ${isMaster ? 'badge-keep' : 'badge-dup'}">${isMaster ? (isRtl ? 'الأصلي' : 'Keep / Master') : (isRtl ? 'مكرر' : 'Duplicate')}</span></td>
        </tr>
      `;
    }).join("");

    return `
      <div class="group-box">
        <div class="group-header">
          <strong>${isRtl ? 'المجموعة' : 'Group'} ${idx + 1}: ${g.label || g.hash || ''}</strong>
          <span>${formatBytes(g.wastedBytes)} ${isRtl ? 'مساحة ضائعة' : 'wasted'}</span>
        </div>
        <table class="report-table">
          <thead>
            <tr>
              <th>${isRtl ? 'المسار' : 'Path'}</th>
              <th>${isRtl ? 'الحجم' : 'Size'}</th>
              <th>${isRtl ? 'التاريخ' : 'Date'}</th>
              <th>${isRtl ? 'الحالة' : 'Status'}</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>
      </div>
    `;
  }).join("");

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <title>Enki Duplicates Finder - Report</title>
  <style>
    :root {
      --bg: #0d1117;
      --card: #161b26;
      --border: rgba(255,255,255,0.08);
      --accent: #38bdf8;
      --text: #f0f4f8;
      --text-muted: #94a3b8;
      --danger: #f87171;
      --success: #34d399;
    }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      margin: 0;
      padding: 30px;
    }
    .header {
      border-bottom: 1px solid var(--border);
      padding-bottom: 20px;
      margin-bottom: 25px;
    }
    .header h1 {
      margin: 0 0 6px 0;
      color: var(--accent);
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 15px;
      margin-bottom: 30px;
    }
    .stat-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      text-align: center;
    }
    .stat-card .val {
      font-size: 24px;
      font-weight: bold;
      color: var(--accent);
      margin-bottom: 4px;
    }
    .stat-card .lbl {
      font-size: 12px;
      color: var(--text-muted);
    }
    .group-box {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      margin-bottom: 20px;
      overflow: hidden;
    }
    .group-header {
      background: rgba(255,255,255,0.03);
      padding: 12px 16px;
      display: flex;
      justify-content: space-between;
      border-bottom: 1px solid var(--border);
      font-size: 13px;
    }
    .report-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    .report-table th, .report-table td {
      padding: 8px 14px;
      border-bottom: 1px solid var(--border);
      text-align: inherit;
    }
    .report-table th {
      color: var(--text-muted);
      font-weight: 600;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 600;
    }
    .badge-keep {
      background: rgba(52, 211, 153, 0.15);
      color: var(--success);
    }
    .badge-dup {
      background: rgba(248, 113, 113, 0.15);
      color: var(--danger);
    }
  </style>
</head>
<body>
  <div class="header" style="display:flex;align-items:center;gap:16px;">
    <div style="flex-shrink:0;width:48px;height:48px;display:flex;align-items:center;justify-content:center;">
      ${svgLogo}
    </div>
    <div>
      <h1>Enki Duplicates Finder</h1>
      <div style="color:var(--text-muted);font-size:12px;">
        ${isRtl ? 'تقرير الفحص' : 'Scan Report'} · ${generatedAt} · Mode: <strong>${mode || 'Exact'}</strong>
      </div>
    </div>
  </div>

  <div class="stats-grid">
    <div class="stat-card">
      <div class="val">${stats.filesScanned || stats.foldersScanned || 0}</div>
      <div class="lbl">${isRtl ? 'العناصر المفحوصة' : 'Items Scanned'}</div>
    </div>
    <div class="stat-card">
      <div class="val">${stats.duplicateGroups || 0}</div>
      <div class="lbl">${isRtl ? 'مجموعات التكرار' : 'Duplicate Groups'}</div>
    </div>
    <div class="stat-card">
      <div class="val">${stats.totalDuplicates || 0}</div>
      <div class="lbl">${isRtl ? 'الملفات المكررة' : 'Duplicate Items'}</div>
    </div>
    <div class="stat-card">
      <div class="val" style="color:var(--danger);">${formatBytes(stats.wastedBytes || 0)}</div>
      <div class="lbl">${isRtl ? 'المساحة الضائعة' : 'Wasted Space'}</div>
    </div>
  </div>

  <div>
    ${rowsHtml}
  </div>
</body>
</html>`;
}

function generateCsvReport(scanResults) {
  const { groups } = scanResults;
  const rows = [];
  rows.push(["Group", "Type", "Status", "Filename / Label", "Path", "Size (Bytes)", "Modified Time", "Hash / Fingerprint"]);

  (groups || []).forEach((g, gIdx) => {
    const isFolder = g.mode === "folder";
    const items = isFolder ? g.folders : g.files;
    (items || []).forEach((item, iIdx) => {
      const p = isFolder ? item.folderPath : item.filePath;
      const fn = isFolder ? item.folderName : item.filename;
      const s = isFolder ? item.totalBytes : item.size;
      const m = item.mtime ? new Date(item.mtime).toISOString() : "";
      const h = item.hash || g.merkleHash || g.hash || "";
      const status = iIdx === 0 ? "Master" : "Duplicate";
      rows.push([gIdx + 1, g.mode, status, fn, p, s, m, h]);
    });
  });

  const csvBody = rows.map(r => r.map(col => {
    const str = String(col !== undefined && col !== null ? col : "").replace(/"/g, '""');
    return `"${str}"`;
  }).join(",")).join("\r\n");

  return "\uFEFF" + csvBody; // UTF-8 BOM
}

module.exports = {
  formatBytes,
  generateHtmlReport,
  generateCsvReport
};
