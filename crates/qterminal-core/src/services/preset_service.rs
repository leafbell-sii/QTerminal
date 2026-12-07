use std::collections::BTreeMap;
use std::sync::Arc;

use qterminal_protocol::{
    AppError, AppErrorCode, AppResult, DuplicatePolicy, ExternalAppActionOutcome,
    ExternalAppActionStatus, ExternalAppApplyReport, OnPresetSwitchPolicy, Preset, PresetSummary,
    TrackedProcessDto, PRESET_SCHEMA_VERSION,
};

use crate::ports::{
    ConfigStoragePort, ExternalAppLaunchSpec, ExternalProcessPort, GracefulCloseResult,
};
use crate::preset::{expand_template, validate_preset_id};
use crate::schema::SchemaMigrator;

const GRACEFUL_CLOSE_TIMEOUT_MS: u64 = 3_000;

pub struct PresetService {
    storage: Arc<dyn ConfigStoragePort>,
    processes: Arc<dyn ExternalProcessPort>,
}

impl PresetService {
    pub fn new(
        storage: Arc<dyn ConfigStoragePort>,
        processes: Arc<dyn ExternalProcessPort>,
    ) -> Self {
        Self { storage, processes }
    }

    pub fn list_presets(&self) -> AppResult<Vec<PresetSummary>> {
        let ids = self.storage.list_preset_ids()?;
        let mut summaries = Vec::with_capacity(ids.len());
        for id in ids {
            if let Ok(preset) = self.get_preset(&id) {
                summaries.push(preset.summary());
            }
        }
        summaries.sort_by_key(|a| a.name.to_lowercase());
        Ok(summaries)
    }

    pub fn get_preset(&self, id: &str) -> AppResult<Preset> {
        validate_preset_id(id)?;
        let rel = preset_relative_path(id);
        let raw = self.storage.read_raw(&rel)?.ok_or_else(|| {
            AppError::new(AppErrorCode::NotFound, "error.presetNotFound").with_param("id", id)
        })?;
        let migrator = SchemaMigrator::new(PRESET_SCHEMA_VERSION);
        let outcome = migrator.migrate_str::<Preset>(&raw)?;
        if let Some(from_version) = outcome.migrated_from {
            self.storage.backup_version(&rel, from_version, &raw)?;
            self.write_preset(&rel, &outcome.value)?;
        }
        Ok(outcome.value)
    }

    pub fn save_preset(&self, mut preset: Preset) -> AppResult<()> {
        validate_preset_id(&preset.id)?;
        if preset.name.trim().is_empty() {
            return Err(AppError::new(
                AppErrorCode::InvalidArgument,
                "error.presetEmptyName",
            ));
        }
        preset.schema_version = PRESET_SCHEMA_VERSION;
        let rel = preset_relative_path(&preset.id);
        self.write_preset(&rel, &preset)
    }

    pub fn delete_preset(&self, id: &str) -> AppResult<()> {
        validate_preset_id(id)?;
        self.storage.delete_file(&preset_relative_path(id))
    }

    pub fn apply_external_apps(
        &self,
        prev_preset_id: Option<&str>,
        next_preset: &Preset,
        template_vars: &BTreeMap<String, String>,
    ) -> AppResult<ExternalAppApplyReport> {
        self.apply_external_apps_with_env(prev_preset_id, next_preset, template_vars, |key| {
            std::env::var(key).ok()
        })
    }

    pub fn apply_external_apps_with_env<F>(
        &self,
        prev_preset_id: Option<&str>,
        next_preset: &Preset,
        template_vars: &BTreeMap<String, String>,
        env_lookup: F,
    ) -> AppResult<ExternalAppApplyReport>
    where
        F: Fn(&str) -> Option<String> + Copy,
    {
        let mut report = ExternalAppApplyReport::default();

        if let Some(prev_id) = prev_preset_id {
            let tracked = self.processes.list_tracked();
            for proc_info in tracked
                .into_iter()
                .filter(|p| p.preset_id == prev_id && p.running)
            {
                let outcome = match proc_info.on_preset_switch {
                    OnPresetSwitchPolicy::Keep => {
                        self.processes.untrack(proc_info.pid);
                        ExternalAppActionOutcome {
                            app_id: proc_info.app_id,
                            app_name: proc_info.app_name,
                            status: ExternalAppActionStatus::Kept,
                            pid: Some(proc_info.pid),
                            message_key: None,
                            detail: None,
                        }
                    }
                    OnPresetSwitchPolicy::CloseGraceful => {
                        match self
                            .processes
                            .close_graceful(proc_info.pid, GRACEFUL_CLOSE_TIMEOUT_MS)
                        {
                            Ok(GracefulCloseResult::Closed | GracefulCloseResult::AlreadyExited) => {
                                ExternalAppActionOutcome {
                                    app_id: proc_info.app_id,
                                    app_name: proc_info.app_name,
                                    status: ExternalAppActionStatus::ClosedGraceful,
                                    pid: Some(proc_info.pid),
                                    message_key: None,
                                    detail: None,
                                }
                            }
                            Ok(GracefulCloseResult::TimedOut) => ExternalAppActionOutcome {
                                app_id: proc_info.app_id,
                                app_name: proc_info.app_name,
                                status: ExternalAppActionStatus::GracefulTimeout,
                                pid: Some(proc_info.pid),
                                message_key: Some("preset.gracefulCloseTimeout".to_string()),
                                detail: None,
                            },
                            Err(err) => ExternalAppActionOutcome {
                                app_id: proc_info.app_id,
                                app_name: proc_info.app_name,
                                status: ExternalAppActionStatus::Failed,
                                pid: Some(proc_info.pid),
                                message_key: Some(err.message_key),
                                detail: err.detail,
                            },
                        }
                    }
                    OnPresetSwitchPolicy::Terminate => match self.processes.terminate(proc_info.pid)
                    {
                        Ok(()) => ExternalAppActionOutcome {
                            app_id: proc_info.app_id,
                            app_name: proc_info.app_name,
                            status: ExternalAppActionStatus::Terminated,
                            pid: Some(proc_info.pid),
                            message_key: None,
                            detail: None,
                        },
                        Err(err) => ExternalAppActionOutcome {
                            app_id: proc_info.app_id,
                            app_name: proc_info.app_name,
                            status: ExternalAppActionStatus::Failed,
                            pid: Some(proc_info.pid),
                            message_key: Some(err.message_key),
                            detail: err.detail,
                        },
                    },
                };
                report.previous_actions.push(outcome);
            }
        }

        for app in next_preset.external_apps.iter().filter(|a| a.enabled) {
            let executable = expand_template(&app.executable, template_vars, env_lookup);
            if app.duplicate_policy == DuplicatePolicy::SkipIfRunning
                && self.processes.is_executable_running(&executable)
            {
                report.launched_actions.push(ExternalAppActionOutcome {
                    app_id: app.id.clone(),
                    app_name: app.name.clone(),
                    status: ExternalAppActionStatus::SkippedRunning,
                    pid: None,
                    message_key: Some("preset.externalAppSkipped".to_string()),
                    detail: None,
                });
                continue;
            }

            let args = app
                .args
                .iter()
                .map(|arg| expand_template(arg, template_vars, env_lookup))
                .collect();
            let cwd = app
                .cwd
                .as_deref()
                .map(|c| expand_template(c, template_vars, env_lookup))
                .filter(|c| !c.trim().is_empty());

            let spec = ExternalAppLaunchSpec {
                preset_id: next_preset.id.clone(),
                app_id: app.id.clone(),
                app_name: app.name.clone(),
                executable,
                args,
                cwd,
                duplicate_policy: app.duplicate_policy,
                on_preset_switch: app.on_preset_switch,
            };

            match self.processes.launch(spec) {
                Ok(tracked) => report.launched_actions.push(ExternalAppActionOutcome {
                    app_id: app.id.clone(),
                    app_name: app.name.clone(),
                    status: ExternalAppActionStatus::Launched,
                    pid: Some(tracked.pid),
                    message_key: None,
                    detail: None,
                }),
                Err(err) => report.launched_actions.push(ExternalAppActionOutcome {
                    app_id: app.id.clone(),
                    app_name: app.name.clone(),
                    status: ExternalAppActionStatus::Failed,
                    pid: None,
                    message_key: Some(err.message_key),
                    detail: err.detail,
                }),
            }
        }

        Ok(report)
    }

    pub fn list_tracked_processes(&self) -> Vec<TrackedProcessDto> {
        self.processes.list_tracked()
    }

    pub fn stop_external_app(&self, pid: u32, force: bool) -> AppResult<()> {
        if force {
            self.processes.terminate(pid)
        } else {
            self.processes
                .close_graceful(pid, GRACEFUL_CLOSE_TIMEOUT_MS)?;
            Ok(())
        }
    }

    fn write_preset(&self, relative_path: &str, preset: &Preset) -> AppResult<()> {
        let json = serde_json::to_string_pretty(preset).map_err(|err| {
            AppError::new(AppErrorCode::InternalError, "error.configSerializeFailed")
                .with_detail(err.to_string())
        })?;
        self.storage.write_atomic(relative_path, &json)
    }
}

fn preset_relative_path(id: &str) -> String {
    format!("presets/{id}.json")
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::sync::Mutex;

    use qterminal_protocol::{ExternalAppConfig, LayoutNodeDto};

    use super::*;

    #[derive(Default)]
    struct FakeStorage {
        files: Mutex<BTreeMap<String, String>>,
    }

    impl ConfigStoragePort for FakeStorage {
        fn data_dir(&self) -> String {
            "mem".to_string()
        }
        fn is_portable(&self) -> bool {
            false
        }
        fn read_raw(&self, relative_path: &str) -> AppResult<Option<String>> {
            Ok(self.files.lock().unwrap().get(relative_path).cloned())
        }
        fn write_atomic(&self, relative_path: &str, content: &str) -> AppResult<()> {
            self.files
                .lock()
                .unwrap()
                .insert(relative_path.to_string(), content.to_string());
            Ok(())
        }
        fn backup_version(&self, _: &str, _: u32, _: &str) -> AppResult<()> {
            Ok(())
        }
        fn delete_file(&self, relative_path: &str) -> AppResult<()> {
            self.files.lock().unwrap().remove(relative_path);
            Ok(())
        }
        fn list_preset_ids(&self) -> AppResult<Vec<String>> {
            Ok(self
                .files
                .lock()
                .unwrap()
                .keys()
                .filter_map(|k| k.strip_prefix("presets/")?.strip_suffix(".json"))
                .map(String::from)
                .collect())
        }
    }

    #[derive(Default)]
    struct FakeProcesses {
        tracked: Mutex<Vec<TrackedProcessDto>>,
        launched: Mutex<Vec<ExternalAppLaunchSpec>>,
        graceful_result: Mutex<Option<GracefulCloseResult>>,
    }

    impl ExternalProcessPort for FakeProcesses {
        fn is_executable_running(&self, executable: &str) -> bool {
            self.tracked
                .lock()
                .unwrap()
                .iter()
                .any(|p| p.running && p.executable.eq_ignore_ascii_case(executable))
        }

        fn launch(&self, spec: ExternalAppLaunchSpec) -> AppResult<TrackedProcessDto> {
            let pid = 1000 + self.launched.lock().unwrap().len() as u32;
            let dto = TrackedProcessDto {
                preset_id: spec.preset_id.clone(),
                app_id: spec.app_id.clone(),
                app_name: spec.app_name.clone(),
                executable: spec.executable.clone(),
                pid,
                running: true,
                on_preset_switch: spec.on_preset_switch,
            };
            self.launched.lock().unwrap().push(spec);
            self.tracked.lock().unwrap().push(dto.clone());
            Ok(dto)
        }

        fn list_tracked(&self) -> Vec<TrackedProcessDto> {
            self.tracked.lock().unwrap().clone()
        }

        fn untrack(&self, pid: u32) {
            self.tracked.lock().unwrap().retain(|p| p.pid != pid);
        }

        fn close_graceful(&self, pid: u32, _timeout_ms: u64) -> AppResult<GracefulCloseResult> {
            let res = self
                .graceful_result
                .lock()
                .unwrap()
                .unwrap_or(GracefulCloseResult::Closed);
            if matches!(res, GracefulCloseResult::Closed) {
                self.tracked.lock().unwrap().retain(|p| p.pid != pid);
            }
            Ok(res)
        }

        fn terminate(&self, pid: u32) -> AppResult<()> {
            self.tracked.lock().unwrap().retain(|p| p.pid != pid);
            Ok(())
        }
    }

    #[test]
    fn applies_previous_policies_and_expands_templates_for_next_apps() {
        let storage = Arc::new(FakeStorage::default());
        let processes = Arc::new(FakeProcesses::default());
        processes.tracked.lock().unwrap().extend([
            TrackedProcessDto {
                preset_id: "prev".to_string(),
                app_id: "keep-app".to_string(),
                app_name: "Keep".to_string(),
                executable: r"C:\Apps\keep.exe".to_string(),
                pid: 10,
                running: true,
                on_preset_switch: OnPresetSwitchPolicy::Keep,
            },
            TrackedProcessDto {
                preset_id: "prev".to_string(),
                app_id: "graceful-app".to_string(),
                app_name: "Editor".to_string(),
                executable: r"C:\Apps\editor.exe".to_string(),
                pid: 20,
                running: true,
                on_preset_switch: OnPresetSwitchPolicy::CloseGraceful,
            },
            TrackedProcessDto {
                preset_id: "prev".to_string(),
                app_id: "term-app".to_string(),
                app_name: "Worker".to_string(),
                executable: r"C:\Apps\worker.exe".to_string(),
                pid: 30,
                running: true,
                on_preset_switch: OnPresetSwitchPolicy::Terminate,
            },
        ]);
        *processes.graceful_result.lock().unwrap() = Some(GracefulCloseResult::TimedOut);

        let service = PresetService::new(storage, processes.clone());
        let next_preset = Preset {
            schema_version: 1,
            id: "next".to_string(),
            name: "Next".to_string(),
            description: String::new(),
            updated_at_iso: "2026-12-08T00:00:00Z".to_string(),
            trusted_startup_commands: true,
            layout: LayoutNodeDto::Leaf {
                pane_id: "pane-1".to_string(),
            },
            panes: BTreeMap::new(),
            external_apps: vec![ExternalAppConfig {
                id: "app-code".to_string(),
                name: "Code".to_string(),
                executable: r"%TOOLS%\code.exe".to_string(),
                args: vec!["${pane-1.path}".to_string()],
                cwd: Some("${pane-1.path}".to_string()),
                duplicate_policy: DuplicatePolicy::SkipIfRunning,
                on_preset_switch: OnPresetSwitchPolicy::Keep,
                enabled: true,
            }],
        };

        let mut vars = BTreeMap::new();
        vars.insert("pane-1.path".to_string(), r"C:\Proj".to_string());

        let report = service
            .apply_external_apps_with_env(Some("prev"), &next_preset, &vars, |k| {
                (k == "TOOLS").then(|| r"C:\Tools".to_string())
            })
            .unwrap();

        assert_eq!(report.previous_actions.len(), 3);
        assert_eq!(
            report.previous_actions[0].status,
            ExternalAppActionStatus::Kept
        );
        assert_eq!(
            report.previous_actions[1].status,
            ExternalAppActionStatus::GracefulTimeout
        );
        assert_eq!(
            report.previous_actions[2].status,
            ExternalAppActionStatus::Terminated
        );

        assert_eq!(report.launched_actions.len(), 1);
        assert_eq!(
            report.launched_actions[0].status,
            ExternalAppActionStatus::Launched
        );

        let launched = processes.launched.lock().unwrap();
        assert_eq!(launched[0].executable, r"C:\Tools\code.exe");
        assert_eq!(launched[0].args, vec![r"C:\Proj".to_string()]);
        assert_eq!(launched[0].cwd.as_deref(), Some(r"C:\Proj"));
    }
}
