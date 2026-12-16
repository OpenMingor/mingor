use serde::Deserialize;
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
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
        {
            let guard = self.endpoint.lock().await;
            if let Some(ep) = guard.as_ref() {
                return Ok(ep.clone());
            }
        }

        let entry = locate_dev_sidecar_entry()
            .ok_or_else(|| "Agent Core sidecar entry script not found".to_string())?;

        let mut cmd = Command::new("node");
        cmd.arg("--experimental-strip-types")
            .arg(&entry)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Agent Core sidecar: {e}"))?;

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

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Sidecar stdout unavailable".to_string())?;
        let mut reader = BufReader::new(stdout).lines();

        let ready_line =
            tokio::time::timeout(std::time::Duration::from_secs(10), reader.next_line())
                .await
                .map_err(|_| "Timed out waiting for Agent Core sidecar handshake".to_string())?
                .map_err(|e| format!("Failed reading sidecar handshake: {e}"))?
                .ok_or_else(|| "Agent Core sidecar exited before ready handshake".to_string())?;

        let banner: SidecarReadyBanner = serde_json::from_str(&ready_line)
            .map_err(|e| format!("Invalid sidecar ready banner ({ready_line}): {e}"))?;

        if banner.status != "ready" || banner.host != "127.0.0.1" {
            return Err(format!("Unexpected sidecar banner: {banner:?}"));
        }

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

fn locate_dev_sidecar_entry() -> Option<PathBuf> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    // apps/desktop/src-tauri -> workspace root -> packages/agent-core/src/sidecar/main.ts
    let dev_candidate = manifest_dir
        .join("..")
        .join("..")
        .join("..")
        .join("packages")
        .join("agent-core")
        .join("src")
        .join("sidecar")
        .join("main.ts");
    if dev_candidate.exists() {
        return Some(dev_candidate);
    }
    None
}
