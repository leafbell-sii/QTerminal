use std::collections::BTreeMap;

use qterminal_protocol::{AppError, AppErrorCode, AppResult};

/// Validates a preset ID so it is safe to use as `presets/<id>.json`.
pub fn validate_preset_id(id: &str) -> AppResult<()> {
    if id.is_empty() || id.len() > 64 {
        return Err(AppError::new(
            AppErrorCode::InvalidArgument,
            "error.presetInvalidId",
        ));
    }
    let valid = id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !valid {
        return Err(AppError::new(
            AppErrorCode::InvalidArgument,
            "error.presetInvalidId",
        ));
    }
    Ok(())
}

/// Expands `${key}` template variables (e.g. `${pane-1.path}`) and Windows
/// `%ENV%` environment variables using caller-provided lookup closures.
pub fn expand_template<F>(input: &str, vars: &BTreeMap<String, String>, env_lookup: F) -> String
where
    F: Fn(&str) -> Option<String>,
{
    let after_braces = expand_brace_vars(input, vars);
    expand_percent_env(&after_braces, env_lookup)
}

fn expand_brace_vars(input: &str, vars: &BTreeMap<String, String>) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("${") {
        out.push_str(&rest[..start]);
        let after_open = &rest[start + 2..];
        if let Some(end) = after_open.find('}') {
            let key = &after_open[..end];
            if let Some(val) = vars.get(key) {
                out.push_str(val);
            } else {
                out.push_str("${");
                out.push_str(key);
                out.push('}');
            }
            rest = &after_open[end + 1..];
        } else {
            out.push_str(&rest[start..]);
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn expand_percent_env<F>(input: &str, env_lookup: F) -> String
where
    F: Fn(&str) -> Option<String>,
{
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after_first = &rest[start + 1..];
        if let Some(end) = after_first.find('%') {
            let var_name = &after_first[..end];
            if var_name.is_empty() {
                out.push_str("%%");
            } else if let Some(val) = env_lookup(var_name) {
                out.push_str(&val);
            } else {
                out.push('%');
                out.push_str(var_name);
                out.push('%');
            }
            rest = &after_first[end + 1..];
        } else {
            out.push_str(&rest[start..]);
            return out;
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_pane_vars_and_windows_env_vars() {
        let mut vars = BTreeMap::new();
        vars.insert("pane-1.path".to_string(), r"C:\Workspace\frontend".to_string());
        vars.insert("pane-2.path".to_string(), r"C:\Workspace\backend".to_string());

        let env = |key: &str| match key.to_ascii_uppercase().as_str() {
            "USERPROFILE" => Some(r"C:\Users\dev".to_string()),
            "APP_MODE" => Some("development".to_string()),
            _ => None,
        };

        assert_eq!(
            expand_template("${pane-1.path}", &vars, env),
            r"C:\Workspace\frontend"
        );
        assert_eq!(
            expand_template(r"%USERPROFILE%\bin\tool.exe", &vars, env),
            r"C:\Users\dev\bin\tool.exe"
        );
        assert_eq!(
            expand_template("--dir=${pane-2.path} --env=%APP_MODE%", &vars, env),
            r"--dir=C:\Workspace\backend --env=development"
        );
    }

    #[test]
    fn preserves_unknown_variables_intact() {
        let vars = BTreeMap::new();
        let env = |_: &str| None;
        assert_eq!(
            expand_template("${pane-9.path} %UNKNOWN_VAR%", &vars, env),
            "${pane-9.path} %UNKNOWN_VAR%"
        );
    }

    #[test]
    fn validates_preset_ids() {
        assert!(validate_preset_id("fullstack-dev_01").is_ok());
        assert!(validate_preset_id("").is_err());
        assert!(validate_preset_id("../escape").is_err());
        assert!(validate_preset_id("has space").is_err());
    }
}
