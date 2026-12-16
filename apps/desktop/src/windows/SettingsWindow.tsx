import React, { useEffect, useMemo, useState } from "react";
import { createDefaultOrbRegistry } from "@mingor/orb-engine";
import {
  PROVIDER_PRESETS,
  createBudgetPolicyForPreset,
  createDefaultConfig,
  getProviderPreset,
  type AuditEntry,
  type CostPreset,
  type DecisionPlaneMode,
  type ExecutionMode,
  type LlmProviderId,
  type McpServerConfig,
  type MicTriggerMode,
  type MingorConfig,
  type MingorSkill,
  type OutputMode,
  type SttMode,
  type TtsMode,
} from "@mingor/shared";
import { StreamingSpeechPlayer } from "../voice/voiceEngine";
import { OnboardingWizard } from "./OnboardingWizard";
import {
  clearAuditTimeline,
  deleteProviderSecret,
  deleteSkill,
  executeGuardedTool,
  getAuditTimeline,
  listConfiguredProviders,
  listSkills,
  loadAppConfig,
  replaySkill,
  saveAppConfig,
  saveProviderSecret,
  testProviderConnection,
  type ConnectionTestResponse,
} from "../bridge";

type SettingsTab = "models" | "interaction" | "appearance" | "mcp_audit";

export function SettingsWindow(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
  const themes = useMemo(() => registry.list(), [registry]);

  const [tab, setTab] = useState<SettingsTab>("models");
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [configuredKeys, setConfiguredKeys] = useState<string[]>([]);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [voiceSttKeyDraft, setVoiceSttKeyDraft] = useState("");
  const [statusBanner, setStatusBanner] = useState<string>("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResponse | null>(
    null,
  );
  const [newBlacklistApp, setNewBlacklistApp] = useState("");
  const [mcpName, setMcpName] = useState("");
  const [mcpCommand, setMcpCommand] = useState("npx");
  const [mcpArgs, setMcpArgs] = useState("-y @modelcontextprotocol/server-filesystem");
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [skills, setSkills] = useState<MingorSkill[]>([]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const previewPlayer = useMemo(() => new StreamingSpeechPlayer(), []);

  useEffect(() => {
    void loadAppConfig()
      .then((loaded) => {
        setConfig(loaded);
        if (!loaded.onboardingCompleted) {
          setShowOnboarding(true);
        }
      })
      .catch(() => {});
    void listConfiguredProviders().then(setConfiguredKeys).catch(() => {});
  }, []);

  const refreshAudit = async () => {
    const [entries, savedSkills] = await Promise.all([
      getAuditTimeline(),
      listSkills(),
    ]);
    setAuditEntries(entries);
    setSkills(savedSkills);
  };

  useEffect(() => {
    if (tab === "mcp_audit") {
      void refreshAudit().catch(() => {});
    }
  }, [tab]);

  const activePreset = getProviderPreset(
    config.modelRouting.defaultProfile.providerId,
  );
  const hasStoredKey = configuredKeys.includes(activePreset.id);

  const persistConfig = async (next: MingorConfig, toast?: string) => {
    setConfig(next);
    await saveAppConfig(next);
    if (toast) setStatusBanner(toast);
  };

  const handleSelectProvider = async (providerId: LlmProviderId) => {
    const preset = getProviderPreset(providerId);
    setApiKeyDraft("");
    setTestResult(null);
    await persistConfig(
      {
        ...config,
        modelRouting: {
          ...config.modelRouting,
          defaultProfile: {
            providerId: preset.id,
            model: preset.defaultFastModel,
            baseUrl: preset.defaultBaseUrl,
          },
        },
      },
      `已切换默认服务商为 ${preset.name}`,
    );
  };

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim()) return;
    await saveProviderSecret(activePreset.id, apiKeyDraft.trim());
    setApiKeyDraft("");
    const list = await listConfiguredProviders();
    setConfiguredKeys(list);
    setStatusBanner(`已将 ${activePreset.name} API Key 安全存入系统原生钥匙串`);
  };

  const handleDeleteKey = async () => {
    await deleteProviderSecret(activePreset.id);
    const list = await listConfiguredProviders();
    setConfiguredKeys(list);
    setStatusBanner(`已从系统钥匙串移除 ${activePreset.name} API Key`);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testProviderConnection(
        config.modelRouting.defaultProfile,
      );
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        providerId: activePreset.id,
        model: config.modelRouting.defaultProfile.model,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleCostPresetChange = async (preset: CostPreset) => {
    await persistConfig(
      {
        ...config,
        costPolicy: createBudgetPolicyForPreset(preset),
      },
      `已切换成本与性能挡位：${preset}`,
    );
  };

  return (
    <div className="settings-layout">
      <aside className="settings-sidebar">
        <div className="brand-header">
          <div className="brand-dot" />
          <div>
            <div className="brand-title">Mingor 设置</div>
            <div className="brand-sub">OpenMingor · Apache-2.0</div>
          </div>
        </div>

        <nav className="settings-nav">
          {(
            [
              ["models", "模型与决策面 (BYOK)"],
              ["interaction", "操控与语音交互"],
              ["appearance", "极光球皮肤与成本隐私"],
              ["mcp_audit", "MCP 工具与操作审计"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${tab === id ? "active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        {statusBanner && <div className="sidebar-toast">{statusBanner}</div>}
        <button
          type="button"
          className="mini-btn"
          onClick={() => setShowOnboarding(true)}
        >
          重新运行 3 步引导
        </button>
      </aside>

      <main className="settings-content">
        {showOnboarding && (
          <OnboardingWizard
            config={config}
            onSkip={() => setShowOnboarding(false)}
            onComplete={async (updated) => {
              await persistConfig(updated, "3 步开箱配置已完成，明哥已准备就绪！");
              const list = await listConfiguredProviders();
              setConfiguredKeys(list);
              setShowOnboarding(false);
            }}
          />
        )}
        {tab === "models" && (
          <section className="panel">
            <h2>自定义 LLM 服务商（BYOK & Local-First）</h2>
            <p className="panel-desc">
              所有 API Key 仅保存于 macOS Keychain / Windows Credential Manager，绝不明文落盘或暴露给前端。
            </p>

            <div className="provider-grid">
              {PROVIDER_PRESETS.map((p) => {
                const selected = p.id === activePreset.id;
                const configured = configuredKeys.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`provider-card ${selected ? "selected" : ""}`}
                    onClick={() => void handleSelectProvider(p.id)}
                  >
                    <div className="provider-top">
                      <strong>{p.name}</strong>
                      <span className={`region-tag ${p.region}`}>
                        {p.region === "domestic"
                          ? "国内直连"
                          : p.region === "local"
                            ? "本地免 Key"
                            : "国际"}
                      </span>
                    </div>
                    <div className="provider-desc">{p.description}</div>
                    {configured && (
                      <div className="key-ready">
                        {p.requiresApiKey ? "钥匙串已就绪" : "免 Key 可用"}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="form-card">
              <div className="field-row">
                <label>模型名称（Model ID）</label>
                <input
                  value={config.modelRouting.defaultProfile.model}
                  onChange={(e) =>
                    void persistConfig({
                      ...config,
                      modelRouting: {
                        ...config.modelRouting,
                        defaultProfile: {
                          ...config.modelRouting.defaultProfile,
                          model: e.target.value,
                        },
                      },
                    })
                  }
                />
              </div>

              <div className="field-row">
                <label>接口地址（Base URL）</label>
                <input
                  value={
                    config.modelRouting.defaultProfile.baseUrl ??
                    activePreset.defaultBaseUrl
                  }
                  onChange={(e) =>
                    void persistConfig({
                      ...config,
                      modelRouting: {
                        ...config.modelRouting,
                        defaultProfile: {
                          ...config.modelRouting.defaultProfile,
                          baseUrl: e.target.value,
                        },
                      },
                    })
                  }
                />
              </div>

              {activePreset.requiresApiKey && (
                <div className="field-row">
                  <label>
                    API Key{" "}
                    {hasStoredKey && (
                      <span className="inline-ok">（已安全加密存于系统钥匙串）</span>
                    )}
                  </label>
                  <div className="key-input-row">
                    <input
                      type="password"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder={
                        hasStoredKey
                          ? "输入新 Key 以覆盖系统钥匙串中的旧密钥"
                          : `粘贴 ${activePreset.name} API Key...`
                      }
                    />
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => void handleSaveKey()}
                    >
                      存入钥匙串
                    </button>
                    {hasStoredKey && (
                      <button
                        type="button"
                        className="danger-btn"
                        onClick={() => void handleDeleteKey()}
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="field-row">
                <label>DecisionPlane 决策控制平面（120ms 极速路由 & 安全防注入审计）</label>
                <div className="option-row">
                  {(
                    [
                      ["auto_fallback", "自动降级（推荐 BYOK）"],
                      ["gemini_decisions", "Gemini Decision 2 (零输出计费)"],
                      ["disabled", "关闭"],
                    ] as Array<[DecisionPlaneMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`option-btn ${config.modelRouting.decisionPlaneMode === mode ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            modelRouting: {
                              ...config.modelRouting,
                              decisionPlaneMode: mode,
                            },
                          },
                          `决策控制面已切换为 ${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="test-row">
                <button
                  type="button"
                  className="primary-btn"
                  disabled={testing}
                  onClick={() => void handleTestConnection()}
                >
                  {testing ? "正在测试连通性..." : "测试模型连通性"}
                </button>
                {testResult && (
                  <span className={testResult.ok ? "inline-ok" : "inline-err"}>
                    {testResult.ok
                      ? `✓ 连通成功 (${testResult.latencyMs}ms): ${testResult.message}`
                      : `✗ 连接失败: ${testResult.message}`}
                  </span>
                )}
              </div>
            </div>
          </section>
        )}

        {tab === "interaction" && (
          <section className="panel">
            <h2>电脑操控与语音/静默输出模式</h2>

            <div className="form-card">
              <div className="field-row">
                <label>1. 电脑操控执行模式（3 选 1，支持单次 /host /virtual 覆盖）</label>
                <div className="option-row">
                  {(
                    [
                      ["auto", "Agent 自动切换（推荐）"],
                      ["host_native", "仅本机原生操控"],
                      ["virtual_stage", "仅虚拟小窗口操控（不抢鼠标）"],
                    ] as Array<[ExecutionMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`option-btn ${config.executionMode === id ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          { ...config, executionMode: id },
                          `执行模式已切换：${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>2. 结果输出模式（动静皆宜，支持随时一键静音）</label>
                <div className="option-row">
                  {(
                    [
                      ["smart_follow", "智能跟随（语音问语音答，打字问浮窗答）"],
                      ["voice_first", "语音播报优先"],
                      ["silent_hud", "纯浮窗静音（办公室推荐）"],
                    ] as Array<[OutputMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`option-btn ${config.outputMode === id ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          { ...config, outputMode: id },
                          `输出模式已切换：${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>3. 麦克风触发方式（办公防误触保护）</label>
                <div className="option-row">
                  {(
                    [
                      ["push_to_talk", "按住热键说话（默认 · 0 误触发）"],
                      ["toggle", "单击开关"],
                      ["continuous", "全双工连续对话（居家/戴耳机）"],
                    ] as Array<[MicTriggerMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`option-btn ${config.micTriggerMode === id ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          { ...config, micTriggerMode: id },
                          `麦克风触发方式已更新：${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>4. 语音识别（STT）与语音播报（TTS）引擎（零 Python 依赖）</label>
                <div className="option-row">
                  {(
                    [
                      ["system_browser", "STT: 系统免配置识别"],
                      ["openai_compatible", "STT: OpenAI / Groq / SenseVoice 兼容"],
                    ] as Array<[SttMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`option-btn ${config.voiceEngine.sttMode === mode ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            voiceEngine: { ...config.voiceEngine, sttMode: mode },
                          },
                          `STT 引擎已切换：${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="option-row" style={{ marginTop: 6 }}>
                  {(
                    [
                      ["system_speech", "TTS: 系统免配置极速朗读"],
                      ["openai_compatible", "TTS: OpenAI / CosyVoice / Kokoro 兼容"],
                    ] as Array<[TtsMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={`option-btn ${config.voiceEngine.ttsMode === mode ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            voiceEngine: { ...config.voiceEngine, ttsMode: mode },
                          },
                          `TTS 引擎已切换：${label}`,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="option-row" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className={`option-btn ${config.voiceEngine.enableBargeIn ? "active" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        {
                          ...config,
                          voiceEngine: {
                            ...config.voiceEngine,
                            enableBargeIn: !config.voiceEngine.enableBargeIn,
                          },
                        },
                        `语音随时打断（Barge-in）已${config.voiceEngine.enableBargeIn ? "关闭" : "开启"}`,
                      )
                    }
                  >
                    {config.voiceEngine.enableBargeIn
                      ? "✓ 毫秒级语音打断已开启 (Barge-in)"
                      : "语音打断已关闭"}
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() =>
                      previewPlayer.speakImmediate(
                        "你好，我是明哥。实时语音与极光球已准备就绪。",
                        config.voiceEngine,
                      )
                    }
                  >
                    试听播报效果
                  </button>
                </div>

                {config.voiceEngine.sttMode === "openai_compatible" && (
                  <div className="form-card" style={{ marginTop: 10 }}>
                    <div className="field-row">
                      <label>快速填充国内/国际极速 STT 预设（推荐硅基流动免费 SenseVoice 或 Groq Whisper）</label>
                      <div className="option-row">
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            void persistConfig(
                              {
                                ...config,
                                voiceEngine: {
                                  ...config.voiceEngine,
                                  sttBaseUrl: "https://api.siliconflow.cn/v1",
                                  sttModel: "FunAudioLLM/SenseVoiceSmall",
                                },
                              },
                              "已填入硅基流动 SenseVoiceSmall 中文极速语音识别",
                            )
                          }
                        >
                          硅基流动 SenseVoice
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            void persistConfig(
                              {
                                ...config,
                                voiceEngine: {
                                  ...config.voiceEngine,
                                  sttBaseUrl: "https://api.groq.com/openai/v1",
                                  sttModel: "whisper-large-v3-turbo",
                                },
                              },
                              "已填入 Groq Whisper v3 Turbo 极速识别",
                            )
                          }
                        >
                          Groq Whisper Turbo
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            void persistConfig(
                              {
                                ...config,
                                voiceEngine: {
                                  ...config.voiceEngine,
                                  sttBaseUrl: "https://api.openai.com/v1",
                                  sttModel: "whisper-1",
                                },
                              },
                              "已填入 OpenAI Whisper",
                            )
                          }
                        >
                          OpenAI Whisper
                        </button>
                      </div>
                    </div>
                    <div className="key-input-row">
                      <input
                        value={config.voiceEngine.sttBaseUrl ?? ""}
                        onChange={(e) =>
                          void persistConfig({
                            ...config,
                            voiceEngine: {
                              ...config.voiceEngine,
                              sttBaseUrl: e.target.value,
                            },
                          })
                        }
                        placeholder="STT Base URL (如 https://api.siliconflow.cn/v1)"
                      />
                      <input
                        value={config.voiceEngine.sttModel}
                        onChange={(e) =>
                          void persistConfig({
                            ...config,
                            voiceEngine: {
                              ...config.voiceEngine,
                              sttModel: e.target.value,
                            },
                          })
                        }
                        placeholder="STT Model ID"
                      />
                    </div>
                    <div className="key-input-row" style={{ marginTop: 6 }}>
                      <input
                        type="password"
                        value={voiceSttKeyDraft}
                        onChange={(e) => setVoiceSttKeyDraft(e.target.value)}
                        placeholder={
                          configuredKeys.includes("voice_stt")
                            ? "已配置专用 STT 钥匙串 Key（未配置时自动复用默认模型 Key）"
                            : "可选：专用 STT API Key（留空则自动复用当前默认模型 Key）"
                        }
                      />
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={async () => {
                          if (!voiceSttKeyDraft.trim()) return;
                          await saveProviderSecret(
                            "voice_stt",
                            voiceSttKeyDraft.trim(),
                          );
                          setVoiceSttKeyDraft("");
                          setConfiguredKeys(await listConfiguredProviders());
                          setStatusBanner("已将专用 STT API Key 安全存入系统钥匙串");
                        }}
                      >
                        存入 STT Key
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {tab === "appearance" && (
          <section className="panel">
            <h2>流动极光球皮肤、Token 成本控制与隐私黑名单</h2>

            <div className="form-card">
              <div className="field-row">
                <label>悬浮球主题皮肤（实时热切换）</label>
                <div className="option-row">
                  {themes.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`option-btn ${config.orbThemeId === t.id ? "active" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          { ...config, orbThemeId: t.id },
                          `已切换极光球皮肤：${t.name}`,
                        )
                      }
                    >
                      {t.name} ({t.rendererType})
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>Token 节流与预算熔断挡位</label>
                <div className="option-row">
                  {(
                    [
                      ["eco", "Eco 省钱（25K 上限 / 1024px）"],
                      ["balanced", "Balanced 均衡（50K 上限 / 1280px）"],
                      ["performance", "Performance 旗舰（120K 上限 / 1600px）"],
                    ] as Array<[CostPreset, string]>
                  ).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      className={`option-btn ${config.costPolicy.preset === preset ? "active" : ""}`}
                      onClick={() => void handleCostPresetChange(preset)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <label>敏感隐私应用黑名单（切到前台自动暂停视觉采集）</label>
                <div className="key-input-row">
                  <input
                    value={newBlacklistApp}
                    onChange={(e) => setNewBlacklistApp(e.target.value)}
                    placeholder="添加敏感应用名（例如 WeChat / 招商银行）..."
                  />
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const val = newBlacklistApp.trim();
                      if (!val || config.privacyBlacklistApps.includes(val)) return;
                      setNewBlacklistApp("");
                      void persistConfig(
                        {
                          ...config,
                          privacyBlacklistApps: [
                            ...config.privacyBlacklistApps,
                            val,
                          ],
                        },
                        `已将 ${val} 加入隐私黑名单`,
                      );
                    }}
                  >
                    添加
                  </button>
                </div>
                <div className="option-row" style={{ marginTop: 8 }}>
                  {config.privacyBlacklistApps.map((app) => (
                    <button
                      key={app}
                      type="button"
                      className="option-btn"
                      onClick={() =>
                        void persistConfig({
                          ...config,
                          privacyBlacklistApps:
                            config.privacyBlacklistApps.filter((x) => x !== app),
                        })
                      }
                      title="点击移除"
                    >
                      {app} ×
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {tab === "mcp_audit" && (
          <section className="panel">
            <h2>MCP 工具生态与安全操作审计时间轴</h2>
            <p className="panel-desc">
              所有外部 MCP 返回内容自动包裹 &lt;untrusted_data&gt; 防提示词注入；按需挂载 Top-K 相关工具防止 Token 膨胀。
            </p>

            <div className="form-card" style={{ marginBottom: 16 }}>
              <div className="field-row">
                <label>添加本地 MCP Server（stdio 协议）</label>
                <div className="key-input-row">
                  <input
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="名称（如 filesystem / github）"
                  />
                  <input
                    value={mcpCommand}
                    onChange={(e) => setMcpCommand(e.target.value)}
                    placeholder="命令（如 npx / uvx）"
                  />
                </div>
                <div className="key-input-row" style={{ marginTop: 6 }}>
                  <input
                    value={mcpArgs}
                    onChange={(e) => setMcpArgs(e.target.value)}
                    placeholder="参数（空格分隔）"
                  />
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const cleanName = mcpName.trim();
                      const cleanCmd = mcpCommand.trim();
                      if (!cleanName || !cleanCmd) return;
                      const server: McpServerConfig = {
                        id: cleanName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
                        name: cleanName,
                        transport: "stdio",
                        enabled: true,
                        command: cleanCmd,
                        args: mcpArgs.trim() ? mcpArgs.trim().split(/\s+/) : [],
                      };
                      setMcpName("");
                      void persistConfig(
                        {
                          ...config,
                          mcpServers: [...config.mcpServers, server],
                        },
                        `已添加 MCP Server：${cleanName}`,
                      );
                    }}
                  >
                    添加 MCP
                  </button>
                </div>
              </div>

              {config.mcpServers.length > 0 && (
                <div className="option-row">
                  {config.mcpServers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="option-btn active"
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            mcpServers: config.mcpServers.filter((x) => x.id !== s.id),
                          },
                          `已移除 MCP Server：${s.name}`,
                        )
                      }
                      title="点击移除该 MCP Server"
                    >
                      {s.name} ({s.command}) ×
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="form-card">
              <div className="test-row" style={{ justifyContent: "space-between" }}>
                <strong>操作审计时间轴（Action Timeline）</strong>
                <div className="option-row">
                  <button
                    type="button"
                    className="option-btn"
                    onClick={() => {
                      void executeGuardedTool(
                        `drill-${Date.now()}`,
                        "fs.delete_file",
                        { path: "~/Documents/demo-safe-drill.txt" },
                      ).then(() => void refreshAudit());
                      setStatusBanner("已触发安全审批演练，请查看悬浮球琥珀色确认卡片！");
                    }}
                  >
                    演练审批浮窗
                  </button>
                  <button
                    type="button"
                    className="option-btn"
                    onClick={() => void refreshAudit()}
                  >
                    刷新日志
                  </button>
                  <button
                    type="button"
                    className="danger-btn"
                    onClick={() => {
                      void clearAuditTimeline().then(() => setAuditEntries([]));
                      setStatusBanner("已清空本地操作审计时间轴");
                    }}
                  >
                    一键清空
                  </button>
                </div>
              </div>

              {auditEntries.length === 0 ? (
                <div className="hint-text">暂无操作审计记录。所有 Tier 0、工具执行与审批决定都会记录于此。</div>
              ) : (
                <div className="audit-list">
                  {auditEntries.map((entry) => (
                    <div key={entry.id} className={`audit-item risk-${entry.riskLevel}`}>
                      <div className="audit-top">
                        <strong>{entry.toolName}</strong>
                        <span>
                          {entry.decision} ·{" "}
                          {new Date(entry.timestamp).toLocaleTimeString("zh-CN", {
                            hour12: false,
                          })}
                        </span>
                      </div>
                      <div className="audit-summary">{entry.resultSummary}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="form-card" style={{ marginTop: 16 }}>
              <div className="test-row" style={{ justifyContent: "space-between" }}>
                <strong>确定性高频技能缓存（Skill Caching · 0 Token 回放）</strong>
                <span className="hint-text">在小窗点击「存技能」即可沉淀</span>
              </div>
              {skills.length === 0 ? (
                <div className="hint-text">
                  暂无已录制技能。可在画中画虚拟小窗打开常用网页后点击「存技能」，下次 0 Token 极速回放。
                </div>
              ) : (
                <div className="audit-list">
                  {skills.map((sk) => (
                    <div key={sk.id} className="audit-item risk-read_only">
                      <div className="audit-top">
                        <strong>
                          {sk.name}（已回放 {sk.replayCount} 次）
                        </strong>
                        <div className="option-row">
                          <button
                            type="button"
                            className="mini-btn active"
                            onClick={() => {
                              void replaySkill(sk.id).then((rep) => {
                                setStatusBanner(
                                  `技能回放${rep.ok ? "成功" : "失败"}：执行 ${rep.stepsExecuted ?? 0} 步，消耗 ${rep.tokensSpent ?? 0} Token`,
                                );
                                void refreshAudit();
                              });
                            }}
                          >
                            0-Token 回放
                          </button>
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() => {
                              void deleteSkill(sk.id).then(() => void refreshAudit());
                            }}
                          >
                            删除
                          </button>
                        </div>
                      </div>
                      <div className="audit-summary">{sk.description}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
