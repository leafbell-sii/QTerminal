use std::rc::Rc;
use std::sync::Arc;

use qterminal_core::commands::CommandInvocation;
use qterminal_core::ConfigService;
use qterminal_protocol::{LocaleCode, ThemeMode, UiDensity};
use slint::ComponentHandle;

use crate::explorer_callbacks::{refresh_all, SharedCtrl, SharedExplorer, SharedPool};
use crate::generated::AppWindow;
use crate::viewmodel::parse_template;

pub fn bind_modal_callbacks(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
    config_service: &Arc<ConfigService>,
) {
    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_open_palette(move || {
        {
            let mut st = c.borrow_mut();
            st.settings_open = false;
            st.palette_open = !st.palette_open;
            st.palette_query.clear();
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_open_settings(move || {
        {
            let mut st = c.borrow_mut();
            st.palette_open = false;
            st.settings_open = !st.settings_open;
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_close_modals(move || {
        {
            let mut st = c.borrow_mut();
            st.palette_open = false;
            st.settings_open = false;
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_palette_query_changed(move |q| {
        c.borrow_mut().palette_query = q.to_string();
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_palette_execute(move |item_id| {
        {
            let mut st = c.borrow_mut();
            st.palette_open = false;
            let raw = item_id.as_str();
            if let Some(tpl) = raw.strip_prefix("layout:") {
                st.dispatch(CommandInvocation::LayoutApplyTemplate {
                    template: parse_template(tpl),
                });
            } else {
                match raw {
                    "cmd:toggle_mode" => st.dispatch(CommandInvocation::PaneToggleMode {
                        pane_id: None,
                    }),
                    "cmd:new_workspace" => st.dispatch(CommandInvocation::WorkspaceNew {
                        name: None,
                        template: None,
                    }),
                    "cmd:toggle_theme" => st.dark_mode = !st.dark_mode,
                    "cmd:open_settings" => st.settings_open = true,
                    _ => {}
                }
            }
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e, cfg) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
        Arc::clone(config_service),
    );
    app.on_set_dark_mode(move |dark| {
        {
            let mut st = c.borrow_mut();
            st.dark_mode = dark;
            st.settings.theme = if dark {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            };
            let _ = cfg.save_settings(st.settings.clone());
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e, cfg) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
        Arc::clone(config_service),
    );
    app.on_set_comfortable(move |comfortable| {
        {
            let mut st = c.borrow_mut();
            st.comfortable = comfortable;
            st.settings.ui_density = if comfortable {
                UiDensity::Comfortable
            } else {
                UiDensity::Compact
            };
            let _ = cfg.save_settings(st.settings.clone());
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e, cfg) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
        Arc::clone(config_service),
    );
    app.on_set_korean(move |korean| {
        {
            let mut st = c.borrow_mut();
            let locale = if korean {
                LocaleCode::Ko
            } else {
                LocaleCode::En
            };
            st.settings.locale = locale;
            st.i18n.set_locale(locale);
            let _ = cfg.save_settings(st.settings.clone());
        }
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });

    let (weak, c, p, e, cfg) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
        Arc::clone(config_service),
    );
    app.on_set_show_hidden(move |show| {
        {
            let mut st = c.borrow_mut();
            st.show_hidden = show;
            st.settings.explorer.show_hidden_files = show;
            let _ = cfg.save_settings(st.settings.clone());
        }
        e.borrow_mut().refresh_all_loaded(show);
        if let Some(a) = weak.upgrade() {
            refresh_all(&a, &c, &p, &e);
        }
    });
}
