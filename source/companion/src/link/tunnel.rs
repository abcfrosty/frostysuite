//! A link that works anywhere: Cloudflare's own small program gives this PC a random https address for as long as it
//! runs. Friends reach our second listener on this PC through it, so nobody learns where this PC is.
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, BufReader, Lines},
    process::{Child, ChildStderr, Command},
    time::timeout,
};
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE},
    System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    },
};

const NO_WINDOW: u32 = 0x0800_0000;
const START_TIME: Duration = Duration::from_secs(40);
const ENDING: &str = ".trycloudflare.com";

/// Windows ends everything in the job when this program is gone, however it went.
struct Job(HANDLE);

// SAFETY: a job handle is only a number for Windows and belongs to no thread.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    fn with(child: &Child) -> Result<Self, String> {
        let process = child.raw_handle().ok_or("it ended right away")?;
        // SAFETY: the process handle is valid while `child` lives, and the structure is the one this call expects.
        unsafe {
            let job = Self(CreateJobObjectW(None, None).map_err(|error| error.to_string())?);
            let mut rules = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            rules.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let size = std::mem::size_of_val(&rules) as u32;
            SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, std::ptr::from_ref(&rules).cast(), size).map_err(|error| error.to_string())?;
            AssignProcessToJobObject(job.0, HANDLE(process)).map_err(|error| error.to_string())?;
            Ok(job)
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) { unsafe { let _ = CloseHandle(self.0); } }
}

/// The running program. It ends when this is dropped.
pub struct Tunnel { pub host: String, _child: Child, _job: Job }

fn program() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        if let Some(path) = std::env::var_os("FROSTY_TUNNEL") { return Some(path.into()).filter(|path: &PathBuf| path.is_file()); }
    }
    let path = std::env::current_exe().ok()?.parent()?.join("tunnel").join("cloudflared.exe");
    path.is_file().then_some(path)
}

pub fn available() -> bool { program().is_some() }

/// The address in a line of its output. It also names its own service there, which is not ours.
fn find_host(line: &str) -> Option<String> {
    line.split("https://").skip(1).find_map(|rest| {
        let end = rest.find(|letter: char| !(letter.is_ascii_lowercase() || letter.is_ascii_digit() || matches!(letter, '-' | '.'))).unwrap_or(rest.len());
        let host = &rest[..end];
        let name = host.strip_suffix(ENDING)?;
        (!name.is_empty() && name != "api" && !name.contains('.')).then(|| host.to_string())
    })
}

/// Comes back once friends can get through. The lines have to be read on, or the program gets stuck.
pub async fn open(port: u16) -> Result<(Tunnel, Lines<BufReader<ChildStderr>>), String> {
    let program = program().ok_or("The part for links that work anywhere is missing. Install the companion again.")?;
    // Settings somebody has for their own tunnels would stop this one, so it gets an empty file.
    let settings = std::env::temp_dir().join(format!("frosty-tunnel-{}.yml", std::process::id()));
    std::fs::write(&settings, "").map_err(|error| error.to_string())?;
    let mut command = Command::new(program);
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().to_ascii_uppercase().starts_with("TUNNEL_") { command.env_remove(name); }
    }
    let mut child = command
        .args(["tunnel", "--no-autoupdate", "--config"]).arg(&settings)
        // Only connections going out, so Windows has no reason to ask about its firewall.
        .args(["--protocol", "http2", "--url", &format!("http://127.0.0.1:{port}")])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(NO_WINDOW)
        .spawn().map_err(|error| format!("The link could not be made: {error}"))?;
    let job = Job::with(&child).map_err(|error| format!("The link could not be made: {error}"))?;
    let mut lines = BufReader::new(child.stderr.take().ok_or("The link could not be made.")?).lines();

    let ready = async {
        let mut host = None;
        while let Ok(Some(line)) = lines.next_line().await {
            host = host.or_else(|| find_host(&line));
            if line.contains("Registered tunnel connection") { if let Some(host) = host.take() { return Some(host); } }
        }
        None
    };
    let host = timeout(START_TIME, ready).await;
    let _ = std::fs::remove_file(&settings);
    match host {
        Ok(Some(host)) => Ok((Tunnel { host, _child: child, _job: job }, lines)),
        _ => Err("Cloudflare did not give a link right now. Check the internet connection and try again in a minute.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_address() {
        assert_eq!(find_host("2026-12-31T10:00:00Z INF |  https://two-made-up-words.trycloudflare.com       |").as_deref(), Some("two-made-up-words.trycloudflare.com"));
        for line in [
            "", "INF Requesting new quick Tunnel on trycloudflare.com...", "ERR Post \"https://api.trycloudflare.com/tunnel\": timeout",
            "https://a.b.trycloudflare.com", "https://trycloudflare.com", "https://x.trycloudflare.com.evil.example", "https://developers.cloudflare.com/x",
        ] {
            assert_eq!(find_host(line), None, "{line}");
        }
    }
}
