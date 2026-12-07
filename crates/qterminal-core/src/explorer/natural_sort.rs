use std::cmp::Ordering;

use qterminal_protocol::{EntryKind, FileEntry};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortField {
    Name,
    Size,
    Extension,
    Modified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortOrder {
    Asc,
    Desc,
}

/// Case-insensitive natural sort comparator (`file2.txt` < `file10.txt`).
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut a_chars = a.chars().peekable();
    let mut b_chars = b.chars().peekable();

    loop {
        match (a_chars.peek(), b_chars.peek()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(&ac), Some(&bc)) if ac.is_ascii_digit() && bc.is_ascii_digit() => {
                let a_num = consume_digits(&mut a_chars);
                let b_num = consume_digits(&mut b_chars);
                let a_trimmed = a_num.trim_start_matches('0');
                let b_trimmed = b_num.trim_start_matches('0');

                let cmp = a_trimmed
                    .len()
                    .cmp(&b_trimmed.len())
                    .then_with(|| a_trimmed.cmp(b_trimmed))
                    .then_with(|| a_num.len().cmp(&b_num.len()));
                if cmp != Ordering::Equal {
                    return cmp;
                }
            }
            (Some(_), Some(_)) => {
                let ac = a_chars.next().unwrap_or_default();
                let bc = b_chars.next().unwrap_or_default();
                let cmp = ac.to_lowercase().cmp(bc.to_lowercase());
                if cmp != Ordering::Equal {
                    return cmp;
                }
            }
        }
    }
}

fn consume_digits(iter: &mut std::iter::Peekable<std::str::Chars<'_>>) -> String {
    let mut buf = String::new();
    while let Some(&c) = iter.peek() {
        if c.is_ascii_digit() {
            buf.push(c);
            iter.next();
        } else {
            break;
        }
    }
    buf
}

pub fn sort_entries(
    entries: &mut [FileEntry],
    field: SortField,
    order: SortOrder,
    folders_first: bool,
) {
    entries.sort_by(|a, b| {
        if folders_first {
            let a_dir = a.kind == EntryKind::Directory;
            let b_dir = b.kind == EntryKind::Directory;
            if a_dir != b_dir {
                return if a_dir {
                    Ordering::Less
                } else {
                    Ordering::Greater
                };
            }
        }

        let primary = match field {
            SortField::Name => natural_cmp(&a.name, &b.name),
            SortField::Size => a
                .size_bytes
                .cmp(&b.size_bytes)
                .then_with(|| natural_cmp(&a.name, &b.name)),
            SortField::Extension => natural_cmp(&a.extension, &b.extension)
                .then_with(|| natural_cmp(&a.name, &b.name)),
            SortField::Modified => a
                .modified_ms
                .cmp(&b.modified_ms)
                .then_with(|| natural_cmp(&a.name, &b.name)),
        };

        match order {
            SortOrder::Asc => primary,
            SortOrder::Desc => primary.reverse(),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, kind: EntryKind, size: u64, ext: &str, modified_ms: i64) -> FileEntry {
        FileEntry {
            name: name.to_string(),
            path: format!("C:\\test\\{name}"),
            extension: ext.to_string(),
            kind,
            size_bytes: size,
            modified_ms,
            is_hidden: false,
            is_read_only: false,
            is_system: false,
            icon_key: if kind == EntryKind::Directory {
                "dir".to_string()
            } else {
                format!("ext:{ext}")
            },
        }
    }

    #[test]
    fn natural_cmp_orders_numbers_numerically_and_case_insensitively() {
        assert_eq!(natural_cmp("file2.txt", "file10.txt"), Ordering::Less);
        assert_eq!(natural_cmp("File2.txt", "file10.txt"), Ordering::Less);
        assert_eq!(natural_cmp("a1b2", "a1b10"), Ordering::Less);
        assert_eq!(natural_cmp("img01.png", "img1.png"), Ordering::Greater);
        assert_eq!(natural_cmp("README.md", "readme.md"), Ordering::Equal);
    }

    #[test]
    fn sort_entries_keeps_folders_first_by_default() {
        let mut items = vec![
            entry("file10.txt", EntryKind::File, 10, "txt", 100),
            entry("zeta", EntryKind::Directory, 0, "", 100),
            entry("file2.txt", EntryKind::File, 20, "txt", 200),
            entry("alpha", EntryKind::Directory, 0, "", 300),
        ];

        sort_entries(&mut items, SortField::Name, SortOrder::Asc, true);
        let names: Vec<&str> = items.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["alpha", "zeta", "file2.txt", "file10.txt"]);
    }
}
