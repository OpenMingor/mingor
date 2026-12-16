use serde::Deserialize;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

#[derive(Debug, Deserialize)]
struct SidecarReadyBanner {
    status: String,
    host: String,
    port: u16,
}

#[derive(Debug, Clone)]
pub struct SidecarEndpoint {
    pub host: String,
    pub port: u16,
}

impl SidecarEndpoint {
    pub fn base_url(&self) -> String {
        format!("http://{}:{}", self.host, self.port)
    }
}

/// Manages the lifecycle of the local-only 127.0.0.1 Agent Core Sidecar.
/// Injects the 256-bit session token exclusively through stdin (never argv).
pub struct SidecarManager {
    session_token: String,
    endpoint: Mutex<Option<SidecarEndpoint>>,
    child: Mutex<Option<Child>>,
}

impl SidecarManager {
    pub fn new(session_token: String) -> Self {
        Self {
            session_token,
            endpoint: Mutex::new(None),
            child: Mutex::new(None),
        }
    }

    pub fn session_token(&self) -> &str {
        &self.session_token
    }

    pub async fn get_or_spawn(&self) -> Result<SidecarEndpoint, String> {
        // Reuse existing sidecar only if child process is still alive.
        {
            let mut child_guard = self.child.lock().await;
            let mut ep_guard = self.endpoint.lock().await;
            let alive = match child_guard.as_mut() {
                Some(child) => matches!(child.try_wait(), Ok(None)),
                None => false,
            };
            if alive {
                if let Some(ep) = ep_guard.as_ref() {
                    return Ok(ep.clone());
                }
            } else {
                *child_guard = None;
                *ep_guard = None;
            }
        }

        let entry = locate_sidecar_bundle().ok_or_else(|| {
            "Agent Core sidecar bundle (dist/sidecar.mjs) not found. Run `pnpm --filter @mingor/agent-core build`.".to_string()
        })?;

        let mut cmd = Command::new("node");
        cmd.arg(&entry)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Agent Core sidecar (node): {e}"))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(format!("{}\n", self.session_token).as_bytes())
                .await
                .map_err(|e| format!("Failed to write session token to sidecar stdin: {e}"))?;
            stdin
                .flush()
                .await
                .map_err(|e| format!("Failed to flush sidecar stdin: {e}"))?;
        }

        // Capture stderr asynchronously so startup failures surface the exact diagnostic
        // and long-running stderr output never blocks the child process pipe.
        let stderr_buf = Arc::new(Mutex::new(String::new()));
        if let Some(mut stderr) = child.stderr.take() {
            let buf_clone = Arc::clone(&stderr_buf);
            tokio::spawn(async move {
                let mut chunk = [0u8; 1024];
                loop {
                    match stderr.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let text = String::from_utf8_lossy(&chunk[..n]);
                            let mut guard = buf_clone.lock().await;
                            if guard.len() < 4096 {
                                guard.push_str(&text);
                            }
                        }
                    }
                }
            });
        }

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Sidecar stdout unavailable".to_string())?;
        let mut reader = BufReader::new(stdout).lines();

        let ready_line_opt =
            tokio::time::timeout(std::time::Duration::from_secs(10), reader.next_line())
                .await
                .map_err(|_| "Timed out waiting for Agent Core sidecar handshake".to_string())?
                .map_err(|e| format!("Failed reading sidecar handshake: {e}"))?;

        let ready_line = match ready_line_opt {
            Some(line) => line,
            None => {
                // Give stderr reader a brief moment to collect final error lines
                tokio::time::sleep(std::time::Duration::from_millis(40)).await;
                let diag = stderr_buf.lock().await.trim().to_string();
                if diag.is_empty() {
                    return Err("Agent Core sidecar exited before ready handshake".to_string());
                }
                let compact: String = diag.chars().take(280).collect();
                return Err(format!("Agent Core sidecar exited: {compact}"));
            }
        };

        let banner: SidecarReadyBanner = serde_json::from_str(&ready_line)
            .map_err(|e| format!("Invalid sidecar ready banner ({ready_line}): {e}"))?;

        if banner.status != "ready" || banner.host != "127.0.0.1" {
            return Err(format!("Unexpected sidecar banner: {banner:?}"));
        }

        // Keep draining stdout in background so the sidecar pipe never stalls
        tokio::spawn(async move { while let Ok(Some(_)) = reader.next_line().await {} });

        let ep = SidecarEndpoint {
            host: banner.host,
            port: banner.port,
        };
        *self.endpoint.lock().await = Some(ep.clone());
        *self.child.lock().await = Some(child);
        Ok(ep)
    }

    pub async fn emergency_stop(&self) {
        let ep = self.endpoint.lock().await.clone();
        if let Some(endpoint) = ep {
            let client = reqwest::Client::new();
            let _ = client
                .post(format!("{}/v1/emergency-stop", endpoint.base_url()))
                .header("Authorization", format!("Bearer {}", self.session_token))
                .send()
                .await;
        }
    }
}

fn locate_sidecar_bundle() -> Option<PathBuf> {
    // 1. Development workspace bundle: packages/agent-core/dist/sidecar.mjs
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev_bundle = manifest_dir
        .join("..")
        .join("..")
        .join("..")
        .join("packages")
        .join("agent-core")
        .join("dist")
        .join("sidecar.mjs");
    if dev_bundle.exists() {
        return Some(dev_bundle);
    }

    // 2. Packaged app relative paths (macOS Resources / Windows sidecar folder)
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let candidates = [
                exe_dir.join("sidecar.mjs"),
                exe_dir.join("resources").join("sidecar.mjs"),
                exe_dir.join("..").join("Resources").join("sidecar.mjs"),
            ];
            for path in candidates {
                if path.exists() {
                    return Some(path);
                }
            }
        }
    }

    None
}
