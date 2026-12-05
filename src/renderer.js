/**
 * Enki Duplicates Finder - renderer.js
 * High-performance virtual scrolling, interactive SVG charts,
 * smart selection rules, live worker event handling, and bilingual UI.
 */

(() => {
  // ── State ─────────────────────────────────────────────────────────────────
  let i18n = {};
  let prefs = { theme: "dark", language: "en" };
  let sourceFolders = [];
  let masterFolder = null;
  let scanResults = null;
  let flatDisplayRows = []; // Flattened rows for virtual scroller
  let isScanning = false;

  const ROW_HEIGHT = 34; // High-density row height
  const BUFFER_COUNT = 15; // Extra rows above and below viewport

  // ── DOM Elements ──────────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const elViewport = $("#virtual-viewport");
  const elContent = $("#virtual-content");
  const elProgressBar = $("#progress-container");
  const elProgressFill = $("#progress-bar-fill");
  const elProgressPhase = $("#progress-phase");
  const elProgressCounter = $("#progress-counter");
  const elProgressFile = $("#progress-file");

  // ── Utilities ─────────────────────────────────────────────────────────────
  function t(key) {
    const lang = prefs.language || "en";
    return (i18n[lang] && i18n[lang][key]) || (i18n.en && i18n.en[key]) || key;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  }

  function showToast(message, type = "success") {
    const container = $("#toast-container");
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 250);
    }, 3500);
  }

  // ── Localization & Theme ──────────────────────────────────────────────────
  async function initApp() {
    // Ensure window.api is polyfilled for Tauri v2 native environment
    if (!window.api && (window.__TAURI__ || window.__TAURI_INTERNALS__)) {
      const tauri = window.__TAURI__ || {};
      const core = tauri.core || window.__TAURI_INTERNALS__ || {};
      const event = tauri.event || {};

      const safeInvoke = async (cmd, args = {}) => {
        if (core.invoke) return await core.invoke(cmd, args);
        if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
          return await window.__TAURI_INTERNALS__.invoke(cmd, args);
        }
        console.warn("No invoke function found for command:", cmd);
      };

      const safeListen = async (eventName, callback) => {
        if (event.listen) {
          return await event.listen(eventName, (e) => callback(e.payload));
        }
        if (window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen) {
          return await window.__TAURI__.event.listen(eventName, (e) => callback(e.payload));
        }
        console.warn("No listen function found for event:", eventName);
      };

      window.api = {
        getI18n: async () => {
          try {
            const res = await fetch("i18n.json");
            return await res.json();
          } catch {
            return {};
          }
        },
        getPrefs: async () => {
          const saved = localStorage.getItem("enki_prefs");
          return saved ? JSON.parse(saved) : { theme: "dark", language: "en" };
        },
        savePrefs: async (p) => {
          localStorage.setItem("enki_prefs", JSON.stringify(p));
        },
        getDrives: async () => {
          return await safeInvoke("get_system_drives");
        },
        selectSourceFolders: async () => {
          if (window.__TAURI__ && window.__TAURI__.dialog) {
            const res = await window.__TAURI__.dialog.open({ directory: true, multiple: true });
            if (!res) return [];
            return Array.isArray(res) ? res : [res];
          }
          return [];
        },
        selectMasterFolder: async () => {
          if (window.__TAURI__ && window.__TAURI__.dialog) {
            const res = await window.__TAURI__.dialog.open({ directory: true, multiple: false });
            return res ? (Array.isArray(res) ? res[0] : res) : null;
          }
          return null;
        },
        startScan: async (payload) => {
          return await safeInvoke("start_scan", { folders: payload.folders, options: payload.options });
        },
        cancelScan: async () => {
          return await safeInvoke("cancel_scan");
        },
        trashItems: async (paths) => {
          return await safeInvoke("trash_items", { paths });
        },
        hardlinkItems: async (groups) => {
          const formatted = groups.map((g) => ({
            master: g.files[0].filePath,
            targets: g.files.slice(1).map((f) => f.filePath)
          }));
          return await safeInvoke("hardlink_items", { groups: formatted });
        },
        openFolder: (p) => {
          safeInvoke("open_folder", { path: p });
        },
        openInExplorer: (p) => {
          safeInvoke("reveal_in_explorer", { path: p });
        },
        exportReport: (payload) => {
          exportReportToFile(payload.format, payload.results);
        },
        onScanProgress: (callback) => {
          safeListen("scan-progress", callback);
        },
        onScanDone: (callback) => {
          safeListen("scan-done", callback);
        },
        onScanError: (callback) => {
          safeListen("scan-error", callback);
        }
      };
    }

    try {
      if (window.api && window.api.getI18n) {
        i18n = await window.api.getI18n();
      } else {
        const res = await fetch("i18n.json");
        i18n = await res.json();
      }
    } catch {
      i18n = {};
    }

    try {
      if (window.api && window.api.getPrefs) {
        prefs = await window.api.getPrefs();
      } else {
        const saved = localStorage.getItem("enki_prefs");
        if (saved) prefs = JSON.parse(saved);
      }
    } catch {}

    applyTheme(prefs.theme || "dark");
    applyLanguage(prefs.language || "en");
    setupEventListeners();
    setupWorkerListeners();
  }

  function saveAppPrefs() {
    try {
      if (window.api && window.api.savePrefs) {
        window.api.savePrefs(prefs);
      } else {
        localStorage.setItem("enki_prefs", JSON.stringify(prefs));
      }
    } catch {}
  }

  const ICON_SUN_DUOTONE = `<path d="M184,128a56,56,0,1,1-56-56A56,56,0,0,1,184,128Z" opacity="0.2"/><path d="M120,40V16a8,8,0,0,1,16,0V40a8,8,0,0,1-16,0Zm72,88a64,64,0,1,1-64-64A64.07,64.07,0,0,1,192,128Zm-16,0a48,48,0,1,0-48,48A48.05,48.05,0,0,0,176,128ZM58.34,69.66A8,8,0,0,0,69.66,58.34l-16-16A8,8,0,0,0,42.34,53.66Zm0,116.68-16,16a8,8,0,0,0,11.32,11.32l16-16a8,8,0,0,0-11.32-11.32ZM192,72a8,8,0,0,0,5.66-2.34l16-16a8,8,0,0,0-11.32-11.32l-16,16A8,8,0,0,0,192,72Zm5.66,114.34a8,8,0,0,0-11.32,11.32l16,16a8,8,0,0,0,11.32-11.32ZM48,128a8,8,0,0,0-8-8H16a8,8,0,0,0,0,16H40A8,8,0,0,0,48,128Zm80,80a8,8,0,0,0-8,8v24a8,8,0,0,0,16,0V216A8,8,0,0,0,128,208Zm112-88H216a8,8,0,0,0,0,16h24a8,8,0,0,0,0-16Z"/>`;
  const ICON_MOON_DUOTONE = `<path d="M210.69,158.18A88,88,0,1,1,97.82,45.31,96.08,96.08,0,0,0,192,160,96.78,96.78,0,0,0,210.69,158.18Z" opacity="0.2"/><path d="M240,96a8,8,0,0,1-8,8H216v16a8,8,0,0,1-16,0V104H184a8,8,0,0,1,0-16h16V72a8,8,0,0,1,16,0V88h16A8,8,0,0,1,240,96ZM144,56h8v8a8,8,0,0,0,16,0V56h8a8,8,0,0,0,0-16h-8V32a8,8,0,0,0-16,0v8h-8a8,8,0,0,0,0,16Zm72.77,97a8,8,0,0,1,1.43,8A96,96,0,1,1,95.07,37.8a8,8,0,0,1,10.6,9.06A88.07,88.07,0,0,0,209.14,150.33,8,8,0,0,1,216.77,153Zm-19.39,14.88c-1.79.09-3.59.14-5.38.14A104.11,104.11,0,0,1,88,64c0-1.79,0-3.59.14-5.38A80,80,0,1,0,197.38,167.86Z"/>`;

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const sel = $("#select-theme");
    if (sel) sel.value = theme;
    const icon = $("#quick-theme-icon");
    const btn = $("#btn-quick-theme");
    const isLight = theme === "light";
    if (icon) icon.innerHTML = isLight ? ICON_MOON_DUOTONE : ICON_SUN_DUOTONE;
    if (btn) btn.title = isLight ? "Switch to Dark Theme" : "Switch to Light Theme";
  }

  function applyLanguage(lang) {
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    const sel = $("#select-lang");
    if (sel) sel.value = lang;
    const quickLangLbl = $("#quick-lang-label");
    if (quickLangLbl) quickLangLbl.textContent = lang === "ar" ? "عربي" : "EN";

    // Apply i18n text
    $$("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      el.textContent = t(key);
    });

    // Apply placeholders
    $$("[data-i18n-ph]").forEach((el) => {
      const key = el.getAttribute("data-i18n-ph");
      el.placeholder = t(key);
    });

    // Apply titles & tooltips
    $$("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      el.setAttribute("title", t(key));
    });

    updateModeDescription();
    if (scanResults) renderAnalyticsCharts(scanResults);
  }

  function updateModeDescription() {
    const mode = $("#select-mode").value;
    const descEl = $("#mode-description");
    if (descEl) {
      descEl.textContent = t(`mode_${mode}_desc`);
    }
  }

  // ── Source & Master Folder Management ─────────────────────────────────────
  function renderFolderList() {
    const container = $("#folder-list");
    container.innerHTML = "";

    const scanBtn = $("#btn-scan");
    const scanSub = $("#hero-scan-sub");

    if (sourceFolders.length === 0) {
      container.innerHTML = `<div style="color:var(--text-muted);font-size:11.5px;padding:4px 0;">${t("no_folders_added")}</div>`;
      $("#btn-clear-folders").disabled = true;
      if (scanBtn) scanBtn.disabled = true;
      if (scanSub) scanSub.textContent = t("scan_ready_sub");
      return;
    }

    $("#btn-clear-folders").disabled = false;
    if (scanBtn) scanBtn.disabled = isScanning;
    if (scanSub) {
      scanSub.textContent = `${sourceFolders.length} ${t("scan_folders_ready")}`;
    }

    sourceFolders.forEach((folder, idx) => {
      const item = document.createElement("div");
      item.className = "staged-chip";
      item.innerHTML = `
        <svg width="14" height="14" style="color:var(--ios-blue);flex-shrink:0;" viewBox="0 0 256 256" fill="currentColor"><path d="M128,80H32V56a8,8,0,0,1,8-8H92.69a8,8,0,0,1,5.65,2.34Z" opacity="0.2"/><path d="M216,72H131.31L104,44.69A15.86,15.86,0,0,0,92.69,40H40A16,16,0,0,0,24,56V200.62A15.4,15.4,0,0,0,39.38,216H216.89A15.13,15.13,0,0,0,232,200.89V88A16,16,0,0,0,216,72ZM92.69,56l16,16H40V56ZM216,200H40V88H216Z"/></svg>
        <span class="staged-chip-name" title="${folder}">${folder}</span>
        <button class="staged-chip-del" data-del-idx="${idx}" aria-label="Remove">
          <svg width="12" height="12" viewBox="0 0 256 256" fill="currentColor"><path d="M216,56V200a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V56A16,16,0,0,1,56,40H200A16,16,0,0,1,216,56Z" opacity="0.2"/><path d="M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z"/></svg>
        </button>
      `;
      item.querySelector("button").addEventListener("click", () => {
        sourceFolders.splice(idx, 1);
        renderFolderList();
      });
      container.appendChild(item);
    });
  }

  function updateMasterFolderDisplay() {
    const pathEl = $("#master-folder-path");
    const clearBtn = $("#btn-clear-master");
    if (masterFolder) {
      pathEl.textContent = masterFolder;
      pathEl.title = masterFolder;
      clearBtn.style.display = "inline-flex";
    } else {
      pathEl.textContent = t("no_master");
      clearBtn.style.display = "none";
    }
  }

  // ── Native Bridge (Tauri v2 + Electron / Web) ───────────────────────────
  async function chooseFolders() {
    if (window.__TAURI__ && window.__TAURI__.dialog) {
      const res = await window.__TAURI__.dialog.open({ directory: true, multiple: true });
      if (!res) return [];
      return Array.isArray(res) ? res : [res];
    } else if (window.api && window.api.selectSourceFolders) {
      return await window.api.selectSourceFolders();
    }
    return [];
  }

  async function chooseMasterFolder() {
    if (window.__TAURI__ && window.__TAURI__.dialog) {
      const res = await window.__TAURI__.dialog.open({ directory: true, multiple: false });
      return res ? (Array.isArray(res) ? res[0] : res) : null;
    } else if (window.api && window.api.selectMasterFolder) {
      return await window.api.selectMasterFolder();
    }
    return null;
  }

  async function trashSelected(paths) {
    if (window.__TAURI__ && window.__TAURI__.core) {
      return await window.__TAURI__.core.invoke("trash_items", { paths });
    } else if (window.api && window.api.trashItems) {
      return await window.api.trashItems(paths);
    }
    return { trashed: 0, errors: [] };
  }

  async function hardlinkSelected(groups) {
    if (window.__TAURI__ && window.__TAURI__.core) {
      const formatted = groups.map((g) => ({
        master: g.files[0].filePath,
        targets: g.files.slice(1).map((f) => f.filePath)
      }));
      return await window.__TAURI__.core.invoke("hardlink_items", { groups: formatted });
    } else if (window.api && window.api.hardlinkItems) {
      return await window.api.hardlinkItems(groups);
    }
    return { replacedCount: 0, freedBytes: 0, errors: [] };
  }

  function openTargetFolder(p) {
    if (window.__TAURI__ && window.__TAURI__.core) {
      window.__TAURI__.core.invoke("open_folder", { path: p });
    } else if (window.api && window.api.openFolder) {
      window.api.openFolder(p);
    }
  }

  function openMediaPreview(item) {
    const modal = $("#media-modal");
    const modalTitle = $("#modal-title");
    const modalBody = $("#modal-body");
    if (!modal || !modalBody) return;

    modalTitle.textContent = item.filename || item.folderName || "Preview";
    const src = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.convertFileSrc
      ? window.__TAURI__.core.convertFileSrc(item.filePath)
      : (item.filePath ? `file:///${item.filePath.replace(/\\/g, "/")}` : "");

    modalBody.innerHTML = `<img src="${src}" alt="Preview" style="max-width:80vw;max-height:75vh;border-radius:6px;object-fit:contain;box-shadow:0 10px 30px rgba(0,0,0,0.5);">`;
    modal.style.display = "flex";
  }

  // ── High-Performance Virtual Scroller ─────────────────────────────────────
  function buildFlatDisplayRows(query = "") {
    flatDisplayRows = [];
    if (!scanResults || !scanResults.groups || scanResults.groups.length === 0) {
      return;
    }

    const lowerQ = query.trim().toLowerCase();
    const isFolderMode = scanResults.mode === "folder";

    scanResults.groups.forEach((group, gIdx) => {
      const items = isFolderMode ? group.folders : group.files;
      const matchedItems = lowerQ
        ? items.filter((it) => {
            const p = isFolderMode ? it.folderPath : it.filePath;
            const n = isFolderMode ? it.folderName : it.filename;
            const h = group.merkleHash || group.hash || "";
            const cat = it.family || "";
            return p.toLowerCase().includes(lowerQ) || n.toLowerCase().includes(lowerQ) || h.toLowerCase().includes(lowerQ) || cat.toLowerCase().includes(lowerQ);
          })
        : items;

      if (matchedItems.length === 0) return;

      // Group Header Row
      flatDisplayRows.push({
        type: "header",
        groupIndex: gIdx,
        group,
        label: group.label || group.merkleHash || group.hash || `Group ${gIdx + 1}`,
        wastedBytes: group.wastedBytes,
        count: matchedItems.length,
        isFolderMode
      });

      // Child Item Rows
      matchedItems.forEach((item, itemIdx) => {
        flatDisplayRows.push({
          type: "item",
          groupIndex: gIdx,
          itemIndex: itemIdx,
          group,
          item,
          isFolderMode
        });
      });
    });
  }

  function renderVirtualWindow() {
    if (flatDisplayRows.length === 0) {
      elContent.style.height = "0px";
      elContent.innerHTML = `<div id="no-results-placeholder" style="padding:40px;text-align:center;color:var(--text-muted);">${
        scanResults ? t("no_duplicates_found") : t("status_ready")
      }</div>`;
      return;
    }

    const totalHeight = flatDisplayRows.length * ROW_HEIGHT;
    elContent.style.height = `${totalHeight}px`;

    const scrollTop = elViewport.scrollTop;
    const viewportHeight = elViewport.clientHeight || 400;

    const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - BUFFER_COUNT);
    const endIndex = Math.min(flatDisplayRows.length, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + BUFFER_COUNT);

    let html = "";
    for (let i = startIndex; i < endIndex; i++) {
      const row = flatDisplayRows[i];
      const topPx = i * ROW_HEIGHT;

      if (row.type === "header") {
        html += `
          <div class="dup-row group-header" style="position:absolute;top:${topPx}px;left:0;right:0;height:${ROW_HEIGHT}px;">
            <div class="dup-col-cb"></div>
            <div class="dup-col-name" style="font-size:11px;display:flex;align-items:center;gap:5px;">
              <svg width="14" height="14" style="color:var(--ios-blue);flex-shrink:0;" viewBox="0 0 256 256" fill="currentColor"><path d="M128,80H32V56a8,8,0,0,1,8-8H92.69a8,8,0,0,1,5.65,2.34Z" opacity="0.2"/><path d="M216,72H131.31L104,44.69A15.86,15.86,0,0,0,92.69,40H40A16,16,0,0,0,24,56V200.62A15.4,15.4,0,0,0,39.38,216H216.89A15.13,15.13,0,0,0,232,200.89V88A16,16,0,0,0,216,72ZM92.69,56l16,16H40V56ZM216,200H40V88H216Z"/></svg>
              <span><strong>Group ${row.groupIndex + 1}: ${row.label}</strong></span>
            </div>
            <div class="dup-col-path"></div>
            <div class="dup-col-size" style="color:var(--danger);font-weight:700;">${formatBytes(row.wastedBytes)}</div>
            <div class="dup-col-badge">
              <span class="badge" style="background:var(--accent-bg);color:var(--accent);">${row.count} ${row.isFolderMode ? t("lbl_folders") : t("lbl_files")}</span>
            </div>
            <div class="dup-col-actions"></div>
          </div>
        `;
      } else {
        const it = row.item;
        const isMaster = it.isKeeper === true;
        const isChecked = it.checked === true;
        const p = row.isFolderMode ? it.folderPath : it.filePath;
        const n = row.isFolderMode ? it.folderName : it.filename;
        const s = row.isFolderMode ? it.totalBytes : it.size;

        let statusBadge = "";
        if (isMaster) {
          statusBadge = `<span class="badge badge-keeper">${t("badge_original")}</span>`;
        } else if (it.isSplit) {
          statusBadge = `<span class="badge badge-split">${t("badge_split")} [P${it.splitIdx}]</span>`;
        } else if (it.version) {
          statusBadge = `<span class="badge badge-duplicate">${t("badge_repack")} ${it.version}</span>`;
        } else {
          statusBadge = `<span class="badge badge-duplicate">${t("badge_duplicate")}</span>`;
        }

        html += `
          <div class="dup-row ${isMaster ? "is-keeper" : ""}" style="position:absolute;top:${topPx}px;left:0;right:0;height:${ROW_HEIGHT}px;">
            <div class="dup-col-cb">
              <input type="checkbox" data-row-idx="${i}" ${isChecked ? "checked" : ""} ${isMaster ? "disabled" : ""} />
            </div>
            <div class="dup-col-name" title="${n}"><strong>${n}</strong></div>
            <div class="dup-col-path" title="${p}">${p}</div>
            <div class="dup-col-size">${formatBytes(s)}</div>
            <div class="dup-col-badge">${statusBadge}</div>
            <div class="dup-col-actions">
              <button class="btn btn-sm btn-ghost btn-open-folder" data-path="${p}" title="${t("open_folder")}" aria-label="${t("open_folder")}">
                <svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor"><path d="M208,88v24H69.77a8,8,0,0,0-7.59,5.47L32,208V64a8,8,0,0,1,8-8H93.33a8,8,0,0,1,4.8,1.6L128,80h72A8,8,0,0,1,208,88Z" opacity="0.2"/><path d="M245,110.64A16,16,0,0,0,232,104H216V88a16,16,0,0,0-16-16H130.67L102.94,51.2a16.14,16.14,0,0,0-9.6-3.2H40A16,16,0,0,0,24,64V208a8,8,0,0,0,8,8H211.1a8,8,0,0,0,7.59-5.47l28.49-85.47A16.05,16.05,0,0,0,245,110.64ZM93.34,64,123.2,86.4A8,8,0,0,0,128,88h72v16H69.77a16,16,0,0,0-15.18,10.94L40,158.7V64Zm112,136H43.1l26.67-80H232Z"/></svg>
              </button>
            </div>
          </div>
        `;
      }
    }

    elContent.innerHTML = html;

    // Attach row events
    elContent.querySelectorAll("input[type='checkbox']").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const rowIdx = parseInt(e.target.dataset.rowIdx, 10);
        const rowData = flatDisplayRows[rowIdx];
        if (rowData && rowData.item) {
          rowData.item.checked = e.target.checked;
          updateActionButtons();
        }
      });
    });

    elContent.querySelectorAll(".btn-open-folder").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const targetPath = e.currentTarget.dataset.path;
        if (targetPath) openTargetFolder(targetPath);
      });
    });

    elContent.querySelectorAll(".dup-col-name").forEach((col) => {
      col.addEventListener("click", (e) => {
        const rowEl = col.closest(".dup-row");
        const cb = rowEl ? rowEl.querySelector("input[type='checkbox']") : null;
        if (!cb) return;
        const rowIdx = parseInt(cb.dataset.rowIdx, 10);
        const rowData = flatDisplayRows[rowIdx];
        if (rowData && rowData.item && rowData.item.family === "image") {
          openMediaPreview(rowData.item);
        }
      });
    });
  }

  function updateActionButtons() {
    let checkedCount = 0;
    let checkedBytes = 0;
    let totalEligible = 0;

    if (scanResults && scanResults.groups) {
      const isFolderMode = scanResults.mode === "folder";
      scanResults.groups.forEach((g) => {
        const items = isFolderMode ? g.folders : g.files;
        items.forEach((it) => {
          if (!it.isKeeper) totalEligible++;
          if (it.checked && !it.isKeeper) {
            checkedCount++;
            checkedBytes += (isFolderMode ? it.totalBytes : it.size) || 0;
          }
        });
      });
    }

    $("#selected-summary-badge").textContent = `${checkedCount} ${t("items_selected")} (${formatBytes(checkedBytes)})`;

    $("#btn-trash-selected").disabled = checkedCount === 0;
    $("#btn-hardlink-selected").disabled = checkedCount === 0 || scanResults?.mode === "folder";
    $("#btn-export-csv").disabled = !scanResults || scanResults.groups.length === 0;
    $("#btn-export-json").disabled = !scanResults || scanResults.groups.length === 0;
    $("#btn-export-html").disabled = !scanResults || scanResults.groups.length === 0;

    const cbMasterHeader = $("#cb-master-header");
    if (cbMasterHeader) {
      cbMasterHeader.disabled = totalEligible === 0;
      cbMasterHeader.checked = totalEligible > 0 && checkedCount === totalEligible;
    }
  }

  // ── Smart Selection Rules ─────────────────────────────────────────────────
  function applySelectionRule(rule) {
    if (!scanResults || !scanResults.groups) return;
    const isFolderMode = scanResults.mode === "folder";

    scanResults.groups.forEach((g) => {
      const items = isFolderMode ? g.folders : g.files;
      if (items.length < 2) return;

      let keeperIndex = 0;

      if (rule === "keep_newest") {
        keeperIndex = items.reduce((best, cur, idx, arr) => ((cur.mtime || 0) > (arr[best].mtime || 0) ? idx : best), 0);
      } else if (rule === "keep_oldest") {
        keeperIndex = items.reduce((best, cur, idx, arr) => ((cur.mtime || 0) < (arr[best].mtime || 0) ? idx : best), 0);
      } else if (rule === "keep_master") {
        if (masterFolder) {
          const masterNorm = masterFolder.toLowerCase().replace(/[\\/]+$/, "");
          const mIdx = items.findIndex((it) => {
            const p = (isFolderMode ? it.folderPath : it.filePath).toLowerCase();
            return p.startsWith(masterNorm);
          });
          if (mIdx !== -1) keeperIndex = mIdx;
        }
      } else if (rule === "keep_largest") {
        keeperIndex = items.reduce((best, cur, idx, arr) => {
          const sCur = isFolderMode ? cur.totalBytes : cur.size;
          const sBest = isFolderMode ? arr[best].totalBytes : arr[best].size;
          return (sCur || 0) > (sBest || 0) ? idx : best;
        }, 0);
      }

      items.forEach((it, idx) => {
        if (idx === keeperIndex) {
          it.isKeeper = true;
          it.checked = false;
        } else {
          it.isKeeper = false;
          it.checked = true;
        }
      });
    });

    buildFlatDisplayRows($("#input-search").value);
    renderVirtualWindow();
    updateActionButtons();
  }

  function setAllChecked(state) {
    if (!scanResults || !scanResults.groups) return;
    const isFolderMode = scanResults.mode === "folder";
    scanResults.groups.forEach((g) => {
      const items = isFolderMode ? g.folders : g.files;
      items.forEach((it) => {
        if (!it.isKeeper) {
          it.checked = state;
        }
      });
    });
    buildFlatDisplayRows($("#input-search").value);
    renderVirtualWindow();
    updateActionButtons();
  }

  // ── Visual Analytics (Interactive Donut & Category Charts) ─────────────────
  function renderAnalyticsCharts(results) {
    if (!results || !results.groups || results.groups.length === 0) {
      return;
    }

    const isFolderMode = results.mode === "folder";
    let totalScannedBytes = 0;
    let wastedBytes = results.stats.wastedBytes || 0;

    // Categories Breakdown
    const catMap = {
      archive: { size: 0, count: 0, color: "#38bdf8" },
      "3d": { size: 0, count: 0, color: "#a855f7" },
      image: { size: 0, count: 0, color: "#34d399" },
      audio: { size: 0, count: 0, color: "#fbbf24" },
      video: { size: 0, count: 0, color: "#f87171" },
      document: { size: 0, count: 0, color: "#818cf8" },
      other: { size: 0, count: 0, color: "#94a3b8" }
    };

    results.groups.forEach((g) => {
      const items = isFolderMode ? g.folders : g.files;
      items.forEach((it) => {
        const sz = (isFolderMode ? it.totalBytes : it.size) || 0;
        totalScannedBytes += sz;

        let family = it.family || "other";
        if (isFolderMode) family = "other";
        else if (!catMap[family]) family = "other";

        catMap[family].size += sz;
        catMap[family].count++;
      });
    });

    if (totalScannedBytes === 0) totalScannedBytes = wastedBytes * 2 || 1;
    const cleanBytes = Math.max(0, totalScannedBytes - wastedBytes);

    // 1. Donut Chart Rendering (Circumference = 2 * PI * 38 ≈ 238.76)
    const CIRCUMFERENCE = 238.76;
    const wastePct = Math.min(100, Math.round((wastedBytes / totalScannedBytes) * 100)) || 0;
    const wasteStroke = (wastePct / 100) * CIRCUMFERENCE;

    $("#donut-segment-waste").setAttribute("stroke-dasharray", `${wasteStroke} ${CIRCUMFERENCE}`);
    $("#donut-center-pct").textContent = `${wastePct}%`;
    $("#chart-savings-pct").textContent = `${wastePct}% Waste`;
    $("#legend-waste-val").textContent = formatBytes(wastedBytes);
    $("#legend-clean-val").textContent = formatBytes(cleanBytes);
    $("#legend-total-val").textContent = formatBytes(totalScannedBytes);

    // 2. Category Bars Rendering
    const barsContainer = $("#category-bars-list");
    barsContainer.innerHTML = "";

    const sortedCats = Object.entries(catMap)
      .filter(([, data]) => data.count > 0)
      .sort((a, b) => b[1].size - a[1].size);

    if (sortedCats.length === 0) {
      barsContainer.innerHTML = `<div style="color:var(--text-muted);font-size:11px;padding:20px 0;text-align:center;">${t("chart_no_data")}</div>`;
      return;
    }

    const maxCatSize = sortedCats[0][1].size || 1;

    sortedCats.forEach(([catKey, data]) => {
      const barItem = document.createElement("div");
      barItem.className = "bar-item";
      const pct = Math.round((data.size / maxCatSize) * 100);
      const label = t(`cat_${catKey}`) || catKey.toUpperCase();

      barItem.innerHTML = `
        <div class="bar-labels">
          <span style="font-weight:600;color:var(--text-primary);display:flex;align-items:center;gap:6px;">
            <span style="width:8px;height:8px;border-radius:2px;background:${data.color};display:inline-block;"></span>
            ${label}
          </span>
          <span style="color:var(--text-muted);font-family:var(--font-mono);font-size:10.5px;">
            ${data.count} ${t("lbl_files")} · <strong>${formatBytes(data.size)}</strong>
          </span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${pct}%;background:${data.color};"></div>
        </div>
      `;

      // Click to filter by category in table!
      barItem.addEventListener("click", () => {
        $("#input-search").value = catKey;
        buildFlatDisplayRows(catKey);
        renderVirtualWindow();
        // Switch to scan view
        $$(".nav-btn").forEach((b) => b.classList.remove("active"));
        $$(".view-panel").forEach((v) => v.classList.remove("active"));
        $("[data-view='view-scan']").classList.add("active");
        $("#view-scan").classList.add("active");
        showToast(`Filtered by ${label}`, "success");
      });

      barsContainer.appendChild(barItem);
    });
  }

  // ── Worker Communication & Progress ───────────────────────────────────────
  function stopScanUI() {
    isScanning = false;
    updateFabState(false);
    elProgressBar.style.display = "none";
    $("#btn-scan").style.display = "inline-flex";
    $("#btn-cancel").style.display = "none";
    $("#btn-scan").disabled = sourceFolders.length === 0;
    const scanSub = $("#hero-scan-sub");
    if (scanSub) {
      scanSub.textContent = sourceFolders.length > 0
        ? `${sourceFolders.length} ${t("scan_folders_ready")}`
        : t("scan_ready_sub");
    }
  }

  function setupWorkerListeners() {
    window.api.onScanProgress((prog) => {
      if (!prog) return;
      elProgressBar.style.display = "block";
      elProgressPhase.textContent = t(`phase_${prog.phase}`) || prog.phase || "Scanning...";

      if (prog.total && prog.total > 0) {
        const pct = Math.min(100, Math.round((prog.scanned / prog.total) * 100));
        elProgressFill.style.width = `${pct}%`;
        elProgressCounter.textContent = `${prog.scanned} / ${prog.total} (${pct}%)`;
      } else {
        elProgressFill.style.width = "40%";
        elProgressCounter.textContent = `${prog.scanned || 0} items`;
      }

      elProgressFile.textContent = prog.currentFile || prog.currentFolder || "";
    });

    window.api.onScanDone((results) => {
      stopScanUI();

      if (!results || results.cancelled) {
        showToast(t("status_cancelled") || "Scan Cancelled", "warning");
        return;
      }

      scanResults = results;

      // Update Stats
      const st = results.stats || {};
      $("#stat-scanned").textContent = st.filesScanned || st.foldersScanned || 0;
      $("#stat-groups").textContent = st.duplicateGroups || 0;
      $("#stat-duplicates").textContent = st.totalDuplicates || 0;
      $("#stat-wasted").textContent = formatBytes(st.wastedBytes || 0);

      // Enable rules and search
      $$(".rule-buttons-row button, #input-search").forEach((b) => (b.disabled = false));

      // Apply default rule if option checked
      if ($("#opt-auto-newest").checked) {
        applySelectionRule("keep_newest");
      } else {
        buildFlatDisplayRows();
        renderVirtualWindow();
        updateActionButtons();
      }

      // Render interactive charts
      renderAnalyticsCharts(results);

      showToast(t("status_done"), "success");
    });

    window.api.onScanError((err) => {
      stopScanUI();
      showToast("Scan Error: " + err, "danger");
    });
  }

  // ── Event Listeners ───────────────────────────────────────────────────────
  function setupEventListeners() {
    // View Navigation
    $$(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $$(".nav-btn").forEach((b) => b.classList.remove("active"));
        $$(".view-panel").forEach((v) => v.classList.remove("active"));
        btn.classList.add("active");
        const viewId = btn.dataset.view;
        const targetView = $(`#${viewId}`);
        if (targetView) targetView.classList.add("active");
      });
    });

    // Theme Switch (Settings Dropdown + Quick Header Toggle)
    $("#select-theme").addEventListener("change", (e) => {
      prefs.theme = e.target.value;
      applyTheme(prefs.theme);
      saveAppPrefs();
    });

    const btnQuickTheme = $("#btn-quick-theme");
    if (btnQuickTheme) {
      btnQuickTheme.addEventListener("click", () => {
        prefs.theme = prefs.theme === "light" ? "dark" : "light";
        applyTheme(prefs.theme);
        saveAppPrefs();
      });
    }

    // Language Switch (Settings Dropdown + Quick Header Toggle)
    $("#select-lang").addEventListener("change", (e) => {
      prefs.language = e.target.value;
      applyLanguage(prefs.language);
      saveAppPrefs();
    });

    const btnQuickLang = $("#btn-quick-lang");
    if (btnQuickLang) {
      btnQuickLang.addEventListener("click", () => {
        prefs.language = prefs.language === "ar" ? "en" : "ar";
        applyLanguage(prefs.language);
        saveAppPrefs();
      });
    }

    // Segmented Mode Pills
    $$(".mode-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        $$(".mode-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        const chosenMode = pill.dataset.mode;
        $("#select-mode").value = chosenMode;
        updateModeDescription();
      });
    });

    // Scan Entire Computer Button
    const btnScanEntirePc = $("#btn-scan-entire-pc");
    if (btnScanEntirePc) {
      btnScanEntirePc.addEventListener("click", async () => {
        const drives = await getAvailableDrives();
        drives.forEach((d) => {
          if (!sourceFolders.includes(d.path)) {
            sourceFolders.push(d.path);
          }
        });
        renderFolderList();
        showToast(
          t("toast_entire_pc_staged").replace("{count}", drives.length),
          "success"
        );
      });
    }

    // Select Drives Modal Handlers
    const driveModal = $("#drive-modal");
    const btnSelectDrives = $("#btn-select-drives");
    const btnCloseDrives = $("#btn-close-drives-modal");
    const btnCancelDrives = $("#btn-cancel-drives");
    const btnConfirmDrives = $("#btn-confirm-drives");
    const chkSelectAllDrives = $("#chk-select-all-drives");
    const driveCardsContainer = $("#drive-cards-container");
    let cachedDrives = [];

    async function openDrivesModal() {
      if (!driveModal) return;
      cachedDrives = await getAvailableDrives();
      driveCardsContainer.innerHTML = "";

      let allChecked = cachedDrives.length > 0;
      cachedDrives.forEach((drive, idx) => {
        const isSelected = sourceFolders.includes(drive.path);
        if (!isSelected) allChecked = false;

        const usedBytes = drive.total_bytes > drive.free_bytes ? drive.total_bytes - drive.free_bytes : 0;
        const usedPercent = drive.total_bytes > 0 ? Math.round((usedBytes / drive.total_bytes) * 100) : 0;

        const card = document.createElement("div");
        card.className = `drive-card ${isSelected ? "selected" : ""}`;
        card.innerHTML = `
          <input type="checkbox" class="drive-card-checkbox" data-index="${idx}" ${isSelected ? "checked" : ""}>
          <div class="drive-card-icon">
            <svg width="22" height="22" viewBox="0 0 256 256" fill="currentColor"><path d="M216,152v48a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V152a8,8,0,0,1,8-8H208A8,8,0,0,1,216,152ZM208,48H48a8,8,0,0,0-8,8v48a8,8,0,0,0,8,8H208a8,8,0,0,0,8-8V56A8,8,0,0,0,208,48Z" opacity="0.2"/><path d="M208,136H48a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V152A16,16,0,0,0,208,136Zm0,64H48V152H208v48Zm0-160H48A16,16,0,0,0,32,56v48a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V56A16,16,0,0,0,208,40Zm0,64H48V56H208v48ZM192,80a12,12,0,1,1-12-12A12,12,0,0,1,192,80Zm0,96a12,12,0,1,1-12-12A12,12,0,0,1,192,176Z"/></svg>
          </div>
          <div class="drive-card-info">
            <div class="drive-card-name-row">
              <span>${drive.label}</span>
              <span class="drive-id">${drive.path}</span>
            </div>
            <div class="drive-card-space-row">
              <span>${formatBytes(drive.free_bytes)} ${t("free_of")} ${formatBytes(drive.total_bytes)}</span>
              <span>${usedPercent}% used</span>
            </div>
            <div class="drive-meter-bar">
              <div class="drive-meter-fill" style="width:${usedPercent}%"></div>
            </div>
          </div>
        `;

        card.addEventListener("click", (e) => {
          if (e.target.tagName !== "INPUT") {
            const cb = card.querySelector(".drive-card-checkbox");
            cb.checked = !cb.checked;
          }
          const cb = card.querySelector(".drive-card-checkbox");
          if (cb.checked) card.classList.add("selected");
          else card.classList.remove("selected");
          updateSelectAllCheckbox();
        });

        driveCardsContainer.appendChild(card);
      });

      if (chkSelectAllDrives) chkSelectAllDrives.checked = allChecked;
      const countSummary = $("#drives-count-summary");
      if (countSummary) {
        countSummary.textContent = `${cachedDrives.length} ${t("select_drives")}`;
      }

      driveModal.style.display = "flex";
    }

    function updateSelectAllCheckbox() {
      const cbs = $$(".drive-card-checkbox");
      if (cbs.length === 0 || !chkSelectAllDrives) return;
      const allChecked = Array.from(cbs).every((c) => c.checked);
      chkSelectAllDrives.checked = allChecked;
    }

    if (btnSelectDrives) btnSelectDrives.addEventListener("click", openDrivesModal);
    if (btnCloseDrives) btnCloseDrives.addEventListener("click", () => (driveModal.style.display = "none"));
    if (btnCancelDrives) btnCancelDrives.addEventListener("click", () => (driveModal.style.display = "none"));

    if (chkSelectAllDrives) {
      chkSelectAllDrives.addEventListener("change", (e) => {
        const checked = e.target.checked;
        $$(".drive-card-checkbox").forEach((cb) => {
          cb.checked = checked;
          const card = cb.closest(".drive-card");
          if (card) {
            if (checked) card.classList.add("selected");
            else card.classList.remove("selected");
          }
        });
      });
    }

    if (btnConfirmDrives) {
      btnConfirmDrives.addEventListener("click", () => {
        $$(".drive-card-checkbox").forEach((cb) => {
          const idx = parseInt(cb.dataset.index, 10);
          const drive = cachedDrives[idx];
          if (drive) {
            if (cb.checked) {
              if (!sourceFolders.includes(drive.path)) {
                sourceFolders.push(drive.path);
              }
            } else {
              const fIdx = sourceFolders.indexOf(drive.path);
              if (fIdx > -1) sourceFolders.splice(fIdx, 1);
            }
          }
        });
        renderFolderList();
        driveModal.style.display = "none";
      });
    }

    // Floating Circular Scan Action Button (#fab-scan)
    const fabScan = $("#fab-scan");
    if (fabScan) {
      fabScan.addEventListener("click", async () => {
        if (isScanning) {
          stopScanUI();
          try {
            if (window.api && window.api.cancelScan) {
              await window.api.cancelScan();
            }
          } catch (e) {
            console.warn("Cancel invoke error:", e);
          }
          showToast(t("status_cancelled") || "Scan Cancelled", "warning");
          return;
        }

        // If no staged folders/drives exist, stage entire computer automatically!
        if (sourceFolders.length === 0) {
          const drives = await getAvailableDrives();
          drives.forEach((d) => {
            if (!sourceFolders.includes(d.path)) {
              sourceFolders.push(d.path);
            }
          });
          renderFolderList();
          showToast(
            t("toast_entire_pc_staged").replace("{count}", drives.length),
            "success"
          );
        }

        // Immediately trigger scan
        $("#btn-scan").click();
      });
    }

    // Add Folders Button
    $("#btn-add-folders").addEventListener("click", async () => {
      const selected = await chooseFolders();
      if (selected && selected.length > 0) {
        selected.forEach((f) => {
          if (!sourceFolders.includes(f)) sourceFolders.push(f);
        });
        renderFolderList();
      }
    });

    // Clear Folders
    $("#btn-clear-folders").addEventListener("click", () => {
      sourceFolders = [];
      renderFolderList();
    });

    // Select Master Folder
    $("#btn-select-master").addEventListener("click", async () => {
      const selected = await chooseMasterFolder();
      if (selected) {
        masterFolder = selected;
        updateMasterFolderDisplay();
      }
    });

    // Clear Master Folder
    $("#btn-clear-master").addEventListener("click", () => {
      masterFolder = null;
      updateMasterFolderDisplay();
    });

    // Drag & Drop Folders
    const dropZone = $("#drop-zone");
    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files) {
        for (const file of e.dataTransfer.files) {
          if (file.path && !sourceFolders.includes(file.path)) {
            sourceFolders.push(file.path);
          }
        }
        renderFolderList();
      }
    });

    // Start Scan
    $("#btn-scan").addEventListener("click", async () => {
      if (sourceFolders.length === 0) return;
      isScanning = true;
      updateFabState(true);
      $("#btn-scan").style.display = "none";
      $("#btn-cancel").style.display = "inline-flex";

      // Instantly unhide progress bar so user sees immediate scanning activity!
      elProgressBar.style.display = "block";
      elProgressFill.style.width = "0%";
      elProgressPhase.textContent = t("status_scanning") || "Scanning...";
      elProgressCounter.textContent = "0 items";
      elProgressFile.textContent = sourceFolders[0] || "";

      const scanSub = $("#hero-scan-sub");
      if (scanSub) scanSub.textContent = t("status_scanning");

      const mode = $("#select-mode").value || "exact";
      const fileTypesStr = $("#input-filetypes").value.trim();
      const minSize = (parseInt($("#input-minsize").value, 10) || 0) * 1024;
      const maxSizeMB = parseFloat($("#input-maxsize").value) || 0;
      const maxSize = maxSizeMB > 0 ? maxSizeMB : null;

      const excludeFoldersStr = $("#opt-exclude-folders") ? $("#opt-exclude-folders").value.trim() : "";
      const excludeExtsStr = $("#opt-exclude-exts") ? $("#opt-exclude-exts").value.trim() : "";
      const similarity = $("#opt-similarity") ? parseFloat($("#opt-similarity").value) : 90;

      try {
        await window.api.startScan({
          folders: sourceFolders,
          options: {
            mode,
            minSize,
            maxSize,
            recursive: $("#opt-recursive").checked,
            ignoreHidden: $("#opt-ignore-hidden").checked,
            fileTypes: fileTypesStr ? fileTypesStr.split(",").map((s) => s.trim()).filter(Boolean) : [],
            excludeFolders: excludeFoldersStr ? excludeFoldersStr.split(",").map((s) => s.trim()).filter(Boolean) : [],
            excludeExts: excludeExtsStr ? excludeExtsStr.split(",").map((s) => s.trim()).filter(Boolean) : [],
            similarityThreshold: similarity
          }
        });
      } catch (err) {
        console.error("startScan error:", err);
        stopScanUI();
        showToast("Scan Error: " + (err.message || err), "danger");
      }
    });

    // Cancel Scan
    $("#btn-cancel").addEventListener("click", async () => {
      stopScanUI();
      try {
        if (window.api && window.api.cancelScan) {
          await window.api.cancelScan();
        }
      } catch (e) {
        console.warn("Cancel invoke error:", e);
      }
      showToast(t("status_cancelled") || "Scan Cancelled", "warning");
    });

    // Smart Selection Rules
    $("#rule-keep-newest").addEventListener("click", () => applySelectionRule("keep_newest"));
    $("#rule-keep-oldest").addEventListener("click", () => applySelectionRule("keep_oldest"));
    $("#rule-keep-master").addEventListener("click", () => {
      if (!masterFolder) {
        showToast(t("toast_choose_master_first"), "danger");
        return;
      }
      applySelectionRule("keep_master");
    });
    $("#rule-keep-largest").addEventListener("click", () => applySelectionRule("keep_largest"));

    $("#btn-select-all").addEventListener("click", () => setAllChecked(true));
    $("#btn-deselect-all").addEventListener("click", () => setAllChecked(false));

    // Collapsible Filters Drawer Toggle
    const btnToggleFilters = $("#btn-toggle-filters");
    const filtersDrawer = $("#filters-drawer");
    if (btnToggleFilters && filtersDrawer) {
      btnToggleFilters.addEventListener("click", () => {
        const isHidden = filtersDrawer.style.display === "none";
        filtersDrawer.style.display = isHidden ? "block" : "none";
        const arrow = btnToggleFilters.querySelector(".chevron-arrow");
        if (arrow) arrow.textContent = isHidden ? "▴" : "▾";
      });
    }

    // Scope Presets Bar
    $$(".preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        $$(".preset-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        const preset = chip.dataset.preset;
        const inputTypes = $("#input-filetypes");
        if (!inputTypes) return;

        if (preset === "all") {
          inputTypes.value = "";
        } else if (preset === "media") {
          inputTypes.value = "jpg, jpeg, png, gif, bmp, webp, mp4, mkv, avi, mov, wmv";
        } else if (preset === "audio") {
          inputTypes.value = "mp3, wav, flac, aac, ogg, wma, m4a, opus";
        } else if (preset === "archives") {
          inputTypes.value = "zip, rar, 7z, tar, gz, bz2, iso";
        } else if (preset === "docs") {
          inputTypes.value = "pdf, doc, docx, xls, xlsx, ppt, pptx, txt, md, rtf, csv";
        }
      });
    });

    // Master Table Header Checkbox
    const cbMasterHeader = $("#cb-master-header");
    if (cbMasterHeader) {
      cbMasterHeader.addEventListener("change", (e) => {
        setAllChecked(e.target.checked);
      });
    }

    // Media Preview Modal Handlers
    const mediaModal = $("#media-modal");
    const modalClose = $("#modal-close");
    if (modalClose && mediaModal) {
      modalClose.addEventListener("click", () => {
        mediaModal.style.display = "none";
        $("#modal-body").innerHTML = "";
      });
    }
    if (mediaModal) {
      mediaModal.addEventListener("click", (e) => {
        if (e.target === mediaModal) {
          mediaModal.style.display = "none";
          $("#modal-body").innerHTML = "";
        }
      });
    }

    // Drive Modal Backdrop Click Handler
    if (driveModal) {
      driveModal.addEventListener("click", (e) => {
        if (e.target === driveModal) {
          driveModal.style.display = "none";
        }
      });
    }

    // Live Search
    $("#input-search").addEventListener("input", (e) => {
      buildFlatDisplayRows(e.target.value);
      elViewport.scrollTop = 0;
      renderVirtualWindow();
    });

    // Virtual Scroll Listener
    elViewport.addEventListener("scroll", renderVirtualWindow);

    // Trash Selected (Zero Data Loss or Safe Simulation)
    $("#btn-trash-selected").addEventListener("click", async () => {
      const isDryRun = $("#opt-dry-run") && $("#opt-dry-run").checked;
      const deleteEmptyFolders = $("#opt-delete-empty") && $("#opt-delete-empty").checked;
      const isFolderMode = scanResults.mode === "folder";

      const pathsToTrash = [];
      let totalBytes = 0;

      scanResults.groups.forEach((g) => {
        const items = isFolderMode ? g.folders : g.files;
        items.forEach((it) => {
          if (it.checked && !it.isKeeper) {
            pathsToTrash.push(isFolderMode ? it.folderPath : it.filePath);
            totalBytes += isFolderMode ? (it.totalBytes || 0) : (it.size || 0);
          }
        });
      });

      if (pathsToTrash.length === 0) return;

      if (isDryRun) {
        showToast(
          t("toast_simulated").replace("{count}", pathsToTrash.length).replace("{bytes}", formatBytes(totalBytes)),
          "success"
        );
        return;
      }

      if (!confirm(t("confirm_recycle"))) return;

      try {
        const res = await trashSelected(pathsToTrash);
        showToast(`${t("trash_success")} ${res.trashed} / ${pathsToTrash.length}`, "success");

        // Remove trashed from groups
        scanResults.groups.forEach((g) => {
          if (isFolderMode) {
            g.folders = g.folders.filter((f) => !pathsToTrash.includes(f.folderPath));
          } else {
            g.files = g.files.filter((f) => !pathsToTrash.includes(f.filePath));
          }
        });
        scanResults.groups = scanResults.groups.filter((g) => (isFolderMode ? g.folders.length > 1 : g.files.length > 1));

        // Update stats cards in real-time
        const remainingDups = scanResults.groups.reduce((acc, g) => acc + ((isFolderMode ? g.folders.length : g.files.length) - 1), 0);
        const remainingWasted = scanResults.groups.reduce((acc, g) => acc + (g.wastedBytes || 0), 0);
        $("#stat-groups").textContent = scanResults.groups.length;
        $("#stat-duplicates").textContent = remainingDups;
        $("#stat-wasted").textContent = formatBytes(remainingWasted);

        applySelectionRule("keep_newest");
        renderAnalyticsCharts(scanResults);
      } catch (err) {
        showToast(t("trash_failed") + err.message, "danger");
      }
    });

    // Advanced Hardlink Replacement
    $("#btn-hardlink-selected").addEventListener("click", async () => {
      if (!confirm(t("confirm_hardlink"))) return;

      const targetGroups = [];
      scanResults.groups.forEach((g) => {
        if (!g.files || g.files.length < 2) return;
        const keeper = g.files.find((f) => f.isKeeper) || g.files[0];
        const selectedDups = g.files.filter((f) => f.checked && !f.isKeeper);
        if (selectedDups.length > 0) {
          targetGroups.push({
            files: [keeper, ...selectedDups]
          });
        }
      });

      if (targetGroups.length === 0) return;

      try {
        const res = await hardlinkSelected(targetGroups);
        if (res.replacedCount > 0) {
          showToast(`${t("hardlink_success")} (${res.replacedCount} files linked, ${formatBytes(res.freedBytes)} reclaimed)`, "success");
        }
        if (res.errors && res.errors.length > 0) {
          showToast(`${t("hardlink_failed")} ${res.errors[0].error}`, "danger");
        }
      } catch (err) {
        showToast(t("hardlink_failed") + err.message, "danger");
      }
    });

    // Export Handlers
    $("#btn-export-csv").addEventListener("click", () => {
      if (scanResults) window.api.exportReport({ format: "csv", results: scanResults });
    });
    $("#btn-export-json").addEventListener("click", () => {
      if (scanResults) window.api.exportReport({ format: "json", results: scanResults });
    });
    $("#btn-export-html").addEventListener("click", () => {
      if (scanResults) window.api.exportReport({ format: "html", results: scanResults });
    });
  }


  // ── Drive Management & Floating Action Button ──────────────────────────────
  async function getAvailableDrives() {
    try {
      if (window.api && window.api.getDrives) {
        const drives = await window.api.getDrives();
        if (drives && drives.length > 0) return drives;
      }
      if (window.__TAURI__ && window.__TAURI__.core) {
        const drives = await window.__TAURI__.core.invoke("get_system_drives");
        if (drives && drives.length > 0) return drives;
      }
    } catch (e) {
      console.warn("Failed to query system drives from Tauri:", e);
    }
    return [
      { letter: "C", path: "C:\\", label: "Local Disk (C:)", total_bytes: 0, free_bytes: 0 }
    ];
  }

  function updateFabState(scanning) {
    const fab = $("#fab-scan");
    if (!fab) return;
    const fabIcon = $("#fab-scan-icon");
    const tooltip = fab.querySelector(".fab-tooltip");

    if (scanning) {
      fab.classList.add("scanning");
      if (fabIcon) {
        fabIcon.innerHTML = `<path d="M128,32a96,96,0,1,0,96,96A96,96,0,0,0,128,32Zm32,128H96V96h64Z" opacity="0.2"/><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216ZM160,88H96a8,8,0,0,0-8,8v64a8,8,0,0,0,8,8h64a8,8,0,0,0,8-8V96A8,8,0,0,0,160,88Zm-8,64H104V104h48Z"/>`;
      }
      if (tooltip) tooltip.textContent = t("cancel") || "Stop Scan";
    } else {
      fab.classList.remove("scanning");
      if (fabIcon) {
        fabIcon.innerHTML = `<path d="M192,112a80,80,0,1,1-80-80A80,80,0,0,1,192,112Z" opacity="0.2"/><path d="M229.66,218.34,179.6,168.28a88.21,88.21,0,1,0-11.32,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z"/>`;
      }
      if (tooltip) tooltip.textContent = t("fab_tooltip");
    }
  }

  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportReportToFile(format, results) {
    if (!results) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      const json = JSON.stringify(results, null, 2);
      downloadBlob(json, `Enki-Duplicates-Report-${dateStr}.json`, "application/json");
      showToast("Report exported as JSON", "success");
    } else if (format === "csv") {
      let csv = "Group,Hash,File Path,Filename,Size (Bytes),Formatted Size,Status\n";
      (results.groups || []).forEach((g, gIdx) => {
        const items = results.mode === "folder" ? g.folders : g.files;
        (items || []).forEach((it) => {
          const p = results.mode === "folder" ? it.folderPath : it.filePath;
          const n = results.mode === "folder" ? it.folderName : it.filename;
          const s = results.mode === "folder" ? it.totalBytes : it.size;
          const status = it.isKeeper ? "Keep" : "Duplicate";
          csv += `"${gIdx + 1}","${g.hash || ""}","${(p || "").replace(/"/g, '""')}","${(n || "").replace(/"/g, '""')}","${s}","${formatBytes(s)}","${status}"\n`;
        });
      });
      downloadBlob(csv, `Enki-Duplicates-Report-${dateStr}.csv`, "text/csv;charset=utf-8;");
      showToast("Report exported as CSV", "success");
    } else if (format === "html") {
      const isRtl = prefs.language === "ar";
      let html = `<!DOCTYPE html><html dir="${isRtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>Enki Duplicates Finder Report</title>
      <style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b0f19;color:#f3f4f6;padding:24px;margin:0;} table{width:100%;border-collapse:collapse;margin-top:16px;} th,td{padding:8px 12px;border:1px solid #1f293d;font-size:12px;text-align:left;} [dir="rtl"] th,[dir="rtl"] td{text-align:right;} th{background:#111827;} tr:nth-child(even){background:#131c2e;} .badge{padding:2px 8px;border-radius:4px;font-size:10px;font-weight:bold;} .keep{background:#064e3b;color:#34d399;} .dup{background:#450a0a;color:#f87171;}</style></head><body>
      <h1>${t("app_name")} - Scan Report</h1>
      <p>Date: ${new Date().toLocaleString()} | Wasted Space: ${formatBytes(results.stats ? results.stats.wastedBytes : 0)}</p>
      <table><thead><tr><th>Group</th><th>Path</th><th>Size</th><th>Status</th></tr></thead><tbody>`;
      (results.groups || []).forEach((g, gIdx) => {
        const items = results.mode === "folder" ? g.folders : g.files;
        (items || []).forEach((it) => {
          const p = results.mode === "folder" ? it.folderPath : it.filePath;
          const s = results.mode === "folder" ? it.totalBytes : it.size;
          const status = it.isKeeper ? `<span class="badge keep">Keep</span>` : `<span class="badge dup">Duplicate</span>`;
          html += `<tr><td>${gIdx + 1}</td><td style="font-family:monospace;">${p}</td><td>${formatBytes(s)}</td><td>${status}</td></tr>`;
        });
      });
      html += `</tbody></table></body></html>`;
      downloadBlob(html, `Enki-Duplicates-Report-${dateStr}.html`, "text/html;charset=utf-8;");
      showToast("Report exported as HTML", "success");
    }
  }

  // ── Bootstrap ─────────────────────────────────────────────────────────────
  window.addEventListener("DOMContentLoaded", initApp);
})();
