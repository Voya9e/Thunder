use super::ConfigExt;
use crate::{constant, InstallConfig, ServeConfig};
use anyhow::{Context, Result};
use std::os::unix::process::CommandExt;
use std::process::{Child, Stdio};

pub(super) fn spawn(server: &ServeConfig, config: &InstallConfig) -> Result<Child> {
    let envs = (server, config).envs()?;

    log::info!("Start Thunder Backend Server");
    let mut cmd = std::process::Command::new(constant::LAUNCHER_EXE);
    cmd.args([
        format!("-launcher_listen={}", constant::LAUNCHER_SOCK),
        format!("-pid={}", constant::PID_FILE),
        format!("-logfile={}", constant::LAUNCH_LOG_FILE),
    ])
    .current_dir(constant::SYNOPKG_PKGDEST)
    .envs(envs)
    .process_group(0)
    .uid(config.uid)
    .gid(config.gid);

    // If debug is false, hide stderr, stdin, stdout
    if !server.debug {
        cmd.stderr(Stdio::null())
            .stdin(Stdio::null())
            .stdout(Stdio::null());
    }

    cmd.spawn().context("spawn Thunder launcher")
}
