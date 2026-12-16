import React, { useEffect, useMemo, useState } from "react";
import {
  PROVIDER_PRESETS,
  createBudgetPolicyForPreset,
  getProviderPreset,
  type LlmProtocol,
  type LlmProviderId,
  type MingorConfig,
} from "@mingor/shared";
import { getMessages } from "../i18n";
import {
  fetchProviderModels,
  getRuntimeBootstrap,
  saveProviderSecret,
  testProviderConnection,
  type ConnectionTestResponse,
  type ModelListResponse,
  type RuntimeBootstrapInfo,
} from "../bridge";

interface Props {
  config: MingorConfig;
  onComplete: (updated: MingorConfig) => Promise<void>;
  onSkip: () => void;
}

const CUSTOM_PROTOCOL_OPTIONS: Array<[LlmProtocol, string]> = [
  ["anthropic", "Anthropic Messages (/v1/messages)"],
  ["openai_compatible", "Chat Completions (/chat/completions)"],
  ["openai_responses", "Responses (/responses)"],
  ["google_interactions", "Google Interactions (/interactions)"],
  ["gemini", "Gemini GenerateContent (/v1beta/models)"],
];

const FEATURED_PROVIDERS: LlmProviderId[] = [
  "deepseek",
  "qwen",
  "glm",
  "kimi",
  "ollama",
  "openai",
  "anthropic",
  "gemini",
  "custom_openai",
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
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<ModelListResponse | null>(
    null,
  );

  const msg = useMemo(() => getMessages(config.language), [config.language]);

  useEffect(() => {
    void getRuntimeBootstrap().then(setBootstrap).catch(() => {});
  }, []);

  const activePreset = getProviderPreset(
    draft.modelRouting.defaultProfile.providerId,
  );
  const activeName =
    activePreset.id === "custom_openai"
      ? msg.models.customName
      : activePreset.name;

  const selectProvider = (id: LlmProviderId) => {
    const preset = getProviderPreset(id);
    setTestRes(null);
    setFetchedModels(null);
    setDraft((prev) => ({
      ...prev,
      modelRouting: {
        ...prev.modelRouting,
        defaultProfile: {
          providerId: preset.id,
          model: preset.defaultFastModel,
          baseUrl: preset.defaultBaseUrl,
          protocol: id === "custom_openai" ? "openai_compatible" : undefined,
        },
      },
    }));
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    try {
      if (activePreset.id !== "ollama" && apiKey.trim()) {
        await saveProviderSecret(activePreset.id, apiKey.trim());
        setApiKey("");
      }
      const profile = draft.modelRouting.defaultProfile;
      const res = await fetchProviderModels({
        ...profile,
        model: profile.model.trim() || activePreset.defaultFastModel,
        baseUrl: profile.baseUrl?.trim() || undefined,
      });
      setFetchedModels(res);
    } catch (err) {
      setFetchedModels({
        ok: false,
        latencyMs: 0,
        models: [],
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSaveAndTest = async () => {
    setTesting(true);
    setTestRes(null);
    try {
      if (activePreset.id !== "ollama" && apiKey.trim()) {
        await saveProviderSecret(activePreset.id, apiKey.trim());
        setApiKey("");
      }
      const profile = draft.modelRouting.defaultProfile;
      const cleanProfile = {
        ...profile,
        model: profile.model.trim(),
        baseUrl: profile.baseUrl?.trim() || undefined,
      };
      const res = await testProviderConnection(cleanProfile);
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
    let next: MingorConfig = {
      ...draft,
      language: config.language,
      onboardingCompleted: true,
    };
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
          <h3>{msg.onboarding.title(step)}</h3>
        </div>
        <button type="button" className="mini-btn" onClick={onSkip}>
          {msg.onboarding.skip}
        </button>
      </div>

      {step === 1 && (
        <div className="onboarding-body">
          <div className="perm-grid">
            <div className="perm-item">
              <span>{msg.overview.micPerm}</span>
              <strong
                className={
                  bootstrap?.permissions.microphone ? "inline-ok" : "hint-text"
                }
              >
                {bootstrap?.permissions.microphone
                  ? msg.overview.ready
                  : msg.overview.onDemand}
              </strong>
            </div>
            <div className="perm-item">
              <span>{msg.overview.screenPerm}</span>
              <strong
                className={
                  bootstrap?.permissions.screenRecording
                    ? "inline-ok"
                    : "hint-text"
                }
              >
                {bootstrap?.permissions.screenRecording
                  ? msg.overview.ready
                  : msg.overview.optional}
              </strong>
            </div>
            <div className="perm-item">
              <span>{msg.overview.accessPerm}</span>
              <strong
                className={
                  bootstrap?.permissions.accessibility
                    ? "inline-ok"
                    : "hint-text"
                }
              >
                {bootstrap?.permissions.accessibility
                  ? msg.overview.ready
                  : msg.overview.optional}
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
              {msg.onboarding.next}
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
                  {id === "custom_openai" ? msg.models.customName : p.name}
                </button>
              );
            })}
          </div>
          {activePreset.id === "custom_openai" && (
            <>
              <div className="control-row" style={{ padding: "4px 0" }}>
                <span className="control-title">{msg.models.protocol}</span>
                <select
                  className="obs-select"
                  value={
                    draft.modelRouting.defaultProfile.protocol ??
                    "openai_compatible"
                  }
                  onChange={(e) => {
                    const proto = e.target.value as LlmProtocol;
                    setFetchedModels(null);
                    setDraft((prev) => ({
                      ...prev,
                      modelRouting: {
                        ...prev.modelRouting,
                        defaultProfile: {
                          ...prev.modelRouting.defaultProfile,
                          protocol: proto,
                        },
                      },
                    }));
                  }}
                >
                  {CUSTOM_PROTOCOL_OPTIONS.map(([proto, label]) => (
                    <option key={proto} value={proto}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="two-col-grid">
                <input
                  className="obs-input mono"
                  value={draft.modelRouting.defaultProfile.baseUrl ?? ""}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      modelRouting: {
                        ...prev.modelRouting,
                        defaultProfile: {
                          ...prev.modelRouting.defaultProfile,
                          baseUrl: e.target.value,
                        },
                      },
                    }))
                  }
                  placeholder="Base URL (https://api.example.com/v1)"
                />
                <div className="input-action-row">
                  <input
                    className="obs-input mono"
                    value={draft.modelRouting.defaultProfile.model}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        modelRouting: {
                          ...prev.modelRouting,
                          defaultProfile: {
                            ...prev.modelRouting.defaultProfile,
                            model: e.target.value,
                          },
                        },
                      }))
                    }
                    placeholder="Model ID (deepseek-flash)"
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={fetchingModels}
                    onClick={() => void handleFetchModels()}
                  >
                    {fetchingModels
                      ? msg.models.fetchingModels
                      : msg.models.fetchModels}
                  </button>
                </div>
              </div>
              {fetchedModels && (
                <div className="model-picker-drawer">
                  <div className="model-picker-top">
                    <span
                      className={
                        fetchedModels.ok ? "inline-ok mono" : "inline-err mono"
                      }
                    >
                      {fetchedModels.ok
                        ? `${fetchedModels.models.length} models · ${fetchedModels.latencyMs}ms`
                        : `ERR · ${fetchedModels.message}`}
                    </span>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => setFetchedModels(null)}
                    >
                      ×
                    </button>
                  </div>
                  {fetchedModels.ok && (
                    <div className="model-picker-list">
                      {fetchedModels.models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`model-id-chip ${draft.modelRouting.defaultProfile.model === m ? "selected" : ""}`}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              modelRouting: {
                                ...prev.modelRouting,
                                defaultProfile: {
                                  ...prev.modelRouting.defaultProfile,
                                  model: m,
                                },
                              },
                            }))
                          }
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {activePreset.id !== "ollama" ? (
            <div className="input-action-row" style={{ marginTop: 4 }}>
              <input
                type="password"
                className="obs-input mono"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  activePreset.id === "custom_openai"
                    ? msg.models.apiKeyPlaceholderCustom
                    : msg.models.apiKeyPlaceholder(activeName)
                }
              />
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? msg.models.testing : msg.onboarding.saveAndTest}
              </button>
            </div>
          ) : (
            <div className="control-row" style={{ marginTop: 6 }}>
              <span className="inline-ok mono">
                {msg.models.keylessLocal} · {activePreset.defaultBaseUrl}
              </span>
              <button
                type="button"
                className="btn-primary"
                disabled={testing}
                onClick={() => void handleSaveAndTest()}
              >
                {testing ? msg.onboarding.checking : msg.onboarding.checkConn}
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
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setStep(1)}
            >
              {msg.onboarding.prev}
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setStep(3)}
            >
              {msg.onboarding.next}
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
              <span className="exec-mode-title">{msg.onboarding.officeTitle}</span>
              <span className="exec-mode-desc">{msg.onboarding.officeDesc}</span>
            </button>
            <button
              type="button"
              className="exec-mode-card selected"
              onClick={() => void applyPersonaAndFinish("balanced")}
            >
              <span className="exec-mode-title">
                {msg.onboarding.balancedTitle}
              </span>
              <span className="exec-mode-desc">{msg.onboarding.balancedDesc}</span>
            </button>
            <button
              type="button"
              className="exec-mode-card"
              onClick={() => void applyPersonaAndFinish("home_voice")}
            >
              <span className="exec-mode-title">{msg.onboarding.voiceTitle}</span>
              <span className="exec-mode-desc">{msg.onboarding.voiceDesc}</span>
            </button>
          </div>
          <div className="onboarding-footer">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setStep(2)}
            >
              {msg.onboarding.prev}
            </button>
            <span className="hint-text">{msg.onboarding.clickToFinish}</span>
          </div>
        </div>
      )}
    </div>
  );
}
