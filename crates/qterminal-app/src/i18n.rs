use std::collections::HashMap;

use qterminal_protocol::LocaleCode;
use serde_json::Value;

const KO_JSON: &str = include_str!("../assets/i18n/ko.json");
const EN_JSON: &str = include_str!("../assets/i18n/en.json");

#[derive(Debug, Clone)]
pub struct I18nCatalog {
    locale: LocaleCode,
    ko: HashMap<String, String>,
    en: HashMap<String, String>,
}

impl Default for I18nCatalog {
    fn default() -> Self {
        Self::new(LocaleCode::Ko)
    }
}

impl I18nCatalog {
    pub fn new(locale: LocaleCode) -> Self {
        Self {
            locale,
            ko: flatten_json(KO_JSON),
            en: flatten_json(EN_JSON),
        }
    }

    #[allow(dead_code)]
    pub fn set_locale(&mut self, locale: LocaleCode) {
        self.locale = locale;
    }

    #[allow(dead_code)]
    pub fn locale(&self) -> LocaleCode {
        self.locale
    }

    pub fn t<'a>(&'a self, key: &'a str) -> &'a str {
        let primary = match self.locale {
            LocaleCode::Ko => &self.ko,
            LocaleCode::En => &self.en,
        };
        primary
            .get(key)
            .or_else(|| self.en.get(key))
            .map(String::as_str)
            .unwrap_or(key)
    }
}

fn flatten_json(raw: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    if let Ok(value) = serde_json::from_str::<Value>(raw) {
        flatten_value("", &value, &mut out);
    }
    out
}

fn flatten_value(prefix: &str, value: &Value, out: &mut HashMap<String, String>) {
    match value {
        Value::Object(map) => {
            for (k, v) in map {
                let next_key = if prefix.is_empty() {
                    k.clone()
                } else {
                    format!("{prefix}.{k}")
                };
                flatten_value(&next_key, v, out);
            }
        }
        Value::String(s) => {
            out.insert(prefix.to_string(), s.clone());
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ko_and_en_catalogs_load_with_identical_key_sets() {
        let catalog = I18nCatalog::new(LocaleCode::Ko);
        assert!(!catalog.ko.is_empty());
        assert_eq!(catalog.ko.len(), catalog.en.len());
        for key in catalog.ko.keys() {
            assert!(catalog.en.contains_key(key), "missing en key: {key}");
        }
    }
}
