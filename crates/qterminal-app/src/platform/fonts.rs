use std::path::{Path, PathBuf};

/// Resolved system-installed UI and monospace font families for Windows.
#[derive(Debug, Clone)]
pub struct ResolvedFonts {
    pub ui_family: String,
    pub mono_family: String,
}

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(windir) = std::env::var("WINDIR") {
        dirs.push(Path::new(&windir).join("Fonts"));
    } else {
        dirs.push(PathBuf::from(r"C:\Windows\Fonts"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join(r"Microsoft\Windows\Fonts"));
    }
    dirs
}

fn has_font_file(dirs: &[PathBuf], file_names: &[&str]) -> bool {
    dirs.iter().any(|dir| {
        file_names
            .iter()
            .any(|name| dir.join(name).is_file())
    })
}

/// Detects installed Windows fonts so Slint never requests a missing family
/// (e.g. `Segoe UI Variable` on Windows 10) or drops Korean glyphs.
pub fn resolve_installed_fonts(preferred_mono: Option<&str>) -> ResolvedFonts {
    let dirs = font_dirs();

    // Prefer Malgun Gothic first so Korean + Latin render cleanly without missing-glyph tofu.
    let ui_family = if has_font_file(&dirs, &["malgun.ttf", "Malgun.ttf"]) {
        "Malgun Gothic"
    } else if has_font_file(&dirs, &["segoeui.ttf", "SegoeUI.ttf"]) {
        "Segoe UI"
    } else {
        "Arial"
    }
    .to_string();

    let candidates: &[(&str, &[&str])] = &[
        ("D2Coding", &["D2Coding.ttf", "D2Coding-Ver1.3.2-20180524.ttf", "D2CodingAll.ttc"]),
        ("Cascadia Mono", &["CascadiaMono.ttf", "CascadiaCode.ttf"]),
        ("Consolas", &["consola.ttf", "Consola.ttf"]),
    ];

    let mut mono_family = None;
    if let Some(pref) = preferred_mono {
        for raw in pref.split(',') {
            let trimmed = raw.trim().trim_matches(|c| c == '"' || c == '\'');
            if trimmed.is_empty() {
                continue;
            }
            if let Some((family, files)) = candidates
                .iter()
                .find(|(f, _)| f.eq_ignore_ascii_case(trimmed))
            {
                if has_font_file(&dirs, files) {
                    mono_family = Some((*family).to_string());
                    break;
                }
            }
        }
    }

    let mono_family = mono_family.unwrap_or_else(|| {
        for (family, files) in candidates {
            if has_font_file(&dirs, files) {
                return (*family).to_string();
            }
        }
        "Consolas".to_string()
    });

    ResolvedFonts {
        ui_family,
        mono_family,
    }
}
