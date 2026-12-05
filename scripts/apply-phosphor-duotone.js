/**
 * Replaces all inline UI icons in src/index.html and src/renderer.js
 * with official Phosphor Icons Duotone (MIT FOSS) SVGs from @phosphor-icons/core.
 */
const fs = require("fs");
const path = require("path");

const DUOTONE_DIR = path.join(__dirname, "..", "node_modules", "@phosphor-icons", "core", "assets", "duotone");

function loadInner(name) {
  const file = path.join(DUOTONE_DIR, `${name}-duotone.svg`);
  const raw = fs.readFileSync(file, "utf8").trim();
  const m = raw.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
  if (!m) throw new Error("Failed to parse SVG: " + name);
  return m[1].trim();
}

function makeSvg(name, attrs = {}) {
  const inner = loadInner(name);
  const attrStr = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  return `<svg ${attrStr} viewBox="0 0 256 256" fill="currentColor">${inner}</svg>`;
}

// 1. Update src/index.html
const htmlPath = path.join(__dirname, "..", "src", "index.html");
let html = fs.readFileSync(htmlPath, "utf8");

// Ordered mapping of every icon <svg> in src/index.html (excluding .donut-svg)
const htmlIconPlan = [
  // Sidebar nav
  { match: /(<button class="nav-btn active" data-view="view-scan">\s*)<svg[\s\S]*?<\/svg>/, icon: "magnifying-glass", w: 18, h: 18 },
  { match: /(<button class="nav-btn" data-view="view-analytics">\s*)<svg[\s\S]*?<\/svg>/, icon: "chart-pie-slice", w: 18, h: 18 },
  { match: /(<button class="nav-btn" data-view="view-options">\s*)<svg[\s\S]*?<\/svg>/, icon: "sliders-horizontal", w: 18, h: 18 },
  { match: /(<button class="nav-btn" data-view="view-rules">\s*)<svg[\s\S]*?<\/svg>/, icon: "sparkle", w: 18, h: 18 },
  { match: /(<button class="nav-btn" data-view="view-settings">\s*)<svg[\s\S]*?<\/svg>/, icon: "gear-six", w: 18, h: 18 },
  { match: /(<button class="nav-btn" data-view="view-about">\s*)<svg[\s\S]*?<\/svg>/, icon: "info", w: 18, h: 18 },
  // Drop zone & staging buttons
  { match: /(<div class="drop-icon-pulse">\s*)<svg[\s\S]*?<\/svg>/, icon: "folder-plus", w: 28, h: 28 },
  { match: /(<button id="btn-scan-entire-pc"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "desktop", w: 15, h: 15 },
  { match: /(<button id="btn-select-drives"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "hard-drives", w: 15, h: 15 },
  { match: /(<button id="btn-add-folders"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "folder-simple-plus", w: 15, h: 15 },
  { match: /(<button id="btn-clear-folders"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "trash", w: 15, h: 15 },
  { match: /(<div class="master-info-side">\s*)<svg[\s\S]*?<\/svg>/, icon: "shield-check", w: 16, h: 16, style: "color:var(--ios-blue);flex-shrink:0;" },
  // Segmented scan mode pills
  { match: /(<button class="mode-pill active" data-mode="exact">\s*)<svg[\s\S]*?<\/svg>/, icon: "cpu", w: 16, h: 16 },
  { match: /(<button class="mode-pill" data-mode="smart">\s*)<svg[\s\S]*?<\/svg>/, icon: "stack", w: 16, h: 16 },
  { match: /(<button class="mode-pill" data-mode="folder">\s*)<svg[\s\S]*?<\/svg>/, icon: "folders", w: 16, h: 16 },
  { match: /(<button class="mode-pill" data-mode="fuzzy">\s*)<svg[\s\S]*?<\/svg>/, icon: "images", w: 16, h: 16 },
  // Filters toggle & Hero scan/cancel
  { match: /(<button id="btn-toggle-filters"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "faders", w: 14, h: 14 },
  { match: /(<div class="hero-scan-icon-wrap">\s*)<svg[\s\S]*?<\/svg>/, icon: "magnifying-glass", w: 22, h: 22 },
  { match: /(<button id="btn-cancel"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "stop-circle", w: 16, h: 16 },
  // Smart rules toolbar
  { match: /(<button id="rule-keep-newest"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "clock", w: 14, h: 14 },
  { match: /(<button id="rule-keep-oldest"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "archive", w: 14, h: 14 },
  { match: /(<button id="rule-keep-master"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "shield-check", w: 14, h: 14 },
  { match: /(<button id="rule-keep-largest"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "scales", w: 14, h: 14 },
  { match: /(<button id="btn-select-all"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "check-square", w: 14, h: 14 },
  { match: /(<button id="btn-deselect-all"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "x-square", w: 14, h: 14 },
  { match: /(<div class="search-input-wrap">\s*)<svg[\s\S]*?<\/svg>/, icon: "magnifying-glass", w: 14, h: 14 },
  // Cleanup & Export actions
  { match: /(<button id="btn-trash-selected"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "trash", w: 15, h: 15 },
  { match: /(<button id="btn-hardlink-selected"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "link", w: 15, h: 15 },
  { match: /(<button id="btn-export-csv"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "download-simple", w: 13, h: 13 },
  { match: /(<button id="btn-export-json"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "download-simple", w: 13, h: 13 },
  { match: /(<button id="btn-export-html"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "download-simple", w: 13, h: 13 },
  // Modals & FAB
  { match: /(<button id="modal-close"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "x", w: 14, h: 14 },
  { match: /(<button id="fab-scan"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "magnifying-glass", w: 26, h: 26, id: "fab-scan-icon" },
  { match: /(<div class="drive-modal-title">\s*)<svg[\s\S]*?<\/svg>/, icon: "hard-drives", w: 20, h: 20, style: "color:var(--ios-blue);" },
  { match: /(<button id="btn-close-drives-modal"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "x", w: 15, h: 15 },
];

let replacedHtml = 0;
for (const item of htmlIconPlan) {
  if (!item.match.test(html)) {
    throw new Error("Pattern not found in index.html for icon: " + item.icon);
  }
  const svg = makeSvg(item.icon, { id: item.id, width: item.w, height: item.h, style: item.style });
  html = html.replace(item.match, `$1${svg}`);
  replacedHtml++;
}
fs.writeFileSync(htmlPath, html, "utf8");
console.log(`Updated ${replacedHtml} Phosphor Duotone icons in src/index.html`);

// 2. Update src/renderer.js
const jsPath = path.join(__dirname, "..", "src", "renderer.js");
let js = fs.readFileSync(jsPath, "utf8");

const jsIconPlan = [
  { match: /(item\.innerHTML = `\s*)<svg[\s\S]*?<\/svg>/, icon: "folder", w: 14, h: 14, style: "color:var(--ios-blue);flex-shrink:0;" },
  { match: /(<button class="staged-chip-del"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "x", w: 12, h: 12 },
  { match: /(<div class="dup-col-name"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "folder", w: 14, h: 14, style: "color:var(--ios-blue);flex-shrink:0;" },
  { match: /(<button class="btn btn-sm btn-ghost btn-open-folder"[^>]*>\s*)<svg[\s\S]*?<\/svg>/, icon: "folder-open", w: 14, h: 14 },
  { match: /(<div class="drive-card-icon">\s*)<svg[\s\S]*?<\/svg>/, icon: "hard-drives", w: 22, h: 22 },
];

let replacedJs = 0;
for (const item of jsIconPlan) {
  if (!item.match.test(js)) {
    throw new Error("Pattern not found in renderer.js for icon: " + item.icon);
  }
  const svg = makeSvg(item.icon, { width: item.w, height: item.h, style: item.style });
  js = js.replace(item.match, `$1${svg}`);
  replacedJs++;
}

// Update FAB icon innerHTML swaps in updateFabState()
const stopInner = loadInner("stop-circle");
const searchInner = loadInner("magnifying-glass");
js = js.replace(
  /fabIcon\.innerHTML = `<path[^`]*`;\s*\n(\s*\}\s*\n\s*if \(tooltip\) tooltip\.textContent = t\("cancel"\))/,
  `fabIcon.innerHTML = \`${stopInner}\`;\n$1`
);
js = js.replace(
  /fabIcon\.innerHTML = `<path[^`]*`;\s*\n(\s*\}\s*\n\s*if \(tooltip\) tooltip\.textContent = t\("fab_tooltip"\))/,
  `fabIcon.innerHTML = \`${searchInner}\`;\n$1`
);

fs.writeFileSync(jsPath, js, "utf8");
console.log(`Updated ${replacedJs + 2} Phosphor Duotone icons in src/renderer.js`);
