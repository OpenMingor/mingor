use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenBudgetPolicy {
    pub preset: String,
    pub max_steps_per_task: u32,
    pub max_tokens_per_task: u32,
    pub max_image_dimension_px: u32,
    pub keep_raw_visual_history_steps: u32,
    pub enable_prompt_caching: bool,
    pub enable_local_tier0_rules: bool,
    pub max_loop_stagnation_steps: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelProfile {
    pub provider_id: String,
    pub model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRoutingConfig {
    pub simple_mode: bool,
    pub default_profile: ModelProfile,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fast_brain_profile: Option<ModelProfile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action_brain_profile: Option<ModelProfile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vision_eye_profile: Option<ModelProfile>,
    pub decision_plane_mode: String,
    pub decision_model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceEngineConfig {
    pub stt_mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stt_base_url: Option<String>,
    pub stt_model: String,
    pub stt_language: String,
    pub tts_mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tts_base_url: Option<String>,
    pub tts_model: String,
    pub tts_voice: String,
    pub tts_speed: f64,
    pub vad_silence_ms: u32,
    pub vad_energy_threshold: f64,
    pub enable_barge_in: bool,
}

impl Default for VoiceEngineConfig {
    fn default() -> Self {
        Self {
            stt_mode: "system_browser".into(),
            stt_base_url: Some("https://api.openai.com/v1".into()),
            stt_model: "whisper-1".into(),
            stt_language: "zh-CN".into(),
            tts_mode: "system_speech".into(),
            tts_base_url: Some("https://api.openai.com/v1".into()),
            tts_model: "tts-1".into(),
            tts_voice: "alloy".into(),
            tts_speed: 1.05,
            vad_silence_ms: 900,
            vad_energy_threshold: 0.035,
            enable_barge_in: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub transport: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionBehaviorConfig {
    #[serde(default = "default_true")]
    pub eye_tracking: bool,
    #[serde(default = "default_true")]
    pub audio_resonance: bool,
    #[serde(default = "default_idle_sleep_minutes")]
    pub idle_sleep_minutes: u32,
}

impl Default for CompanionBehaviorConfig {
    fn default() -> Self {
        Self {
            eye_tracking: true,
            audio_resonance: true,
            idle_sleep_minutes: 5,
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_idle_sleep_minutes() -> u32 {
    5
}

fn default_language() -> String {
    "auto".into()
}

fn default_approval_policy() -> String {
    "always_ask".into()
}

fn default_secret_storage_mode() -> String {
    "local_encrypted".into()
}

fn default_hud_display_mode() -> String {
    "ambient_canvas".into()
}

fn default_orb_click_action() -> String {
    "command_bar".into()
}

/// Non-secret local preferences persisted under user config directory.
/// API keys are strictly forbidden here and stored exclusively via `security::secret_store`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MingorConfig {
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default = "default_language")]
    pub language: String,
    pub output_mode: String,
    pub execution_mode: String,
    #[serde(default = "default_approval_policy")]
    pub action_approval_policy: String,
    #[serde(default = "default_secret_storage_mode")]
    pub secret_storage_mode: String,
    #[serde(default = "default_hud_display_mode")]
    pub hud_display_mode: String,
    #[serde(default)]
    pub ambient_speak_by_default: bool,
    #[serde(default = "default_true")]
    pub show_action_overlay: bool,
    #[serde(default = "default_orb_click_action")]
    pub orb_click_action: String,
    pub mic_trigger_mode: String,
    pub orb_theme_id: String,
    pub orb_size_px: u32,
    #[serde(default)]
    pub companion_behavior: CompanionBehaviorConfig,
    pub cost_policy: TokenBudgetPolicy,
    pub model_routing: ModelRoutingConfig,
    #[serde(default)]
    pub voice_engine: VoiceEngineConfig,
    #[serde(default)]
    pub mcp_servers: Vec<McpServerConfig>,
    pub privacy_blacklist_apps: Vec<String>,
}

impl Default for MingorConfig {
    fn default() -> Self {
        Self {
            onboarding_completed: false,
            language: "auto".into(),
            output_mode: "smart_follow".into(),
            execution_mode: "auto".into(),
            action_approval_policy: default_approval_policy(),
            secret_storage_mode: default_secret_storage_mode(),
            hud_display_mode: default_hud_display_mode(),
            ambient_speak_by_default: false,
            show_action_overlay: true,
            orb_click_action: default_orb_click_action(),
            mic_trigger_mode: "push_to_talk".into(),
            orb_theme_id: "mist-wisp".into(),
            orb_size_px: 76,
            companion_behavior: CompanionBehaviorConfig::default(),
            cost_policy: TokenBudgetPolicy {
                preset: "balanced".into(),
                max_steps_per_task: 15,
                max_tokens_per_task: 50_000,
                max_image_dimension_px: 1280,
                keep_raw_visual_history_steps: 1,
                enable_prompt_caching: true,
                enable_local_tier0_rules: true,
                max_loop_stagnation_steps: 3,
            },
            model_routing: ModelRoutingConfig {
                simple_mode: true,
                default_profile: ModelProfile {
                    provider_id: "deepseek".into(),
                    model: "deepseek-flash".into(),
                    base_url: Some("https://api.deepseek.com/v1".into()),
                    protocol: None,
                },
                fast_brain_profile: None,
                action_brain_profile: None,
                vision_eye_profile: None,
                decision_plane_mode: "auto_fallback".into(),
                decision_model: "gemini-decision-2".into(),
            },
            voice_engine: VoiceEngineConfig::default(),
            mcp_servers: Vec::new(),
            privacy_blacklist_apps: vec![
                "1Password".into(),
                "Bitwarden".into(),
                "Keychain Access".into(),
                "KeePassXC".into(),
            ],
        }
    }
}

pub fn config_file_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Unable to locate user config directory".to_string())?;
    Ok(base.join("mingor").join("config.json"))
}

pub fn load_config_from_path(path: &PathBuf) -> MingorConfig {
    let Ok(raw) = fs::read_to_string(path) else {
        return MingorConfig::default();
    };
    serde_json::from_str::<MingorConfig>(&raw).unwrap_or_default()
}

pub fn save_config_to_path(path: &PathBuf, cfg: &MingorConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{load_config_from_path, save_config_to_path, MingorConfig};

    #[test]
    fn config_round_trip_never_contains_secret_fields() {
        let dir = std::env::temp_dir().join("mingor_config_unit_test");
        let path = dir.join("config.json");
        let default_cfg = MingorConfig::default();
        assert_eq!(default_cfg.orb_theme_id, "mist-wisp");
        assert!(default_cfg.companion_behavior.eye_tracking);
        assert!(default_cfg.companion_behavior.audio_resonance);
        assert_eq!(default_cfg.companion_behavior.idle_sleep_minutes, 5);

        let cfg = MingorConfig {
            orb_theme_id: "obsidian-sprite".into(),
            execution_mode: "virtual_stage".into(),
            ..default_cfg
        };

        save_config_to_path(&path, &cfg).unwrap();
        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("apiKey"));
        assert!(!raw.contains("apiSecret"));
        assert!(!raw.contains("password"));
        assert!(!raw.contains("sk-"));
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&raw)
                .unwrap()
                .get("secretStorageMode")
                .and_then(|v| v.as_str()),
            Some("local_encrypted")
        );

        let loaded = load_config_from_path(&path);
        assert_eq!(loaded.orb_theme_id, "obsidian-sprite");
        assert_eq!(loaded.execution_mode, "virtual_stage");
        assert_eq!(loaded.secret_storage_mode, "local_encrypted");
        assert!(loaded.companion_behavior.eye_tracking);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
