use crate::db::{DbError, DbResult, MangaRecord};
use crate::validation::{
    LIMIT_BOOKMARKS_PER_CHAPTER, LIMIT_CHAPTERS_PER_TITLE, LIMIT_PAGES_PER_TITLE,
    assert_image_dimensions, validate_relative_path,
};

pub fn validate_at_most(value: usize, maximum: usize, label: &str) -> DbResult<()> {
    if value > maximum {
        return Err(DbError::Validation(format!(
            "{label} exceeds the limit of {maximum}. Use a smaller selection."
        )));
    }
    Ok(())
}

pub fn validate_bookmarks_limit(count: usize) -> DbResult<()> {
    validate_at_most(count, LIMIT_BOOKMARKS_PER_CHAPTER, "Bookmarks per chapter")
}

pub fn validate_manga_limits(manga: &MangaRecord) -> DbResult<usize> {
    validate_at_most(
        manga.chapters.len(),
        LIMIT_CHAPTERS_PER_TITLE,
        "Chapters per title",
    )?;
    let mut pages = 0usize;
    for chapter in &manga.chapters {
        pages = pages.saturating_add(chapter.pages.len());
        validate_at_most(pages, LIMIT_PAGES_PER_TITLE, "Pages per title")?;
        if let Some(ref bms) = chapter.bookmarks {
            validate_bookmarks_limit(bms.len())?;
        }
        for page in &chapter.pages {
            validate_relative_path(&page.path).map_err(DbError::Validation)?;
            let is_pending_unset =
                page.dimensions_pending == Some(true) && page.width == 0 && page.height == 0;
            if !is_pending_unset {
                assert_image_dimensions(page.width, page.height).map_err(DbError::Validation)?;
            }
        }
    }
    Ok(pages)
}
