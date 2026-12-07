use qterminal_protocol::{AppError, AppErrorCode, AppResult};
use serde::de::DeserializeOwned;
use serde_json::Value;

pub type MigrationFn = fn(&mut Value) -> AppResult<()>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationOutcome<T> {
    pub value: T,
    pub migrated_from: Option<u32>,
}

/// Pure JSON schema migration pipeline.
/// Given a raw JSON string, validates `schemaVersion`, applies sequential
/// `(v -> v + 1)` transforms up to `target_version`, and deserializes `T`.
pub struct SchemaMigrator {
    target_version: u32,
    steps: Vec<(u32, MigrationFn)>,
}

impl SchemaMigrator {
    pub fn new(target_version: u32) -> Self {
        Self {
            target_version,
            steps: Vec::new(),
        }
    }

    pub fn with_step(mut self, from_version: u32, step: MigrationFn) -> Self {
        self.steps.push((from_version, step));
        self
    }

    pub fn migrate_str<T: DeserializeOwned>(&self, raw: &str) -> AppResult<MigrationOutcome<T>> {
        let mut value: Value = serde_json::from_str(raw).map_err(|err| {
            AppError::new(
                AppErrorCode::SchemaValidationFailed,
                "error.schemaInvalidJson",
            )
            .with_detail(err.to_string())
        })?;

        let obj = value.as_object_mut().ok_or_else(|| {
            AppError::new(
                AppErrorCode::SchemaValidationFailed,
                "error.schemaInvalidJson",
            )
            .with_detail("root JSON value must be an object")
        })?;

        let initial_version = obj
            .get("schemaVersion")
            .and_then(Value::as_u64)
            .map(|v| v as u32)
            .unwrap_or(0);

        if initial_version > self.target_version {
            return Err(AppError::new(
                AppErrorCode::SchemaValidationFailed,
                "error.schemaUnsupportedVersion",
            )
            .with_param("found", initial_version.to_string())
            .with_param("supported", self.target_version.to_string()));
        }

        let mut current = initial_version;
        while current < self.target_version {
            if let Some((_, step)) = self.steps.iter().find(|(from, _)| *from == current) {
                step(&mut value)?;
            }
            current += 1;
            if let Some(map) = value.as_object_mut() {
                map.insert("schemaVersion".to_string(), Value::from(current));
            }
        }

        let parsed: T = serde_json::from_value(value).map_err(|err| {
            AppError::new(
                AppErrorCode::SchemaValidationFailed,
                "error.schemaValidationFailed",
            )
            .with_detail(err.to_string())
        })?;

        Ok(MigrationOutcome {
            value: parsed,
            migrated_from: (initial_version < self.target_version).then_some(initial_version),
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use serde::Deserialize;

    use super::*;

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "camelCase")]
    struct SampleConfig {
        schema_version: u32,
        name: String,
        #[serde(default)]
        retries: u32,
    }

    #[test]
    fn passes_through_current_version_without_migration_flag() {
        let migrator = SchemaMigrator::new(1);
        let outcome = migrator
            .migrate_str::<SampleConfig>(r#"{"schemaVersion":1,"name":"ok","retries":3}"#)
            .unwrap();
        assert_eq!(outcome.migrated_from, None);
        assert_eq!(
            outcome.value,
            SampleConfig {
                schema_version: 1,
                name: "ok".to_string(),
                retries: 3
            }
        );
    }

    #[test]
    fn runs_sequential_migration_chain_and_records_source_version() {
        fn v0_to_v1(val: &mut Value) -> AppResult<()> {
            if let Some(obj) = val.as_object_mut() {
                if let Some(old) = obj.remove("title") {
                    obj.insert("name".to_string(), old);
                }
            }
            Ok(())
        }

        fn v1_to_v2(val: &mut Value) -> AppResult<()> {
            if let Some(obj) = val.as_object_mut() {
                obj.entry("retries").or_insert_with(|| Value::from(5));
            }
            Ok(())
        }

        let migrator = SchemaMigrator::new(2)
            .with_step(0, v0_to_v1)
            .with_step(1, v1_to_v2);

        let outcome = migrator
            .migrate_str::<SampleConfig>(r#"{"title":"legacy"}"#)
            .unwrap();
        assert_eq!(outcome.migrated_from, Some(0));
        assert_eq!(
            outcome.value,
            SampleConfig {
                schema_version: 2,
                name: "legacy".to_string(),
                retries: 5
            }
        );
    }

    #[test]
    fn rejects_future_schema_version() {
        let migrator = SchemaMigrator::new(1);
        let err = migrator
            .migrate_str::<SampleConfig>(r#"{"schemaVersion":99,"name":"future"}"#)
            .unwrap_err();
        assert_eq!(err.code, AppErrorCode::SchemaValidationFailed);
        assert_eq!(err.message_key, "error.schemaUnsupportedVersion");
    }
}
