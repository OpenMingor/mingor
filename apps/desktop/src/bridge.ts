import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  createDefaultConfig,
  type AuditEntry,
  type ChatStreamEvent,
  type MingorConfig,
  type ModelProfile,
  type OrbState,
  type UserTurnInput,
} from "@mingor/shared";

export interface ConnectionTestResponse {
  ok: boolean;
  latencyMs: number;
  providerId: string;
  model: string;
  message: string;
}

export interface VoiceTranscribeResponse {
  text: string;
  latencyMs: number;
}

export interface VoiceSynthesizeResponse {
  audioBase64: string;
  mimeType: string;
  latencyMs: number;
}

export interface VoiceHotkeyPayload {
  phase: "pressed" | "released";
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

export async function openDesktopWindow(
  label: "orb" | "command-bar" | "settings",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_window", { label });
}

export async function hideDesktopWindow(
  label: "orb" | "command-bar" | "settings",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_window", { label });
}

export async function toggleCommandBar(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("toggle_command_bar");
}

export async function triggerEmergencyStop(): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  return invoke<boolean>("trigger_emergency_stop");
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
