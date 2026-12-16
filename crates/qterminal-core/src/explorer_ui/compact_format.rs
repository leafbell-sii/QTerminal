#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileTableDensity {
    Wide,
    Compact,
    Stacked,
}

pub const FILE_TABLE_WIDE_MIN_PX: f64 = 440.0;
pub const FILE_TABLE_COMPACT_MIN_PX: f64 = 310.0;

pub fn resolve_file_table_density(width_px: f64) -> FileTableDensity {
    if !width_px.is_finite() || width_px <= 0.0 || width_px >= FILE_TABLE_WIDE_MIN_PX {
        FileTableDensity::Wide
    } else if width_px >= FILE_TABLE_COMPACT_MIN_PX {
        FileTableDensity::Compact
    } else {
        FileTableDensity::Stacked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn density_breakpoints_match_spec() {
        assert_eq!(resolve_file_table_density(500.0), FileTableDensity::Wide);
        assert_eq!(resolve_file_table_density(350.0), FileTableDensity::Compact);
        assert_eq!(resolve_file_table_density(260.0), FileTableDensity::Stacked);
    }
}
