pub trait RuntimeInfoPort: Send + Sync {
    fn app_version(&self) -> String;
    fn platform(&self) -> String;
    fn is_debug_build(&self) -> bool;
}
