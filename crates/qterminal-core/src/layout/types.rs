use qterminal_protocol::{LayoutNodeDto, PaneKindDto, PaneViewModeDto};
use serde::{Deserialize, Serialize};

pub type PaneId = String;
pub type TabId = String;
pub type LayoutNode = LayoutNodeDto;

pub const MIN_SPLIT_RATIO: f64 = 0.15;
pub const MAX_SPLIT_RATIO: f64 = 0.85;
pub const DEFAULT_SPLIT_RATIO: f64 = 0.5;

pub const MIN_PANE_WIDTH_PX: f64 = 180.0;
pub const MIN_PANE_HEIGHT_PX: f64 = 120.0;
pub const DEFAULT_SPLITTER_THICKNESS_PX: f64 = 4.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FocusDirection {
    Up,
    Down,
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayoutTemplateId {
    Single,
    DualHorizontal,
    DualVertical,
    TripleColumns,
    TripleRows,
    TripleLeft2Right1,
    TripleLeft1Right2,
    TripleTop2Bottom1,
    TripleTop1Bottom2,
    Quad2x2,
    QuadColumns,
    QuadRows,
    QuadLeft1Right3Rows,
    QuadLeft3RowsRight1,
    QuadTop1Bottom3Cols,
    QuadTop3ColsBottom1,
    QuadCols3LeftSplit,
    QuadCols3MidSplit,
    QuadCols3RightSplit,
    QuadRows3TopSplit,
    QuadRows3MidSplit,
    QuadRows3BottomSplit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LayoutTemplateGroup {
    pub pane_count: u8,
    pub templates: &'static [LayoutTemplateId],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NormalizedRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneTab {
    pub id: TabId,
    pub active_view: PaneViewModeDto,
    pub path: String,
    pub history: Vec<String>,
    pub history_index: usize,
    pub terminal_session_id: Option<String>,
    pub shell_profile_id: String,
    pub elevated: bool,
    pub sync_locked: bool,
    pub keep_alive_on_switch: bool,
    pub pending_sync_path: Option<String>,
    #[serde(default)]
    pub startup_command: Option<String>,
    #[serde(default = "default_true")]
    pub startup_command_wait_for_prompt: bool,
    #[serde(default)]
    pub custom_title: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneState {
    pub id: PaneId,
    #[serde(default)]
    pub kind: PaneKindDto,
    pub tabs: Vec<PaneTab>,
    pub active_tab_id: TabId,
}
