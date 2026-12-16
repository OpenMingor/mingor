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
          <h3>欢迎使用 Mingor（明哥）· 3 步开箱引导</h3>
          <p className="panel-desc" style={{ marginBottom: 0 }}>
            当前进度：第 {step} / 3 步 · 全程零命令行，API Key 仅存于系统原生钥匙串
          </p>
        </div>
        <button type="button" className="mini-btn" onClick={onSkip}>
          跳过引导
        </button>
      </div>

      {step === 1 && (
        <div className="onboarding-body">
          <div className="perm-grid">
            <div className="perm-item">
              <span>麦克风权限（实时语音与频谱）</span>
              <strong className={bootstrap?.permissions.microphone ? "inline-ok" : "inline-err"}>
                {bootstrap?.permissions.microphone ? "✓ 已就绪" : "按需授权"}
              </strong>
            </div>
            <div className="perm-item">
              <span>屏幕录制权限（本机视觉感知）</span>
              <strong className={bootstrap?.permissions.screenRecording ? "inline-ok" : "hint-text"}>
                {bootstrap?.permissions.screenRecording ? "✓ 已就绪" : "可选（未授权也能用小窗与对话）"}
              </strong>
            </div>
            <div className="perm-item">
              <span>辅助功能权限（本机原生控件操控）</span>
              <strong className={bootstrap?.permissions.accessibility ? "inline-ok" : "hint-text"}>
                {bootstrap?.permissions.accessibility ? "✓ 已就绪" : "可选（仅本机操控需要）"}
              </strong>
            </div>
          </div>
          <div className="onboarding-footer">
            <span className="hint-text">
              平台：{bootstrap?.platformName ?? "..."} · 256-bit Sidecar 鉴权已激活
            </span>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setStep(2)}
            >
              下一步：选择自定义模型 →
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
                placeholder={`粘贴 ${activePreset.name} API Key（直接加密存入系统钥匙串）...`}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? "测试中..." : "存入并测速"}
              </button>
            </div>
          ) : (
            <div className="control-row" style={{ marginTop: 6 }}>
              <span className="inline-ok">
                ✓ 本地 Ollama 免 API Key，直接连接 {activePreset.defaultBaseUrl}
              </span>
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? "检测中..." : "检测本地 Ollama"}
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
              下一步：选择办公场景预设 →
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
              <span className="exec-mode-title">安静工位办公（极省钱）</span>
              <span className="exec-mode-desc">
                纯浮窗静音 · 按住说话 · 仅虚拟小窗不抢鼠标 · Eco 省钱挡
              </span>
            </button>
            <button
              type="button"
              className="exec-mode-card selected"
              onClick={() => void applyPersonaAndFinish("balanced")}
            >
              <span className="exec-mode-title">全能均衡（默认推荐）</span>
              <span className="exec-mode-desc">
                智能跟随输出 · 按住说话 · Agent 自动切换本机/小窗 · Balanced
              </span>
            </button>
            <button
              type="button"
              className="exec-mode-card"
              onClick={() => void applyPersonaAndFinish("home_voice")}
            >
              <span className="exec-mode-title">居家沉浸语音</span>
              <span className="exec-mode-desc">
                语音播报优先 · 自由连续对话与打断 · Agent 自动切换
              </span>
            </button>
          </div>
          <div className="onboarding-footer">
            <button type="button" className="btn-secondary" onClick={() => setStep(2)}>
              ← 上一步
            </button>
            <span className="hint-text">点击上方任意卡片立即完成配置</span>
          </div>
        </div>
      )}
    </div>
  );
}
