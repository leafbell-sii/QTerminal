use std::collections::HashMap;
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use qterminal_core::{path_is_same_or_descendant, WatcherPort};
use qterminal_protocol::{AppError, AppErrorCode, AppResult, FsDirChangedEvent};

const DEBOUNCE_WINDOW: Duration = Duration::from_millis(100);

pub type DirChangedCallback = Arc<dyn Fn(FsDirChangedEvent) + Send + Sync>;

struct ActiveWatch {
    path: String,
    _watcher: RecommendedWatcher,
}

enum DebounceMsg {
    Dirty { watch_id: String, path: String },
    Cancel { watch_id: String },
    Shutdown,
}

pub struct WatcherAdapter {
    watches: Mutex<HashMap<String, ActiveWatch>>,
    debounce_tx: Sender<DebounceMsg>,
}

impl WatcherAdapter {
    pub fn new(callback: DirChangedCallback) -> Self {
        let (tx, rx) = mpsc::channel::<DebounceMsg>();
        let _ = thread::Builder::new()
            .name("qterminal-fs-debounce".to_string())
            .spawn(move || {
                let mut pending: HashMap<String, (String, Instant)> = HashMap::new();
                loop {
                    let timeout = if pending.is_empty() {
                        Duration::from_secs(60)
                    } else {
                        Duration::from_millis(25)
                    };

                    match rx.recv_timeout(timeout) {
                        Ok(DebounceMsg::Dirty { watch_id, path }) => {
                            pending.insert(watch_id, (path, Instant::now()));
                        }
                        Ok(DebounceMsg::Cancel { watch_id }) => {
                            pending.remove(&watch_id);
                        }
                        Ok(DebounceMsg::Shutdown) => break,
                        Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => break,
                    }

                    let now = Instant::now();
                    let ready: Vec<(String, String)> = pending
                        .iter()
                        .filter(|(_, (_, ts))| now.duration_since(*ts) >= DEBOUNCE_WINDOW)
                        .map(|(id, (path, _))| (id.clone(), path.clone()))
                        .collect();

                    for (watch_id, path) in ready {
                        pending.remove(&watch_id);
                        callback(FsDirChangedEvent { watch_id, path });
                    }
                }
            });

        Self {
            watches: Mutex::new(HashMap::new()),
            debounce_tx: tx,
        }
    }

    pub fn noop() -> Self {
        Self::new(Arc::new(|_| {}))
    }
}

impl Drop for WatcherAdapter {
    fn drop(&mut self) {
        let _ = self.debounce_tx.send(DebounceMsg::Shutdown);
    }
}

impl WatcherPort for WatcherAdapter {
    fn watch_dir(&self, watch_id: &str, path: &str) -> AppResult<()> {
        // Drop any previous watcher for this watch_id first so its directory handle is released.
        self.unwatch_dir(watch_id)?;

        let tx = self.debounce_tx.clone();
        let owned_id = watch_id.to_string();
        let owned_path = path.to_string();

        let mut watcher = RecommendedWatcher::new(
            move |res: notify::Result<Event>| {
                if res.is_ok() {
                    let _ = tx.send(DebounceMsg::Dirty {
                        watch_id: owned_id.clone(),
                        path: owned_path.clone(),
                    });
                }
            },
            Config::default(),
        )
        .map_err(|e| {
            AppError::new(AppErrorCode::IoError, "error.ioError")
                .with_param("path", path)
                .with_detail(e.to_string())
        })?;

        watcher
            .watch(Path::new(path), RecursiveMode::NonRecursive)
            .map_err(|e| {
                AppError::new(AppErrorCode::IoError, "error.ioError")
                    .with_param("path", path)
                    .with_detail(e.to_string())
            })?;

        let mut guard = self
            .watches
            .lock()
            .map_err(|_| AppError::new(AppErrorCode::InternalError, "error.internalError"))?;
        guard.insert(
            watch_id.to_string(),
            ActiveWatch {
                path: path.to_string(),
                _watcher: watcher,
            },
        );
        Ok(())
    }

    fn unwatch_dir(&self, watch_id: &str) -> AppResult<()> {
        let mut guard = self
            .watches
            .lock()
            .map_err(|_| AppError::new(AppErrorCode::InternalError, "error.internalError"))?;
        guard.remove(watch_id);
        let _ = self.debounce_tx.send(DebounceMsg::Cancel {
            watch_id: watch_id.to_string(),
        });
        Ok(())
    }

    fn suspend_watches_under(&self, target_paths: &[String]) -> Vec<(String, String)> {
        let Ok(mut guard) = self.watches.lock() else {
            return Vec::new();
        };

        let matching_ids: Vec<String> = guard
            .iter()
            .filter(|(_, entry)| {
                target_paths
                    .iter()
                    .any(|target| path_is_same_or_descendant(&entry.path, target))
            })
            .map(|(id, _)| id.clone())
            .collect();

        let mut suspended = Vec::with_capacity(matching_ids.len());
        for id in matching_ids {
            if let Some(entry) = guard.remove(&id) {
                let _ = self
                    .debounce_tx
                    .send(DebounceMsg::Cancel { watch_id: id.clone() });
                suspended.push((id, entry.path));
            }
        }
        suspended
    }
}
