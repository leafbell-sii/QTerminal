use std::rc::Rc;

use slint::{ComponentHandle, SharedString};

use crate::explorer_callbacks::{refresh_all, SharedCtrl, SharedExplorer, SharedPool};
use crate::generated::AppWindow;

pub fn open_rename_prompt(app: &AppWindow, pane_id: &str, target_path: &str) {
    let leaf = target_path
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(target_path);
    app.set_prompt_title(SharedString::from("이름 변경 (F2)"));
    app.set_prompt_pane_id(SharedString::from(pane_id));
    app.set_prompt_mode(SharedString::from("rename"));
    app.set_prompt_target_path(SharedString::from(target_path));
    app.set_prompt_value(SharedString::from(leaf));
    app.set_prompt_open(true);
}

pub fn bind_explorer_modal_callbacks(
    app: &AppWindow,
    ctrl: &SharedCtrl,
    pool: &SharedPool,
    explorer: &SharedExplorer,
) {
    let weak = app.as_weak();
    app.on_explorer_context_menu(move |pane_id, target_path, target_name| {
        if let Some(a) = weak.upgrade() {
            a.set_ctx_menu_pane_id(pane_id);
            a.set_ctx_menu_path(target_path);
            a.set_ctx_menu_name(target_name);
            a.set_ctx_menu_open(true);
        }
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_context_action(move |pane_id, action, target_path| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        a.set_ctx_menu_open(false);
        let pid = pane_id.as_str();
        let tpath = target_path.as_str();
        let show_hidden = c.borrow().show_hidden;
        let dir_path = c.borrow().pane_path(pid).unwrap_or_default();

        match action.as_str() {
            "open" => {
                let next_dir = e.borrow_mut().open_entry(pid, tpath);
                if let Some(dir) = next_dir {
                    let (sid, locked) = c.borrow_mut().navigate_pane(pid, dir.clone());
                    e.borrow_mut().refresh_pane(pid, &dir, show_hidden);
                    if let (Some(sid), false) = (sid, locked) {
                        p.borrow().sync_cd(&sid, &dir);
                    }
                }
            }
            "copy" => {
                let msg = e.borrow().copy_selected(pid);
                c.borrow_mut().status_text = match msg {
                    Ok(s) | Err(s) => s,
                };
            }
            "cut" => {
                let msg = e.borrow().cut_selected(pid);
                c.borrow_mut().status_text = match msg {
                    Ok(s) | Err(s) => s,
                };
            }
            "paste" => {
                let msg = e.borrow_mut().paste_into(pid, &dir_path, show_hidden);
                c.borrow_mut().status_text = match msg {
                    Ok(s) | Err(s) => s,
                };
            }
            "rename" => {
                open_rename_prompt(&a, pid, tpath);
                return;
            }
            "new_folder" => {
                a.set_prompt_title(SharedString::from("새 폴더 만들기"));
                a.set_prompt_pane_id(pane_id);
                a.set_prompt_mode(SharedString::from("new_folder"));
                a.set_prompt_target_path(SharedString::from(dir_path.as_str()));
                a.set_prompt_value(SharedString::from("New Folder"));
                a.set_prompt_open(true);
                return;
            }
            "new_file" => {
                a.set_prompt_title(SharedString::from("새 파일 만들기"));
                a.set_prompt_pane_id(pane_id);
                a.set_prompt_mode(SharedString::from("new_file"));
                a.set_prompt_target_path(SharedString::from(dir_path.as_str()));
                a.set_prompt_value(SharedString::from("new-file.txt"));
                a.set_prompt_open(true);
                return;
            }
            "reveal" => {
                let reveal_target = if tpath.is_empty() { dir_path.as_str() } else { tpath };
                let msg = e.borrow().reveal_in_os(reveal_target);
                c.borrow_mut().status_text = match msg {
                    Ok(s) | Err(s) => s,
                };
            }
            "delete" => {
                let msg = e.borrow_mut().delete_selected(pid, &dir_path, show_hidden);
                c.borrow_mut().status_text = match msg {
                    Ok(s) | Err(s) => s,
                };
            }
            _ => {}
        }
        refresh_all(&a, &c, &p, &e);
    });

    let (weak, c, p, e) = (
        app.as_weak(),
        Rc::clone(ctrl),
        Rc::clone(pool),
        Rc::clone(explorer),
    );
    app.on_explorer_prompt_submit(move |pane_id, mode, target_path, value| {
        let Some(a) = weak.upgrade() else {
            return;
        };
        a.set_prompt_open(false);
        let pid = pane_id.as_str();
        let show_hidden = c.borrow().show_hidden;
        let dir_path = c.borrow().pane_path(pid).unwrap_or_default();

        let msg = match mode.as_str() {
            "rename" => e
                .borrow_mut()
                .rename_item(pid, target_path.as_str(), value.as_str(), &dir_path, show_hidden),
            "new_folder" => e
                .borrow_mut()
                .create_named_folder(pid, &dir_path, value.as_str(), show_hidden),
            "new_file" => e
                .borrow_mut()
                .create_named_file(pid, &dir_path, value.as_str(), show_hidden),
            _ => Ok(String::new()),
        };
        c.borrow_mut().status_text = match msg {
            Ok(s) | Err(s) => s,
        };
        refresh_all(&a, &c, &p, &e);
    });
}
