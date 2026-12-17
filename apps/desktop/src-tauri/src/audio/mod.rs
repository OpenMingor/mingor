use base64::Engine;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use serde::Serialize;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter};

const TARGET_SAMPLE_RATE: u32 = 16_000;
const MAX_RECORDING_SAMPLES: usize = (TARGET_SAMPLE_RATE as usize) * 60; // 60s safety cap

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSpectrumPayload {
    pub amplitude: f32,
    pub bands: [f32; 3],
    pub speech_detected: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRecordingResult {
    pub wav_base64: String,
    pub mime_type: String,
    pub duration_ms: u64,
    pub sample_count: usize,
}

enum AudioCommand {
    Start {
        app: AppHandle,
        vad_threshold: f32,
        reply: Sender<Result<(), String>>,
    },
    Stop {
        reply: Sender<Result<NativeRecordingResult, String>>,
    },
}

/// Cross-platform native microphone capture engine (macOS CoreAudio / Windows WASAPI)
/// powered by `cpal`, completely independent of WebView `navigator.mediaDevices` limits.
pub struct NativeAudioEngine {
    cmd_tx: Mutex<Sender<AudioCommand>>,
}

impl NativeAudioEngine {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<AudioCommand>();
        thread::spawn(move || audio_worker_loop(rx));
        Self {
            cmd_tx: Mutex::new(tx),
        }
    }

    pub fn start_recording(&self, app: AppHandle, vad_threshold: f32) -> Result<(), String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        {
            let guard = self.cmd_tx.lock().map_err(|e| e.to_string())?;
            guard
                .send(AudioCommand::Start {
                    app,
                    vad_threshold,
                    reply: reply_tx,
                })
                .map_err(|e| format!("Audio worker unavailable: {e}"))?;
        }
        reply_rx
            .recv()
            .map_err(|e| format!("Audio worker stopped: {e}"))?
    }

    pub fn stop_recording(&self) -> Result<NativeRecordingResult, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        {
            let guard = self.cmd_tx.lock().map_err(|e| e.to_string())?;
            guard
                .send(AudioCommand::Stop { reply: reply_tx })
                .map_err(|e| format!("Audio worker unavailable: {e}"))?;
        }
        reply_rx
            .recv()
            .map_err(|e| format!("Audio worker stopped: {e}"))?
    }
}

impl Default for NativeAudioEngine {
    fn default() -> Self {
        Self::new()
    }
}

struct ActiveCapture {
    _stream: cpal::Stream,
    samples_16k: Arc<Mutex<Vec<f32>>>,
}

fn audio_worker_loop(rx: mpsc::Receiver<AudioCommand>) {
    let mut active: Option<ActiveCapture> = None;

    while let Ok(cmd) = rx.recv() {
        match cmd {
            AudioCommand::Start {
                app,
                vad_threshold,
                reply,
            } => {
                // Clean up any existing stream before opening a fresh one
                active = None;
                match open_default_mic_stream(app, vad_threshold) {
                    Ok(capture) => {
                        active = Some(capture);
                        let _ = reply.send(Ok(()));
                    }
                    Err(err) => {
                        let _ = reply.send(Err(err));
                    }
                }
            }
            AudioCommand::Stop { reply } => {
                if let Some(capture) = active.take() {
                    drop(capture._stream);
                    let samples = capture
                        .samples_16k
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_default();
                    let duration_ms = ((samples.len() as u64) * 1000) / (TARGET_SAMPLE_RATE as u64);
                    let wav_bytes = encode_wav_16khz_mono_i16(&samples);
                    let wav_base64 = base64::engine::general_purpose::STANDARD.encode(wav_bytes);
                    let _ = reply.send(Ok(NativeRecordingResult {
                        wav_base64,
                        mime_type: "audio/wav".into(),
                        duration_ms,
                        sample_count: samples.len(),
                    }));
                } else {
                    let _ = reply.send(Ok(NativeRecordingResult {
                        wav_base64: String::new(),
                        mime_type: "audio/wav".into(),
                        duration_ms: 0,
                        sample_count: 0,
                    }));
                }
            }
        }
    }
}

fn open_default_mic_stream(app: AppHandle, vad_threshold: f32) -> Result<ActiveCapture, String> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or_else(|| "未检测到默认麦克风设备，请在系统设置中检查音频输入设备。".to_string())?;

    let supported_cfg = device
        .default_input_config()
        .map_err(|e| format!("读取麦克风配置失败（请检查系统麦克风权限）: {e}"))?;

    let sample_rate = supported_cfg.sample_rate().0;
    let channels = supported_cfg.channels() as usize;
    let sample_format = supported_cfg.sample_format();
    let config: cpal::StreamConfig = supported_cfg.into();

    let samples_16k = Arc::new(Mutex::new(Vec::<f32>::with_capacity(
        TARGET_SAMPLE_RATE as usize * 5,
    )));
    let buffer_ref = samples_16k.clone();
    let resampler_ratio = (sample_rate as f64) / (TARGET_SAMPLE_RATE as f64);
    let resample_cursor = Arc::new(Mutex::new(0.0f64));
    let cursor_ref = resample_cursor.clone();
    let prev_sample = Arc::new(Mutex::new(0.0f32));
    let prev_ref = prev_sample.clone();
    // Adaptive noise-floor tracker so normal laptop speech (RMS ~0.010-0.028)
    // reliably triggers auto-stop VAD even when static config threshold is 0.035.
    let vad_state = Arc::new(Mutex::new((0.004f32, 0u32, false)));
    let vad_state_ref = vad_state.clone();
    let max_trigger_threshold = vad_threshold.clamp(0.011, 0.022);

    let process_mono = move |mono: &[f32]| {
        if mono.is_empty() {
            return;
        }
        // Compute live RMS amplitude and lightweight 3-band spectral split (low/mid/high)
        let mut sum_sq = 0.0f32;
        let mut diff_sq = 0.0f32;
        let mut prev = prev_ref.lock().map(|g| *g).unwrap_or(0.0);
        for &s in mono {
            sum_sq += s * s;
            let d = s - prev;
            diff_sq += d * d;
            prev = s;
        }
        if let Ok(mut g) = prev_ref.lock() {
            *g = prev;
        }

        let rms = (sum_sq / mono.len() as f32).sqrt();
        let high_rms = (diff_sq / mono.len() as f32).sqrt();
        let amplitude = (rms * 6.4).clamp(0.0, 1.0);
        let high = (high_rms * 4.5).clamp(0.0, 1.0);
        let low = (amplitude * 1.15 - high * 0.35).clamp(0.0, 1.0);
        let mid = ((amplitude + high) * 0.55).clamp(0.0, 1.0);

        let speech_detected = if let Ok(mut st) = vad_state_ref.lock() {
            let (ref mut noise_floor, ref mut frames, ref mut in_speech) = *st;
            *frames = frames.saturating_add(1);
            if *frames <= 6 {
                // Fast initial ambient calibration (~150ms)
                *noise_floor = if *frames == 1 {
                    rms.min(0.02)
                } else {
                    (*noise_floor * 0.72 + rms.min(0.02) * 0.28).max(0.001)
                };
                false
            } else {
                let enter_thresh = (*noise_floor * 2.35).clamp(0.0075, max_trigger_threshold);
                let hold_thresh = enter_thresh * 0.72;
                let detected = if *in_speech {
                    rms >= hold_thresh
                } else {
                    rms >= enter_thresh
                };
                *in_speech = detected;
                if !detected {
                    // Gently adapt noise floor during silence
                    *noise_floor = (*noise_floor * 0.96 + rms.min(0.02) * 0.04).max(0.001);
                }
                detected
            }
        } else {
            rms >= max_trigger_threshold
        };

        let _ = app.emit(
            "mingor://audio-spectrum",
            AudioSpectrumPayload {
                amplitude,
                bands: [low, mid, high],
                speech_detected,
            },
        );

        // Downsample to 16kHz mono for lightweight WAV STT upload
        if let (Ok(mut out), Ok(mut cursor)) = (buffer_ref.lock(), cursor_ref.lock()) {
            if out.len() < MAX_RECORDING_SAMPLES {
                let mut pos = *cursor;
                while (pos as usize) < mono.len() && out.len() < MAX_RECORDING_SAMPLES {
                    out.push(mono[pos as usize]);
                    pos += resampler_ratio;
                }
                *cursor = pos - mono.len() as f64;
            }
        }
    };

    let err_fn = |err| {
        tracing::warn!("cpal input stream error: {err}");
    };

    let stream = match sample_format {
        cpal::SampleFormat::F32 => device.build_input_stream(
            &config,
            move |data: &[f32], _| {
                let mono = mix_to_mono_f32(data, channels);
                process_mono(&mono);
            },
            err_fn,
            None,
        ),
        cpal::SampleFormat::I16 => device.build_input_stream(
            &config,
            move |data: &[i16], _| {
                let f32_data: Vec<f32> = data.iter().map(|&s| s as f32 / 32768.0).collect();
                let mono = mix_to_mono_f32(&f32_data, channels);
                process_mono(&mono);
            },
            err_fn,
            None,
        ),
        cpal::SampleFormat::U16 => device.build_input_stream(
            &config,
            move |data: &[u16], _| {
                let f32_data: Vec<f32> = data
                    .iter()
                    .map(|&s| (s as f32 - 32768.0) / 32768.0)
                    .collect();
                let mono = mix_to_mono_f32(&f32_data, channels);
                process_mono(&mono);
            },
            err_fn,
            None,
        ),
        other => {
            return Err(format!("Unsupported microphone sample format: {other:?}"));
        }
    }
    .map_err(|e| format!("无法打开麦克风输入流（请在 macOS 系统设置 -> 隐私与安全性 -> 麦克风 中允许 Mingor）: {e}"))?;

    stream
        .play()
        .map_err(|e| format!("启动麦克风录音流失败: {e}"))?;

    Ok(ActiveCapture {
        _stream: stream,
        samples_16k,
    })
}

fn mix_to_mono_f32(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    let frames = interleaved.len() / channels;
    let mut mono = Vec::with_capacity(frames);
    let inv = 1.0 / (channels as f32);
    for frame in interleaved.chunks_exact(channels) {
        let sum: f32 = frame.iter().copied().sum();
        mono.push(sum * inv);
    }
    mono
}

/// Encodes normalized [-1.0, 1.0] 16kHz mono float samples into a standard RIFF/WAVE PCM16 buffer.
pub fn encode_wav_16khz_mono_i16(samples: &[f32]) -> Vec<u8> {
    let num_samples = samples.len();
    let data_bytes = (num_samples * 2) as u32;
    let riff_size = 36 + data_bytes;
    let mut out = Vec::with_capacity(44 + data_bytes as usize);

    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&TARGET_SAMPLE_RATE.to_le_bytes());
    out.extend_from_slice(&(TARGET_SAMPLE_RATE * 2).to_le_bytes()); // byte rate
    out.extend_from_slice(&2u16.to_le_bytes()); // block align
    out.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());

    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let pcm = (clamped * 32767.0) as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::encode_wav_16khz_mono_i16;

    #[test]
    fn encodes_valid_16khz_pcm16_wav_header_and_payload() {
        let samples = vec![0.0f32, 0.5, -0.5, 1.0, -1.0];
        let wav = encode_wav_16khz_mono_i16(&samples);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + samples.len() * 2);
    }
}
