use std::path::Path;

pub fn natural_order(a: &str, b: &str) -> std::cmp::Ordering {
    fn has_word_prefix(s: &str, prefix: &str) -> bool {
        if let Some(rest) = s.strip_prefix(prefix) {
            rest.is_empty() || !rest.chars().next().unwrap().is_alphanumeric()
        } else {
            false
        }
    }

    fn category(s: &str) -> i32 {
        let trimmed = s.trim_start();
        let lower = trimmed.to_lowercase();
        if has_word_prefix(&lower, "prologue") || has_word_prefix(&lower, "opening") {
            -1
        } else if has_word_prefix(&lower, "extra")
            || has_word_prefix(&lower, "bonus")
            || has_word_prefix(&lower, "special")
            || has_word_prefix(&lower, "epilogue")
        {
            1
        } else {
            0
        }
    }

    let cat_a = category(a);
    let cat_b = category(b);
    if cat_a != cat_b {
        return cat_a.cmp(&cat_b);
    }

    let lower_a = a.to_lowercase();
    let lower_b = b.to_lowercase();
    natural_tokens(&lower_a)
        .cmp(natural_tokens(&lower_b))
        .then_with(|| a.cmp(b))
}

// Compare numbers by significant digit count, then digits, then original width.
// This keeps 2 before 02 and handles numbers of any length without parsing them.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Token<'a> {
    Number(usize, &'a str, usize),
    Text(&'a str),
}

fn natural_tokens(mut remaining: &str) -> impl Iterator<Item = Token<'_>> {
    std::iter::from_fn(move || {
        let numeric = remaining.as_bytes().first()?.is_ascii_digit();
        let end = remaining
            .find(|c: char| c.is_ascii_digit() != numeric)
            .unwrap_or(remaining.len());
        let (part, rest) = remaining.split_at(end);
        remaining = rest;
        Some(if numeric {
            let digits = part.trim_start_matches('0');
            Token::Number(digits.len(), digits, part.len())
        } else {
            Token::Text(part)
        })
    })
}

#[tauri::command(async)]
pub fn natural_sort_paths(mut paths: Vec<String>) -> Vec<String> {
    paths.sort_by(|a, b| natural_order(a, b));
    paths
}

pub(crate) struct PathIdentity {
    canonical: Option<std::path::PathBuf>,
    fallback: String,
}

impl PathIdentity {
    pub(crate) fn new(path: &str) -> Self {
        let trimmed = path.trim();
        Self {
            canonical: dunce::canonicalize(Path::new(trimmed)).ok(),
            fallback: trimmed
                .replace('\\', "/")
                .trim_end_matches('/')
                .to_lowercase(),
        }
    }

    pub(crate) fn matches(&self, other: &Self) -> bool {
        match (&self.canonical, &other.canonical) {
            (Some(left), Some(right)) => left == right,
            _ => self.fallback == other.fallback,
        }
    }
}

pub fn is_same_path(path_a: String, path_b: String) -> bool {
    PathIdentity::new(&path_a).matches(&PathIdentity::new(&path_b))
}
