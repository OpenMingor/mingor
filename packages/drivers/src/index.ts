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

const VIRTUAL_BACKGROUND_PATTERN =
  /(虚拟浏览器|小窗|后台查|后台搜|别抢鼠标|不抢鼠标|别打扰|比价|航班|机票|酒店)/i;
const WEB_INTENT_PATTERN =
  /(网页|网站|网址|搜索|查一下|github|google|browser|http:\/\/|https:\/\/|www\.|\.[a-z]{2,6}\/|填表|下单)/i;
const HOST_NATIVE_PATTERN =
  /(本地|桌面|文件夹|微信|excel|word|finder|资源管理器|终端|屏幕|这个报错|当前窗口|截图|打开应用|浏览器|谷歌|chrome|safari|网易云|音乐|备忘录|提醒)/i;
const AUTONOMOUS_TOOL_INTENT_PATTERN =
  /(列出.*(文件|目录|包)|有哪些(文件|目录|子目录)|读取.*文件|查看.*文件|写入.*文件|创建.*文件|删除.*文件|运行.*命令|执行.*命令|打开.*(网页|网站|http|www\.|\.com|\.org|\.io)|虚拟浏览器|用浏览器|访问.*(http|www\.|\.com|\.org)|\/Users\/|~\/|list_dir|read_file|write_file|(?:打开|启动|切到|切换|回到|关闭|关掉|退出).{0,16}(?:备忘录|记事本|日历|提醒|邮件|微信|浏览器|谷歌|chrome|safari|edge|finder|访达|终端|terminal|notes|notepad|word|excel|ppt|wps|飞书|钉钉|企业微信|音乐|计算器|系统设置|cursor|vs ?code|应用|软件|app|窗口|标签页)|(?:打开|启动).{1,16}(?:然后|并且|并|再|新建|创建|写|输[入出]|记一|查|搜|点|发)|(?:新建|创建|添加|增加|加[一个条]|定[一个条]|设[置定]?[一个条]?).{0,10}(?:一条|一个|笔记|备忘|文档|日程|提醒|待办|标签|窗口|文件夹)|(?:记一[条笔下]|帮我记|记录一下|写[一上入下个条]|输出.{0,6}(?:文字|文本|内容|一段)|填[写上入]|输入.{0,8}(?:文字|内容|文本|一段)|输入框.{0,4}输入|里输入|中输入|输入[“"「'`：:]|键入|敲入|打字|粘贴|复制这段|保存一下|保存文件|发[个条给].{0,8}(?:消息|邮件|微信))|点击|点一下|帮我点|双击|右键|按快捷键|按下|组合键|(?:cmd|ctrl|alt|command|shift)\s*\+|滚屏|向下滚|向上滚|切到.*并|切换.*窗口|控件|按钮有哪些|操作(?!的).{0,8}(?:屏幕|窗口|软件|应用|app|电脑)|帮我操作|帮我在.*里|\b(?:open|launch|switch to|focus|close|quit|new note|create note|click|type text|press hotkey|scroll|run command)\b)/i;

/**
 * Determines whether a user turn submitted through the default chat endpoint
 * should automatically escalate into the multi-step AutonomousAgentLoop
 * (so users never need to toggle a hidden "multi-step" button to run tools).
 */
export function shouldAutoEscalateToAgentLoop(
  input: UserTurnInput,
  route: RouteDecision,
): boolean {
  if (
    input.overrideExecutionMode === "virtual_stage" ||
    input.overrideExecutionMode === "host_native"
  ) {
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

    // Heuristic fallback when DecisionPlane is absent:
    // Prefer direct host desktop/primary browser control unless user explicitly requests
    // background / virtual PiP research that should not steal cursor focus.
    if (VIRTUAL_BACKGROUND_PATTERN.test(input.text)) {
      return {
        target: "virtual_browser",
        reason: "Detected background research / PiP intent in Auto mode (non-intrusive PiP).",
        requirePipVisible: true,
      };
    }

    if (input.attachments.length > 0 || HOST_NATIVE_PATTERN.test(input.text)) {
      return {
        target: "host_native",
        reason: "Detected local screen/application or primary browser context in Auto mode.",
        requirePipVisible: false,
      };
    }

    if (WEB_INTENT_PATTERN.test(input.text)) {
      return {
        target: "host_native",
        reason: "Detected web intent in Auto mode (primary browser preferred; virtual PiP available on demand).",
        requirePipVisible: false,
      };
    }

    return {
      target: "direct_chat",
      reason: "Conversational request requires no OS/browser control.",
      requirePipVisible: false,
    };
  }
}
