//! Cross-platform child process helpers (zero-crate).

use std::process::Command;

/// Suppresses console window flashes for child processes on Windows (`CREATE_NO_WINDOW`).
pub fn hide_console(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}
