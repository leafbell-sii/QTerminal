use qterminal_core::layout::{resolve_pane_tab_label, LayoutTemplateId};
use qterminal_protocol::{LocaleCode, PaneViewModeDto, SplitDirectionDto};
use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};

use crate::explorer_controller::ExplorerController;
use crate::generated::{
    AppWindow, PaletteEntryItem, PaneSlotItem, PaneTabItem, ShortcutRowItem, SplitterSlotItem,
    Tokens, WorkspaceTabItem,
};
use crate::state::AppController;
use crate::terminal_pool::TerminalPool;

pub fn active_renderer_label() -> &'static str {
    #[cfg(feature = "renderer-skia")]
    {
        "skia"
    }
    #[cfg(all(not(feature = "renderer-skia"), feature = "renderer-femtovg-wgpu"))]
    {
        "femtovg-wgpu"
    }
    #[cfg(all(not(feature = "renderer-skia"), not(feature = "renderer-femtovg-wgpu")))]
    {
        "software"
    }
}

pub fn template_to_str(template: LayoutTemplateId) -> &'static str {
    match template {
        LayoutTemplateId::Quad2x2 => "quad_2x2",
        LayoutTemplateId::DualHorizontal => "dual_horizontal",
        LayoutTemplateId::TripleColumns => "triple_columns",
        _ => "custom",
    }
}

pub fn parse_template(raw: &str) -> LayoutTemplateId {
    match raw {
        "dual_horizontal" => LayoutTemplateId::DualHorizontal,
        "triple_columns" => LayoutTemplateId::TripleColumns,
        "single" => LayoutTemplateId::Single,
        _ => LayoutTemplateId::Quad2x2,
    }
}

pub fn sync_ui(
    app: &AppWindow,
    ctrl: &AppController,
    pool: &mut TerminalPool,
    explorer: &mut ExplorerController,
) {
    pool.set_scale_factor(app.window().scale_factor());
    let tokens = app.global::<Tokens>();
    tokens.set_dark_mode(ctrl.dark_mode);
    tokens.set_comfortable(ctrl.comfortable);
    app.set_status_text(SharedString::from(ctrl.status_text.as_str()));
    app.set_renderer_label(SharedString::from(active_renderer_label()));
    app.set_palette_open(ctrl.palette_open);
    app.set_settings_open(ctrl.settings_open);
    app.set_is_korean(ctrl.settings.locale == LocaleCode::Ko);
    app.set_show_hidden(ctrl.show_hidden);
    if ctrl.palette_open {
        app.set_palette_items(build_palette_items(&ctrl.palette_query));
    }
    if ctrl.settings_open {
        let rows: Vec<ShortcutRowItem> = ctrl
            .keybindings
            .iter()
            .map(|b| ShortcutRowItem {
                id: SharedString::from(b.id.as_str()),
                shortcut: SharedString::from(b.shortcut.as_str()),
                context: SharedString::from(format!("{:?}", b.context)),
            })
            .collect();
        app.set_shortcut_rows(ModelRc::new(VecModel::from(rows)));
    }

    let ws_items: Vec<WorkspaceTabItem> = ctrl
        .workspaces
        .iter()
        .map(|ws| WorkspaceTabItem {
            id: SharedString::from(ws.id.as_str()),
            name: SharedString::from(ws.name.as_str()),
            active: ws.id == ctrl.active_workspace_id,
        })
        .collect();
    sync_vec_model(app.get_workspaces(), ws_items, |m| app.set_workspaces(m));

    let Some(ws) = ctrl.active_workspace() else {
        return;
    };
    app.set_active_template(SharedString::from(template_to_str(ws.active_template)));
    app.set_broadcast_enabled(ws.broadcast_enabled);

    let computed = ctrl.compute_slots();
    let pane_items: Vec<PaneSlotItem> = computed
        .panes
        .iter()
        .enumerate()
        .map(|(idx, slot)| {
            let pane = ws.panes.get(&slot.pane_id);
            let active_tab = pane.and_then(|p| {
                p.tabs
                    .iter()
                    .find(|t| t.id == p.active_tab_id)
                    .or_else(|| p.tabs.first())
            });
            let is_terminal =
                active_tab.is_some_and(|t| t.active_view == PaneViewModeDto::Terminal);
            let session_id = active_tab.and_then(|t| t.terminal_session_id.as_deref());
            let live_title = session_id.and_then(|sid| pool.session_title(sid)).map(str::to_string);
            let live_cwd = session_id.and_then(|sid| pool.session_cwd(sid)).map(str::to_string);

            let (has_terminal_image, terminal_image) = if is_terminal && slot.visible {
                if let Some(sid) = session_id {
                    let body_w = (slot.width - 2.0).max(40.0);
                    let body_h = (slot.height - 58.0).max(40.0);
                    pool.resize_for_pixels(sid, body_w, body_h);
                    match pool.render_image(sid, ctrl.dark_mode) {
                        Some(img) => (true, img),
                        None => (false, slint::Image::default()),
                    }
                } else {
                    (false, slint::Image::default())
                }
            } else {
                (false, slint::Image::default())
            };

            let path = live_cwd
                .as_deref()
                .or_else(|| active_tab.map(|t| t.path.as_str()))
                .unwrap_or(r"C:\");
            if !is_terminal && slot.visible {
                explorer.ensure_loaded(&slot.pane_id, path, ctrl.show_hidden);
            }
            let entries = if !is_terminal && slot.visible {
                explorer.build_entry_model(&slot.pane_id, ctrl.dark_mode)
            } else {
                ModelRc::new(VecModel::default())
            };
            let git_branch = explorer.git_branch(&slot.pane_id).to_string();
            let (preview_title, preview_path, preview_body, preview_is_image, preview_image) =
                explorer.preview_for(&slot.pane_id);
            let (sort_field, sort_asc, filter_open, filter_query) =
                explorer.sort_and_filter_state(&slot.pane_id);
            let can_go_back = active_tab.is_some_and(|t| t.history_index > 0);
            let can_go_forward =
                active_tab.is_some_and(|t| t.history_index + 1 < t.history.len());
            let label = pane
                .map(|p| ctrl.pane_tab_label_with_title(p, live_title.as_deref()))
                .unwrap_or_else(|| slot.pane_id.clone());
            let tabs_model = if let Some(p) = pane {
                let tab_items: Vec<PaneTabItem> = p
                    .tabs
                    .iter()
                    .map(|t| {
                        let t_title = t
                            .terminal_session_id
                            .as_deref()
                            .and_then(|sid| pool.session_title(sid));
                        let t_label = resolve_pane_tab_label(
                            t.active_view,
                            &t.path,
                            t.custom_title.as_deref(),
                            t_title,
                        );
                        PaneTabItem {
                            id: SharedString::from(t.id.as_str()),
                            label: SharedString::from(t_label),
                            active: t.id == p.active_tab_id,
                            is_terminal: t.active_view == PaneViewModeDto::Terminal,
                        }
                    })
                    .collect();
                ModelRc::new(VecModel::from(tab_items))
            } else {
                ModelRc::new(VecModel::default())
            };

            PaneSlotItem {
                pane_id: SharedString::from(slot.pane_id.as_str()),
                index: (idx + 1) as i32,
                x: slot.x,
                y: slot.y,
                width: slot.width,
                height: slot.height,
                visible: slot.visible,
                focused: ws.focused_pane_id == slot.pane_id,
                zoomed: ws.zoomed_pane_id.as_deref() == Some(slot.pane_id.as_str()),
                is_terminal,
                has_terminal_image,
                terminal_image,
                entries,
                git_branch: SharedString::from(git_branch),
                preview_title: SharedString::from(preview_title),
                preview_path: SharedString::from(preview_path),
                preview_body: SharedString::from(preview_body),
                preview_is_image,
                preview_image,
                tabs: tabs_model,
                tab_label: SharedString::from(label),
                path: SharedString::from(path),
                can_go_back,
                can_go_forward,
                sort_field: SharedString::from(sort_field),
                sort_asc,
                filter_open,
                filter_query: SharedString::from(filter_query),
                grid_mode: explorer.is_grid_mode(&slot.pane_id),
                sync_locked: active_tab.is_some_and(|t| t.sync_locked),
                elevated: active_tab.is_some_and(|t| t.elevated),
                ime_preedit: if ws.focused_pane_id == slot.pane_id {
                    SharedString::from(ctrl.ime_preedit.as_str())
                } else {
                    SharedString::default()
                },
            }
        })
        .collect();
    sync_vec_model(app.get_panes(), pane_items, |m| app.set_panes(m));

    let splitter_items: Vec<SplitterSlotItem> = computed
        .splitters
        .iter()
        .map(|sp| SplitterSlotItem {
            split_id: SharedString::from(sp.split_id.as_str()),
            is_horizontal: sp.direction == SplitDirectionDto::Horizontal,
            x: sp.x,
            y: sp.y,
            width: sp.width,
            height: sp.height,
            container_start: sp.container_start,
            container_size: sp.container_size,
        })
        .collect();
    sync_vec_model(app.get_splitters(), splitter_items, |m| app.set_splitters(m));
}

fn sync_vec_model<T: Clone + 'static>(
    existing: ModelRc<T>,
    next: Vec<T>,
    assign: impl FnOnce(ModelRc<T>),
) {
    if let Some(vec_model) = existing.as_any().downcast_ref::<VecModel<T>>() {
        let old_len = vec_model.row_count();
        let new_len = next.len();
        let common = old_len.min(new_len);
        for (idx, item) in next.into_iter().enumerate() {
            if idx < common {
                vec_model.set_row_data(idx, item);
            } else {
                vec_model.push(item);
            }
        }
        while vec_model.row_count() > new_len {
            vec_model.remove(vec_model.row_count() - 1);
        }
    } else {
        assign(ModelRc::new(VecModel::from(next)));
    }
}

fn build_palette_items(query: &str) -> ModelRc<PaletteEntryItem> {
    let q = query.trim().to_lowercase();
    let catalog: &[(&str, &str, &str, &str)] = &[
        ("layout:quad_2x2", "레이아웃: 2×2 4분할", "Layout Template", ""),
        ("layout:dual_horizontal", "레이아웃: 2열 좌우 분할", "Layout Template", ""),
        ("layout:triple_columns", "레이아웃: 3열 분할", "Layout Template", ""),
        ("layout:single", "레이아웃: 단일 패널", "Layout Template", ""),
        ("cmd:toggle_mode", "패널 탐색기 ↔ 터미널 전환", "Command", "Ctrl+`"),
        ("cmd:new_workspace", "새 워크스페이스 탭", "Command", "Ctrl+Shift+T"),
        ("cmd:toggle_theme", "다크 / 라이트 테마 전환", "Appearance", ""),
        ("cmd:open_settings", "설정 열기 (정보 / AboutSlint)", "Settings", ""),
    ];
    let items: Vec<PaletteEntryItem> = catalog
        .iter()
        .filter(|(id, title, sub, _)| {
            q.is_empty()
                || id.to_lowercase().contains(&q)
                || title.to_lowercase().contains(&q)
                || sub.to_lowercase().contains(&q)
        })
        .map(|(id, title, sub, sc)| PaletteEntryItem {
            id: SharedString::from(*id),
            title: SharedString::from(*title),
            subtitle: SharedString::from(*sub),
            shortcut: SharedString::from(*sc),
        })
        .collect();
    ModelRc::new(VecModel::from(items))
}
