import React, { useEffect, useState } from "react";
import {
  PROVIDER_PRESETS,
  createBudgetPolicyForPreset,
  getProviderPreset,
  type LlmProviderId,
  type MingorConfig,
} from "@mingor/shared";
import {
  getRuntimeBootstrap,
  saveProviderSecret,
  testProviderConnection,
  type ConnectionTestResponse,
  type RuntimeBootstrapInfo,
} from "../bridge";

interface Props {
  config: MingorConfig;
  onComplete: (updated: MingorConfig) => Promise<void>;
  onSkip: () => void;
}

const FEATURED_PROVIDERS: LlmProviderId[] = [
  "deepseek",
  "qwen",
  "glm",
  "kimi",
  "ollama",
  "openai",
  "anthropic",
  "gemini",
];

export function OnboardingWizard({
  config,
  onComplete,
  onSkip,
}: Props): React.ReactElement {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [bootstrap, setBootstrap] = useState<RuntimeBootstrapInfo | null>(null);
  const [draft, setDraft] = useState<MingorConfig>(config);
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<ConnectionTestResponse | null>(null);

  useEffect(() => {
    void getRuntimeBootstrap().then(setBootstrap).catch(() => {});
  }, []);

  const activePreset = getProviderPreset(
    draft.modelRouting.defaultProfile.providerId,
  );

  const selectProvider = (id: LlmProviderId) => {
    const preset = getProviderPreset(id);
    setTestRes(null);
    setDraft((prev) => ({
      ...prev,
      modelRouting: {
        ...prev.modelRouting,
        defaultProfile: {
          providerId: preset.id,
          model: preset.defaultFastModel,
          baseUrl: preset.defaultBaseUrl,
        },
      },
    }));
  };

  const handleSaveAndTest = async () => {
    setTesting(true);
    setTestRes(null);
    try {
      if (activePreset.requiresApiKey && apiKey.trim()) {
        await saveProviderSecret(activePreset.id, apiKey.trim());
        setApiKey("");
      }
      const res = await testProviderConnection(
        draft.modelRouting.defaultProfile,
      );
      setTestRes(res);
    } catch (err) {
      setTestRes({
        ok: false,
        latencyMs: 0,
        providerId: activePreset.id,
        model: draft.modelRouting.defaultProfile.model,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const applyPersonaAndFinish = async (
    persona: "office_silent" | "balanced" | "home_voice",
  ) => {
    let next: MingorConfig = { ...draft, onboardingCompleted: true };
    if (persona === "office_silent") {
      next = {
        ...next,
        outputMode: "silent_hud",
        micTriggerMode: "push_to_talk",
        executionMode: "virtual_stage",
        costPolicy: createBudgetPolicyForPreset("eco"),
      };
    } else if (persona === "balanced") {
      next = {
        ...next,
        outputMode: "smart_follow",
        micTriggerMode: "push_to_talk",
        executionMode: "auto",
        costPolicy: createBudgetPolicyForPreset("balanced"),
      };
    } else {
      next = {
        ...next,
        outputMode: "voice_first",
        micTriggerMode: "continuous",
        executionMode: "auto",
        costPolicy: createBudgetPolicyForPreset("balanced"),
      };
    }
    await onComplete(next);
  };

  return (
    <div className="onboarding-card">
      <div className="onboarding-header">
        <div>
          <h3>初始化引导 ({step}/3)</h3>
        </div>
        <button type="button" className="mini-btn" onClick={onSkip}>
          跳过
        </button>
      </div>

      {step === 1 && (
        <div className="onboarding-body">
          <div className="perm-grid">
            <div className="perm-item">
              <span>麦克风</span>
              <strong className={bootstrap?.permissions.microphone ? "inline-ok" : "hint-text"}>
                {bootstrap?.permissions.microphone ? "已就绪" : "按需授权"}
              </strong>
            </div>
            <div className="perm-item">
              <span>屏幕录制</span>
              <strong className={bootstrap?.permissions.screenRecording ? "inline-ok" : "hint-text"}>
                {bootstrap?.permissions.screenRecording ? "已就绪" : "可选"}
              </strong>
            </div>
            <div className="perm-item">
              <span>辅助功能</span>
              <strong className={bootstrap?.permissions.accessibility ? "inline-ok" : "hint-text"}>
                {bootstrap?.permissions.accessibility ? "已就绪" : "可选"}
              </strong>
            </div>
          </div>
          <div className="onboarding-footer">
            <span className="hint-text mono">
              {bootstrap?.platformName ?? "desktop"} · 256-bit Auth
            </span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setStep(2)}
            >
              下一步 →
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="onboarding-body">
          <div className="chip-wrap">
            {FEATURED_PROVIDERS.map((id) => {
              const p = PROVIDER_PRESETS.find((x) => x.id === id)!;
              return (
                <button
                  key={id}
                  type="button"
                  className={`btn-secondary ${activePreset.id === id ? "active" : ""}`}
                  onClick={() => selectProvider(id)}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
          {activePreset.requiresApiKey ? (
            <div className="input-action-row" style={{ marginTop: 8 }}>
              <input
                type="password"
                className="obs-input mono"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={`输入 ${activePreset.name} API Key`}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? "测试中..." : "保存并测试"}
              </button>
            </div>
          ) : (
            <div className="control-row" style={{ marginTop: 6 }}>
              <span className="inline-ok mono">
                免 Key · {activePreset.defaultBaseUrl}
              </span>
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? "检测中..." : "检测连接"}
              </button>
            </div>
          )}
          {testRes && (
            <div
              className={testRes.ok ? "inline-ok mono" : "inline-err mono"}
              style={{ marginTop: 4 }}
            >
              {testRes.ok
                ? `OK · ${testRes.latencyMs}ms`
                : `ERR · ${testRes.message}`}
            </div>
          )}
          <div className="onboarding-footer">
            <button type="button" className="btn-secondary" onClick={() => setStep(1)}>
              ← 上一步
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setStep(3)}
            >
              下一步 →
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="onboarding-body">
          <div className="persona-grid">
            <button
              type="button"
              className="exec-mode-card"
              onClick={() => void applyPersonaAndFinish("office_silent")}
            >
              <span className="exec-mode-title">办公静音</span>
              <span className="exec-mode-desc">浮窗静音 · 虚拟小窗 · Eco</span>
            </button>
            <button
              type="button"
              className="exec-mode-card selected"
              onClick={() => void applyPersonaAndFinish("balanced")}
            >
              <span className="exec-mode-title">全能均衡</span>
              <span className="exec-mode-desc">智能跟随 · 自动切换 · Balanced</span>
            </button>
            <button
              type="button"
              className="exec-mode-card"
              onClick={() => void applyPersonaAndFinish("home_voice")}
            >
              <span className="exec-mode-title">沉浸语音</span>
              <span className="exec-mode-desc">语音优先 · 全双工 · 自动切换</span>
            </button>
          </div>
          <div className="onboarding-footer">
            <button type="button" className="btn-secondary" onClick={() => setStep(2)}>
              ← 上一步
            </button>
            <span className="hint-text">点击预设完成</span>
          </div>
        </div>
      )}
    </div>
  );
}
