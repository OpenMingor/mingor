import type { AppLanguage, OrbState } from "@mingor/shared";

export type ResolvedLocale = "zh-CN" | "en-US" | "ja-JP";

export function resolveLocale(pref?: AppLanguage | string): ResolvedLocale {
  if (pref === "zh-CN" || pref === "en-US" || pref === "ja-JP") {
    return pref;
  }
  const nav =
    typeof navigator !== "undefined" ? navigator.language.toLowerCase() : "zh";
  if (nav.startsWith("zh")) return "zh-CN";
  if (nav.startsWith("ja")) return "ja-JP";
  return "en-US";
}

export interface UiMessages {
  nav: {
    overview: string;
    models: string;
    execution: string;
    companion: string;
    mcpSkills: string;
    security: string;
    onboardingBtn: string;
  };
  overview: {
    title: string;
    currentModel: string;
    companionForm: string;
    controlMode: string;
    language: string;
    langAuto: string;
    micPerm: string;
    speechPerm: string;
    screenPerm: string;
    accessPerm: string;
    ready: string;
    onDemand: string;
    granted: string;
    optional: string;
  };
  models: {
    title: string;
    protocol: string;
    protoOpenAi: string;
    apiKeyOptional: string;
    apiKeyPlaceholderCustom: string;
    apiKeyPlaceholder: (name: string) => string;
    save: string;
    clear: string;
    test: string;
    testing: string;
    fetchModels: string;
    fetchingModels: string;
    filterModelsPlaceholder: string;
    noModelsFound: string;
    keychainBadge: string;
    localVaultBadge: string;
    keychainSaved: string;
    localVaultSaved: string;
    notConfigured: string;
    notConfiguredCustom: string;
    keylessLocal: string;
    decisionPlane: string;
    dpAuto: string;
    dpOff: string;
    tokenBudget: string;
    recentAudit: string;
    viewAll: string;
    noRecords: string;
    regionDomestic: string;
    regionLocal: string;
    regionGlobal: string;
    regionCustom: string;
    customName: string;
  };
  execution: {
    title: string;
    openPip: string;
    modeSection: string;
    autoTitle: string;
    autoDesc: string;
    hostTitle: string;
    hostDesc: string;
    virtualTitle: string;
    virtualDesc: string;
    micTrigger: string;
    orbClickTitle: string;
    orbClickSub: string;
    orbClickText: string;
    orbClickVoice: string;
    ptt: string;
    toggle: string;
    continuous: string;
    actionOverlay: string;
    actionOverlaySub: string;
    previewOverlay: string;
    shortcuts: string;
    scCommand: string;
    scVoice: string;
    scStop: string;
  };
  companion: {
    title: string;
    formSection: string;
    auroraSkin: string;
    floatingSize: string;
    sizePresets: [string, string, string, string];
    eyeTracking: string;
    audioResonance: string;
    outputMode: string;
    smartFollow: string;
    voiceFirst: string;
    silentHud: string;
    hudDisplayMode: string;
    hudAmbientCanvas: string;
    hudCompactBubble: string;
    ambientSpeakByDefault: string;
    idleSleep: string;
    bargeIn: string;
    previewSpeak: string;
    previewPhrase: string;
    livePreview: string;
    moodLabels: Record<OrbState, string>;
    sttEngine: string;
    ttsEngine: string;
    sttSystem: string;
    ttsSystem: string;
    sttKeyConfigured: string;
    sttKeyPlaceholder: string;
    ttsKeyConfigured: string;
    ttsKeyPlaceholder: string;
  };
  stage: {
    hardConfirmTitle: string;
    pinHint: string;
    followUpPlaceholder: string;
  };
  mcp: {
    title: string;
    serverTitle: string;
    namePlaceholder: string;
    cmdPlaceholder: string;
    argsPlaceholder: string;
    add: string;
    skillsTitle: string;
    noSkills: string;
    replay: string;
    remove: string;
  };
  security: {
    title: string;
    permissionsTitle: string;
    allGranted: string;
    missingCount: (n: number) => string;
    granted: string;
    notGranted: string;
    osDefaultReady: string;
    openSettings: string;
    recheck: string;
    micPurpose: string;
    speechPurpose: string;
    screenPurpose: string;
    accessPurpose: string;
    grantTip: string;
    approvalPolicyTitle: string;
    approvalPolicySub: string;
    approvalAlwaysAsk: string;
    approvalAutoAllow: string;
    secretStorageTitle: string;
    secretStorageSub: string;
    secretLocalEncrypted: string;
    secretSystemKeychain: string;
    blacklistTitle: string;
    blacklistPlaceholder: string;
    add: string;
    auditTitle: string;
    drillApproval: string;
    refresh: string;
    clear: string;
    noAudit: string;
  };
  onboarding: {
    title: (step: number) => string;
    skip: string;
    prev: string;
    next: string;
    saveAndTest: string;
    checkConn: string;
    checking: string;
    clickToFinish: string;
    officeTitle: string;
    officeDesc: string;
    balancedTitle: string;
    balancedDesc: string;
    voiceTitle: string;
    voiceDesc: string;
  };
  orb: {
    approvalBadge: string;
    deny: string;
    approve: string;
    pin: string;
    unpin: string;
    copy: string;
    close: string;
    dockMicStart: string;
    dockMicStop: string;
    dockCommand: string;
    dockPip: string;
    dockSettings: string;
    dockStop: string;
    ctxForm: string;
    ctxClickToText: string;
    ctxClickToVoice: string;
    ctxSilentOn: string;
    ctxSilentOff: string;
    ctxPrivacyOn: string;
    ctxPrivacyOff: string;
    ctxSettings: string;
    listeningHint: string;
    capturingAutoStopHint: string;
    steeringListeningHint: string;
    steeredLabel: (text: string) => string;
    abortedLabel: string;
    privacyLockedTitle: string;
    privacyLockedBody: string;
    silentEnabledBody: string;
    smartFollowBody: string;
    privacyOnBody: string;
    privacyOffBody: string;
    nativeAudioReadyTitle: string;
    nativeAudioReadyBody: (secs: string) => string;
    voiceTipTitle: string;
    tooltip: string;
    tooltipVoicePrimary: string;
    finishVoice: string;
    cancelVoice: string;
    thinkingLabel: string;
    actingLabel: string;
    stepsCompleted: (n: number) => string;
    expandTrace: string;
    collapseTrace: string;
    quickReply: string;
    inlineReplyPlaceholder: string;
    fixOpenModels: string;
    fixOpenSecurity: string;
  };
  commandBar: {
    placeholder: string;
    steerPlaceholder: string;
    defaultMode: string;
    modeAuto: string;
    modeHost: string;
    modeVirtual: string;
    cycleModeHint: string;
    targetLocked: string;
    multiStep: string;
    singleStep: string;
    send: string;
    steerSend: string;
    voiceBtn: string;
    switchToVoice: string;
    sending: string;
    close: string;
  };
  pip: {
    titleClosed: string;
    titleRunning: string;
    titleTakeover: string;
    takeOver: string;
    handBack: string;
    domPrune: string;
    saveSkill: string;
    hide: string;
    close: string;
    start: string;
    go: string;
    urlPlaceholder: string;
    readyTitle: string;
    readyDesc: string;
    backToView: string;
  };
}

const ZH_CN: UiMessages = {
  nav: {
    overview: "概览",
    models: "模型与路由",
    execution: "操控与小窗",
    companion: "语音与灵体",
    mcpSkills: "MCP 与技能",
    security: "安全与隐私",
    onboardingBtn: "初始化引导",
  },
  overview: {
    title: "概览",
    currentModel: "当前模型",
    companionForm: "灵体形象",
    controlMode: "操控模式",
    language: "界面语言",
    langAuto: "跟随系统",
    micPerm: "麦克风权限",
    speechPerm: "语音识别权限",
    screenPerm: "屏幕录制权限",
    accessPerm: "辅助功能权限",
    ready: "已就绪",
    onDemand: "按需授权",
    granted: "已授权",
    optional: "可选",
  },
  models: {
    title: "模型与路由",
    protocol: "接口协议",
    protoOpenAi: "OpenAI 兼容",
    apiKeyOptional: "API Key（可选）",
    apiKeyPlaceholderCustom: "输入 API Key（无鉴权接口可留空）",
    apiKeyPlaceholder: (name) => `输入 ${name} API Key`,
    save: "保存",
    clear: "清除",
    test: "测试",
    testing: "测速中...",
    fetchModels: "获取列表",
    fetchingModels: "拉取中...",
    filterModelsPlaceholder: "筛选模型 ID...",
    noModelsFound: "未返回可用模型",
    keychainBadge: "系统钥匙串",
    localVaultBadge: "本地加密库",
    keychainSaved: "已加密存入系统钥匙串",
    localVaultSaved: "已加密保存至本地保险库",
    notConfigured: "未配置",
    notConfiguredCustom: "未配置（无鉴权接口可留空）",
    keylessLocal: "免 Key",
    decisionPlane: "DecisionPlane 路由",
    dpAuto: "自动",
    dpOff: "关闭",
    tokenBudget: "Token 预算",
    recentAudit: "最近审计日志",
    viewAll: "全部 →",
    noRecords: "暂无记录",
    regionDomestic: "国内",
    regionLocal: "本地",
    regionGlobal: "国际",
    regionCustom: "自配",
    customName: "自定义",
  },
  execution: {
    title: "操控与小窗",
    openPip: "打开小窗",
    modeSection: "执行模式",
    autoTitle: "自动切换",
    autoDesc: "智能分流本机与小窗",
    hostTitle: "仅本机原生",
    hostDesc: "直接操控当前桌面",
    virtualTitle: "仅虚拟小窗",
    virtualDesc: "后台隔离，不抢鼠标",
    micTrigger: "键盘热键语音 (⌥Space)",
    orbClickTitle: "单击灵体默认打开",
    orbClickSub: "双击自动切换另一种方式，两者完全隔离不冲突",
    orbClickText: "文字指令窗",
    orbClickVoice: "语音对话",
    ptt: "按住说话",
    toggle: "单击开关",
    continuous: "全双工",
    actionOverlay: "屏幕操作标注",
    actionOverlaySub: "全屏鼠标穿透光环、点击波纹与键帽实时提示",
    previewOverlay: "演示标注",
    shortcuts: "全局快捷键",
    scCommand: "⌘⇧Space 指令",
    scVoice: "⌥Space 语音",
    scStop: "2×ESC 急停",
  },
  companion: {
    title: "语音与灵体",
    formSection: "灵体形态",
    auroraSkin: "流动极光球 (WebGL2)",
    floatingSize: "悬浮大小",
    sizePresets: ["小", "中", "大", "超大"],
    eyeTracking: "眼神追随",
    audioResonance: "声波律动",
    outputMode: "输出模式",
    smartFollow: "智能跟随",
    voiceFirst: "语音优先",
    silentHud: "纯浮窗静音",
    hudDisplayMode: "呈现形态",
    hudAmbientCanvas: "全屏空间画布",
    hudCompactBubble: "灵体紧凑气泡",
    ambientSpeakByDefault: "画布同步语音播报",
    idleSleep: "久置闭眼打盹 (5m)",
    bargeIn: "语音打断 (Barge-in)",
    previewSpeak: "试听",
    previewPhrase: "你好，我是明哥。",
    livePreview: "实时预览",
    moodLabels: {
      idle: "待机",
      listening: "聆听",
      thinking: "思考",
      acting: "执行",
      waiting_approval: "审批",
      privacy_locked: "休眠",
    },
    sttEngine: "语音识别 (STT)",
    ttsEngine: "语音播报 (TTS)",
    sttSystem: "系统免配置",
    ttsSystem: "系统朗读",
    sttKeyConfigured: "专用 STT Key 已配置",
    sttKeyPlaceholder: "可选：专用 STT API Key",
    ttsKeyConfigured: "专用 TTS Key 已配置",
    ttsKeyPlaceholder: "可选：专用 TTS Key（本地服务可留空）",
  },
  stage: {
    hardConfirmTitle: "不可逆外发操作 · 硬确认",
    pinHint: "固定常驻（暂停自动消失）",
    followUpPlaceholder: "继续对话或追问，回车发送…",
  },
  mcp: {
    title: "MCP 与技能",
    serverTitle: "MCP 服务 (stdio)",
    namePlaceholder: "名称 (如 filesystem)",
    cmdPlaceholder: "命令 (如 npx)",
    argsPlaceholder: "参数",
    add: "添加",
    skillsTitle: "技能缓存 (0-Token)",
    noSkills: "暂无已存技能",
    replay: "回放",
    remove: "删除",
  },
  security: {
    title: "安全与隐私",
    permissionsTitle: "系统权限",
    allGranted: "全部就绪",
    missingCount: (n) => `待授权 ${n} 项`,
    granted: "已授权",
    notGranted: "未授权",
    osDefaultReady: "系统默认就绪",
    openSettings: "去设置 ↗",
    recheck: "重新检测",
    micPurpose: "实时语音输入",
    speechPurpose: "系统免配置离线转写",
    screenPurpose: "窗口标题与看屏",
    accessPurpose: "本机软件操控",
    grantTip: "勾完屏幕录制需重启应用生效；开发态请勾选启动它的终端/IDE。",
    approvalPolicyTitle: "操控审批策略",
    approvalPolicySub: "常规点击/输入/快捷键弹窗控制（红灯高危指令仍强制拦截）",
    approvalAlwaysAsk: "每次询问",
    approvalAutoAllow: "总是允许",
    secretStorageTitle: "密钥存储方式",
    secretStorageSub: "默认本地加密保险库零系统弹窗，仅本机账户可读",
    secretLocalEncrypted: "本地加密库 (免弹窗)",
    secretSystemKeychain: "系统钥匙串",
    blacklistTitle: "隐私黑名单",
    blacklistPlaceholder: "应用名 (如 WeChat / 1Password)",
    add: "添加",
    auditTitle: "操作审计",
    drillApproval: "演练审批",
    refresh: "刷新",
    clear: "清空",
    noAudit: "暂无审计记录",
  },
  onboarding: {
    title: (step) => `初始化引导 (${step}/3)`,
    skip: "跳过",
    prev: "← 上一步",
    next: "下一步 →",
    saveAndTest: "保存并测试",
    checkConn: "检测连接",
    checking: "检测中...",
    clickToFinish: "点击预设完成",
    officeTitle: "办公静音",
    officeDesc: "浮窗静音 · 虚拟小窗 · Eco",
    balancedTitle: "全能均衡",
    balancedDesc: "智能跟随 · 自动切换 · Balanced",
    voiceTitle: "沉浸语音",
    voiceDesc: "语音优先 · 全双工 · 自动切换",
  },
  orb: {
    approvalBadge: "高危参数审批",
    deny: "拒绝",
    approve: "放行",
    pin: "固定气泡",
    unpin: "取消固定",
    copy: "复制",
    close: "关闭气泡",
    dockMicStart: "实时语音 (Alt+Space)",
    dockMicStop: "停止语音",
    dockCommand: "快捷指令 (Cmd/Ctrl+Shift+Space)",
    dockPip: "画中画虚拟浏览器",
    dockSettings: "设置中心",
    dockStop: "硬件急停 (2×ESC)",
    ctxForm: "灵体形态",
    ctxClickToText: "单击灵体改用文字指令",
    ctxClickToVoice: "单击灵体改用语音对话",
    ctxSilentOn: "切换纯浮窗静音",
    ctxSilentOff: "恢复智能语音跟随",
    ctxPrivacyOn: "隐私暂停（闭眼休眠）",
    ctxPrivacyOff: "解除隐私休眠",
    ctxSettings: "打开设置中心...",
    listeningHint: "请说话，说完停顿自动发送...",
    capturingAutoStopHint: "收音中（停顿自动发送）...",
    steeringListeningHint: "正在听取插话指令（可说新方向或「停下」）...",
    steeredLabel: (txt) => `↪ 已插话转向：${txt}`,
    abortedLabel: "⏹ 已按指令中止",
    privacyLockedTitle: "隐私暂停中",
    privacyLockedBody: "右键灵体可随时解除隐私锁定。",
    silentEnabledBody: "已切换为「纯浮窗静音模式」。",
    smartFollowBody: "已恢复「智能跟随输出模式」。",
    privacyOnBody: "已进入隐私闭眼休眠，暂停感知。",
    privacyOffBody: "已恢复常规待机状态。",
    nativeAudioReadyTitle: "原生麦克风就绪",
    nativeAudioReadyBody: (secs) =>
      `✓ 原生麦克风与声波律动采集正常（已录 ${secs}s 16kHz WAV）。\n打开「设置 → 语音与灵体」，将 STT 切为 OpenAI / 硅基流动 SenseVoice / Groq 即可全链路语音对话。`,
    voiceTipTitle: "语音提示",
    tooltip: "单击文字输入 · 双击语音对话 · 拖动移动 · 右键菜单",
    tooltipVoicePrimary: "单击语音对话 · 双击文字输入 · 拖动移动 · 右键菜单",
    finishVoice: "完成并发送语音",
    cancelVoice: "取消本次录音",
    thinkingLabel: "正在思考...",
    actingLabel: "正在执行...",
    stepsCompleted: (n) => `执行过程 (${n} 步)`,
    expandTrace: "展开完整过程",
    collapseTrace: "收起为单行",
    quickReply: "继续回复",
    inlineReplyPlaceholder: "直接追问或回复，回车发送...",
    fixOpenModels: "打开模型与密钥设置 →",
    fixOpenSecurity: "打开安全与权限授权 →",
  },
  commandBar: {
    placeholder: "输入指令或直接粘贴截图...（回车发送，Shift+回车换行）",
    steerPlaceholder: "任务执行中 — 输入可实时插话转向，或输入「停下」立即中止...",
    defaultMode: "默认",
    modeAuto: "自动模式",
    modeHost: "仅本机",
    modeVirtual: "仅小窗",
    cycleModeHint: "点击切换本轮执行范围（也支持 /host、/virtual）",
    targetLocked: "隐私保护中",
    multiStep: "✓ 强制多步",
    singleStep: "⚡ 智能执行",
    send: "发送 ↵",
    steerSend: "↪ 插话转向 ↵",
    voiceBtn: "语音",
    switchToVoice: "切换为语音输入 (Alt+Space)",
    sending: "发送中...",
    close: "关闭 (ESC)",
  },
  pip: {
    titleClosed: "虚拟浏览器",
    titleRunning: "虚拟浏览器 · AI 运行中",
    titleTakeover: "虚拟浏览器 · 人工接管中",
    takeOver: "接管",
    handBack: "交回 AI",
    domPrune: "DOM 剪枝",
    saveSkill: "存技能",
    hide: "隐藏",
    close: "关闭",
    start: "启动",
    go: "前往",
    urlPlaceholder: "输入网址 (如 https://github.com/trending)...",
    readyTitle: "画中画虚拟工作区已就绪",
    readyDesc: "复用本机 Chrome/Edge 隔离运行，不抢占主屏鼠标。",
    backToView: "返回画面",
  },
};

const EN_US: UiMessages = {
  nav: {
    overview: "Overview",
    models: "Models & Router",
    execution: "Execution & PiP",
    companion: "Voice & Companion",
    mcpSkills: "MCP & Skills",
    security: "Security & Privacy",
    onboardingBtn: "Setup Wizard",
  },
  overview: {
    title: "Overview",
    currentModel: "Active Model",
    companionForm: "Companion",
    controlMode: "Control Mode",
    language: "Language",
    langAuto: "Auto",
    micPerm: "Microphone",
    speechPerm: "Speech Recognition",
    screenPerm: "Screen Recording",
    accessPerm: "Accessibility",
    ready: "Ready",
    onDemand: "On Demand",
    granted: "Granted",
    optional: "Optional",
  },
  models: {
    title: "Models & Router",
    protocol: "Protocol",
    protoOpenAi: "OpenAI Compatible",
    apiKeyOptional: "API Key (Optional)",
    apiKeyPlaceholderCustom: "API Key (optional for keyless endpoints)",
    apiKeyPlaceholder: (name) => `Enter ${name} API Key`,
    save: "Save",
    clear: "Clear",
    test: "Test",
    testing: "Testing...",
    fetchModels: "Fetch",
    fetchingModels: "Fetching...",
    filterModelsPlaceholder: "Filter model ID...",
    noModelsFound: "No models returned",
    keychainBadge: "Keychain",
    localVaultBadge: "Local Vault",
    keychainSaved: "Encrypted in Keychain",
    localVaultSaved: "Encrypted in Local Vault",
    notConfigured: "Not configured",
    notConfiguredCustom: "Optional (keyless allowed)",
    keylessLocal: "Keyless",
    decisionPlane: "DecisionPlane",
    dpAuto: "Auto",
    dpOff: "Off",
    tokenBudget: "Token Budget",
    recentAudit: "Recent Audit",
    viewAll: "All →",
    noRecords: "No records",
    regionDomestic: "CN",
    regionLocal: "Local",
    regionGlobal: "Global",
    regionCustom: "Custom",
    customName: "Custom",
  },
  execution: {
    title: "Execution & PiP",
    openPip: "Open PiP",
    modeSection: "Execution Mode",
    autoTitle: "Auto Switch",
    autoDesc: "Route native & virtual automatically",
    hostTitle: "Host Native",
    hostDesc: "Control local desktop directly",
    virtualTitle: "Virtual Stage PiP",
    virtualDesc: "Isolated browser, never steals cursor",
    micTrigger: "Voice Hotkey (⌥Space)",
    orbClickTitle: "Single-Click Companion",
    orbClickSub: "Double-click opens the other mode with zero overlap",
    orbClickText: "Text Command Bar",
    orbClickVoice: "Voice Chat",
    ptt: "Push-to-Talk",
    toggle: "Toggle",
    continuous: "Continuous",
    actionOverlay: "Action Screen Overlay",
    actionOverlaySub: "Click-through click ripples, keycaps, and edge glow",
    previewOverlay: "Preview",
    shortcuts: "Global Hotkeys",
    scCommand: "⌘⇧Space Command",
    scVoice: "⌥Space Voice",
    scStop: "2×ESC Stop",
  },
  companion: {
    title: "Voice & Companion",
    formSection: "Companion Form",
    auroraSkin: "Aurora Fluid (WebGL2)",
    floatingSize: "Floating Size",
    sizePresets: ["S", "M", "L", "XL"],
    eyeTracking: "Eye Tracking",
    audioResonance: "Audio Resonance",
    outputMode: "Output Mode",
    smartFollow: "Smart Follow",
    voiceFirst: "Voice First",
    silentHud: "Silent HUD",
    hudDisplayMode: "Display Style",
    hudAmbientCanvas: "Ambient Canvas",
    hudCompactBubble: "Compact Bubble",
    ambientSpeakByDefault: "Speak on Canvas",
    idleSleep: "Idle Sleep (5m)",
    bargeIn: "Barge-in Interruption",
    previewSpeak: "Test Voice",
    previewPhrase: "Hello, I am Mingor.",
    livePreview: "Live Preview",
    moodLabels: {
      idle: "Idle",
      listening: "Listening",
      thinking: "Thinking",
      acting: "Acting",
      waiting_approval: "Approval",
      privacy_locked: "Sleep",
    },
    sttEngine: "Speech-to-Text (STT)",
    ttsEngine: "Text-to-Speech (TTS)",
    sttSystem: "System",
    ttsSystem: "System",
    sttKeyConfigured: "Dedicated STT Key saved",
    sttKeyPlaceholder: "Optional: Dedicated STT API Key",
    ttsKeyConfigured: "Dedicated TTS Key saved",
    ttsKeyPlaceholder: "Optional: Dedicated TTS Key (blank for local)",
  },
  stage: {
    hardConfirmTitle: "Irreversible External Action · Hard Confirm",
    pinHint: "Pin to keep visible",
    followUpPlaceholder: "Continue conversation, press Enter…",
  },
  mcp: {
    title: "MCP & Skills",
    serverTitle: "MCP Server (stdio)",
    namePlaceholder: "Name (e.g. filesystem)",
    cmdPlaceholder: "Command (e.g. npx)",
    argsPlaceholder: "Args",
    add: "Add",
    skillsTitle: "Cached Skills (0-Token)",
    noSkills: "No cached skills",
    replay: "Replay",
    remove: "Delete",
  },
  security: {
    title: "Security & Privacy",
    permissionsTitle: "System Permissions",
    allGranted: "All Ready",
    missingCount: (n) => `${n} Required`,
    granted: "Granted",
    notGranted: "Not Granted",
    osDefaultReady: "OS Ready",
    openSettings: "Open Settings ↗",
    recheck: "Recheck",
    micPurpose: "Live voice input",
    speechPurpose: "Zero-config OS offline transcription",
    screenPurpose: "Window titles & screen view",
    accessPurpose: "Native app control",
    grantTip: "Screen Recording takes effect after relaunch; in dev mode also grant your terminal/IDE.",
    approvalPolicyTitle: "Action Approval",
    approvalPolicySub: "Routine click/type/hotkey prompt policy (red-line rules still block)",
    approvalAlwaysAsk: "Always Ask",
    approvalAutoAllow: "Always Allow",
    secretStorageTitle: "Secret Storage",
    secretStorageSub: "Zero-prompt encrypted local vault bound to this device/account",
    secretLocalEncrypted: "Local Vault (No Prompt)",
    secretSystemKeychain: "System Keychain",
    blacklistTitle: "Privacy Blacklist",
    blacklistPlaceholder: "App name (e.g. 1Password)",
    add: "Add",
    auditTitle: "Action Audit",
    drillApproval: "Test Approval",
    refresh: "Refresh",
    clear: "Clear",
    noAudit: "No audit logs",
  },
  onboarding: {
    title: (step) => `Setup (${step}/3)`,
    skip: "Skip",
    prev: "← Back",
    next: "Next →",
    saveAndTest: "Save & Test",
    checkConn: "Check",
    checking: "Checking...",
    clickToFinish: "Pick a preset to finish",
    officeTitle: "Quiet Office",
    officeDesc: "Silent HUD · Virtual PiP · Eco",
    balancedTitle: "Balanced",
    balancedDesc: "Smart Follow · Auto · Balanced",
    voiceTitle: "Voice First",
    voiceDesc: "Voice First · Continuous · Auto",
  },
  orb: {
    approvalBadge: "Approval Required",
    deny: "Deny",
    approve: "Approve",
    pin: "Pin",
    unpin: "Unpin",
    copy: "Copy",
    close: "Close",
    dockMicStart: "Voice (Alt+Space)",
    dockMicStop: "Stop Voice",
    dockCommand: "Command Bar (Cmd/Ctrl+Shift+Space)",
    dockPip: "Virtual Browser PiP",
    dockSettings: "Settings",
    dockStop: "Emergency Stop (2×ESC)",
    ctxForm: "Companion Form",
    ctxClickToText: "Click Companion → Text Bar",
    ctxClickToVoice: "Click Companion → Voice",
    ctxSilentOn: "Switch to Silent HUD",
    ctxSilentOff: "Restore Smart Follow",
    ctxPrivacyOn: "Privacy Sleep",
    ctxPrivacyOff: "Unlock Privacy",
    ctxSettings: "Open Settings...",
    listeningHint: "Speak now — auto-sends on pause...",
    capturingAutoStopHint: "Capturing speech (pause to send)...",
    steeringListeningHint: "Listening for steering (say new goal or 'stop')...",
    steeredLabel: (txt) => `↪ Steered: ${txt}`,
    abortedLabel: "⏹ Stopped by instruction",
    privacyLockedTitle: "Privacy Locked",
    privacyLockedBody: "Right-click companion to unlock.",
    silentEnabledBody: "Switched to Silent HUD mode.",
    smartFollowBody: "Restored Smart Follow output.",
    privacyOnBody: "Privacy sleep enabled.",
    privacyOffBody: "Returned to Idle.",
    nativeAudioReadyTitle: "Native Mic Ready",
    nativeAudioReadyBody: (secs) =>
      `✓ Native mic & spectrum verified (${secs}s 16kHz WAV).\nOpen Settings → Voice & Companion and switch STT to OpenAI / SenseVoice / Groq for full voice chat.`,
    voiceTipTitle: "Voice Notice",
    tooltip: "Click for text · Double-click for voice · Drag to move · Right-click menu",
    tooltipVoicePrimary: "Click for voice · Double-click for text · Drag to move · Right-click menu",
    finishVoice: "Finish & send voice",
    cancelVoice: "Cancel recording",
    thinkingLabel: "Thinking...",
    actingLabel: "Executing...",
    stepsCompleted: (n) => `Trace (${n} steps)`,
    expandTrace: "Expand trace",
    collapseTrace: "Collapse",
    quickReply: "Reply",
    inlineReplyPlaceholder: "Reply or follow up... (Enter)",
    fixOpenModels: "Open Model & Key Settings →",
    fixOpenSecurity: "Open Permissions Settings →",
  },
  commandBar: {
    placeholder: "Ask Mingor or paste a screenshot... (Enter to send)",
    steerPlaceholder: "Task running — type to steer live or say 'stop' to abort...",
    defaultMode: "Default",
    modeAuto: "Auto",
    modeHost: "Host Only",
    modeVirtual: "Virtual PiP",
    cycleModeHint: "Click to cycle execution scope (/host, /virtual)",
    targetLocked: "Privacy Locked",
    multiStep: "✓ Force Multi-Step",
    singleStep: "⚡ Smart Auto",
    send: "Send ↵",
    steerSend: "↪ Steer ↵",
    voiceBtn: "Voice",
    switchToVoice: "Switch to voice input (Alt+Space)",
    sending: "Sending...",
    close: "Close (ESC)",
  },
  pip: {
    titleClosed: "Virtual Browser",
    titleRunning: "Virtual Browser · Agent Running",
    titleTakeover: "Virtual Browser · Take Over",
    takeOver: "Take Over",
    handBack: "Hand Back",
    domPrune: "DOM Tree",
    saveSkill: "Save Skill",
    hide: "Hide",
    close: "Close",
    start: "Start",
    go: "Go",
    urlPlaceholder: "Enter URL (e.g. https://github.com/trending)...",
    readyTitle: "Virtual Stage Ready",
    readyDesc: "Isolated Chrome/Edge browser that never steals your cursor.",
    backToView: "Live View",
  },
};

const JA_JP: UiMessages = {
  nav: {
    overview: "概要",
    models: "モデルとルーティング",
    execution: "操作と仮想ウィンドウ",
    companion: "音声とコンパニオン",
    mcpSkills: "MCP とスキル",
    security: "セキュリティとプライバシー",
    onboardingBtn: "初期設定",
  },
  overview: {
    title: "概要",
    currentModel: "使用中のモデル",
    companionForm: "コンパニオン",
    controlMode: "操作モード",
    language: "表示言語",
    langAuto: "自動",
    micPerm: "マイク権限",
    speechPerm: "音声認識権限",
    screenPerm: "画面収録",
    accessPerm: "アクセシビリティ",
    ready: "準備完了",
    onDemand: "必要時許可",
    granted: "許可済み",
    optional: "任意",
  },
  models: {
    title: "モデルとルーティング",
    protocol: "プロトコル",
    protoOpenAi: "OpenAI 互換",
    apiKeyOptional: "API Key（任意）",
    apiKeyPlaceholderCustom: "API Key（認証不要なら空欄可）",
    apiKeyPlaceholder: (name) => `${name} API Key を入力`,
    save: "保存",
    clear: "削除",
    test: "テスト",
    testing: "テスト中...",
    fetchModels: "一覧取得",
    fetchingModels: "取得中...",
    filterModelsPlaceholder: "モデル ID で絞り込み...",
    noModelsFound: "モデルが見つかりません",
    keychainBadge: "キーチェーン",
    localVaultBadge: "ローカル暗号化",
    keychainSaved: "キーチェーン保存済み",
    localVaultSaved: "ローカル暗号化保存済み",
    notConfigured: "未設定",
    notConfiguredCustom: "未設定（認証不要なら空欄可）",
    keylessLocal: "キー不要",
    decisionPlane: "DecisionPlane",
    dpAuto: "自動",
    dpOff: "オフ",
    tokenBudget: "トークン予算",
    recentAudit: "最近の監査ログ",
    viewAll: "すべて →",
    noRecords: "記録なし",
    regionDomestic: "中国",
    regionLocal: "ローカル",
    regionGlobal: "グローバル",
    regionCustom: "カスタム",
    customName: "カスタム",
  },
  execution: {
    title: "操作と仮想ウィンドウ",
    openPip: "PiP を開く",
    modeSection: "実行モード",
    autoTitle: "自動切替",
    autoDesc: "ネイティブと仮想を自動選択",
    hostTitle: "ホストネイティブ",
    hostDesc: "デスクトップを直接操作",
    virtualTitle: "仮想ステージ PiP",
    virtualDesc: "マウスを奪わず独立実行",
    micTrigger: "音声ホットキー (⌥Space)",
    orbClickTitle: "クリック時の動作",
    orbClickSub: "ダブルクリックでもう一方を起動（競合なし）",
    orbClickText: "テキスト入力",
    orbClickVoice: "音声対話",
    ptt: "長押し通話",
    toggle: "クリック切替",
    continuous: "常時対話",
    actionOverlay: "画面操作オーバーレイ",
    actionOverlaySub: "クリック透過の波紋・キーキャップ・エッジ発光表示",
    previewOverlay: "プレビュー",
    shortcuts: "ショートカット",
    scCommand: "⌘⇧Space コマンド",
    scVoice: "⌥Space 音声",
    scStop: "2×ESC 緊急停止",
  },
  companion: {
    title: "音声とコンパニオン",
    formSection: "外観スタイル",
    auroraSkin: "Aurora Fluid (WebGL2)",
    floatingSize: "表示サイズ",
    sizePresets: ["小", "中", "大", "特大"],
    eyeTracking: "視線追従",
    audioResonance: "音声波紋連動",
    outputMode: "出力モード",
    smartFollow: "スマート追従",
    voiceFirst: "音声優先",
    silentHud: "静音 HUD",
    hudDisplayMode: "表示スタイル",
    hudAmbientCanvas: "空間キャンバス",
    hudCompactBubble: "コンパクト吹き出し",
    ambientSpeakByDefault: "キャンバス音声読み上げ",
    idleSleep: "待機スリープ (5分)",
    bargeIn: "割り込み発話",
    previewSpeak: "試聴",
    previewPhrase: "こんにちは、Mingor です。",
    livePreview: "ライブプレビュー",
    moodLabels: {
      idle: "待機",
      listening: "聴取",
      thinking: "思考",
      acting: "実行",
      waiting_approval: "承認",
      privacy_locked: "休止",
    },
    sttEngine: "音声認識 (STT)",
    ttsEngine: "音声合成 (TTS)",
    sttSystem: "システム",
    ttsSystem: "システム",
    sttKeyConfigured: "専用 STT キー保存済み",
    sttKeyPlaceholder: "任意：専用 STT API Key",
    ttsKeyConfigured: "専用 TTS キー保存済み",
    ttsKeyPlaceholder: "任意：専用 TTS API Key（ローカルは空欄）",
  },
  stage: {
    hardConfirmTitle: "外部送信・削除操作 · 必須確認",
    pinHint: "ピン留め（自動消去を停止）",
    followUpPlaceholder: "続けて入力、Enter で送信…",
  },
  mcp: {
    title: "MCP とスキル",
    serverTitle: "MCP サーバー (stdio)",
    namePlaceholder: "名前 (例: filesystem)",
    cmdPlaceholder: "コマンド (例: npx)",
    argsPlaceholder: "引数",
    add: "追加",
    skillsTitle: "スキルキャッシュ (0-Token)",
    noSkills: "保存済みスキルなし",
    replay: "再生",
    remove: "削除",
  },
  security: {
    title: "セキュリティとプライバシー",
    permissionsTitle: "システム権限",
    allGranted: "すべて許可済み",
    missingCount: (n) => `未許可 ${n} 件`,
    granted: "許可済み",
    notGranted: "未許可",
    osDefaultReady: "OS 標準で有効",
    openSettings: "設定を開く ↗",
    recheck: "再確認",
    micPurpose: "リアルタイム音声入力",
    speechPurpose: "OS 標準オフライン文字起こし",
    screenPurpose: "ウィンドウ取得と画面確認",
    accessPurpose: "ネイティブアプリ操作",
    grantTip: "画面収録は再起動後に反映されます。開発時は起動元のターミナル/IDEも許可してください。",
    approvalPolicyTitle: "操作の承認ポリシー",
    approvalPolicySub: "通常操作の承認ポップアップ設定（危険コマンドは常にブロック）",
    approvalAlwaysAsk: "毎回確認",
    approvalAutoAllow: "常に許可",
    secretStorageTitle: "キー保管方式",
    secretStorageSub: "既定のローカル暗号化ボールトはポップアップなしで安全に保管",
    secretLocalEncrypted: "ローカル暗号化 (推奨)",
    secretSystemKeychain: "システムキーチェーン",
    blacklistTitle: "プライバシー保護対象",
    blacklistPlaceholder: "アプリ名 (例: 1Password)",
    add: "追加",
    auditTitle: "操作監査ログ",
    drillApproval: "承認テスト",
    refresh: "更新",
    clear: "消去",
    noAudit: "監査ログなし",
  },
  onboarding: {
    title: (step) => `初期設定 (${step}/3)`,
    skip: "スキップ",
    prev: "← 戻る",
    next: "次へ →",
    saveAndTest: "保存してテスト",
    checkConn: "接続確認",
    checking: "確認中...",
    clickToFinish: "プリセットを選択して完了",
    officeTitle: "静音オフィス",
    officeDesc: "静音 HUD · 仮想 PiP · Eco",
    balancedTitle: "バランス",
    balancedDesc: "スマート追従 · 自動 · Balanced",
    voiceTitle: "音声中心",
    voiceDesc: "音声優先 · 常時対話 · 自動",
  },
  orb: {
    approvalBadge: "操作承認",
    deny: "拒否",
    approve: "許可",
    pin: "固定",
    unpin: "固定解除",
    copy: "コピー",
    close: "閉じる",
    dockMicStart: "音声入力 (Alt+Space)",
    dockMicStop: "停止",
    dockCommand: "コマンドバー (Cmd/Ctrl+Shift+Space)",
    dockPip: "仮想ブラウザ PiP",
    dockSettings: "設定",
    dockStop: "緊急停止 (2×ESC)",
    ctxForm: "外観切替",
    ctxClickToText: "クリックをテキスト入力へ",
    ctxClickToVoice: "クリックを音声対話へ",
    ctxSilentOn: "静音 HUD に切替",
    ctxSilentOff: "スマート追従に戻す",
    ctxPrivacyOn: "プライバシースリープ",
    ctxPrivacyOff: "プライバシー解除",
    ctxSettings: "設定を開く...",
    listeningHint: "話してください（話し終えると自動送信）...",
    capturingAutoStopHint: "音声を収音中（無音で自動送信）...",
    steeringListeningHint: "割り込み指示を聴取中（変更内容や「止めて」）...",
    steeredLabel: (txt) => `↪ 軌道修正：${txt}`,
    abortedLabel: "⏹ 指示により中断",
    privacyLockedTitle: "プライバシー保護中",
    privacyLockedBody: "右クリックでいつでも解除できます。",
    silentEnabledBody: "静音 HUD モードに切り替えました。",
    smartFollowBody: "スマート追従に戻しました。",
    privacyOnBody: "スリープ状態にしました。",
    privacyOffBody: "待機状態に戻りました。",
    nativeAudioReadyTitle: "ネイティブマイク準備完了",
    nativeAudioReadyBody: (secs) =>
      `✓ ネイティブマイク収音OK（${secs}秒 16kHz WAV）。\n「設定 → 音声とコンパニオン」で STT を OpenAI / SenseVoice / Groq に切り替えると音声対話が使えます。`,
    voiceTipTitle: "音声通知",
    tooltip: "クリックで入力 · ダブルクリックで音声 · ドラッグで移動 · 右クリック",
    tooltipVoicePrimary: "クリックで音声 · ダブルクリックで入力 · ドラッグで移動 · 右クリック",
    finishVoice: "録音終了して送信",
    cancelVoice: "録音をキャンセル",
    thinkingLabel: "思考中...",
    actingLabel: "実行中...",
    stepsCompleted: (n) => `実行ログ (${n} 件)`,
    expandTrace: "詳細を展開",
    collapseTrace: "1行に折りたたむ",
    quickReply: "続けて指示",
    inlineReplyPlaceholder: "続けて返信・質問... (Enter)",
    fixOpenModels: "モデル・キー設定を開く →",
    fixOpenSecurity: "権限設定を開く →",
  },
  commandBar: {
    placeholder: "指示を入力または画像を貼り付け... (Enter で送信)",
    steerPlaceholder: "実行中 — 入力して即座に軌道修正、または「止めて」で中断...",
    defaultMode: "標準",
    modeAuto: "自動",
    modeHost: "ローカルのみ",
    modeVirtual: "仮想 PiP",
    cycleModeHint: "クリックで実行範囲を切替 (/host, /virtual)",
    targetLocked: "プライバシー保護",
    multiStep: "✓ マルチ手順",
    singleStep: "⚡ スマート実行",
    send: "送信 ↵",
    steerSend: "↪ 軌道修正 ↵",
    voiceBtn: "音声",
    switchToVoice: "音声入力に切替 (Alt+Space)",
    sending: "送信中...",
    close: "閉じる (ESC)",
  },
  pip: {
    titleClosed: "仮想ブラウザ",
    titleRunning: "仮想ブラウザ · AI 実行中",
    titleTakeover: "仮想ブラウザ · 手動操作中",
    takeOver: "手動操作",
    handBack: "AI に戻す",
    domPrune: "DOM 構造",
    saveSkill: "スキル保存",
    hide: "隠す",
    close: "閉じる",
    start: "起動",
    go: "移動",
    urlPlaceholder: "URL を入力...",
    readyTitle: "仮想ブラウザ準備完了",
    readyDesc: "カーソルを奪わず独立して動作します。",
    backToView: "画面へ戻る",
  },
};

export function getMessages(pref?: AppLanguage | string): UiMessages {
  const locale = resolveLocale(pref);
  if (locale === "en-US") return EN_US;
  if (locale === "ja-JP") return JA_JP;
  return ZH_CN;
}
