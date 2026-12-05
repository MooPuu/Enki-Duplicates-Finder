const fs = require('fs');

function render(type, props, ...children) {
  let attrs = '';
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === 'key' || k === 'ref') continue;
      let attrName = k.replace(/([A-Z])/g, '-$1').toLowerCase();
      if (attrName === 'view-box') attrName = 'viewBox';
      if (attrName === 'fill-rule') attrName = 'fill-rule';
      if (attrName === 'clip-rule') attrName = 'clip-rule';
      attrs += ` ${attrName}="${v}"`;
    }
  }
  const inner = children.flat().filter(Boolean).map(c => typeof c === 'string' ? c : c).join('');
  return `<${type}${attrs}>${inner}</${type}>`;
}

global.React = {
  createElement: render,
  forwardRef: fn => fn
};

const icons = [
  'MagnifyingGlassIcon',
  'ChartPieIcon',
  'AdjustmentsHorizontalIcon',
  'SparklesIcon',
  'Cog6ToothIcon',
  'InformationCircleIcon',
  'FolderPlusIcon',
  'TrashIcon',
  'ShieldCheckIcon',
  'CpuChipIcon',
  'RectangleStackIcon',
  'FolderIcon',
  'FolderOpenIcon',
  'PhotoIcon',
  'PlayIcon',
  'StopIcon',
  'LinkIcon',
  'ArrowDownTrayIcon',
  'ClockIcon',
  'ArchiveBoxIcon',
  'ScaleIcon',
  'CheckCircleIcon',
  'MinusCircleIcon',
  'XMarkIcon'
];

const res = {};
for (const name of icons) {
  const Comp = require('../node_modules/@heroicons/react/24/solid/' + name);
  const out = Comp({});
  res[name] = out;
}

fs.writeFileSync('scripts/heroicons-solid.json', JSON.stringify(res, null, 2));
console.log('Successfully generated heroicons-solid.json with', Object.keys(res).length, 'icons.');
