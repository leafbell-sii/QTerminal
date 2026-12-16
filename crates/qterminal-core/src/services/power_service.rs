use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use qterminal_protocol::{AppError, AppErrorCode, AppResult, SleepPreventionStateDto};

use crate::ports::PowerManagementPort;

const POWER_REQUEST_REASON: &str = "QTerminal: active terminal session preventing system sleep";

/// Reference-counted per-session system sleep prevention coordinator.
/// Acquires OS awake request on `0 -> 1` transition and releases on `N -> 0` or app exit.
pub struct PowerManagementService {
    port: Arc<dyn PowerManagementPort>,
    active_sessions: Mutex<BTreeSet<String>>,
}

impl PowerManagementService {
    pub fn new(port: Arc<dyn PowerManagementPort>) -> Self {
        Self {
            port,
            active_sessions: Mutex::new(BTreeSet::new()),
        }
    }

    pub fn state(&self) -> SleepPreventionStateDto {
        let Ok(guard) = self.active_sessions.lock() else {
            return SleepPreventionStateDto::default();
        };
        SleepPreventionStateDto {
            active: !guard.is_empty(),
            session_ids: guard.iter().cloned().collect(),
        }
    }

    pub fn set_session_prevent_sleep(
        &self,
        session_id: &str,
        enabled: bool,
    ) -> AppResult<SleepPreventionStateDto> {
        let trimmed = session_id.trim();
        if trimmed.is_empty() {
            return Err(AppError::new(
                AppErrorCode::InvalidArgument,
                "error.invalidArgument",
            ));
        }

        let mut guard = self.active_sessions.lock().map_err(|_| {
            AppError::new(AppErrorCode::InternalError, "error.internalError")
                .with_detail("power active_sessions lock poisoned")
        })?;

        let was_empty = guard.is_empty();
        if enabled {
            guard.insert(trimmed.to_string());
            if was_empty && !guard.is_empty() {
                if let Err(err) = self.port.acquire_system_awake(POWER_REQUEST_REASON) {
                    guard.remove(trimmed);
                    return Err(err);
                }
            }
        } else {
            guard.remove(trimmed);
            if !was_empty && guard.is_empty() {
                let _ = self.port.release_system_awake();
            }
        }

        Ok(SleepPreventionStateDto {
            active: !guard.is_empty(),
            session_ids: guard.iter().cloned().collect(),
        })
    }

    pub fn release_session(&self, session_id: &str) -> Option<SleepPreventionStateDto> {
        let mut guard = self.active_sessions.lock().ok()?;
        let removed = guard.remove(session_id);
        if !removed {
            return None;
        }
        if guard.is_empty() {
            let _ = self.port.release_system_awake();
        }
        Some(SleepPreventionStateDto {
            active: !guard.is_empty(),
            session_ids: guard.iter().cloned().collect(),
        })
    }

    pub fn release_sessions(&self, session_ids: &[String]) -> Option<SleepPreventionStateDto> {
        let mut guard = self.active_sessions.lock().ok()?;
        let mut changed = false;
        for id in session_ids {
            if guard.remove(id) {
                changed = true;
            }
        }
        if !changed {
            return None;
        }
        if guard.is_empty() {
            let _ = self.port.release_system_awake();
        }
        Some(SleepPreventionStateDto {
            active: !guard.is_empty(),
            session_ids: guard.iter().cloned().collect(),
        })
    }

    pub fn release_all(&self) {
        if let Ok(mut guard) = self.active_sessions.lock() {
            let had_any = !guard.is_empty();
            guard.clear();
            if had_any {
                let _ = self.port.release_system_awake();
            }
        }
    }
}

impl Drop for PowerManagementService {
    fn drop(&mut self) {
        self.release_all();
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    #[derive(Default)]
    struct FakePowerPort {
        acquires: AtomicUsize,
        releases: AtomicUsize,
    }

    impl PowerManagementPort for FakePowerPort {
        fn acquire_system_awake(&self, _reason: &str) -> AppResult<()> {
            self.acquires.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }

        fn release_system_awake(&self) -> AppResult<()> {
            self.releases.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }
    }

    #[test]
    fn reference_counts_sessions_and_releases_on_zero() {
        let port = Arc::new(FakePowerPort::default());
        let svc = PowerManagementService::new(port.clone());

        let s1 = svc.set_session_prevent_sleep("bg-1", true).unwrap();
        assert!(s1.active);
        assert_eq!(s1.session_ids, vec!["bg-1"]);
        assert_eq!(port.acquires.load(Ordering::SeqCst), 1);

        // Adding second session must not re-acquire OS power request.
        let s2 = svc.set_session_prevent_sleep("bg-2", true).unwrap();
        assert_eq!(s2.session_ids, vec!["bg-1", "bg-2"]);
        assert_eq!(port.acquires.load(Ordering::SeqCst), 1);

        // Releasing first session keeps awake lock active.
        let after_first = svc.release_session("bg-1").unwrap();
        assert!(after_first.active);
        assert_eq!(port.releases.load(Ordering::SeqCst), 0);

        // Releasing second session releases OS power request.
        let after_second = svc.release_session("bg-2").unwrap();
        assert!(!after_second.active);
        assert!(after_second.session_ids.is_empty());
        assert_eq!(port.releases.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn release_all_clears_active_locks_on_shutdown() {
        let port = Arc::new(FakePowerPort::default());
        let svc = PowerManagementService::new(port.clone());
        svc.set_session_prevent_sleep("bg-1", true).unwrap();
        svc.set_session_prevent_sleep("bg-2", true).unwrap();
        svc.release_all();
        assert!(!svc.state().active);
        assert_eq!(port.releases.load(Ordering::SeqCst), 1);
    }
}
