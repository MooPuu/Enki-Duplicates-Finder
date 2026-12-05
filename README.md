<div align="center">

<img alt="Enki Duplicates Finder" src="Enki%20Duplicates%20Finder.svg" width="140" />

# Enki Duplicates Finder

**High-Performance Multi-Mode Desktop Duplicate Scanner & Disk Cleanup Utility Built with Rust & Tauri v2**

[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11%20(x64)-0078D6?logo=windows&logoColor=white)](https://github.com/MooPuu/Enki-Duplicates-Finder/releases/tag/v1.0.0)
[![Backend: Rust](https://img.shields.io/badge/Backend-Rust%20%2B%20Rayon-DEA584?logo=rust&logoColor=black)](https://www.rust-lang.org)
[![Framework: Tauri v2](https://img.shields.io/badge/Framework-Tauri%20v2-FFC131?logo=tauri&logoColor=black)](https://v2.tauri.app)
[![Languages: EN & AR](https://img.shields.io/badge/Languages-English%20%26%20Arabic%20(RTL)-0284c7)](#features)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Release: v1.0.0](https://img.shields.io/badge/Release-v1.0.0-success.svg)](https://github.com/MooPuu/Enki-Duplicates-Finder/releases/tag/v1.0.0)

<p>
  <a href="https://github.com/MooPuu/Enki-Duplicates-Finder/releases/download/v1.0.0/Enki-Duplicates-Finder-Portable.exe"><strong>Download Portable (.exe)</strong></a> •
  <a href="https://github.com/MooPuu/Enki-Duplicates-Finder/releases/download/v1.0.0/Enki-Duplicates-Finder-Setup.exe"><strong>Download Setup (.exe)</strong></a> •
  <a href="https://github.com/MooPuu/Enki-Duplicates-Finder/releases/download/v1.0.0/Enki-Duplicates-Finder-Setup.msi"><strong>Download MSI (.msi)</strong></a>
</p>

> **100% Free & Open-Source (MIT) Native Rust Duplicate Finder**  
> **4 Detection Modes** (Exact Binary SHA-256 • Smart Content • Folder Tree • Similar Media) • **Multithreaded Rayon Hashing** • **Safe Recycle Bin & NTFS Hardlink Replacement** • **Full English & Arabic (RTL) UI with Dark & Light Themes**.

</div>

---

## Features

- **Blazing-Fast Multithreaded Rust Engine**
  - Built on Rust + Rayon with a 3-tier exact-match pipeline: **Tier 1 Exact Byte Size** → **Tier 2 Partial Header Hash** → **Tier 3 Streaming SHA-256** (100% bit-for-bit guarantee).
  - Real-time live progress reporting and instant scan cancellation.
- **Flexible Scan Targets**
  - **Scan Entire Computer** in 1 click, **Select Specific Drive(s)** via the interactive drive picker modal (with live capacity bars), **Add Multiple Folders**, or **Drag & Drop** directories directly onto the staging canvas.
  - **Floating Quick-Scan Action Button** that adapts position automatically for LTR (bottom-right) and RTL Arabic (bottom-left).
- **Safe Cleanup & Disk Space Reclamation**
  - **Native Windows Recycle Bin**: Safely trash duplicate files without permanent data loss.
  - **NTFS Hardlink Replacement**: Reclaim disk space by replacing duplicate files with NTFS hardlinks while keeping every file path intact.
  - **Designated Master Folder**: Protect a master directory so original files inside it are never selected for deletion.
- **One-Click Smart Selection Rules**
  - Automatically keep the **Newest**, **Oldest**, **Largest**, or **Master Folder** copy across thousands of duplicate groups.
- **High-Performance Virtual Scrolling & Visual Analytics**
  - Smooth virtualized results table capable of rendering tens of thousands of rows with instant search filtering.
  - Built-in interactive SVG charts breaking down wasted space and duplicate distribution by file category.
  - Export full scan reports to **CSV**, **JSON**, or **HTML**.
- **Modern Bilingual UI (English & Arabic)**
  - Clean glassmorphic desktop design with Heroicons, **Dark** and **Light** themes, and complete **Arabic (RTL)** layout mirroring.

---

## Scan Modes

| Mode | Detection Strategy | Best For |
| :--- | :--- | :--- |
| **Exact Binary** | Size → Partial Hash → Full Streaming SHA-256 | 100% identical files of any type |
| **Smart Content** | Normalized content & extension-aware matching | Documents, archives, and renamed copies |
| **Folder Tree** | Aggregate directory size & file count matching | Entire duplicated project or backup folders |
| **Similar Media** | Media-focused similarity & threshold matching | Photos, videos, and audio libraries |

---

## Downloads

Pre-built Windows x64 binaries are available on the [Releases](https://github.com/MooPuu/Enki-Duplicates-Finder/releases/tag/v1.0.0) page:

- **`Enki-Duplicates-Finder-Portable.exe`** — Standalone portable executable (no installation required).
- **`Enki-Duplicates-Finder-Setup.exe`** — NSIS Windows installer with Start Menu & Desktop shortcuts.
- **`Enki-Duplicates-Finder-Setup.msi`** — Standard Windows MSI installer package.

---

## Building from Source

### Prerequisites
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- [Node.js](https://nodejs.org/) (v18+)
- Windows 10/11 with WebView2 Runtime (pre-installed on Windows 11)

### Commands

```bash
# Install frontend dev dependencies
npm install

# Run in development mode
npx @tauri-apps/cli dev

# Build optimized release executable & Windows installers (NSIS + MSI)
npx @tauri-apps/cli build
```

---

## Tech Stack

- **Core Engine**: Rust (`walkdir`, `sha2`, `md-5`, `rayon`, `trash`)
- **Desktop Shell**: Tauri v2 (`tauri-plugin-dialog`, `tauri-plugin-opener`)
- **Frontend**: Vanilla HTML5, CSS3 (Custom Properties + Dark/Light/RTL), ES6 JavaScript, Heroicons

---

## License

This project is licensed under the [MIT License](LICENSE).
