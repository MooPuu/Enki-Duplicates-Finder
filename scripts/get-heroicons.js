const fs = require('fs');
const path = require('path');

function getIcon(name, width, height, extraAttrs = '') {
  const filePath = path.join(__dirname, '..', 'node_modules', 'heroicons', '24', 'solid', `${name}.svg`);
  let content = fs.readFileSync(filePath, 'utf8');
  content = content.replace(/<\?xml.*?\?>/g, '').trim();
  content = content.replace(/<svg[^>]*>/, `<svg width="${width}" height="${height}" viewBox="0 0 24 24" fill="currentColor"${extraAttrs ? ' ' + extraAttrs : ''}>`);
  return content;
}

const icons = {
  // Sidebar
  nav_scan: getIcon('magnifying-glass', 16, 16),
  nav_analytics: getIcon('chart-pie', 16, 16),
  nav_options: getIcon('adjustments-horizontal', 16, 16),
  nav_rules: getIcon('sparkles', 16, 16),
  nav_settings: getIcon('cog-6-tooth', 16, 16),
  nav_about: getIcon('information-circle', 16, 16),

  // Folders card
  add_folders: getIcon('folder-plus', 14, 14),
  clear_folders: getIcon('trash', 14, 14),
  master_shield: getIcon('shield-check', 14, 14, 'style="color:var(--accent);"'),
  clear_x: getIcon('x-mark', 12, 12),

  // Modes
  mode_exact: getIcon('cpu-chip', 15, 15),
  mode_smart: getIcon('square-3-stack-3d', 15, 15),
  mode_folder: getIcon('folder', 15, 15),
  mode_fuzzy: getIcon('photo', 15, 15),

  // Actions
  action_scan: getIcon('play', 15, 15),
  action_cancel: getIcon('stop', 15, 15),
  action_trash: getIcon('trash', 15, 15),
  action_hardlink: getIcon('link', 15, 15),
  action_export: getIcon('arrow-down-tray', 13, 13),

  // Table rules
  rule_newest: getIcon('clock', 12, 12),
  rule_oldest: getIcon('archive-box', 12, 12),
  rule_master: getIcon('shield-check', 12, 12),
  rule_largest: getIcon('scale', 12, 12),
  rule_select_all: getIcon('check-circle', 12, 12),
  rule_deselect_all: getIcon('minus-circle', 12, 12),

  // Row actions
  folder_open: getIcon('folder-open', 14, 14),
  modal_close: getIcon('x-mark', 14, 14),
  remove_item: getIcon('x-mark', 11, 11)
};

fs.writeFileSync(path.join(__dirname, 'heroicons-map.json'), JSON.stringify(icons, null, 2));
console.log('Saved heroicons-map.json successfully!');
