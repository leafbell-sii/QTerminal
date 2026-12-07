#![allow(unsafe_code)]

use std::collections::BTreeMap;
use std::env;
use std::ffi::OsString;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::process::Command;

use qterminal_core::ShellDiscoveryPort;
use qterminal_protocol::{ShellKind, ShellProfile};
use windows::core::PCWSTR;
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CURRENT_USER,
    HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ, REG_VALUE_TYPE,
};

struct RegKeyGuard(HKEY);

impl Drop for RegKeyGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            // SAFETY: Handle was opened by RegOpenKeyExW and is owned solely by this guard.
            let _ = unsafe { RegCloseKey(self.0) };
        }
    }
}

pub struct ShellDiscoveryAdapter;

impl ShellDiscoveryAdapter {
    pub fn new() -> Self {
        Self
    }
}

impl Default for ShellDiscoveryAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl ShellDiscoveryPort for ShellDiscoveryAdapter {
    fn discover_shells(&self) -> Vec<ShellProfile> {
        let mut profiles = Vec::new();

        if let Some(pwsh) = find_pwsh() {
            profiles.push(ShellProfile {
                id: "auto:pwsh".to_string(),
                name: "PowerShell 7".to_string(),
                kind: ShellKind::Pwsh,
                executable: pwsh.to_string_lossy().into_owned(),
                args: vec!["-NoLogo".to_string()],
                wsl_distro: None,
                env: BTreeMap::new(),
                default_elevated: false,
                auto_discovered: true,
            });
        }

        if let Some(winps) = find_windows_powershell() {
            profiles.push(ShellProfile {
                id: "auto:winps".to_string(),
                name: "Windows PowerShell".to_string(),
                kind: ShellKind::WindowsPowershell,
                executable: winps.to_string_lossy().into_owned(),
                args: vec!["-NoLogo".to_string()],
                wsl_distro: None,
                env: BTreeMap::new(),
                default_elevated: false,
                auto_discovered: true,
            });
        }

        if let Some(cmd) = find_cmd() {
            profiles.push(ShellProfile {
                id: "auto:cmd".to_string(),
                name: "Command Prompt (CMD)".to_string(),
                kind: ShellKind::Cmd,
                executable: cmd.to_string_lossy().into_owned(),
                args: Vec::new(),
                wsl_distro: None,
                env: BTreeMap::new(),
                default_elevated: false,
                auto_discovered: true,
            });
        }

        if let Some(git_bash) = find_git_bash() {
            profiles.push(ShellProfile {
                id: "auto:gitbash".to_string(),
                name: "Git Bash".to_string(),
                kind: ShellKind::GitBash,
                executable: git_bash.to_string_lossy().into_owned(),
                args: vec!["--login".to_string(), "-i".to_string()],
                wsl_distro: None,
                env: BTreeMap::new(),
                default_elevated: false,
                auto_discovered: true,
            });
        }

        if let Some(wsl_exe) = find_wsl_exe() {
            let wsl_exe_str = wsl_exe.to_string_lossy().into_owned();
            for distro in discover_wsl_distros(&wsl_exe) {
                profiles.push(ShellProfile {
                    id: format!("auto:wsl:{distro}"),
                    name: format!("WSL ({distro})"),
                    kind: ShellKind::Wsl,
                    executable: wsl_exe_str.clone(),
                    args: Vec::new(),
                    wsl_distro: Some(distro),
                    env: BTreeMap::new(),
                    default_elevated: false,
                    auto_discovered: true,
                });
            }
        }

        profiles
    }
}

fn find_in_path(binary_name: &str) -> Option<PathBuf> {
    let path_var = env::var_os("PATH")?;
    for dir in env::split_paths(&path_var) {
        let candidate = dir.join(binary_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn find_pwsh() -> Option<PathBuf> {
    if let Some(found) = find_in_path("pwsh.exe") {
        return Some(found);
    }
    if let Some(program_files) = env::var_os("ProgramFiles") {
        let default_path = PathBuf::from(program_files)
            .join("PowerShell")
            .join("7")
            .join("pwsh.exe");
        if default_path.is_file() {
            return Some(default_path);
        }
    }
    None
}

fn find_windows_powershell() -> Option<PathBuf> {
    let sys_root = env::var_os("SystemRoot").unwrap_or_else(|| OsString::from(r"C:\Windows"));
    let path = PathBuf::from(sys_root)
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe");
    if path.is_file() {
        Some(path)
    } else {
        find_in_path("powershell.exe")
    }
}

fn find_cmd() -> Option<PathBuf> {
    let sys_root = env::var_os("SystemRoot").unwrap_or_else(|| OsString::from(r"C:\Windows"));
    let path = PathBuf::from(sys_root).join("System32").join("cmd.exe");
    if path.is_file() {
        Some(path)
    } else {
        find_in_path("cmd.exe")
    }
}

fn find_git_bash() -> Option<PathBuf> {
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        if let Some(install_path) = read_reg_sz(hive, r"SOFTWARE\GitForWindows", "InstallPath") {
            let bash = PathBuf::from(install_path).join("bin").join("bash.exe");
            if bash.is_file() {
                return Some(bash);
            }
        }
    }

    if let Some(program_files) = env::var_os("ProgramFiles") {
        let candidate = PathBuf::from(program_files)
            .join("Git")
            .join("bin")
            .join("bash.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    if let Some(local_app_data) = env::var_os("LOCALAPPDATA") {
        let candidate = PathBuf::from(local_app_data)
            .join("Programs")
            .join("Git")
            .join("bin")
            .join("bash.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}

fn find_wsl_exe() -> Option<PathBuf> {
    let sys_root = env::var_os("SystemRoot").unwrap_or_else(|| OsString::from(r"C:\Windows"));
    let path = PathBuf::from(sys_root).join("System32").join("wsl.exe");
    if path.is_file() {
        Some(path)
    } else {
        None
    }
}

fn discover_wsl_distros(wsl_exe: &Path) -> Vec<String> {
    let from_registry = discover_wsl_distros_from_registry();
    if !from_registry.is_empty() {
        return from_registry;
    }

    // Fallback: `wsl.exe --list --quiet` (UTF-16LE output on Windows)
    let Ok(output) = Command::new(wsl_exe).args(["--list", "--quiet"]).output() else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }

    decode_wsl_list_output(&output.stdout)
}

fn discover_wsl_distros_from_registry() -> Vec<String> {
    let Some(lxss_key) = open_reg_key(
        HKEY_CURRENT_USER,
        r"Software\Microsoft\Windows\CurrentVersion\Lxss",
    ) else {
        return Vec::new();
    };

    let mut distros = Vec::new();
    let mut index = 0u32;

    loop {
        let mut name_buf = [0u16; 256];
        let mut name_len = name_buf.len() as u32;
        // SAFETY: Valid open HKEY and properly sized output buffer.
        let status = unsafe {
            RegEnumKeyExW(
                lxss_key.0,
                index,
                Some(windows::core::PWSTR(name_buf.as_mut_ptr())),
                &mut name_len,
                None,
                None,
                None,
                None,
            )
        };
        if status != ERROR_SUCCESS {
            break;
        }
        index += 1;

        let subkey_name = OsString::from_wide(&name_buf[..name_len as usize])
            .to_string_lossy()
            .into_owned();
        let full_subkey = format!(
            r"Software\Microsoft\Windows\CurrentVersion\Lxss\{subkey_name}"
        );
        if let Some(distro) = read_reg_sz(HKEY_CURRENT_USER, &full_subkey, "DistributionName") {
            let trimmed = distro.trim().to_string();
            if !trimmed.is_empty() && !distros.contains(&trimmed) {
                distros.push(trimmed);
            }
        }
    }

    distros
}

fn decode_wsl_list_output(bytes: &[u8]) -> Vec<String> {
    // `wsl.exe --list --quiet` outputs UTF-16LE on Windows.
    let decoded = if bytes.len() >= 2 && bytes[1] == 0 {
        let utf16: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&c| u16::from_le_bytes(c))
            .collect();
        String::from_utf16_lossy(&utf16)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };

    decoded
        .lines()
        .map(|line| line.trim().trim_matches('\0').trim_start_matches('\u{feff}'))
        .filter(|line| !line.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn to_wide_null(s: &str) -> Vec<u16> {
    OsString::from(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn open_reg_key(root: HKEY, subkey: &str) -> Option<RegKeyGuard> {
    let wide_subkey = to_wide_null(subkey);
    let mut handle = HKEY::default();
    // SAFETY: Null-terminated UTF-16 subkey and valid output pointer.
    let status = unsafe {
        RegOpenKeyExW(
            root,
            PCWSTR(wide_subkey.as_ptr()),
            Some(0),
            KEY_READ,
            &mut handle,
        )
    };
    if status == ERROR_SUCCESS {
        Some(RegKeyGuard(handle))
    } else {
        None
    }
}

fn read_reg_sz(root: HKEY, subkey: &str, value_name: &str) -> Option<String> {
    let key = open_reg_key(root, subkey)?;
    let wide_value = to_wide_null(value_name);
    let mut value_type = REG_VALUE_TYPE::default();
    let mut byte_len = 0u32;

    // SAFETY: Querying required byte length with null data pointer.
    let status = unsafe {
        RegQueryValueExW(
            key.0,
            PCWSTR(wide_value.as_ptr()),
            None,
            Some(&mut value_type),
            None,
            Some(&mut byte_len),
        )
    };
    if status != ERROR_SUCCESS || value_type != REG_SZ || byte_len == 0 {
        return None;
    }

    let mut raw = vec![0u8; byte_len as usize];
    // SAFETY: Buffer size matches byte_len returned by previous query.
    let status = unsafe {
        RegQueryValueExW(
            key.0,
            PCWSTR(wide_value.as_ptr()),
            None,
            Some(&mut value_type),
            Some(raw.as_mut_ptr()),
            Some(&mut byte_len),
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }

    let utf16: Vec<u16> = raw[..byte_len as usize]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&c| u16::from_le_bytes(c))
        .collect();
    let trimmed_len = utf16
        .iter()
        .position(|&ch| ch == 0)
        .unwrap_or(utf16.len());
    Some(
        OsString::from_wide(&utf16[..trimmed_len])
            .to_string_lossy()
            .into_owned(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_at_least_windows_powershell_and_cmd_on_windows() {
        let adapter = ShellDiscoveryAdapter::new();
        let shells = adapter.discover_shells();
        assert!(shells.iter().any(|s| s.id == "auto:cmd"));
        assert!(shells.iter().any(|s| s.id == "auto:winps"));
    }

    #[test]
    fn decodes_utf16_wsl_list_output() {
        let sample = "Ubuntu-24.04\r\nDebian\r\n";
        let utf16_bytes: Vec<u8> = sample
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(
            decode_wsl_list_output(&utf16_bytes),
            vec!["Ubuntu-24.04", "Debian"]
        );
    }
}
