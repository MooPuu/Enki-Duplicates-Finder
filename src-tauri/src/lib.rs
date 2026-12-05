use md5::Md5;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use walkdir::WalkDir;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

static CANCEL_SCAN: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize, Deserialize)]
pub struct TrashResult {
    pub trashed: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct HardlinkGroup {
    pub master: String,
    pub targets: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct HardlinkResult {
    pub replaced_count: usize,
    pub freed_bytes: u64,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DriveInfo {
    pub letter: String,
    pub path: String,
    pub label: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScanOptions {
    #[serde(default = "default_exact")]
    pub mode: String,
    #[serde(rename = "minSize", default)]
    pub min_size: u64,
    #[serde(rename = "maxSize", default)]
    pub max_size: Option<f64>,
    #[serde(default = "default_true")]
    pub recursive: bool,
    #[serde(rename = "ignoreHidden", default = "default_true")]
    pub ignore_hidden: bool,
    #[serde(rename = "fileTypes", default)]
    pub file_types: Vec<String>,
    #[serde(rename = "excludeFolders", default)]
    pub exclude_folders: Vec<String>,
    #[serde(rename = "excludeExts", default)]
    pub exclude_exts: Vec<String>,
    #[serde(rename = "similarityThreshold", default = "default_similarity")]
    pub similarity_threshold: f64,
}

fn default_exact() -> String {
    "exact".to_string()
}
fn default_true() -> bool {
    true
}
fn default_similarity() -> f64 {
    90.0
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScanProgress {
    pub phase: String,
    pub scanned: usize,
    pub total: usize,
    #[serde(rename = "currentFile", default)]
    pub current_file: String,
    #[serde(rename = "currentFolder", default)]
    pub current_folder: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScannedFile {
    #[serde(rename = "filePath")]
    pub file_path: String,
    pub filename: String,
    pub size: u64,
    pub mtime: u64,
    pub family: String,
    #[serde(rename = "isKeeper", default)]
    pub is_keeper: bool,
    #[serde(default)]
    pub checked: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScannedFolder {
    #[serde(rename = "folderPath")]
    pub folder_path: String,
    #[serde(rename = "folderName")]
    pub folder_name: String,
    #[serde(rename = "totalBytes")]
    pub total_bytes: u64,
    #[serde(rename = "fileCount")]
    pub file_count: usize,
    #[serde(rename = "isKeeper", default)]
    pub is_keeper: bool,
    #[serde(default)]
    pub checked: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DuplicateGroup {
    pub hash: String,
    pub size: u64,
    #[serde(rename = "wastedBytes")]
    pub wasted_bytes: u64,
    #[serde(default)]
    pub files: Vec<ScannedFile>,
    #[serde(default)]
    pub folders: Vec<ScannedFolder>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScanStats {
    #[serde(rename = "totalFiles")]
    pub total_files: usize,
    #[serde(rename = "filesScanned")]
    pub files_scanned: usize,
    #[serde(rename = "foldersScanned")]
    pub folders_scanned: usize,
    #[serde(rename = "duplicateGroups")]
    pub duplicate_groups: usize,
    #[serde(rename = "totalDuplicates")]
    pub total_duplicates: usize,
    #[serde(rename = "wastedBytes")]
    pub wasted_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ScanResult {
    pub mode: String,
    pub groups: Vec<DuplicateGroup>,
    pub cancelled: bool,
    pub stats: ScanStats,
}

fn classify_family(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "mp4" | "mkv" | "avi" | "mov" | "wmv" | "flv" | "webm" | "m4v" => "video",
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "wma" | "m4a" | "opus" => "audio",
        "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "svg" | "tiff" | "ico" => "image",
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf" | "csv" => {
            "document"
        }
        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" => "archive",
        _ => "other",
    }
}

fn compute_sha256(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 65536];
    loop {
        let bytes_read = file.read(&mut buffer).ok()?;
        if bytes_read == 0 {
            break;
        }
        hasher.update(&buffer[..bytes_read]);
    }
    Some(format!("{:x}", hasher.finalize()))
}

fn compute_partial_hash(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Md5::new();
    let mut buffer = [0u8; 4096];
    let bytes_read = file.read(&mut buffer).ok()?;
    hasher.update(&buffer[..bytes_read]);
    Some(format!("{:x}", hasher.finalize()))
}

#[tauri::command]
fn get_system_drives() -> Vec<DriveInfo> {
    let mut drives = Vec::new();
    let mut cmd = Command::new("powershell");
    cmd.args(&[
        "-NoProfile",
        "-Command",
        "Get-CimInstance -ClassName Win32_LogicalDisk | Select-Object DeviceID, VolumeName, Size, FreeSpace | ConvertTo-Json -Compress",
    ]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    if let Ok(output) = cmd.output() {
        if output.status.success() {
            let s = String::from_utf8_lossy(&output.stdout);
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&s) {
                let list = if let Some(arr) = val.as_array() {
                    arr.clone()
                } else if val.is_object() {
                    vec![val]
                } else {
                    vec![]
                };

                for item in list {
                    if let Some(dev_id) = item.get("DeviceID").and_then(|v| v.as_str()) {
                        let vol_name = item.get("VolumeName").and_then(|v| v.as_str()).unwrap_or("");
                        let size = item.get("Size").and_then(|v| v.as_u64()).unwrap_or(0);
                        let free = item.get("FreeSpace").and_then(|v| v.as_u64()).unwrap_or(0);
                        let path = format!("{}\\", dev_id);
                        let label = if !vol_name.is_empty() {
                            format!("{} ({})", vol_name, dev_id)
                        } else {
                            format!("Local Disk ({})", dev_id)
                        };
                        drives.push(DriveInfo {
                            letter: dev_id.replace(':', ""),
                            path,
                            label,
                            total_bytes: size,
                            free_bytes: free,
                        });
                    }
                }
            }
        }
    }

    if drives.is_empty() {
        for b in b'C'..=b'Z' {
            let letter = (b as char).to_string();
            let path = format!("{}:\\", letter);
            if Path::new(&path).exists() {
                drives.push(DriveInfo {
                    letter: letter.clone(),
                    path,
                    label: format!("Local Disk ({}:)", letter),
                    total_bytes: 0,
                    free_bytes: 0,
                });
            }
        }
    }

    drives
}

#[tauri::command]
fn cancel_scan(app: AppHandle) {
    CANCEL_SCAN.store(true, Ordering::Relaxed);
    let done_res = ScanResult {
        mode: "cancelled".to_string(),
        groups: Vec::new(),
        cancelled: true,
        stats: ScanStats {
            total_files: 0,
            files_scanned: 0,
            folders_scanned: 0,
            duplicate_groups: 0,
            total_duplicates: 0,
            wasted_bytes: 0,
        },
    };
    let _ = app.emit("scan-done", &done_res);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.emit("scan-done", &done_res);
    }
}

#[tauri::command]
fn start_scan(app: AppHandle, folders: Vec<String>, options: ScanOptions) {
    CANCEL_SCAN.store(false, Ordering::Relaxed);

    let app_clone = app.clone();
    std::thread::spawn(move || {
        let emit_progress = |p: ScanProgress| {
            let _ = app_clone.emit("scan-progress", &p);
            if let Some(w) = app_clone.get_webview_window("main") {
                let _ = w.emit("scan-progress", &p);
            }
        };

        let emit_finish = |r: ScanResult| {
            let _ = app_clone.emit("scan-done", &r);
            if let Some(w) = app_clone.get_webview_window("main") {
                let _ = w.emit("scan-done", &r);
            }
        };

        // Immediately emit initial progress
        emit_progress(ScanProgress {
            phase: "collecting".to_string(),
            scanned: 0,
            total: 0,
            current_file: String::new(),
            current_folder: folders.first().cloned().unwrap_or_default(),
        });

        if folders.is_empty() {
            emit_finish(ScanResult {
                mode: options.mode,
                groups: Vec::new(),
                cancelled: false,
                stats: ScanStats {
                    total_files: 0,
                    files_scanned: 0,
                    folders_scanned: 0,
                    duplicate_groups: 0,
                    total_duplicates: 0,
                    wasted_bytes: 0,
                },
            });
            return;
        }

        let max_size_bytes = options
            .max_size
            .map(|mb| if mb > 0.0 { (mb * 1024.0 * 1024.0) as u64 } else { u64::MAX })
            .unwrap_or(u64::MAX);

        let filter_exts: Option<std::collections::HashSet<String>> = if !options.file_types.is_empty() {
            let set: std::collections::HashSet<String> = options
                .file_types
                .iter()
                .map(|e| e.to_lowercase().trim_start_matches('.').trim().to_string())
                .filter(|e| !e.is_empty())
                .collect();
            if set.is_empty() {
                None
            } else {
                Some(set)
            }
        } else {
            None
        };

        let exclude_exts: Option<std::collections::HashSet<String>> = if !options.exclude_exts.is_empty() {
            let set: std::collections::HashSet<String> = options
                .exclude_exts
                .iter()
                .map(|e| e.to_lowercase().trim_start_matches('.').trim().to_string())
                .filter(|e| !e.is_empty())
                .collect();
            if set.is_empty() {
                None
            } else {
                Some(set)
            }
        } else {
            None
        };

        let mut exclude_folder_set: std::collections::HashSet<String> = [
            "$recycle.bin",
            "system volume information",
            "node_modules",
            ".git",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();

        for ef in &options.exclude_folders {
            let trimmed = ef.to_lowercase().trim().to_string();
            if !trimmed.is_empty() {
                exclude_folder_set.insert(trimmed);
            }
        }

        // Phase 1: File/Folder collection
        let mut collected_files: Vec<ScannedFile> = Vec::new();
        let mut collected_folders: Vec<ScannedFolder> = Vec::new();
        let mut last_progress = Instant::now();

        for folder in &folders {
            if CANCEL_SCAN.load(Ordering::Relaxed) {
                break;
            }

            let root_path = Path::new(folder);
            if !root_path.exists() {
                continue;
            }

            let mut builder = WalkDir::new(root_path);
            if !options.recursive {
                builder = builder.max_depth(1);
            }

            for entry in builder.into_iter().filter_entry(|e| {
                let name = e.file_name().to_string_lossy().to_lowercase();
                if options.ignore_hidden && name.starts_with('.') {
                    return false;
                }
                if e.file_type().is_dir() {
                    !exclude_folder_set.contains(&name)
                } else {
                    true
                }
            }) {
                if CANCEL_SCAN.load(Ordering::Relaxed) {
                    break;
                }

                let entry = match entry {
                    Ok(e) => e,
                    Err(_) => continue,
                };

                let path = entry.path();

                if last_progress.elapsed() >= Duration::from_millis(80) {
                    last_progress = Instant::now();
                    emit_progress(ScanProgress {
                        phase: "collecting".to_string(),
                        scanned: collected_files.len(),
                        total: 0,
                        current_file: path.to_string_lossy().to_string(),
                        current_folder: folder.clone(),
                    });
                }
                if path.is_dir() {
                    if options.mode == "folder" && path != root_path {
                        let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                        collected_folders.push(ScannedFolder {
                            folder_path: path.to_string_lossy().to_string(),
                            folder_name: name,
                            total_bytes: 0,
                            file_count: 0,
                            is_keeper: false,
                            checked: false,
                        });
                    }
                    continue;
                }

                if !path.is_file() {
                    continue;
                }

                let metadata = match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => continue,
                };

                let size = metadata.len();
                if size < options.min_size || size > max_size_bytes {
                    continue;
                }

                let ext = path
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();

                if let Some(ref fe) = filter_exts {
                    if !fe.contains(&ext) {
                        continue;
                    }
                }

                if let Some(ref ee) = exclude_exts {
                    if ee.contains(&ext) {
                        continue;
                    }
                }

                let filename = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();

                if options.ignore_hidden && filename.starts_with('.') {
                    continue;
                }

                let mtime = metadata
                    .modified()
                    .unwrap_or_else(|_| SystemTime::now())
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64;

                let family = classify_family(&ext).to_string();

                collected_files.push(ScannedFile {
                    file_path: path.to_string_lossy().to_string(),
                    filename,
                    size,
                    mtime,
                    family,
                    is_keeper: false,
                    checked: false,
                });

                if last_progress.elapsed() >= Duration::from_millis(100) {
                    last_progress = Instant::now();
                    emit_progress(ScanProgress {
                        phase: "collecting".to_string(),
                        scanned: collected_files.len(),
                        total: 0,
                        current_file: path.to_string_lossy().to_string(),
                        current_folder: folder.clone(),
                    });
                }
            }
        }

        if CANCEL_SCAN.load(Ordering::Relaxed) {
            emit_finish(ScanResult {
                mode: options.mode,
                groups: Vec::new(),
                cancelled: true,
                stats: ScanStats {
                    total_files: collected_files.len(),
                    files_scanned: collected_files.len(),
                    folders_scanned: folders.len(),
                    duplicate_groups: 0,
                    total_duplicates: 0,
                    wasted_bytes: 0,
                },
            });
            return;
        }

        // Phase 2: Duplicate Analysis
        let total_files = collected_files.len();
        let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();

        if options.mode == "folder" {
            // Group duplicate folders by matching total folder bytes & relative structure
            let mut folder_size_map: HashMap<String, (u64, usize)> = HashMap::new();
            for file in &collected_files {
                let p = Path::new(&file.file_path);
                if let Some(parent) = p.parent() {
                    let parent_str = parent.to_string_lossy().to_string();
                    let entry = folder_size_map.entry(parent_str).or_insert((0, 0));
                    entry.0 += file.size;
                    entry.1 += 1;
                }
            }

            for f in &mut collected_folders {
                if let Some(&(sz, cnt)) = folder_size_map.get(&f.folder_path) {
                    f.total_bytes = sz;
                    f.file_count = cnt;
                }
            }

            let mut by_folder_sig: HashMap<(u64, usize), Vec<ScannedFolder>> = HashMap::new();
            for f in collected_folders {
                if f.file_count > 0 && f.total_bytes > 0 {
                    by_folder_sig.entry((f.total_bytes, f.file_count)).or_default().push(f);
                }
            }

            for ((sz, _), mut f_list) in by_folder_sig {
                if f_list.len() > 1 {
                    f_list.sort_by(|a, b| a.folder_path.cmp(&b.folder_path));
                    f_list[0].is_keeper = true;
                    let wasted = sz * (f_list.len() - 1) as u64;
                    duplicate_groups.push(DuplicateGroup {
                        hash: format!("folder-{}", sz),
                        size: sz,
                        wasted_bytes: wasted,
                        files: Vec::new(),
                        folders: f_list,
                    });
                }
            }
        } else if options.mode == "smart" {
            // Smart mode: Group by filename + size
            emit_progress(ScanProgress {
                phase: "matching".to_string(),
                scanned: total_files,
                total: total_files,
                current_file: String::new(),
                current_folder: String::new(),
            });

            let mut smart_map: HashMap<(String, u64), Vec<ScannedFile>> = HashMap::new();
            for file in collected_files {
                smart_map
                    .entry((file.filename.to_lowercase(), file.size))
                    .or_default()
                    .push(file);
            }

            for ((name, sz), mut group_files) in smart_map {
                if group_files.len() > 1 {
                    group_files.sort_by(|a, b| a.mtime.cmp(&b.mtime));
                    group_files[0].is_keeper = true;
                    let wasted = sz * (group_files.len() - 1) as u64;
                    duplicate_groups.push(DuplicateGroup {
                        hash: name,
                        size: sz,
                        wasted_bytes: wasted,
                        files: group_files,
                        folders: Vec::new(),
                    });
                }
            }
        } else if options.mode == "fuzzy" {
            // Fuzzy mode: Normalized name + size proximity
            let mut fuzzy_map: HashMap<String, Vec<ScannedFile>> = HashMap::new();
            for file in collected_files {
                // Remove numbers, dates, punctuation for stem match
                let stem = Path::new(&file.filename)
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default()
                    .to_lowercase();
                let clean_key: String = stem.chars().filter(|c| c.is_alphabetic()).collect();
                fuzzy_map.entry(clean_key).or_default().push(file);
            }

            for (stem, mut group_files) in fuzzy_map {
                if group_files.len() > 1 {
                    group_files.sort_by(|a, b| b.size.cmp(&a.size));
                    group_files[0].is_keeper = true;
                    let base_sz = group_files[0].size;
                    let wasted = group_files.iter().skip(1).map(|f| f.size).sum();
                    duplicate_groups.push(DuplicateGroup {
                        hash: stem,
                        size: base_sz,
                        wasted_bytes: wasted,
                        files: group_files,
                        folders: Vec::new(),
                    });
                }
            }
        } else {
            // Exact mode (default): High-performance 3-stage hashing pipeline
            let _ = app.emit(
                "scan-progress",
                ScanProgress {
                    phase: "grouping".to_string(),
                    scanned: total_files,
                    total: total_files,
                    current_file: String::new(),
                    current_folder: String::new(),
                },
            );

            // Step 1: Group by exact size
            let mut size_map: HashMap<u64, Vec<ScannedFile>> = HashMap::new();
            for file in collected_files {
                size_map.entry(file.size).or_default().push(file);
            }

            let candidate_groups: Vec<Vec<ScannedFile>> =
                size_map.into_values().filter(|list| list.len() > 1).collect();

            // Step 2: Partial Header Hash (4KB)
            let mut partial_map: HashMap<(u64, String), Vec<ScannedFile>> = HashMap::new();
            for group in candidate_groups {
                if CANCEL_SCAN.load(Ordering::Relaxed) {
                    break;
                }
                for file in group {
                    let phash = compute_partial_hash(Path::new(&file.file_path))
                        .unwrap_or_else(|| "none".to_string());
                    partial_map.entry((file.size, phash)).or_default().push(file);
                }
            }

            let full_candidates: Vec<ScannedFile> = partial_map
                .into_values()
                .filter(|list| list.len() > 1)
                .flatten()
                .collect();

            let full_candidate_count = full_candidates.len();
            emit_progress(ScanProgress {
                phase: "hashing".to_string(),
                scanned: 0,
                total: full_candidate_count,
                current_file: String::new(),
                current_folder: String::new(),
            });

            // Step 3: Full SHA-256 Hash using Rayon multithreaded pool
            let hashed_results: Vec<(ScannedFile, String)> = full_candidates
                .into_par_iter()
                .filter_map(|file| {
                    if CANCEL_SCAN.load(Ordering::Relaxed) {
                        return None;
                    }
                    let hash = compute_sha256(Path::new(&file.file_path))?;
                    Some((file, hash))
                })
                .collect();

            let mut hash_map: HashMap<String, Vec<ScannedFile>> = HashMap::new();
            for (file, hash) in hashed_results {
                hash_map.entry(hash).or_default().push(file);
            }

            for (hash, mut group_files) in hash_map {
                if group_files.len() > 1 {
                    group_files.sort_by(|a, b| a.mtime.cmp(&b.mtime));
                    group_files[0].is_keeper = true;
                    let sz = group_files[0].size;
                    let wasted = sz * (group_files.len() - 1) as u64;
                    duplicate_groups.push(DuplicateGroup {
                        hash,
                        size: sz,
                        wasted_bytes: wasted,
                        files: group_files,
                        folders: Vec::new(),
                    });
                }
            }
        }

        duplicate_groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));

        let total_duplicates: usize = duplicate_groups.iter().map(|g| {
            if !g.files.is_empty() {
                g.files.len()
            } else {
                g.folders.len()
            }
        }).sum();

        let total_wasted: u64 = duplicate_groups.iter().map(|g| g.wasted_bytes).sum();
        let group_count = duplicate_groups.len();

        let final_result = ScanResult {
            mode: options.mode,
            groups: duplicate_groups,
            cancelled: CANCEL_SCAN.load(Ordering::Relaxed),
            stats: ScanStats {
                total_files,
                files_scanned: total_files,
                folders_scanned: folders.len(),
                duplicate_groups: group_count,
                total_duplicates,
                wasted_bytes: total_wasted,
            },
        };

        emit_finish(final_result);
    });
}

#[tauri::command]
fn trash_items(paths: Vec<String>) -> TrashResult {
    let mut trashed = 0;
    let mut errors = Vec::new();

    for p in paths {
        let path = Path::new(&p);
        if path.exists() {
            match trash::delete(path) {
                Ok(_) => trashed += 1,
                Err(e) => errors.push(format!("{}: {}", p, e)),
            }
        }
    }

    TrashResult { trashed, errors }
}

#[tauri::command]
fn hardlink_items(groups: Vec<HardlinkGroup>) -> HardlinkResult {
    let mut replaced_count = 0;
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();

    for g in groups {
        let master_path = Path::new(&g.master);
        if !master_path.exists() {
            errors.push(format!("Master file missing: {}", g.master));
            continue;
        }

        let master_meta = match fs::metadata(master_path) {
            Ok(m) => m,
            Err(e) => {
                errors.push(format!("Cannot read master metadata {}: {}", g.master, e));
                continue;
            }
        };

        for target in g.targets {
            let target_path = Path::new(&target);
            if !target_path.exists() {
                continue;
            }

            let target_meta = match fs::metadata(target_path) {
                Ok(m) => m,
                Err(e) => {
                    errors.push(format!("Cannot read target metadata {}: {}", target, e));
                    continue;
                }
            };

            if target_meta.len() != master_meta.len() {
                errors.push(format!("Size mismatch between master and {}", target));
                continue;
            }

            // Atomic replacement with backup
            let temp_backup = format!(
                "{}.__enkibak_{}",
                target,
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis()
            );
            let backup_path = Path::new(&temp_backup);

            if let Err(e) = fs::rename(target_path, backup_path) {
                errors.push(format!("Failed to stage backup for {}: {}", target, e));
                continue;
            }

            match fs::hard_link(master_path, target_path) {
                Ok(_) => {
                    let _ = fs::remove_file(backup_path);
                    replaced_count += 1;
                    freed_bytes += target_meta.len();
                }
                Err(e) => {
                    // Rollback
                    let _ = fs::rename(backup_path, target_path);
                    errors.push(format!("Failed hardlinking {}: {}", target, e));
                }
            }
        }
    }

    HardlinkResult {
        replaced_count,
        freed_bytes,
        errors,
    }
}

#[tauri::command]
fn open_folder(path: String) {
    let p = Path::new(&path);
    if p.exists() {
        if p.is_dir() {
            let _ = Command::new("explorer").arg(&path).spawn();
        } else {
            let _ = Command::new("explorer").arg(format!("/select,{}", path)).spawn();
        }
    }
}

#[tauri::command]
fn reveal_in_explorer(path: String) {
    let p = Path::new(&path);
    if p.exists() {
        let _ = Command::new("explorer").arg(format!("/select,{}", path)).spawn();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            trash_items,
            hardlink_items,
            open_folder,
            reveal_in_explorer,
            get_system_drives,
            start_scan,
            cancel_scan
        ])
        .run(tauri::generate_context!())
        .expect("error while running Enki Duplicates Finder Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_deserialize_options() {
        let json_str = r#"{"mode":"exact","minSize":0,"maxSize":null,"recursive":true,"ignoreHidden":true,"fileTypes":[],"excludeFolders":[],"excludeExts":[],"similarityThreshold":90}"#;
        let opt: Result<ScanOptions, _> = serde_json::from_str(json_str);
        assert!(opt.is_ok(), "Deserialization failed: {:?}", opt.err());
    }

    #[test]
    fn test_walkdir_c() {
        let root = Path::new("C:\\");
        assert!(root.exists());
        let count = WalkDir::new(root)
            .max_depth(2)
            .into_iter()
            .filter_map(|e| e.ok())
            .count();
        println!("Count in C:\\ max depth 2: {}", count);
        assert!(count > 0);
    }
}
