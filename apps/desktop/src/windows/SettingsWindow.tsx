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
  type LlmProtocol,
  type LlmProviderId,
  type McpServerConfig,
  type MicTriggerMode,
  type MingorConfig,
  type MingorSkill,
  type OrbState,
  type OutputMode,
  type SttMode,
  type TtsMode,
} from "@mingor/shared";
import { CompanionCanvas } from "../components/CompanionCanvas";
import {
  BrandWispMark,
  HomeOverviewIcon,
  LockIcon,
  PipIcon,
  PuzzleSkillsIcon,
  RouterGridIcon,
  ShieldAuditIcon,
  VoiceWaveIcon,
} from "../components/Icons";
import { StreamingSpeechPlayer } from "../voice/voiceEngine";
import { OnboardingWizard } from "./OnboardingWizard";
import {
  clearAuditTimeline,
  deleteProviderSecret,
  deleteSkill,
  executeGuardedTool,
  getAuditTimeline,
  getRuntimeBootstrap,
  listConfiguredProviders,
  listSkills,
  loadAppConfig,
  openDesktopWindow,
  replaySkill,
  saveAppConfig,
  saveProviderSecret,
  testProviderConnection,
  type ConnectionTestResponse,
  type RuntimeBootstrapInfo,
} from "../bridge";

type SettingsTab =
  | "overview"
  | "models"
  | "execution"
  | "companion"
  | "mcp_skills"
  | "security";

const PRIMARY_COMPANION_FORMS = [
  "mist-wisp",
  "obsidian-sprite",
  "celadon-spirit",
  "minimal-halo",
] as const;

const PREVIEW_MOODS: Array<{ id: OrbState; label: string }> = [
  { id: "idle", label: "待机" },
  { id: "listening", label: "聆听" },
  { id: "thinking", label: "思考" },
  { id: "acting", label: "执行" },
  { id: "waiting_approval", label: "审批" },
  { id: "privacy_locked", label: "休眠" },
];

export function SettingsWindow(): React.ReactElement {
  const registry = useMemo(() => createDefaultOrbRegistry(), []);
  const themes = useMemo(() => registry.list(), [registry]);

  const [tab, setTab] = useState<SettingsTab>("models");
  const [config, setConfig] = useState<MingorConfig>(() => createDefaultConfig());
  const [bootstrap, setBootstrap] = useState<RuntimeBootstrapInfo | null>(null);
  const [configuredKeys, setConfiguredKeys] = useState<string[]>([]);
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [voiceSttKeyDraft, setVoiceSttKeyDraft] = useState("");
  const [statusBanner, setStatusBanner] = useState<string>("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResponse | null>(
    null,
  );
  const [previewMood, setPreviewMood] = useState<OrbState>("idle");
  const [newBlacklistApp, setNewBlacklistApp] = useState("");
  const [mcpName, setMcpName] = useState("");
  const [mcpCommand, setMcpCommand] = useState("npx");
  const [mcpArgs, setMcpArgs] = useState(
    "-y @modelcontextprotocol/server-filesystem",
  );
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [skills, setSkills] = useState<MingorSkill[]>([]);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const previewPlayer = useMemo(() => new StreamingSpeechPlayer(), []);

  const refreshAuditAndSkills = async () => {
    const [entries, savedSkills] = await Promise.all([
      getAuditTimeline(),
      listSkills(),
    ]);
    setAuditEntries(entries);
    setSkills(savedSkills);
  };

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
    void getRuntimeBootstrap().then(setBootstrap).catch(() => {});
    void refreshAuditAndSkills().catch(() => {});
  }, []);

  useEffect(() => {
    if (tab === "models" || tab === "mcp_skills" || tab === "security") {
      void refreshAuditAndSkills().catch(() => {});
    }
  }, [tab]);

  const activePreset = getProviderPreset(
    config.modelRouting.defaultProfile.providerId,
  );
  const hasStoredKey = configuredKeys.includes(activePreset.id);
  const activeThemeMeta =
    themes.find((t) => t.id === config.orbThemeId) ?? themes[0];
  const behavior = config.companionBehavior ?? {
    eyeTracking: true,
    audioResonance: true,
    idleSleepMinutes: 5,
  };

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
            protocol:
              providerId === "custom_openai"
                ? (config.modelRouting.defaultProfile.protocol ?? "openai_compatible")
                : undefined,
          },
        },
      },
      `已切换：${preset.name}`,
    );
  };

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim()) return;
    await saveProviderSecret(activePreset.id, apiKeyDraft.trim());
    setApiKeyDraft("");
    const list = await listConfiguredProviders();
    setConfiguredKeys(list);
    setStatusBanner(`${activePreset.name} Key 已存入钥匙串`);
  };

  const handleDeleteKey = async () => {
    await deleteProviderSecret(activePreset.id);
    const list = await listConfiguredProviders();
    setConfiguredKeys(list);
    setStatusBanner(`已移除 ${activePreset.name} Key`);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const profile = config.modelRouting.defaultProfile;
      const res = await testProviderConnection({
        ...profile,
        model: profile.model.trim(),
        baseUrl: profile.baseUrl?.trim() || undefined,
      });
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
      `预算挡位：${preset.toUpperCase()}`,
    );
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ReactElement;
  }> = [
    { id: "overview", label: "概览", icon: <HomeOverviewIcon size={14} /> },
    { id: "models", label: "模型与路由", icon: <RouterGridIcon size={14} /> },
    { id: "execution", label: "操控与小窗", icon: <PipIcon size={14} /> },
    { id: "companion", label: "语音与灵体", icon: <VoiceWaveIcon size={14} /> },
    { id: "mcp_skills", label: "MCP 与技能", icon: <PuzzleSkillsIcon size={14} /> },
    { id: "security", label: "安全与审计", icon: <ShieldAuditIcon size={14} /> },
  ];

  const renderAuditRow = (entry: AuditEntry) => {
    const dotClass =
      entry.riskLevel === "read_only"
        ? ""
        : entry.riskLevel === "mutating"
          ? "amber"
          : "danger";
    const timeStr = new Date(entry.timestamp).toLocaleTimeString("zh-CN", {
      hour12: false,
    });
    return (
      <div key={entry.id} className="audit-line">
        <div className="audit-line-left">
          <span className={`status-dot ${dotClass}`} />
          <span className="audit-time">{timeStr}</span>
          <span className="audit-tool">{entry.toolName}</span>
          <span className="audit-detail">{entry.resultSummary}</span>
        </div>
        <span className="audit-decision">{entry.decision}</span>
      </div>
    );
  };

  return (
    <div className="settings-layout">
      <aside className="settings-sidebar">
        <div className="brand-header">
          <BrandWispMark size={24} />
          <div>
            <div className="brand-title">Mingor</div>
            <div className="brand-sub">OpenMingor</div>
          </div>
        </div>

        <nav className="settings-nav" aria-label="设置分区">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${tab === item.id ? "active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          {statusBanner && <div className="sidebar-toast">{statusBanner}</div>}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowOnboarding(true)}
          >
            初始化引导
          </button>
          <div className="sidebar-version-row">
            <span>v0.1.0</span>
            <span>{bootstrap?.platformName ?? "desktop"}</span>
          </div>
        </div>
      </aside>

      <main className="settings-content">
        {showOnboarding && (
          <OnboardingWizard
            config={config}
            onSkip={() => setShowOnboarding(false)}
            onComplete={async (updated) => {
              await persistConfig(updated, "初始化配置已保存");
              const list = await listConfiguredProviders();
              setConfiguredKeys(list);
              setShowOnboarding(false);
            }}
          />
        )}

        {/* 1. OVERVIEW */}
        {tab === "overview" && (
          <section className="panel">
            <div className="panel-header">
              <h2>概览</h2>
              <span className="status-pill-badge">
                <span className="status-dot" />
                256-bit Auth
              </span>
            </div>

            <div className="overview-grid">
              <div className="metric-card">
                <span className="metric-label">当前模型</span>
                <span className="metric-value">{activePreset.name}</span>
                <span className="metric-sub">
                  {config.modelRouting.defaultProfile.model}
                </span>
              </div>
              <div className="metric-card">
                <span className="metric-label">灵体形象</span>
                <span className="metric-value">
                  {activeThemeMeta?.chineseName ?? "云墨小幽灵"}
                </span>
                <span className="metric-sub">{config.outputMode}</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">操控模式</span>
                <span className="metric-value">
                  {config.executionMode === "auto"
                    ? "自动切换"
                    : config.executionMode === "host_native"
                      ? "本机原生"
                      : "虚拟小窗"}
                </span>
                <span className="metric-sub">
                  {config.costPolicy.preset.toUpperCase()} ·{" "}
                  {(config.costPolicy.maxTokensPerTask / 1000).toFixed(0)}k tok
                </span>
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <span className="control-title">麦克风权限</span>
                  <span
                    className={
                      bootstrap?.permissions.microphone
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.microphone ? "已就绪" : "按需授权"}
                  </span>
                </div>
                <div className="control-row">
                  <span className="control-title">屏幕录制权限</span>
                  <span
                    className={
                      bootstrap?.permissions.screenRecording
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.screenRecording ? "已授权" : "可选"}
                  </span>
                </div>
                <div className="control-row">
                  <span className="control-title">辅助功能权限</span>
                  <span
                    className={
                      bootstrap?.permissions.accessibility
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.accessibility ? "已授权" : "可选"}
                  </span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 2. MODELS & ROUTER */}
        {tab === "models" && (
          <section className="panel">
            <div className="panel-header">
              <h2>模型与路由</h2>
              <span className="status-pill-badge">
                <LockIcon size={11} />
                Keychain
              </span>
            </div>

            <div className="provider-bar">
              {PROVIDER_PRESETS.map((p) => {
                const selected = p.id === activePreset.id;
                const configured = configuredKeys.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`provider-tab-card ${selected ? "selected" : ""}`}
                    onClick={() => void handleSelectProvider(p.id)}
                  >
                    <div className="provider-tab-top">
                      <span>{p.name}</span>
                      {configured && <span className="status-dot" title="已配置" />}
                    </div>
                    <div className="provider-meta-row">
                      <span className={`region-tag ${p.region}`}>
                        {p.id === "custom_openai"
                          ? "自配"
                          : p.region === "domestic"
                            ? "国内"
                            : p.region === "local"
                              ? "本地"
                              : "国际"}
                      </span>
                      <span className="mono">
                        {p.id === "custom_openai"
                          ? "CUSTOM"
                          : p.requiresApiKey
                            ? "BYOK"
                            : "KEYLESS"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="obs-card">
              {activePreset.id === "custom_openai" && (
                <div className="control-row" style={{ paddingTop: 0 }}>
                  <span className="control-title">接口协议</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["openai_compatible", "OpenAI 兼容"],
                        ["anthropic", "Anthropic"],
                        ["gemini", "Gemini"],
                      ] as Array<[LlmProtocol, string]>
                    ).map(([proto, label]) => (
                      <button
                        key={proto}
                        type="button"
                        className={`seg-btn ${(config.modelRouting.defaultProfile.protocol ?? "openai_compatible") === proto ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            {
                              ...config,
                              modelRouting: {
                                ...config.modelRouting,
                                defaultProfile: {
                                  ...config.modelRouting.defaultProfile,
                                  protocol: proto,
                                },
                              },
                            },
                            `协议：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="two-col-grid">
                <div className="field-row">
                  <label>Model ID</label>
                  <input
                    className="obs-input mono"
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
                  <label>Base URL</label>
                  <input
                    className="obs-input mono"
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
              </div>

              {activePreset.id !== "ollama" ? (
                <div className="field-row">
                  <label>
                    {activePreset.id === "custom_openai"
                      ? "API Key（可选）"
                      : "API Key"}
                  </label>
                  <div className="input-action-row">
                    <input
                      type="password"
                      className="obs-input mono"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder={
                        hasStoredKey
                          ? "••••••••••••••••••••"
                          : activePreset.id === "custom_openai"
                            ? "输入 API Key（无鉴权接口可留空）"
                            : `输入 ${activePreset.name} API Key`
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void handleSaveKey()}
                    >
                      保存
                    </button>
                    {hasStoredKey && (
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => void handleDeleteKey()}
                      >
                        清除
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={testing}
                      onClick={() => void handleTestConnection()}
                    >
                      {testing ? "测速中..." : "测试"}
                    </button>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <span
                      className={`keychain-status ${hasStoredKey ? "" : "muted"}`}
                    >
                      <span
                        className={`status-dot ${hasStoredKey ? "" : "amber"}`}
                      />
                      {hasStoredKey
                        ? "已加密存入钥匙串"
                        : activePreset.id === "custom_openai"
                          ? "未配置（无鉴权接口可留空）"
                          : "未配置"}
                    </span>
                    {testResult && (
                      <span
                        className={
                          testResult.ok ? "inline-ok mono" : "inline-err mono"
                        }
                      >
                        {testResult.ok
                          ? `OK · ${testResult.latencyMs}ms`
                          : `ERR · ${testResult.message}`}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="control-row">
                  <span className="keychain-status">
                    <span className="status-dot" />
                    免 Key · {activePreset.defaultBaseUrl}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {testResult && (
                      <span
                        className={
                          testResult.ok ? "inline-ok mono" : "inline-err mono"
                        }
                      >
                        {testResult.ok
                          ? `OK · ${testResult.latencyMs}ms`
                          : `ERR · ${testResult.message}`}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={testing}
                      onClick={() => void handleTestConnection()}
                    >
                      {testing ? "测速中..." : "测试"}
                    </button>
                  </div>
                </div>
              )}

              <div className="control-list">
                <div className="control-row">
                  <span className="control-title">DecisionPlane 路由</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["auto_fallback", "自动"],
                        ["gemini_decisions", "Gemini D2"],
                        ["disabled", "关闭"],
                      ] as Array<[DecisionPlaneMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn ${config.modelRouting.decisionPlaneMode === mode ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            {
                              ...config,
                              modelRouting: {
                                ...config.modelRouting,
                                decisionPlaneMode: mode,
                              },
                            },
                            `DecisionPlane：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">Token 预算</span>
                    <span className="control-sub mono">
                      {config.costPolicy.maxStepsPerTask} steps ·{" "}
                      {(config.costPolicy.maxTokensPerTask / 1000).toFixed(0)}k
                      tok · {config.costPolicy.maxImageDimensionPx}px
                    </span>
                  </div>
                  <div className="segmented-control">
                    {(
                      [
                        ["eco", "Eco"],
                        ["balanced", "Balanced"],
                        ["performance", "Performance"],
                      ] as Array<[CostPreset, string]>
                    ).map(([preset, label]) => (
                      <button
                        key={preset}
                        type="button"
                        className={`seg-btn ${config.costPolicy.preset === preset ? "active" : ""}`}
                        onClick={() => void handleCostPresetChange(preset)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="obs-card compact">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span className="control-title">最近审计日志</span>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => setTab("security")}
                >
                  全部 →
                </button>
              </div>
              {auditEntries.length === 0 ? (
                <div className="hint-text mono">暂无记录</div>
              ) : (
                <div className="audit-timeline">
                  {auditEntries.slice(0, 4).map(renderAuditRow)}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 3. EXECUTION & PIP */}
        {tab === "execution" && (
          <section className="panel">
            <div className="panel-header">
              <h2>操控与小窗</h2>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void openDesktopWindow("pip-stage")}
              >
                <PipIcon size={13} />
                打开小窗
              </button>
            </div>

            <div>
              <div className="section-heading">执行模式</div>
              <div className="exec-mode-grid">
                {(
                  [
                    ["auto", "自动切换", "智能分流本机与小窗"],
                    ["host_native", "仅本机原生", "直接操控当前桌面"],
                    ["virtual_stage", "仅虚拟小窗", "后台隔离，不抢鼠标"],
                  ] as Array<[ExecutionMode, string, string]>
                ).map(([mode, title, desc]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`exec-mode-card ${config.executionMode === mode ? "selected" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        { ...config, executionMode: mode },
                        `执行模式：${title}`,
                      )
                    }
                  >
                    <span className="exec-mode-title">{title}</span>
                    <span className="exec-mode-desc">{desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <span className="control-title">麦克风触发</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["push_to_talk", "按住说话"],
                        ["toggle", "单击开关"],
                        ["continuous", "全双工"],
                      ] as Array<[MicTriggerMode, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className={`seg-btn ${config.micTriggerMode === id ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            { ...config, micTriggerMode: id },
                            `麦克风：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="control-row">
                  <span className="control-title">全局快捷键</span>
                  <div className="chip-wrap">
                    <span className="kbd-chip">⌘⇧Space 指令</span>
                    <span className="kbd-chip">⌥Space 语音</span>
                    <span className="kbd-chip">2×ESC 急停</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. VOICE & COMPANION */}
        {tab === "companion" && (
          <section className="panel">
            <div className="panel-header">
              <h2>语音与灵体</h2>
              <span className="status-pill-badge">
                <span className="status-dot cyan" />
                3D Sprite · &lt;1% CPU
              </span>
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <span className="section-heading" style={{ marginBottom: 0 }}>
                  灵体形态
                </span>
                <button
                  type="button"
                  className={`mini-btn ${config.orbThemeId === "aurora-fluid" ? "active" : ""}`}
                  onClick={() =>
                    void persistConfig(
                      { ...config, orbThemeId: "aurora-fluid" },
                      "已切换：流动极光球",
                    )
                  }
                >
                  流动极光球 (WebGL2)
                </button>
              </div>
              <div className="companion-form-grid">
                {PRIMARY_COMPANION_FORMS.map((formId) => {
                  const meta = themes.find((t) => t.id === formId);
                  if (!meta) return null;
                  const selected = config.orbThemeId === formId;
                  return (
                    <button
                      key={formId}
                      type="button"
                      className={`companion-form-card ${selected ? "selected" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          { ...config, orbThemeId: formId },
                          `已切换：${meta.chineseName}`,
                        )
                      }
                    >
                      <CompanionCanvas
                        themeId={formId}
                        state="idle"
                        size={74}
                        eyeTracking={false}
                      />
                      <span className="companion-card-name">
                        {meta.chineseName}
                      </span>
                      <span className="companion-card-sub">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <span className="control-title">眼神追随</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={behavior.eyeTracking}
                    className={`obs-switch ${behavior.eyeTracking ? "on" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        {
                          ...config,
                          companionBehavior: {
                            ...behavior,
                            eyeTracking: !behavior.eyeTracking,
                          },
                        },
                        `眼神追随：${behavior.eyeTracking ? "关" : "开"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <span className="control-title">声波律动</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={behavior.audioResonance}
                    className={`obs-switch ${behavior.audioResonance ? "on" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        {
                          ...config,
                          companionBehavior: {
                            ...behavior,
                            audioResonance: !behavior.audioResonance,
                          },
                        },
                        `声波律动：${behavior.audioResonance ? "关" : "开"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <span className="control-title">输出模式</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["smart_follow", "智能跟随"],
                        ["voice_first", "语音优先"],
                        ["silent_hud", "纯浮窗静音"],
                      ] as Array<[OutputMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn ${config.outputMode === mode ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            { ...config, outputMode: mode },
                            `输出模式：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="control-row">
                  <span className="control-title">久置闭眼打盹 (5m)</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={behavior.idleSleepMinutes > 0}
                    className={`obs-switch ${behavior.idleSleepMinutes > 0 ? "on" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        {
                          ...config,
                          companionBehavior: {
                            ...behavior,
                            idleSleepMinutes:
                              behavior.idleSleepMinutes > 0 ? 0 : 5,
                          },
                        },
                        `久置打盹：${behavior.idleSleepMinutes > 0 ? "关" : "开"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <span className="control-title">语音打断 (Barge-in)</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        previewPlayer.speakImmediate(
                          "你好，我是明哥。",
                          config.voiceEngine,
                        )
                      }
                    >
                      试听
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.voiceEngine.enableBargeIn}
                      className={`obs-switch ${config.voiceEngine.enableBargeIn ? "on" : ""}`}
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            voiceEngine: {
                              ...config.voiceEngine,
                              enableBargeIn: !config.voiceEngine.enableBargeIn,
                            },
                          },
                          `语音打断：${config.voiceEngine.enableBargeIn ? "关" : "开"}`,
                        )
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="section-heading">实时预览</div>
              <div className="live-stage-box">
                <CompanionCanvas
                  themeId={config.orbThemeId}
                  state={previewMood}
                  size={132}
                  eyeTracking={behavior.eyeTracking}
                  audioResonance={behavior.audioResonance}
                  interactiveDrag
                />
                <div className="stage-mood-pills">
                  {PREVIEW_MOODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`mood-pill-btn ${previewMood === m.id ? "active" : ""}`}
                      onClick={() => setPreviewMood(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <span className="control-title">语音识别 (STT)</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["system_browser", "系统免配置"],
                        ["openai_compatible", "OpenAI / SenseVoice"],
                      ] as Array<[SttMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn ${config.voiceEngine.sttMode === mode ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            {
                              ...config,
                              voiceEngine: { ...config.voiceEngine, sttMode: mode },
                            },
                            `STT：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="control-row">
                  <span className="control-title">语音播报 (TTS)</span>
                  <div className="segmented-control">
                    {(
                      [
                        ["system_speech", "系统朗读"],
                        ["openai_compatible", "OpenAI / CosyVoice"],
                      ] as Array<[TtsMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn ${config.voiceEngine.ttsMode === mode ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            {
                              ...config,
                              voiceEngine: { ...config.voiceEngine, ttsMode: mode },
                            },
                            `TTS：${label}`,
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {config.voiceEngine.sttMode === "openai_compatible" && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    paddingTop: 6,
                    borderTop: "1px solid var(--border-hairline)",
                  }}
                >
                  <div className="chip-wrap">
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
                          "已填入 SenseVoice",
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
                          "已填入 Groq Whisper",
                        )
                      }
                    >
                      Groq Whisper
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
                  <div className="two-col-grid">
                    <input
                      className="obs-input mono"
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
                      placeholder="STT Base URL"
                    />
                    <input
                      className="obs-input mono"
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
                  <div className="input-action-row">
                    <input
                      type="password"
                      className="obs-input mono"
                      value={voiceSttKeyDraft}
                      onChange={(e) => setVoiceSttKeyDraft(e.target.value)}
                      placeholder={
                        configuredKeys.includes("voice_stt")
                          ? "专用 STT Key 已配置"
                          : "可选：专用 STT API Key"
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={async () => {
                        if (!voiceSttKeyDraft.trim()) return;
                        await saveProviderSecret(
                          "voice_stt",
                          voiceSttKeyDraft.trim(),
                        );
                        setVoiceSttKeyDraft("");
                        setConfiguredKeys(await listConfiguredProviders());
                        setStatusBanner("STT Key 已存入钥匙串");
                      }}
                    >
                      保存
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* 5. MCP & SKILLS */}
        {tab === "mcp_skills" && (
          <section className="panel">
            <div className="panel-header">
              <h2>MCP 与技能</h2>
              <span className="status-pill-badge">
                <span className="status-dot" />
                Top-K Pruning
              </span>
            </div>

            <div className="obs-card">
              <div className="control-title">MCP 服务 (stdio)</div>
              <div className="two-col-grid">
                <input
                  className="obs-input"
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="名称 (如 filesystem)"
                />
                <input
                  className="obs-input mono"
                  value={mcpCommand}
                  onChange={(e) => setMcpCommand(e.target.value)}
                  placeholder="命令 (如 npx)"
                />
              </div>
              <div className="input-action-row">
                <input
                  className="obs-input mono"
                  value={mcpArgs}
                  onChange={(e) => setMcpArgs(e.target.value)}
                  placeholder="参数"
                />
                <button
                  type="button"
                  className="btn-primary"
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
                      { ...config, mcpServers: [...config.mcpServers, server] },
                      `已添加 MCP：${cleanName}`,
                    );
                  }}
                >
                  添加
                </button>
              </div>

              {config.mcpServers.length > 0 && (
                <div className="chip-wrap">
                  {config.mcpServers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="tag-chip mono"
                      onClick={() =>
                        void persistConfig(
                          {
                            ...config,
                            mcpServers: config.mcpServers.filter(
                              (x) => x.id !== s.id,
                            ),
                          },
                          `已移除：${s.name}`,
                        )
                      }
                      title="点击移除"
                    >
                      {s.name} ({s.command}) ×
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="obs-card">
              <div className="control-title">技能缓存 (0-Token)</div>
              {skills.length === 0 ? (
                <div className="hint-text mono">暂无已存技能</div>
              ) : (
                <div className="audit-timeline">
                  {skills.map((sk) => (
                    <div key={sk.id} className="audit-line">
                      <div className="audit-line-left">
                        <span className="status-dot" />
                        <span className="audit-tool">{sk.name}</span>
                        <span className="audit-detail">×{sk.replayCount}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="mini-btn active"
                          onClick={() => {
                            void replaySkill(sk.id).then((rep) => {
                              setStatusBanner(
                                `回放${rep.ok ? "成功" : "失败"} · ${rep.tokensSpent ?? 0} tok`,
                              );
                              void refreshAuditAndSkills();
                            });
                          }}
                        >
                          回放
                        </button>
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            void deleteSkill(sk.id).then(() =>
                              refreshAuditAndSkills(),
                            )
                          }
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 6. SECURITY & AUDIT */}
        {tab === "security" && (
          <section className="panel">
            <div className="panel-header">
              <h2>安全与审计</h2>
              <span className="status-pill-badge">
                <span className="status-dot" />
                Zero-Trust
              </span>
            </div>

            <div className="obs-card">
              <div className="control-title">隐私黑名单</div>
              <div className="input-action-row">
                <input
                  className="obs-input"
                  value={newBlacklistApp}
                  onChange={(e) => setNewBlacklistApp(e.target.value)}
                  placeholder="应用名 (如 WeChat / 1Password)"
                />
                <button
                  type="button"
                  className="btn-primary"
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
                      `已加入黑名单：${val}`,
                    );
                  }}
                >
                  添加
                </button>
              </div>
              <div className="chip-wrap">
                {config.privacyBlacklistApps.map((app) => (
                  <button
                    key={app}
                    type="button"
                    className="tag-chip"
                    onClick={() =>
                      void persistConfig({
                        ...config,
                        privacyBlacklistApps: config.privacyBlacklistApps.filter(
                          (x) => x !== app,
                        ),
                      })
                    }
                    title="点击移除"
                  >
                    {app} ×
                  </button>
                ))}
              </div>
            </div>

            <div className="obs-card">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span className="control-title">操作审计</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      void executeGuardedTool(
                        `drill-${Date.now()}`,
                        "fs.delete_file",
                        { path: "~/Documents/demo-safe-drill.txt" },
                      ).then(() => void refreshAuditAndSkills());
                      setStatusBanner("已触发审批演练");
                    }}
                  >
                    演练审批
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void refreshAuditAndSkills()}
                  >
                    刷新
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={() => {
                      void clearAuditTimeline().then(() => setAuditEntries([]));
                      setStatusBanner("已清空审计日志");
                    }}
                  >
                    清空
                  </button>
                </div>
              </div>

              {auditEntries.length === 0 ? (
                <div className="hint-text mono">暂无审计记录</div>
              ) : (
                <div className="audit-timeline">
                  {auditEntries.map(renderAuditRow)}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
