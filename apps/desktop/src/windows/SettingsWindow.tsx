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
  { id: "idle", label: "Idle" },
  { id: "listening", label: "Listening" },
  { id: "thinking", label: "Thinking" },
  { id: "acting", label: "Acting" },
  { id: "waiting_approval", label: "Approval" },
  { id: "privacy_locked", label: "Sleep" },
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
          },
        },
      },
      `已切换默认模型服务商：${preset.name}`,
    );
  };

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim()) return;
    await saveProviderSecret(activePreset.id, apiKeyDraft.trim());
    setApiKeyDraft("");
    const list = await listConfiguredProviders();
    setConfiguredKeys(list);
    setStatusBanner(`已将 ${activePreset.name} API Key 安全加密存入系统钥匙串`);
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
      `Token 节流挡位已切换：${preset.toUpperCase()}`,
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
      {/* Left Navigation Sidebar (Direction B: Obsidian Nebula) */}
      <aside className="settings-sidebar">
        <div className="brand-header">
          <BrandWispMark size={24} />
          <div>
            <div className="brand-title">Mingor</div>
            <div className="brand-sub">OpenMingor · Apache-2.0</div>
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
            重新运行 3 步引导
          </button>
          <div className="sidebar-version-row">
            <span>v0.1.0</span>
            <span>{bootstrap?.platformName ?? "desktop"}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Canvas */}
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

        {/* 1. OVERVIEW */}
        {tab === "overview" && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Overview · 系统总览</h2>
                <p className="panel-desc">
                  明哥当前运行状态、默认主角灵体与本地零信任安全护栏状态一目了然。
                </p>
              </div>
              <span className="status-pill-badge">
                <span className="status-dot" />
                Sidecar 256-bit Auth
              </span>
            </div>

            <div className="overview-grid">
              <div className="metric-card">
                <span className="metric-label">当前默认模型</span>
                <span className="metric-value">{activePreset.name}</span>
                <span className="metric-sub">
                  {config.modelRouting.defaultProfile.model}
                </span>
              </div>
              <div className="metric-card">
                <span className="metric-label">主角灵体形态</span>
                <span className="metric-value">
                  {activeThemeMeta?.chineseName ?? "云墨小幽灵"}
                </span>
                <span className="metric-sub">
                  {activeThemeMeta?.name} · {config.outputMode}
                </span>
              </div>
              <div className="metric-card">
                <span className="metric-label">执行路由 & 节流挡</span>
                <span className="metric-value">
                  {config.executionMode === "auto"
                    ? "Agent 自动切换"
                    : config.executionMode === "host_native"
                      ? "仅本机原生"
                      : "仅虚拟小窗"}
                </span>
                <span className="metric-sub">
                  {config.costPolicy.preset.toUpperCase()} · max{" "}
                  {(config.costPolicy.maxTokensPerTask / 1000).toFixed(0)}k tok
                </span>
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">麦克风权限（原生 Rust 音频引擎）</span>
                    <span className="control-sub">
                      实时 3 频段频谱与低延迟语音转写，零 Python 依赖
                    </span>
                  </div>
                  <span
                    className={
                      bootstrap?.permissions.microphone
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.microphone ? "READY" : "ON DEMAND"}
                  </span>
                </div>
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">屏幕录制权限（本机视觉感知）</span>
                    <span className="control-sub">
                      仅在本机原生视觉模式按需截屏，敏感黑名单应用自动暂停
                    </span>
                  </div>
                  <span
                    className={
                      bootstrap?.permissions.screenRecording
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.screenRecording
                      ? "GRANTED"
                      : "OPTIONAL"}
                  </span>
                </div>
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">辅助功能权限（原生 UI 控件操控）</span>
                    <span className="control-sub">
                      未授权时仍可正常使用语音对话与画中画虚拟浏览器小窗
                    </span>
                  </div>
                  <span
                    className={
                      bootstrap?.permissions.accessibility
                        ? "inline-ok mono"
                        : "hint-text mono"
                    }
                  >
                    {bootstrap?.permissions.accessibility ? "GRANTED" : "OPTIONAL"}
                  </span>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 2. MODELS & CONTROL PLANE (Direction B Signature Screen) */}
        {tab === "models" && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Models &amp; Control Plane</h2>
                <p className="panel-desc">
                  自定义任意国内外大模型与本地 Ollama；所有 API Key 仅通过系统原生钥匙串加密存储。
                </p>
              </div>
              <span className="status-pill-badge">
                <LockIcon size={11} />
                BYOK · Local Keychain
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
                      {configured && <span className="status-dot" title="已就绪" />}
                    </div>
                    <div className="provider-meta-row">
                      <span className={`region-tag ${p.region}`}>
                        {p.region === "domestic"
                          ? "国内"
                          : p.region === "local"
                            ? "本地"
                            : "国际"}
                      </span>
                      <span className="mono">
                        {p.requiresApiKey ? "BYOK" : "KEYLESS"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="obs-card">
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

              {activePreset.requiresApiKey ? (
                <div className="field-row">
                  <label>API Key</label>
                  <div className="input-action-row">
                    <input
                      type="password"
                      className="obs-input mono"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder={
                        hasStoredKey
                          ? "••••••••••••••••••••  (输入新 Key 覆盖钥匙串)"
                          : `粘贴 ${activePreset.name} API Key...`
                      }
                    />
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => void handleSaveKey()}
                    >
                      存入钥匙串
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
                      {testing ? "Testing..." : "Test"}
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
                        ? "Encrypted in Keychain · 零明文落盘"
                        : "尚未写入 API Key"}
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
                    本地 Ollama 免 API Key，直接连接 {activePreset.defaultBaseUrl}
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
                      {testing ? "Testing..." : "Test"}
                    </button>
                  </div>
                </div>
              )}

              <div className="control-list">
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">
                      DecisionPlane Control Plane
                    </span>
                    <span className="control-sub">
                      120ms 极速路由决策、防间接提示词注入防火墙与零/极低输出计费
                    </span>
                  </div>
                  <div className="segmented-control">
                    {(
                      [
                        ["auto_fallback", "Auto"],
                        ["gemini_decisions", "Gemini D2"],
                        ["disabled", "Off"],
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
                            `DecisionPlane 已切换为 ${label}`,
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
                    <span className="control-title">Token Budget Preset</span>
                    <span className="control-sub mono">
                      max {config.costPolicy.maxStepsPerTask} steps ·{" "}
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

            {/* Embedded Action Audit Timeline (Direction B signature widget) */}
            <div className="obs-card compact">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <div className="control-title">Action Audit Timeline</div>
                  <div className="control-sub">Real-time activity log</div>
                </div>
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => setTab("security")}
                >
                  全部日志 →
                </button>
              </div>
              {auditEntries.length === 0 ? (
                <div className="hint-text mono">
                  No recent events · 所有 Tier 0 路由、安全审批与拦截动作将实时记录于此
                </div>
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
              <div>
                <h2>Execution &amp; Virtual PiP</h2>
                <p className="panel-desc">
                  灵活控制电脑操控边界：支持 Agent 智能路由、纯本机操控或零打扰画中画虚拟小窗。
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void openDesktopWindow("pip-stage")}
              >
                <PipIcon size={13} />
                打开虚拟小窗
              </button>
            </div>

            <div>
              <div className="section-heading">Computer Control Mode</div>
              <div className="exec-mode-grid">
                {(
                  [
                    [
                      "auto",
                      "Auto Smart Switch",
                      "网页查资料自动走虚拟小窗，系统与本地软件自动走原生操控（支持 /host /virtual 单次覆盖）",
                    ],
                    [
                      "host_native",
                      "Host Native",
                      "直接在你当前桌面操作本地原生软件，所有写/删动作均经三色护栏拦截与确认",
                    ],
                    [
                      "virtual_stage",
                      "Virtual Stage PiP",
                      "全部浏览器与网页任务隔离在画中画小窗，绝不抢占你主屏鼠标与键盘焦点",
                    ],
                  ] as Array<[ExecutionMode, string, string]>
                ).map(([mode, title, desc]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`exec-mode-card ${config.executionMode === mode ? "selected" : ""}`}
                    onClick={() =>
                      void persistConfig(
                        { ...config, executionMode: mode },
                        `电脑操控模式已切换：${title}`,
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
                  <div className="control-label-col">
                    <span className="control-title">麦克风触发方式</span>
                    <span className="control-sub">
                      办公室默认按住说话实现零误触，居家或佩戴耳机可切为连续对话
                    </span>
                  </div>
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
                            `麦克风触发方式：${label}`,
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
                    <span className="control-title">全局快捷键</span>
                    <span className="control-sub">
                      跨 macOS 与 Windows 原生注册，随时静默呼出或毫秒急停
                    </span>
                  </div>
                  <div className="chip-wrap">
                    <span className="kbd-chip">⌘⇧Space 指令窗</span>
                    <span className="kbd-chip">⌥Space 语音</span>
                    <span className="kbd-chip">2×ESC 急停</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* 4. VOICE & COMPANION (Direction B Companion Studio Screen) */}
        {tab === "companion" && (
          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Voice &amp; Companion</h2>
                <p className="panel-desc">
                  定制 Mingor 3D 表情灵体主角形态、眼神追踪、声波律动与实时语音引擎。
                </p>
              </div>
              <span className="status-pill-badge">
                <span className="status-dot cyan" />
                3D Sprite · &lt;1% CPU
              </span>
            </div>

            <div>
              <div className="section-heading">Companion Form</div>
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
                          `已切换主角形象：${meta.chineseName}`,
                        )
                      }
                    >
                      <CompanionCanvas
                        themeId={formId}
                        state="idle"
                        size={74}
                        eyeTracking={false}
                      />
                      <span className="companion-card-name">{meta.name}</span>
                      <span className="companion-card-sub">
                        {meta.chineseName}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                style={{
                  marginTop: 8,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span className="hint-text">
                  同时内置 WebGL2 经典流动极光球皮肤，可随时切换
                </span>
                <button
                  type="button"
                  className={`mini-btn ${config.orbThemeId === "aurora-fluid" ? "active" : ""}`}
                  onClick={() =>
                    void persistConfig(
                      { ...config, orbThemeId: "aurora-fluid" },
                      "已切换为经典 WebGL2 流动极光球",
                    )
                  }
                >
                  Aurora Fluid (WebGL2)
                </button>
              </div>
            </div>

            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">Eye Tracking · 眼神追随</span>
                    <span className="control-sub">
                      鼠标靠近桌面灵体时，3D 曲面双眼柔和跟随指针方向
                    </span>
                  </div>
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
                        `眼神追随已${behavior.eyeTracking ? "关闭" : "开启"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">
                      Audio Resonance · 声波律动
                    </span>
                    <span className="control-sub">
                      灵体光晕、声波涟漪与微弹形变实时响应麦克风 3 频段频谱
                    </span>
                  </div>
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
                        `声波律动已${behavior.audioResonance ? "关闭" : "开启"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">Output Mode · 输出策略</span>
                    <span className="control-sub">
                      语音问语音答，打字问浮窗答；办公室可一键锁定纯浮窗静音
                    </span>
                  </div>
                  <div className="segmented-control">
                    {(
                      [
                        ["smart_follow", "Smart Follow"],
                        ["voice_first", "Voice First"],
                        ["silent_hud", "Silent HUD"],
                      ] as Array<[OutputMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn ${config.outputMode === mode ? "active" : ""}`}
                        onClick={() =>
                          void persistConfig(
                            { ...config, outputMode: mode },
                            `输出模式已切换：${label}`,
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
                    <span className="control-title">Idle Sleep · 久置闭眼打盹</span>
                    <span className="control-sub">
                      闲置 5 分钟无操作后自动轻合双眼休眠，轻触立即唤醒
                    </span>
                  </div>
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
                        `久置自动打盹已${behavior.idleSleepMinutes > 0 ? "关闭" : "开启"}`,
                      )
                    }
                  />
                </div>

                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">
                      Barge-in Interruption · 毫秒级语音打断
                    </span>
                    <span className="control-sub">
                      明哥播报时只要你开口说话立即截断当前朗读，实现自然对话
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        previewPlayer.speakImmediate(
                          "你好，我是明哥。云墨小幽灵与深空黑曜星云已准备就绪。",
                          config.voiceEngine,
                        )
                      }
                    >
                      试听播报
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
                          `语音打断已${config.voiceEngine.enableBargeIn ? "关闭" : "开启"}`,
                        )
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Live Stage Preview (interactive 3D drag + 6-state tester) */}
            <div>
              <div className="section-heading">
                Live Stage Preview · 点击切换 6 态表情（可按住拖动旋转测试回弹）
              </div>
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

            {/* STT / TTS Voice API Configuration */}
            <div className="obs-card">
              <div className="control-list">
                <div className="control-row">
                  <div className="control-label-col">
                    <span className="control-title">语音识别引擎 (STT)</span>
                    <span className="control-sub">
                      零 Python 依赖，支持系统免配置或 OpenAI / 硅基流动 SenseVoice / Groq
                    </span>
                  </div>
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
                            `STT 引擎已切换：${label}`,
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
                    <span className="control-title">语音播报引擎 (TTS)</span>
                    <span className="control-sub">
                      按标点流式切句播报，压低首字延迟
                    </span>
                  </div>
                  <div className="segmented-control">
                    {(
                      [
                        ["system_speech", "系统极速朗读"],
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
                            `TTS 引擎已切换：${label}`,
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
                          "已填入硅基流动 SenseVoiceSmall",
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
                          "已填入 Groq Whisper Turbo",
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
                          ? "专用 STT Key 已存入钥匙串（留空则自动复用默认模型 Key）"
                          : "可选：专用 STT API Key（留空自动复用默认模型 Key）"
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
                        setStatusBanner("已将专用 STT Key 加密存入系统钥匙串");
                      }}
                    >
                      存入 STT Key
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
              <div>
                <h2>MCP &amp; Deterministic Skills</h2>
                <p className="panel-desc">
                  所有外部 MCP 返回内容自动包裹 &lt;untrusted_data&gt; 防提示词注入；高频流程可沉淀为 0-Token 确定性技能。
                </p>
              </div>
              <span className="status-pill-badge">
                <span className="status-dot" />
                Top-K Tool Pruning
              </span>
            </div>

            <div className="obs-card">
              <div className="control-title">挂载本地 MCP Server (stdio)</div>
              <div className="two-col-grid">
                <input
                  className="obs-input"
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="名称（如 filesystem / github）"
                />
                <input
                  className="obs-input mono"
                  value={mcpCommand}
                  onChange={(e) => setMcpCommand(e.target.value)}
                  placeholder="命令（如 npx / uvx）"
                />
              </div>
              <div className="input-action-row">
                <input
                  className="obs-input mono"
                  value={mcpArgs}
                  onChange={(e) => setMcpArgs(e.target.value)}
                  placeholder="参数（空格分隔）"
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
                      `已挂载 MCP Server：${cleanName}`,
                    );
                  }}
                >
                  添加 MCP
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
                          `已移除 MCP Server：${s.name}`,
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
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <div className="control-title">
                    Skill Caching · 0 Token 确定性回放
                  </div>
                  <div className="control-sub">
                    在画中画虚拟小窗点击「存技能」即可将高频网页步骤沉淀于此
                  </div>
                </div>
              </div>

              {skills.length === 0 ? (
                <div className="hint-text mono">
                  No cached skills yet · 在虚拟小窗打开常用站点点击「存技能」即可添加
                </div>
              ) : (
                <div className="audit-timeline">
                  {skills.map((sk) => (
                    <div key={sk.id} className="audit-line">
                      <div className="audit-line-left">
                        <span className="status-dot" />
                        <span className="audit-tool">{sk.name}</span>
                        <span className="audit-detail">
                          {sk.description} · 回放 {sk.replayCount} 次
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="mini-btn active"
                          onClick={() => {
                            void replaySkill(sk.id).then((rep) => {
                              setStatusBanner(
                                `技能回放${rep.ok ? "成功" : "失败"}：${rep.stepsExecuted ?? 0} 步 · ${rep.tokensSpent ?? 0} tok`,
                              );
                              void refreshAuditAndSkills();
                            });
                          }}
                        >
                          0-Token 回放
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
              <div>
                <h2>Security &amp; Audit</h2>
                <p className="panel-desc">
                  三色权限护栏、原始机械参数审批防伪机制与敏感应用隐私黑名单。
                </p>
              </div>
              <span className="status-pill-badge">
                <span className="status-dot" />
                Zero-Trust Guard Active
              </span>
            </div>

            <div className="obs-card">
              <div className="control-title">
                敏感应用隐私黑名单（切到前台自动闭眼暂停视觉采集）
              </div>
              <div className="input-action-row">
                <input
                  className="obs-input"
                  value={newBlacklistApp}
                  onChange={(e) => setNewBlacklistApp(e.target.value)}
                  placeholder="添加敏感应用名（如 WeChat / 招商银行 / Telegram）..."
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
                      `已将 ${val} 加入隐私黑名单`,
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
                <div>
                  <div className="control-title">
                    Action Audit Timeline · 完整安全审计流
                  </div>
                  <div className="control-sub">
                    绿点只读放行 · 黄点高危审批 · 红点规则拦截
                  </div>
                </div>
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
                      setStatusBanner(
                        "已触发安全审批演练，请查看桌面云墨小幽灵琥珀色确认卡片！",
                      );
                    }}
                  >
                    演练审批浮窗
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
                      setStatusBanner("已清空本地操作审计时间轴");
                    }}
                  >
                    清空
                  </button>
                </div>
              </div>

              {auditEntries.length === 0 ? (
                <div className="hint-text mono">
                  No audit logs yet · 点击「演练审批浮窗」即可立即体验琥珀色高危参数确认流程
                </div>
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
