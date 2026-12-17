import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  createDefaultConfig,
  type ActionOverlayEvent,
  type AuditEntry,
  type ChatStreamEvent,
  type MingorConfig,
  type MingorSkill,
  type ModelProfile,
  type OrbState,
  type PipFrameEvent,
  type PipUserInput,
  type PrunedDomSnapshot,
  type SteerAgentResponse,
  type UserTurnInput,
} from "@mingor/shared";

export interface ConnectionTestResponse {
  ok: boolean;
  latencyMs: number;
  providerId: string;
  model: string;
  message: string;
}

export interface ModelListResponse {
  ok: boolean;
  latencyMs: number;
  models: string[];
  message: string;
}

export interface VoiceTranscribeResponse {
  text: string;
  latencyMs: number;
  engine?: string;
}

export interface VoiceSynthesizeResponse {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
}

export interface VoiceHotkeyPayload {
  phase: "pressed" | "released";
}

export interface AudioSpectrumPayload {
  amplitude: number;
  bands: [number, number, number];
  speechDetected: boolean;
}

export interface NativeRecordingResult {
  wavBase64: string;
  mimeType: string;
  durationMs: number;
  sampleCount: number;
}

export interface SystemPermissionCheck {
  id:
    | "microphone"
    | "speech_recognition"
    | "screen_recording"
    | "accessibility"
    | string;
  granted: boolean;
  requiresOsGrant: boolean;
  canOpenSettings: boolean;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let browserFallbackConfig: MingorConfig = createDefaultConfig();

export async function loadAppConfig(): Promise<MingorConfig> {
  if (!isTauriRuntime()) return browserFallbackConfig;
  return invoke<MingorConfig>("load_config");
}

export async function saveAppConfig(cfg: MingorConfig): Promise<MingorConfig> {
  browserFallbackConfig = cfg;
  if (!isTauriRuntime()) return cfg;
  return invoke<MingorConfig>("save_config", { newConfig: cfg });
}

export async function syncOrbWindowLayout(
  expanded: boolean,
  orbSizePx?: number,
): Promise<"above" | "below"> {
  if (!isTauriRuntime()) return "above";
  const res = await invoke<string>("sync_orb_window_layout", {
    expanded,
    orbSizePx,
  });
  return res === "below" ? "below" : "above";
}

export async function listenOrbMoved(
  cb: (pos: { x: number; y: number }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ x: number; y: number }>("mingor://orb-moved", (e) =>
    cb(e.payload),
  );
}

export async function openDesktopWindow(
  label: "orb" | "command-bar" | "pip-stage" | "settings" | "ambient-stage",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_window", { label });
}

export async function hideDesktopWindow(
  label: "orb" | "command-bar" | "pip-stage" | "settings" | "ambient-stage",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_window", { label });
}

export interface AmbientStagePlacement {
  position:
    | "top"
    | "center"
    | "bottom"
    | "top_left"
    | "top_right"
    | "bottom_left"
    | "bottom_right"
    | "full_canvas"
    | "custom";
  nx?: number;
  ny?: number;
  widthPx?: number;
  heightPx?: number;
  focus?: boolean;
  clickThrough?: boolean;
}

export async function showAmbientStage(
  placement: AmbientStagePlacement,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("show_ambient_stage", { placement });
}

export async function resizeAmbientStage(
  placement: AmbientStagePlacement,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("resize_ambient_stage", { placement });
}

export async function hideAmbientStage(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_ambient_stage");
}

export async function emitAmbientVoiceSubtitle(
  text: string,
  active: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("emit_ambient_voice_subtitle", { text, active });
}

export async function listenAmbientVoiceSubtitle(
  cb: (payload: { text: string; active: boolean }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ text: string; active: boolean }>(
    "mingor://ambient-voice-subtitle",
    (e) => cb(e.payload),
  );
}

export async function toggleCommandBar(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("toggle_command_bar");
}

export async function triggerEmergencyStop(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return invoke<boolean>("trigger_emergency_stop");
}

export async function getSystemPermissions(): Promise<SystemPermissionCheck[]> {
  if (!isTauriRuntime()) {
    return [
      {
        id: "microphone",
        granted: true,
        requiresOsGrant: true,
        canOpenSettings: true,
      },
      {
        id: "screen_recording",
        granted: false,
        requiresOsGrant: true,
        canOpenSettings: true,
      },
      {
        id: "accessibility",
        granted: false,
        requiresOsGrant: true,
        canOpenSettings: true,
      },
    ];
  }
  return invoke<SystemPermissionCheck[]>("get_system_permissions");
}

export async function openPermissionSettings(
  permissionId: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_permission_settings", { permissionId });
}

export async function saveProviderSecret(
  providerId: string,
  secret: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_provider_secret", { providerId, secret });
}

export async function deleteProviderSecret(providerId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_provider_secret", { providerId });
}

export async function listConfiguredProviders(): Promise<string[]> {
  if (!isTauriRuntime()) return ["ollama"];
  return invoke<string[]>("list_configured_providers");
}

export async function fetchProviderModels(
  profile: ModelProfile,
): Promise<ModelListResponse> {
  if (!isTauriRuntime()) {
    return {
      ok: true,
      latencyMs: 36,
      models: ["deepseek-flash", "deepseek-v4-pro", "gpt-4o-mini", "claude-sonnet-4"],
      message: "Found 4 models (browser preview)",
    };
  }
  return invoke<ModelListResponse>("fetch_provider_models", { profile });
}

export async function testProviderConnection(
  profile: ModelProfile,
): Promise<ConnectionTestResponse> {
  if (!isTauriRuntime()) {
    return {
      ok: true,
      latencyMs: 42,
      providerId: profile.providerId,
      model: profile.model,
      message: "Browser preview mock OK",
    };
  }
  return invoke<ConnectionTestResponse>("test_provider_connection", { profile });
}

export interface ChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export async function startNativeMic(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("start_native_mic");
}

export async function stopNativeMic(): Promise<NativeRecordingResult> {
  if (!isTauriRuntime()) {
    return {
      wavBase64: "",
      mimeType: "audio/wav",
      durationMs: 0,
      sampleCount: 0,
    };
  }
  return invoke<NativeRecordingResult>("stop_native_mic");
}

export async function listenAudioSpectrum(
  cb: (payload: AudioSpectrumPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AudioSpectrumPayload>("mingor://audio-spectrum", (e) =>
    cb(e.payload),
  );
}

export async function transcribeVoice(
  audioBase64: string,
  mimeType: string,
): Promise<VoiceTranscribeResponse> {
  if (!isTauriRuntime()) {
    return { text: "浏览器预览语音转写占位文本", latencyMs: 12 };
  }
  return invoke<VoiceTranscribeResponse>("transcribe_voice", {
    audioBase64,
    mimeType,
  });
}

export async function synthesizeVoice(
  text: string,
): Promise<VoiceSynthesizeResponse> {
  if (!isTauriRuntime()) {
    return { audioBase64: "", mimeType: "audio/mpeg", latencyMs: 10 };
  }
  return invoke<VoiceSynthesizeResponse>("synthesize_voice", { text });
}

export async function listenVoiceHotkey(
  cb: (payload: VoiceHotkeyPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<VoiceHotkeyPayload>("mingor://voice-hotkey", (e) =>
    cb(e.payload),
  );
}

export async function launchLocalApp(appName: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("launch_local_app", { appName });
}

export async function resolveToolApproval(
  actionId: string,
  approved: boolean,
): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return invoke<boolean>("resolve_tool_approval", { actionId, approved });
}

export async function executeGuardedTool(
  turnId: string,
  toolName: string,
  params: Record<string, unknown>,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("execute_guarded_tool", { turnId, toolName, params });
}

export async function getAuditTimeline(): Promise<AuditEntry[]> {
  if (!isTauriRuntime()) return [];
  const res = await invoke<{ entries?: AuditEntry[] }>("get_audit_timeline");
  return res.entries ?? [];
}

export async function clearAuditTimeline(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return invoke<boolean>("clear_audit_timeline");
}

export async function pipStart(
  initialUrl?: string,
): Promise<{ ok?: boolean; state?: string; error?: string }> {
  if (!isTauriRuntime()) {
    return { ok: true, state: "agent_running" };
  }
  return invoke("pip_start", { initialUrl });
}

export async function pipNavigate(url: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("pip_navigate", { url });
}

export async function pipSetTakeover(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("pip_set_takeover", { enabled });
}

export async function pipSendInput(input: PipUserInput): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("pip_send_input", { input });
}

export async function pipCaptureSnapshot(): Promise<PrunedDomSnapshot | null> {
  if (!isTauriRuntime()) return null;
  return invoke<PrunedDomSnapshot>("pip_snapshot");
}

export async function pipStop(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("pip_stop");
}

export async function listenPipFrame(
  cb: (evt: PipFrameEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PipFrameEvent>("mingor://pip-frame", (e) => cb(e.payload));
}

export async function listSkills(): Promise<MingorSkill[]> {
  if (!isTauriRuntime()) return [];
  const res = await invoke<{ skills?: MingorSkill[] }>("list_skills");
  return res.skills ?? [];
}

export async function saveSkill(skill: MingorSkill): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_skill", { skill });
}

export async function deleteSkill(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_skill", { id });
}

export async function replaySkill(
  id: string,
): Promise<{ ok?: boolean; stepsExecuted?: number; tokensSpent?: number }> {
  if (!isTauriRuntime()) return { ok: true, stepsExecuted: 1, tokensSpent: 0 };
  return invoke("replay_skill", { id });
}

export interface RuntimeBootstrapInfo {
  appName: string;
  org: string;
  platformName: string;
  permissions: {
    microphone: boolean;
    screenRecording: boolean;
    accessibility: boolean;
  };
  killSwitchLocked: boolean;
  sidecarTokenReady: boolean;
}

export async function getRuntimeBootstrap(): Promise<RuntimeBootstrapInfo> {
  if (!isTauriRuntime()) {
    return {
      appName: "Mingor",
      org: "OpenMingor",
      platformName: "browser-preview",
      permissions: {
        microphone: true,
        screenRecording: false,
        accessibility: false,
      },
      killSwitchLocked: false,
      sidecarTokenReady: true,
    };
  }
  return invoke<RuntimeBootstrapInfo>("get_runtime_bootstrap");
}

export async function runAutonomousAgent(turn: UserTurnInput): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("run_autonomous_agent", { turn });
}

export async function steerAutonomousAgent(
  disposition: "steer" | "abort",
  turn: UserTurnInput,
): Promise<SteerAgentResponse> {
  if (!isTauriRuntime()) {
    return {
      accepted: false,
      appliedMode: "no_active_run",
      activeLoops: 0,
      queueSize: 0,
    };
  }
  return invoke<SteerAgentResponse>("steer_autonomous_agent", {
    disposition,
    turn,
  });
}

export async function submitUserTurn(
  turn: UserTurnInput,
  history: ChatHistoryItem[],
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("submit_user_turn", { turn, history });
}

export async function listenConfigUpdated(
  cb: (cfg: MingorConfig) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<MingorConfig>("mingor://config-updated", (e) => cb(e.payload));
}

export async function listenOrbState(
  cb: (state: OrbState) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<OrbState>("mingor://orb-state", (e) => cb(e.payload));
}

export async function listenChatStream(
  cb: (evt: ChatStreamEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ChatStreamEvent>("mingor://chat-stream", (e) => cb(e.payload));
}

export async function listenHudNotice(
  cb: (message: string) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("mingor://hud-notice", (e) => cb(e.payload));
}

export async function listenTurnChannel(
  cb: (channel: "voice" | "text") => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("mingor://turn-channel", (e) =>
    cb(e.payload === "voice" ? "voice" : "text"),
  );
}

export async function listenCancelVoice(
  cb: () => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("mingor://cancel-voice", () => cb());
}

export async function listenStartVoice(
  cb: () => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("mingor://start-voice", () => cb());
}

export interface ActiveTargetAppInfo {
  appName: string;
  windowTitle: string;
  privacyLocked: boolean;
}

export async function getActiveTargetApp(): Promise<ActiveTargetAppInfo> {
  if (!isTauriRuntime()) {
    return { appName: "Notes", windowTitle: "Draft", privacyLocked: false };
  }
  return invoke<ActiveTargetAppInfo>("get_active_target_app");
}

export async function listenTargetApp(
  cb: (info: ActiveTargetAppInfo) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ActiveTargetAppInfo>("mingor://target-app", (e) =>
    cb(e.payload),
  );
}

export async function openSettingsTab(
  tab: "overview" | "models" | "execution" | "companion" | "mcp_skills" | "security",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_settings_tab", { tab });
}

export async function listenSettingsTab(
  cb: (tab: string) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("mingor://settings-tab", (e) => cb(e.payload));
}

export async function triggerVoiceFromUi(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("trigger_voice_from_ui");
}

export async function listenActionOverlay(
  cb: (evt: ActionOverlayEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ActionOverlayEvent>("mingor://action-overlay", (e) =>
    cb(e.payload),
  );
}

export async function previewActionOverlay(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("preview_action_overlay");
}

/**
 * Race-safe wrapper for async Tauri event listeners inside React effects.
 * Guarantees that if React StrictMode (or fast unmount) runs cleanup before
 * the async `listen(...)` promise resolves, the resolved listener is
 * immediately detached instead of leaking a duplicate handler.
 */
export function subscribeAsync(
  register: () => Promise<UnlistenFn>,
): () => void {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;

  void register()
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (unlisten) {
      const fn = unlisten;
      unlisten = null;
      fn();
    }
  };
}
