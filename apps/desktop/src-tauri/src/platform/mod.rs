pub mod macos;
pub mod mock;
pub mod traits;
pub mod windows;

use std::sync::Arc;
use traits::DesktopPlatform;

pub fn create_desktop_platform() -> Arc<dyn DesktopPlatform> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(macos::MacOsPlatform::new())
    }
    #[cfg(target_os = "windows")]
    {
        Arc::new(windows::WindowsPlatform::new())
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Arc::new(mock::MockPlatform::new(traits::ForegroundAppInfo {
            app_id: "ai.mingor.desktop".into(),
            app_name: "Mingor".into(),
            window_title: "Mingor".into(),
            is_mingor_self: true,
            pid: 0,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::mock::MockPlatform;
    use super::traits::{
        DisplayNormalizedCoord, ExternalWindowRef, FocusTracker, ForegroundAppInfo, PrivacyMonitor,
        SpeechRecognizerProvider,
    };

    #[test]
    fn focus_tracker_ignores_mingor_self_window() {
        let mock = MockPlatform::new(ForegroundAppInfo {
            app_id: "com.apple.Safari".into(),
            app_name: "Safari".into(),
            window_title: "Docs".into(),
            is_mingor_self: false,
            pid: 1001,
        });

        mock.record_external_target(ExternalWindowRef {
            app_id: "com.apple.Safari".into(),
            app_name: "Safari".into(),
            window_title: "Docs".into(),
            pid: 1001,
        })
        .unwrap();

        // Attempting to record Mingor itself must not clobber last external target
        mock.record_external_target(ExternalWindowRef {
            app_id: "ai.mingor.desktop".into(),
            app_name: "Mingor".into(),
            window_title: "Mingor".into(),
            pid: 2002,
        })
        .unwrap();

        let target = mock.get_last_external_target().unwrap();
        assert_eq!(target.app_id, "com.apple.Safari");
    }

    #[test]
    fn privacy_monitor_locks_on_blacklisted_password_manager() {
        let mock = MockPlatform::new(ForegroundAppInfo {
            app_id: "com.1password.1password".into(),
            app_name: "1Password".into(),
            window_title: "Vault".into(),
            is_mingor_self: false,
            pid: 3001,
        });

        let blacklist = vec!["1Password".to_string(), "Bitwarden".to_string()];
        assert!(mock.is_privacy_locked(&blacklist).unwrap());

        mock.set_foreground(ForegroundAppInfo {
            app_id: "com.microsoft.VSCode".into(),
            app_name: "Visual Studio Code".into(),
            window_title: "main.rs".into(),
            is_mingor_self: false,
            pid: 3002,
        });
        assert!(!mock.is_privacy_locked(&blacklist).unwrap());
    }

    #[test]
    fn display_normalized_coord_maps_with_negative_monitor_origin() {
        let coord = DisplayNormalizedCoord {
            display_id: "left-4k".into(),
            nx: 0.5,
            ny: 0.25,
        };
        let (x, y) = coord
            .to_logical_pixels(-1920.0, 0.0, 1920.0, 1080.0)
            .unwrap();
        assert!((x - (-960.0)).abs() < 0.001);
        assert!((y - 270.0).abs() < 0.001);
    }

    #[test]
    fn speech_recognizer_provider_validates_wav_header() {
        let mock = MockPlatform::new(ForegroundAppInfo {
            app_id: "com.apple.Notes".into(),
            app_name: "Notes".into(),
            window_title: "Inbox".into(),
            is_mingor_self: false,
            pid: 4001,
        });

        assert!(mock.transcribe_wav_native(b"bad-header", "zh-CN").is_err());

        let wav = crate::audio::encode_wav_16khz_mono_i16(&[0.0, 0.25, -0.25, 0.0]);
        let res = mock.transcribe_wav_native(&wav, "zh-CN").unwrap();
        assert_eq!(res.engine, "mock_native_stt");
        assert!(res.text.contains("zh-CN"));
    }
}
