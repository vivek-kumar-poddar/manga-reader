use std::collections::HashSet;

use super::types::{PageDto, PositionDto, PreviousChapterDto, PreviousMangaDto, PreviousPageDto};

fn is_combining_mark(c: char) -> bool {
    matches!(
        c as u32,
        0x0300..=0x036F
            | 0x0483..=0x0489
            | 0x0591..=0x05BD
            | 0x05BF
            | 0x05C1..=0x05C2
            | 0x05C4..=0x05C5
            | 0x05C7
            | 0x0610..=0x061A
            | 0x064B..=0x065F
            | 0x0670
            | 0x06D6..=0x06ED
            | 0x0730..=0x074A
            | 0x07A6..=0x07B0
            | 0x07EB..=0x07F3
            | 0x0816..=0x082D
            | 0x0859..=0x085B
            | 0x08D3..=0x0903
            | 0x093A..=0x094F
            | 0x0951..=0x0957
            | 0x0962..=0x0963
            | 0x0981..=0x0983
            | 0x09BC..=0x09CD
            | 0x09D7
            | 0x09E2..=0x09E3
            | 0x09FE
            | 0x0A01..=0x0A51
            | 0x0A70..=0x0A75
            | 0x0A81..=0x0AE3
            | 0x0AFA..=0x0AFF
            | 0x0B01..=0x0B63
            | 0x0B82..=0x0BD7
            | 0x0C00..=0x0C63
            | 0x0C81..=0x0CE3
            | 0x0D00..=0x0D63
            | 0x0D81..=0x0DDF
            | 0x0E31..=0x0E3A
            | 0x0E47..=0x0E4E
            | 0x0EB1..=0x0EBC
            | 0x0EC8..=0x0ECD
            | 0x0F18..=0x0F19
            | 0x0F35
            | 0x0F37
            | 0x0F39
            | 0x0F3E..=0x0F3F
            | 0x0F71..=0x0F84
            | 0x0F86..=0x0F87
            | 0x0F8D..=0x0FBC
            | 0x102B..=0x103E
            | 0x1056..=0x1059
            | 0x105E..=0x1060
            | 0x1062..=0x1064
            | 0x1067..=0x106D
            | 0x1071..=0x1074
            | 0x1082..=0x108D
            | 0x108F
            | 0x109A..=0x109D
            | 0x135D..=0x135F
            | 0x1712..=0x1715
            | 0x1732..=0x1734
            | 0x1752..=0x1753
            | 0x1772..=0x1773
            | 0x17B4..=0x17D3
            | 0x17DD
            | 0x180B..=0x180F
            | 0x1885..=0x1886
            | 0x18A9
            | 0x1920..=0x193B
            | 0x1A17..=0x1A1B
            | 0x1A55..=0x1A7F
            | 0x1AB0..=0x1AFF
            | 0x1B00..=0x1B04
            | 0x1B34..=0x1B44
            | 0x1B6B..=0x1B73
            | 0x1B80..=0x1B82
            | 0x1BA1..=0x1BAD
            | 0x1BE6..=0x1BF3
            | 0x1C24..=0x1C37
            | 0x1CD0..=0x1CF9
            | 0x1DC0..=0x1DFF
            | 0x20D0..=0x20FF
            | 0x302A..=0x302F
            | 0x3099..=0x309A
            | 0xA66F..=0xA67D
            | 0xA69E..=0xA69F
            | 0xA6F0..=0xA6F1
            | 0xA802
            | 0xA806
            | 0xA80B
            | 0xA823..=0xA827
            | 0xA880..=0xA881
            | 0xA8B4..=0xA8C5
            | 0xA8E0..=0xA8F1
            | 0xA8FF..=0xA953
            | 0xA980..=0xA9C0
            | 0xA9E5
            | 0xAA29..=0xAA36
            | 0xAA43
            | 0xAA4C..=0xAA4D
            | 0xAA7B..=0xAA7D
            | 0xAAB0..=0xAABE
            | 0xAAEB..=0xAAEF
            | 0xAAF5..=0xAAF6
            | 0xABE3..=0xABEA
            | 0xABEC..=0xABED
            | 0xFB1E
            | 0xFE00..=0xFE0F
            | 0xFE20..=0xFE2F
    )
}

/// Generates a clean URL slug from a title string.
pub fn generate_slug(name: &str) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;
    for c in name.chars() {
        if c.is_alphanumeric() || is_combining_mark(c) {
            for lc in c.to_lowercase() {
                slug.push(lc);
            }
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
        if slug.len() >= 100 {
            break;
        }
    }
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty()
        || matches!(
            trimmed,
            "read" | "assets" | "api" | "bookmarks" | "index-html" | "index.html"
        )
    {
        "manga".to_string()
    } else {
        trimmed.to_string()
    }
}

pub(crate) fn find_matching_page_index<T>(
    pages: &[T],
    target: Option<&str>,
    path: impl Fn(&T) -> &str,
    name: impl Fn(&T) -> &str,
) -> Option<usize> {
    let target = target?;
    pages
        .iter()
        .position(|page| path(page) == target)
        .or_else(|| {
            let leaf = target.rsplit('/').next().unwrap_or(target);
            let mut matches = pages
                .iter()
                .enumerate()
                .filter(|(_, page)| name(page) == leaf);
            let (index, _) = matches.next()?;
            matches.next().is_none().then_some(index)
        })
}

/// Resolves a reading position against a chapter's newly indexed pages list.
pub fn matching_position(
    p: &PositionDto,
    pages: &[PageDto],
    old_pages: &[PreviousPageDto],
) -> Option<PositionDto> {
    if pages.is_empty() {
        return None;
    }

    let target_path = p
        .path
        .as_deref()
        .or_else(|| old_pages.get(p.page).map(|pg| pg.path.as_str()));

    let page_idx = find_matching_page_index(pages, target_path, |p| &p.path, |p| &p.name);

    // Fall back to clamping by index
    let valid_idx = page_idx.unwrap_or_else(|| p.page.min(pages.len().saturating_sub(1)));
    let fraction = p
        .fraction
        .map(|f| if f.is_nan() { 0.0 } else { f.clamp(0.0, 1.0) });

    Some(PositionDto {
        page: valid_idx,
        path: Some(pages[valid_idx].path.clone()),
        fraction,
        manga_bookmark: p.manga_bookmark,
        timestamp: p.timestamp,
        note: p.note.clone(),
    })
}

/// Matches a newly indexed chapter against an existing manga record.
pub fn chapter_match<'a>(
    name: &str,
    pages: &[PageDto],
    previous: Option<&'a PreviousMangaDto>,
) -> Option<&'a PreviousChapterDto> {
    let prev = previous?;

    // 1. Exact name match
    if let Some(exact) = prev.chapters.iter().find(|c| c.name == name) {
        return Some(exact);
    }

    // 2. Renamed chapter matching: same page count and all page signatures match
    fn sig(name: &str, size: Option<u64>, modified: Option<f64>) -> (&str, u64, i64) {
        (
            name,
            size.unwrap_or(0),
            modified.map(|m| m.round() as i64).unwrap_or(0),
        )
    }

    let current_signatures: HashSet<(&str, u64, i64)> = pages
        .iter()
        .map(|p| sig(&p.name, p.size, p.modified))
        .collect();

    let candidate_matches: Vec<&'a PreviousChapterDto> = prev
        .chapters
        .iter()
        .filter(|c| {
            if c.pages.len() != pages.len() {
                return false;
            }
            c.pages
                .iter()
                .all(|p| current_signatures.contains(&sig(&p.name, p.size, p.modified)))
        })
        .collect();

    if candidate_matches.len() == 1 {
        Some(candidate_matches[0])
    } else {
        None
    }
}

pub fn manga_record_to_previous_dto(rec: crate::db::MangaRecord) -> PreviousMangaDto {
    PreviousMangaDto {
        id: rec.id,
        title: rec.title,
        slug: rec.slug,
        last_chapter: Some(rec.last_chapter),
        added_at: Some(rec.added_at),
        revision: rec.revision,
        chapters: rec
            .chapters
            .into_iter()
            .map(|c| PreviousChapterDto {
                name: c.name,
                read: Some(c.read),
                position: c.position.map(|p| PositionDto {
                    page: p.page as usize,
                    path: p.path,
                    fraction: Some(p.fraction),
                    manga_bookmark: p.manga_bookmark,
                    timestamp: p.timestamp,
                    note: p.note,
                }),
                bookmarks: c.bookmarks.map(|bms| {
                    bms.into_iter()
                        .map(|p| PositionDto {
                            page: p.page as usize,
                            path: p.path,
                            fraction: Some(p.fraction),
                            manga_bookmark: p.manga_bookmark,
                            timestamp: p.timestamp,
                            note: p.note,
                        })
                        .collect()
                }),
                pages: c
                    .pages
                    .into_iter()
                    .map(|p| PreviousPageDto {
                        name: p.name,
                        path: p.path,
                        width: Some(p.width),
                        height: Some(p.height),
                        size: p.size,
                        modified: p.modified,
                        dimensions_pending: p.dimensions_pending,
                    })
                    .collect(),
            })
            .collect(),
    }
}
