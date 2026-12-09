use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use rusqlite::Connection;

use crate::commands::fs::{DiscoveredPage, FsError, MAX_SCAN_FILES, PathIdentity, natural_order};
use crate::db::{get_manga_mismatch_info, list_library};

use super::types::{ChapterPreviewDto, DesktopImportPlanResponse, PlannedDesktopTitleDto};

const MAX_TITLES: usize = 1_000;
type TitleGroup<'a> = (String, String, Vec<(String, &'a DiscoveredPage)>);

fn compute_chapter_previews_from_pages(
    pages: &[(String, &DiscoveredPage)],
) -> (Vec<ChapterPreviewDto>, Option<String>) {
    let mut groups: HashMap<String, usize> = HashMap::new();
    let total = pages.len();
    let mut cover: Option<&str> = None;
    let mut first_page: Option<&str> = None;

    for (rel, _) in pages {
        let is_root = !rel.contains('/');
        if is_root {
            let lower = rel.to_ascii_lowercase();
            if lower.starts_with("thumbnail.") || lower.starts_with("cover.") {
                if cover.is_none_or(|current| natural_order(rel, current).is_lt()) {
                    cover = Some(rel);
                }
                if total > 1 {
                    continue;
                }
            }
        }
        if first_page.is_none_or(|current| natural_order(rel, current).is_lt()) {
            first_page = Some(rel);
        }
        let chapter_name = if is_root {
            "Root pages".to_string()
        } else {
            let parts: Vec<&str> = rel.split('/').collect();
            parts[..parts.len() - 1].join(" / ")
        };
        *groups.entry(chapter_name).or_insert(0) += 1;
    }

    let mut result: Vec<ChapterPreviewDto> = groups
        .into_iter()
        .map(|(name, page_count)| ChapterPreviewDto { name, page_count })
        .collect();
    result.sort_by(|a, b| natural_order(&a.name, &b.name));
    (result, cover.or(first_page).map(str::to_owned))
}

pub fn build_import_plans<'a>(
    root: &Path,
    candidates: impl IntoIterator<Item = &'a DiscoveredPage>,
    split_collection: bool,
    default_target_id: Option<&str>,
    target_overrides: &HashMap<String, Option<String>>,
    conn: &Connection,
) -> Result<DesktopImportPlanResponse, FsError> {
    let candidates: Vec<_> = candidates.into_iter().take(MAX_SCAN_FILES + 1).collect();
    if candidates.len() > MAX_SCAN_FILES {
        return Err(FsError::TooLarge(format!(
            "Selected image candidates exceed limit of {MAX_SCAN_FILES}"
        )));
    }

    let root_str = root.to_string_lossy().to_string();
    let root_folder_name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Manga".to_string());

    let grouped: Vec<TitleGroup<'_>> = if !split_collection || candidates.is_empty() {
        let items = candidates
            .into_iter()
            .map(|c| {
                let abs = Path::new(&c.absolute_path);
                let rel = match abs.strip_prefix(root) {
                    Ok(p) => p.to_string_lossy().replace('\\', "/"),
                    Err(_) => c.relative_path.replace('\\', "/"),
                };
                (rel, c)
            })
            .collect();
        vec![(root_folder_name.clone(), root_str.clone(), items)]
    } else {
        type GroupBucket<'a> = (String, Vec<(String, &'a DiscoveredPage)>);
        let mut by_title: BTreeMap<String, GroupBucket<'_>> = BTreeMap::new();
        for c in candidates {
            let abs = Path::new(&c.absolute_path);
            let rel = match abs.strip_prefix(root) {
                Ok(p) => p.to_string_lossy().replace('\\', "/"),
                Err(_) => c.relative_path.replace('\\', "/"),
            };
            let mut parts = rel.splitn(2, '/');
            let first = parts.next().unwrap_or("");
            let rest = parts.next();

            let (title_name, child_rel, child_local_path) = if let Some(sub_rel) = rest {
                (
                    first.to_string(),
                    sub_rel.to_string(),
                    root.join(first).to_string_lossy().to_string(),
                )
            } else {
                (
                    format!("{root_folder_name} — root pages"),
                    rel,
                    root_str.clone(),
                )
            };

            let entry = by_title
                .entry(title_name)
                .or_insert_with(|| (child_local_path, Vec::new()));
            entry.1.push((child_rel, c));
            if by_title.len() > MAX_TITLES {
                return Err(FsError::TooLarge(format!(
                    "Selected titles exceed limit of {MAX_TITLES}"
                )));
            }
        }

        let mut sorted: Vec<TitleGroup<'_>> = by_title
            .into_iter()
            .map(|(title, (lp, pages))| (title, lp, pages))
            .collect();
        sorted.sort_by(|a, b| natural_order(&a.0, &b.0));
        sorted
    };

    let library = list_library(conn).map_err(|e| FsError::Io(e.to_string()))?;
    let mut plans = Vec::with_capacity(grouped.len());
    let mut identities = HashMap::new();

    for (idx, (title_name, child_local_path, group_pages)) in grouped.into_iter().enumerate() {
        if group_pages.len() > MAX_SCAN_FILES {
            return Err(FsError::TooLarge(format!(
                "Image candidates per title exceed limit of {MAX_SCAN_FILES}"
            )));
        }

        let (chapters, cover_path) = compute_chapter_previews_from_pages(&group_pages);

        let candidate = PathIdentity::new(&child_local_path);
        let same_folder = library.iter().find(|s| {
            s.local_path.as_deref().is_some_and(|path| {
                identities
                    .entry(path)
                    .or_insert_with(|| PathIdentity::new(path))
                    .matches(&candidate)
            })
        });
        let mut duplicate_folder = false;
        if let Some(existing) = same_folder {
            let (images, indexed_pages): (Option<usize>, usize) = conn
                .query_row(
                    "SELECT image_count, (SELECT COUNT(*) FROM pages WHERE manga_id = manga.id) FROM manga WHERE id = ?1",
                    [&existing.id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(|e| FsError::Io(e.to_string()))?;
            duplicate_folder = images.map_or_else(
                || chapters.iter().map(|c| c.page_count).sum::<usize>() <= indexed_pages,
                |count| group_pages.len() <= count,
            );
        }

        let override_key_idx = idx.to_string();
        let resolved_target_id: Option<String> =
            if let Some(over) = target_overrides.get(&override_key_idx) {
                over.as_ref()
                    .filter(|s| !s.is_empty() && *s != "new")
                    .cloned()
            } else if let Some(over) = target_overrides.get(&child_local_path) {
                over.as_ref()
                    .filter(|s| !s.is_empty() && *s != "new")
                    .cloned()
            } else if let Some(tid) = default_target_id {
                if tid.is_empty() {
                    None
                } else {
                    Some(tid.to_string())
                }
            } else {
                same_folder.map(|s| s.id.clone())
            };

        let mut target_title: Option<String> = None;
        let mut sort = "natural".to_string();
        let mut title_mismatch = false;
        let mut content_mismatch = false;

        if let Some(ref tid) = resolved_target_id {
            if let Some((existing_title, existing_sort, old_pages)) =
                get_manga_mismatch_info(conn, tid, 24).map_err(|e| FsError::Io(e.to_string()))?
            {
                target_title = Some(existing_title.clone());
                sort = existing_sort.unwrap_or_else(|| "natural".to_string());
                title_mismatch = existing_title != title_name;

                if old_pages.is_empty() {
                    content_mismatch = true;
                } else {
                    let group_lookup: HashMap<&str, (u64, f64)> = group_pages
                        .iter()
                        .map(|(rel, p)| (rel.as_str(), (p.size, p.modified)))
                        .collect();

                    let mut sample_len = 0usize;
                    let mut matched = 0usize;
                    for (old_path, old_size, old_mod) in &old_pages {
                        sample_len += 1;
                        if let Some(&(cand_size, cand_mod)) = group_lookup.get(old_path.as_str()) {
                            if cand_size == *old_size && (cand_mod - *old_mod).abs() < 1000.0 {
                                matched += 1;
                            }
                        }
                    }
                    if sample_len == 0 || (matched as f64) < (sample_len as f64) * 0.5 {
                        content_mismatch = true;
                    }
                }
            }
        }

        plans.push(PlannedDesktopTitleDto {
            title: same_folder.map_or(title_name, |s| s.title.clone()),
            local_path: child_local_path,
            candidate_count: group_pages.len(),
            chapters,
            cover_path,
            target_id: resolved_target_id,
            target_title,
            sort,
            duplicate_folder,
            content_mismatch,
            title_mismatch,
            issues: Vec::new(),
        });
    }

    Ok(DesktopImportPlanResponse {
        root_path: root_str,
        plans,
    })
}
