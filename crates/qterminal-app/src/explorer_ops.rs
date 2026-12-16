use qterminal_protocol::{ClipboardFileEffect, ConflictPolicy};

use crate::explorer_controller::ExplorerController;

impl ExplorerController {
    pub fn cut_selected(&self, pane_id: &str) -> Result<String, String> {
        let path = self
            .selected_path(pane_id)
            .ok_or_else(|| "선택된 항목이 없습니다".to_string())?;
        self.service()
            .clipboard_set(std::slice::from_ref(&path), ClipboardFileEffect::Cut)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        Ok(format!("잘라내기: {path}"))
    }

    pub fn rename_item(
        &mut self,
        pane_id: &str,
        from_path: &str,
        new_name: &str,
        dir_path: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let trimmed = new_name.trim();
        if trimmed.is_empty() {
            return Err("이름이 비어 있습니다".to_string());
        }
        let res = self
            .service()
            .rename_item(from_path, trimmed)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dir_path, show_hidden);
        self.select_entry(pane_id, &res.new_path);
        Ok(format!("이름 변경: {trimmed}"))
    }

    pub fn create_named_folder(
        &mut self,
        pane_id: &str,
        dir_path: &str,
        name: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("폴더 이름이 비어 있습니다".to_string());
        }
        let res = self
            .service()
            .create_dir(dir_path, trimmed)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dir_path, show_hidden);
        self.select_entry(pane_id, &res.created_path);
        Ok(format!("폴더 생성: {trimmed}"))
    }

    pub fn create_named_file(
        &mut self,
        pane_id: &str,
        dir_path: &str,
        name: &str,
        show_hidden: bool,
    ) -> Result<String, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("파일 이름이 비어 있습니다".to_string());
        }
        let res = self
            .service()
            .create_file(dir_path, trimmed)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dir_path, show_hidden);
        self.select_entry(pane_id, &res.created_path);
        Ok(format!("파일 생성: {trimmed}"))
    }

    pub fn reveal_in_os(&self, path: &str) -> Result<String, String> {
        self.service()
            .reveal_in_os(path)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        Ok(format!("탐색기에서 열기: {path}"))
    }

    pub fn copy_dropped_files(
        &mut self,
        pane_id: &str,
        dest_dir: &str,
        sources: &[String],
        show_hidden: bool,
    ) -> Result<String, String> {
        if sources.is_empty() {
            return Ok(String::new());
        }
        let res = self
            .service()
            .copy_items(sources, dest_dir, ConflictPolicy::Rename)
            .map_err(|e| e.detail.unwrap_or(e.message_key))?;
        self.refresh_pane(pane_id, dest_dir, show_hidden);
        Ok(format!("드롭 파일 {}개 복사 완료", res.succeeded.len()))
    }
}
