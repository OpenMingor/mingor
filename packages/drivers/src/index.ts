import type { ExecutionMode, UserTurnInput } from "@mingor/shared";

export * from "./tier0.js";
export * from "./mcp.js";
export * from "./builtinTools.js";
export * from "./browserPip.js";

export type RouteTarget = "direct_chat" | "host_native" | "virtual_browser";

export interface RouteDecision {
  target: RouteTarget;
  reason: string;
  requirePipVisible: boolean;
}

const WEB_INTENT_PATTERN =
  /(网页|网站|搜索|查一下|比价|航班|机票|酒店|github|google|browser|http:\/\/|https:\/\/|填表|下单)/i;
const HOST_NATIVE_PATTERN =
  /(本地|桌面|文件夹|微信|excel|word|finder|资源管理器|终端|屏幕|这个报错|当前窗口|截图|打开应用)/i;

export class ExecutionRouter {
  /**
   * Routes a user turn according to user-configured ExecutionMode
   * (`host_native` | `virtual_stage` | `auto`) and optional per-turn override.
   */
  route(
    input: UserTurnInput,
    configuredMode: ExecutionMode,
    decisionPlaneTarget?: RouteTarget,
  ): RouteDecision {
    const effectiveMode = input.overrideExecutionMode ?? configuredMode;

    if (effectiveMode === "host_native") {
      return {
        target: "host_native",
        reason: "User configured Host Native execution mode.",
        requirePipVisible: false,
      };
    }

    if (effectiveMode === "virtual_stage") {
      return {
        target: "virtual_browser",
        reason: "User restricted execution to isolated Virtual Stage PiP.",
        requirePipVisible: true,
      };
    }

    // Auto mode: prefer DecisionPlane classification if available
    if (decisionPlaneTarget) {
      return {
        target: decisionPlaneTarget,
        reason: "Routed dynamically by DecisionPlane control plane.",
        requirePipVisible: decisionPlaneTarget === "virtual_browser",
      };
    }

    // Heuristic fallback when DecisionPlane is absent
    if (input.attachments.length > 0 || HOST_NATIVE_PATTERN.test(input.text)) {
      return {
        target: "host_native",
        reason: "Detected local screen/application context in Auto mode.",
        requirePipVisible: false,
      };
    }

    if (WEB_INTENT_PATTERN.test(input.text)) {
      return {
        target: "virtual_browser",
        reason: "Detected web/background research intent in Auto mode (non-intrusive PiP).",
        requirePipVisible: true,
      };
    }

    return {
      target: "direct_chat",
      reason: "Conversational request requires no OS/browser control.",
      requirePipVisible: false,
    };
  }
}
