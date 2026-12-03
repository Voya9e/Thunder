mod auth;
mod backend;
mod cgi;
mod error;
mod ext;
mod frontend;
#[cfg(target_os = "linux")]
mod mount;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{constant, serve::frontend::FrontendServer, InstallConfig, Running, ServeConfig};
use anyhow::{Context, Result};
use signal_hook::consts::{SIGHUP, SIGINT, SIGTERM};
use std::collections::HashMap;
use std::{
    os::unix::io::AsRawFd,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

pub(crate) trait ConfigExt {
    /// Get envs
    fn envs(&self) -> anyhow::Result<HashMap<String, String>>;
}
pub struct Serve(ServeConfig, InstallConfig);

impl Serve {
    pub fn new(serve_config: ServeConfig, install_config: InstallConfig) -> Self {
        Self(serve_config, install_config)
    }
}

impl Running for Serve {
    fn run(self) -> Result<()> {
        let result = self.supervise();
        if let Err(err) = &result {
            if let Some(path) = std::env::var_os("THUNDER_FAILURE_FILE") {
                if let Err(write_err) = std::fs::write(path, format!("{err:#}\n")) {
                    eprintln!("record last failure: {write_err}");
                }
            }
        }
        result
    }
}

impl Serve {
    fn supervise(self) -> Result<()> {
        if self.0.debug {
            std::env::set_var("RUST_LOG", "debug");
        } else {
            std::env::set_var("RUST_LOG", "info");
        }
        tracing_subscriber::registry()
            .with(tracing_subscriber::EnvFilter::from_default_env())
            .with(tracing_subscriber::fmt::layer())
            .init();

        let stopping = Arc::new(AtomicBool::new(false));
        for sig in [SIGINT, SIGTERM, SIGHUP] {
            signal_hook::flag::register(sig, stopping.clone())?;
        }
        // 同一套核心和挂载点只允许一个管理者，锁持有到卸载结束。
        let lock = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(false)
            .open("/var/run/thunder-service.lock")?;
        nix::fcntl::flock(
            lock.as_raw_fd(),
            nix::fcntl::FlockArg::LockExclusiveNonblock,
        )
        .context("another Thunder instance owns the service lock")?;
        #[cfg(target_os = "linux")]
        let bind = mount::Bind::prepare(&self.1.download_path, &self.1.mount_bind_download_path)?;

        let handle = axum_server::Handle::new();
        let mut web = None;
        let mut launcher = None;
        let result = (|| -> Result<()> {
            let child = backend::spawn(&self.0, &self.1)?;
            launcher = Some(child);
            let frontend = FrontendServer::new(self.0, self.1, handle.clone());
            web = Some(
                thread::Builder::new()
                    .name("thunder-web".into())
                    .spawn(move || frontend.run())?,
            );
            let child = launcher.as_mut().expect("launcher just started");
            loop {
                if web.as_ref().expect("web just started").is_finished() {
                    let finished = web.take().expect("finished web thread");
                    join_web(finished)?;
                    anyhow::bail!("Web server exited unexpectedly");
                }
                if let Some(status) = child.try_wait().context("monitor launcher")? {
                    anyhow::bail!("launcher exited unexpectedly: {status}");
                }
                if stopping.load(Ordering::SeqCst) {
                    return Ok(());
                }
                thread::sleep(Duration::from_millis(100));
            }
        })();

        // 所有失败汇入同一个出口；后续清理错误不覆盖最初的故障。
        let mut failures = Vec::new();
        if let Err(err) = result {
            failures.push(format!("{err:#}"));
        }
        handle.graceful_shutdown(Some(Duration::from_secs(3)));
        let launcher_stopped = match launcher.as_mut() {
            Some(child) => {
                let (gone, diagnostics) = stop_launcher(child);
                failures.extend(diagnostics);
                gone
            }
            None => true,
        };
        if let Some(web) = web {
            if let Err(err) = join_web(web) {
                failures.push(format!("{err:#}"));
            }
        }
        #[cfg(target_os = "linux")]
        {
            if launcher_stopped {
                if let Err(err) = bind.release() {
                    failures.push(format!("{err:#}"));
                }
            } else {
                failures.push("launcher exit unconfirmed; retaining bind mount".into());
            }
        }
        if !failures.is_empty() {
            anyhow::bail!("{}", failures.join("; "));
        }
        Ok(())
    }
}

fn join_web(web: thread::JoinHandle<Result<()>>) -> Result<()> {
    web.join()
        .map_err(|_| anyhow::anyhow!("Web thread panicked"))?
}

fn stop_launcher(child: &mut std::process::Child) -> (bool, Vec<String>) {
    use nix::{
        errno::Errno,
        sys::signal::{killpg, Signal},
        unistd::Pid,
    };
    let group = Pid::from_raw(child.id() as i32);
    let mut errors = Vec::new();
    for (signal, seconds) in [
        (Signal::SIGINT, 3),
        (Signal::SIGTERM, 2),
        (Signal::SIGKILL, 2),
    ] {
        // launcher 已退出时，其同组子进程仍可能持有下载目录。
        match killpg(group, signal) {
            Ok(()) | Err(Errno::ESRCH) => (),
            Err(err) => errors.push(format!("signal launcher group {signal}: {err}")),
        }
        let deadline = Instant::now() + Duration::from_secs(seconds);
        loop {
            match child.try_wait() {
                Ok(Some(_)) => match killpg(group, None) {
                    Err(Errno::ESRCH) => return (true, errors),
                    Err(err) => {
                        errors.push(format!("check launcher group: {err}"));
                        break;
                    }
                    Ok(()) => (),
                },
                Ok(None) => (),
                Err(err) => {
                    errors.push(format!("wait for launcher: {err}"));
                    break;
                }
            }
            if Instant::now() >= deadline {
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
    errors.push("launcher group still present or exit unconfirmed after SIGKILL".into());
    (false, errors)
}

impl ConfigExt for (&ServeConfig, &InstallConfig) {
    fn envs(&self) -> anyhow::Result<HashMap<String, String>> {
        let mut envs = HashMap::new();
        envs.insert(
            String::from("DriveListen"),
            String::from(constant::SOCK_FILE),
        );
        envs.insert(
            String::from("OS_VERSION"),
            format!(
                "dsm {}.{}-{}",
                constant::SYNOPKG_DSM_VERSION_MAJOR,
                constant::SYNOPKG_DSM_VERSION_MINOR,
                constant::SYNOPKG_DSM_VERSION_BUILD
            ),
        );
        envs.insert(
            String::from("HOME"),
            self.1.config_path.display().to_string(),
        );
        envs.insert(
            String::from("ConfigPath"),
            self.1.config_path.display().to_string(),
        );
        envs.insert(
            String::from("DownloadPATH"),
            self.1.mount_bind_download_path.display().to_string(),
        );
        envs.insert(
            String::from("SYNOPKG_DSM_VERSION_MAJOR"),
            String::from(constant::SYNOPKG_DSM_VERSION_MAJOR),
        );
        envs.insert(
            String::from("SYNOPKG_DSM_VERSION_MINOR"),
            String::from(constant::SYNOPKG_DSM_VERSION_MINOR),
        );
        envs.insert(
            String::from("SYNOPKG_DSM_VERSION_BUILD"),
            String::from(constant::SYNOPKG_DSM_VERSION_BUILD),
        );

        envs.insert(
            String::from("SYNOPKG_PKGDEST"),
            String::from(constant::SYNOPKG_PKGDEST),
        );
        envs.insert(
            String::from("SYNOPKG_PKGNAME"),
            String::from(constant::SYNOPKG_PKGNAME),
        );
        envs.insert(
            String::from("SVC_CWD"),
            String::from(constant::SYNOPKG_PKGDEST),
        );

        envs.insert(String::from("PID_FILE"), String::from(constant::PID_FILE));
        envs.insert(String::from("ENV_FILE"), String::from(constant::ENV_FILE));
        envs.insert(String::from("LOG_FILE"), String::from(constant::LOG_FILE));
        envs.insert(
            String::from("LAUNCH_LOG_FILE"),
            String::from(constant::LAUNCH_LOG_FILE),
        );
        envs.insert(
            String::from("LAUNCH_PID_FILE"),
            String::from(constant::LAUNCH_PID_FILE),
        );
        envs.insert(String::from("INST_LOG"), String::from(constant::INST_LOG));
        envs.insert(String::from("GIN_MODE"), String::from("release"));

        #[cfg(all(target_os = "linux", target_env = "musl"))]
        crate::asset::libc::ld_env(&mut envs)?;
        Ok(envs)
    }
}

#[cfg(test)]
mod tests {
    use super::stop_launcher;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    #[test]
    fn occupied_web_port_returns_listener_error() {
        use crate::{Commands, InstallConfig, Opt, Running};
        use clap::Parser;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        let Commands::Run(server) = Opt::try_parse_from(["thunder", "run", "--bind", &addr])
            .unwrap()
            .commands
        else {
            unreachable!()
        };
        let config = InstallConfig {
            uid: 0,
            gid: 0,
            package: None,
            config_path: "/tmp".into(),
            download_path: "/tmp".into(),
            mount_bind_download_path: "/thunder".into(),
        };
        let err = super::FrontendServer::new(server, config, axum_server::Handle::new())
            .run()
            .unwrap_err();
        assert!(err.to_string().contains(&addr));
        assert_eq!(
            err.downcast_ref::<std::io::Error>().unwrap().kind(),
            std::io::ErrorKind::AddrInUse
        );
    }

    #[test]
    fn stop_reaps_launcher() {
        let mut child = Command::new("sleep")
            .arg("30")
            .process_group(0)
            .spawn()
            .unwrap();
        assert_eq!(stop_launcher(&mut child), (true, vec![]));
        assert!(child.try_wait().unwrap().is_some());
    }

    #[test]
    fn stop_escalates_when_interrupt_is_ignored() {
        use std::io::{BufRead, BufReader};
        let mut child = Command::new("sh")
            .args(["-c", "trap '' INT; echo ready; exec sleep 30"])
            .stdout(Stdio::piped())
            .process_group(0)
            .spawn()
            .unwrap();
        let mut ready = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut ready)
            .unwrap();
        assert_eq!(ready, "ready\n");
        assert_eq!(stop_launcher(&mut child), (true, vec![]));
        use std::os::unix::process::ExitStatusExt;
        assert_eq!(child.wait().unwrap().signal(), Some(nix::libc::SIGTERM));
    }
}
