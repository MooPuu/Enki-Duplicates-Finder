const fs = require('fs');
const path = require('path');

const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'heroicons-map.json'), 'utf8'));

// 1. Update src/index.html
let html = fs.readFileSync('src/index.html', 'utf8');

// Replace Nav Scan icon
html = html.replace(
  /<button class="nav-btn active" data-view="view-scan">[\s\S]*?<span data-i18n="nav_scan">Scan & Clean<\/span>/,
  `<button class="nav-btn active" data-view="view-scan">\n        ${map.nav_scan}\n        <span data-i18n="nav_scan">Scan & Clean</span>`
);

// Replace Nav Analytics icon
html = html.replace(
  /<button class="nav-btn" data-view="view-analytics">[\s\S]*?<span data-i18n="nav_analytics">Visual Analytics<\/span>/,
  `<button class="nav-btn" data-view="view-analytics">\n        ${map.nav_analytics}\n        <span data-i18n="nav_analytics">Visual Analytics</span>`
);

// Replace Nav Options icon
html = html.replace(
  /<button class="nav-btn" data-view="view-options">[\s\S]*?<span data-i18n="nav_options">Options<\/span>/,
  `<button class="nav-btn" data-view="view-options">\n        ${map.nav_options}\n        <span data-i18n="nav_options">Options</span>`
);

// Replace Nav Rules icon
html = html.replace(
  /<button class="nav-btn" data-view="view-rules">[\s\S]*?<span data-i18n="nav_rules">Smart Rules<\/span>/,
  `<button class="nav-btn" data-view="view-rules">\n        ${map.nav_rules}\n        <span data-i18n="nav_rules">Smart Rules</span>`
);

// Replace Nav Settings icon
html = html.replace(
  /<button class="nav-btn" data-view="view-settings">[\s\S]*?<span data-i18n="nav_settings">Settings<\/span>/,
  `<button class="nav-btn" data-view="view-settings">\n        ${map.nav_settings}\n        <span data-i18n="nav_settings">Settings</span>`
);

// Replace Nav About icon
html = html.replace(
  /<button class="nav-btn" data-view="view-about">[\s\S]*?<span data-i18n="nav_about">About<\/span>/,
  `<button class="nav-btn" data-view="view-about">\n        ${map.nav_about}\n        <span data-i18n="nav_about">About</span>`
);

// Replace btn-add-folders icon
html = html.replace(
  /<button id="btn-add-folders" class="btn btn-sm btn-accent">[\s\S]*?<span data-i18n="add_folders">Add Folders<\/span>/,
  `<button id="btn-add-folders" class="btn btn-sm btn-accent">\n              ${map.add_folders}\n              <span data-i18n="add_folders">Add Folders</span>`
);

// Replace btn-clear-folders icon
html = html.replace(
  /<button id="btn-clear-folders" class="btn btn-sm btn-ghost" disabled>[\s\S]*?<span data-i18n="clear_all">Clear All<\/span>/,
  `<button id="btn-clear-folders" class="btn btn-sm btn-ghost" disabled>\n              ${map.clear_folders}\n              <span data-i18n="clear_all">Clear All</span>`
);

// Replace master-folder-path icon
html = html.replace(
  /<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var\(--accent\)"[\s\S]*?<\/svg>\s*<span style="font-size:11px;font-weight:600;color:var\(--text-secondary\);" data-i18n="master_folder_label">/,
  `${map.master_shield}\n            <span style="font-size:11px;font-weight:600;color:var(--text-secondary);" data-i18n="master_folder_label">`
);

// Replace Mode 1: Exact Binary
html = html.replace(
  /<button class="mode-pill active" data-mode="exact">[\s\S]*?<span data-i18n="mode_exact">Exact Binary<\/span>/,
  `<button class="mode-pill active" data-mode="exact">\n            ${map.mode_exact}\n            <span data-i18n="mode_exact">Exact Binary</span>`
);

// Replace Mode 2: Smart Content
html = html.replace(
  /<button class="mode-pill" data-mode="smart">[\s\S]*?<span data-i18n="mode_smart">Smart Content<\/span>/,
  `<button class="mode-pill" data-mode="smart">\n            ${map.mode_smart}\n            <span data-i18n="mode_smart">Smart Content</span>`
);

// Replace Mode 3: Folder Tree
html = html.replace(
  /<button class="mode-pill" data-mode="folder">[\s\S]*?<span data-i18n="mode_folder">Folder Tree<\/span>/,
  `<button class="mode-pill" data-mode="folder">\n            ${map.mode_folder}\n            <span data-i18n="mode_folder">Folder Tree</span>`
);

// Replace Mode 4: Similar Media
html = html.replace(
  /<button class="mode-pill" data-mode="fuzzy">[\s\S]*?<span data-i18n="mode_fuzzy">Similar Media<\/span>/,
  `<button class="mode-pill" data-mode="fuzzy">\n            ${map.mode_fuzzy}\n            <span data-i18n="mode_fuzzy">Similar Media</span>`
);

// Replace btn-scan
html = html.replace(
  /<button id="btn-scan" class="btn btn-accent" disabled>[\s\S]*?<span data-i18n="btn_start_scan">Start Duplicate Scan<\/span>/,
  `<button id="btn-scan" class="btn btn-accent" disabled>\n            ${map.action_scan}\n            <span data-i18n="btn_start_scan">Start Duplicate Scan</span>`
);

// Replace btn-cancel
html = html.replace(
  /<button id="btn-cancel" class="btn btn-danger" style="display:none;">[\s\S]*?<span data-i18n="btn_cancel_scan">Cancel<\/span>/,
  `<button id="btn-cancel" class="btn btn-danger" style="display:none;">\n            ${map.action_cancel}\n            <span data-i18n="btn_cancel_scan">Cancel</span>`
);

// Replace btn-trash-selected
html = html.replace(
  /<button id="btn-trash-selected" class="btn btn-danger" disabled>[\s\S]*?<span data-i18n="btn_trash_selected">Send to Native Recycle Bin<\/span>/,
  `<button id="btn-trash-selected" class="btn btn-danger" disabled>\n            ${map.action_trash}\n            <span data-i18n="btn_trash_selected">Send to Native Recycle Bin</span>`
);

// Replace btn-hardlink-selected
html = html.replace(
  /<button id="btn-hardlink-selected" class="btn btn-ghost" style="border-color:var\(--warning\);color:var\(--warning\);" disabled>[\s\S]*?<span data-i18n="btn_hardlink_selected">Replace with NTFS Hardlinks<\/span>/,
  `<button id="btn-hardlink-selected" class="btn btn-ghost" style="border-color:var(--warning);color:var(--warning);" disabled>\n            ${map.action_hardlink}\n            <span data-i18n="btn_hardlink_selected">Replace with NTFS Hardlinks</span>`
);

// Replace btn-export-csv, json, html
html = html.replace(
  /<button id="btn-export-csv" class="btn btn-sm btn-ghost" disabled>[\s\S]*?CSV\s*<\/button>/,
  `<button id="btn-export-csv" class="btn btn-sm btn-ghost" disabled>\n              ${map.action_export}\n              <span>CSV</span>\n            </button>`
);

html = html.replace(
  /<button id="btn-export-json" class="btn btn-sm btn-ghost" disabled>[\s\S]*?JSON\s*<\/button>/,
  `<button id="btn-export-json" class="btn btn-sm btn-ghost" disabled>\n              ${map.action_export}\n              <span>JSON</span>\n            </button>`
);

html = html.replace(
  /<button id="btn-export-html" class="btn btn-sm btn-ghost" disabled>[\s\S]*?HTML\s*<\/button>/,
  `<button id="btn-export-html" class="btn btn-sm btn-ghost" disabled>\n              ${map.action_export}\n              <span>HTML</span>\n            </button>`
);

// Enhance rule buttons with Heroicons Solid
html = html.replace(
  /<button id="rule-keep-newest" class="btn btn-sm btn-ghost" disabled data-i18n="rule_keep_newest">Keep Newest<\/button>/,
  `<button id="rule-keep-newest" class="btn btn-sm btn-ghost" disabled>${map.rule_newest}<span data-i18n="rule_keep_newest">Keep Newest</span></button>`
);

html = html.replace(
  /<button id="rule-keep-oldest" class="btn btn-sm btn-ghost" disabled data-i18n="rule_keep_oldest">Keep Oldest<\/button>/,
  `<button id="rule-keep-oldest" class="btn btn-sm btn-ghost" disabled>${map.rule_oldest}<span data-i18n="rule_keep_oldest">Keep Oldest</span></button>`
);

html = html.replace(
  /<button id="rule-keep-master" class="btn btn-sm btn-ghost" disabled data-i18n="rule_keep_master">Keep in Master<\/button>/,
  `<button id="rule-keep-master" class="btn btn-sm btn-ghost" disabled>${map.rule_master}<span data-i18n="rule_keep_master">Keep in Master</span></button>`
);

html = html.replace(
  /<button id="rule-keep-largest" class="btn btn-sm btn-ghost" disabled data-i18n="rule_keep_largest">Keep Largest<\/button>/,
  `<button id="rule-keep-largest" class="btn btn-sm btn-ghost" disabled>${map.rule_largest}<span data-i18n="rule_keep_largest">Keep Largest</span></button>`
);

html = html.replace(
  /<button id="btn-select-all" class="btn btn-sm btn-ghost" disabled data-i18n="select_all">Select All<\/button>/,
  `<button id="btn-select-all" class="btn btn-sm btn-ghost" disabled>${map.rule_select_all}<span data-i18n="select_all">Select All</span></button>`
);

html = html.replace(
  /<button id="btn-deselect-all" class="btn btn-sm btn-ghost" disabled data-i18n="deselect_all">Deselect All<\/button>/,
  `<button id="btn-deselect-all" class="btn btn-sm btn-ghost" disabled>${map.rule_deselect_all}<span data-i18n="deselect_all">Deselect All</span></button>`
);

// Replace modal-close button
html = html.replace(
  /<button id="modal-close" class="btn btn-sm btn-ghost">✕<\/button>/,
  `<button id="modal-close" class="btn btn-sm btn-ghost" aria-label="Close">${map.modal_close}</button>`
);

fs.writeFileSync('src/index.html', html, 'utf8');
console.log('src/index.html updated with Heroicons Solid!');
