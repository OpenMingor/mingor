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
  /(网页|网站|网址|虚拟浏览器|小窗|搜索|查一下|比价|航班|机票|酒店|github|google|browser|http:\/\/|https:\/\/|www\.|\.[a-z]{2,6}\/|填表|下单)/i;
const HOST_NATIVE_PATTERN =
  /(本地|桌面|文件夹|微信|excel|word|finder|资源管理器|终端|屏幕|这个报错|当前窗口|截图|打开应用)/i;
const AUTONOMOUS_TOOL_INTENT_PATTERN =
  /(列出.*(文件|目录|包)|有哪些(文件|目录|子目录)|读取.*文件|查看.*文件|写入.*文件|创建.*文件|删除.*文件|运行.*命令|执行.*命令|打开.*(网页|网站|http|www\.|\.com|\.org|\.io)|虚拟浏览器|用浏览器|访问.*(http|www\.|\.com|\.org)|\/Users\/|~\/|list_dir|read_file|write_file|点击|点一下|帮我点|输入.*(文字|内容|文本)|输入框.*输入|里输入|中输入|输入[“"「'`]|键入|敲入|打字|按快捷键|按下|滚屏|向下滚|向上滚|切到.*并|切换.*窗口|控件|按钮有哪些|操作(?!的).{0,8}(屏幕|窗口|软件|应用|app|电脑)|帮我操作|帮我在.*里|click|type text|press hotkey|scroll)/i;

/**
 * Determines whether a user turn submitted through the default chat endpoint
 * should automatically escalate into the multi-step AutonomousAgentLoop
 * (so users never need to toggle a hidden "multi-step" button to run tools).
 */
export function shouldAutoEscalateToAgentLoop(
  input: UserTurnInput,
  route: RouteDecision,
): boolean {
  if (input.overrideExecutionMode === "virtual_stage") {
    return true;
  }
  if (route.target === "virtual_browser") {
    return true;
  }
  return AUTONOMOUS_TOOL_INTENT_PATTERN.test(input.text);
}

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
