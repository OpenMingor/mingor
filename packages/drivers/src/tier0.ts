import type { ExecutionMode, OutputMode } from "@mingor/shared";

export type Tier0Action =
  | {
      kind: "set_output_mode";
      mode: OutputMode;
      reply: string;
    }
  | {
      kind: "set_execution_mode";
      mode: ExecutionMode;
      reply: string;
    }
  | {
      kind: "open_app";
      appName: string;
      reply: string;
    }
  | {
      kind: "local_time";
      reply: string;
    };

export interface Tier0Match {
  ruleId: string;
  actionLabel: string;
  action: Tier0Action;
  latencyMs: number;
}

const APP_ALIASES: Record<string, string> = {
  计算器: "Calculator",
  calculator: "Calculator",
  终端: "Terminal",
  terminal: "Terminal",
  微信: "WeChat",
  wechat: "WeChat",
  浏览器: "Google Chrome",
  谷歌浏览器: "Google Chrome",
  "google chrome": "Google Chrome",
  chrome: "Google Chrome",
  chrome浏览器: "Google Chrome",
  safari: "Safari",
  safari浏览器: "Safari",
  备忘录: "Notes",
  notes: "Notes",
  记事本: "Notepad",
  notepad: "Notepad",
  访达: "Finder",
  finder: "Finder",
  系统设置: "System Settings",
  设置: "System Settings",
  音乐: "Music",
  music: "Music",
  网易云音乐: "NeteaseMusic",
  邮件: "Mail",
  mail: "Mail",
  日历: "Calendar",
  calendar: "Calendar",
  飞书: "Lark",
  钉钉: "DingTalk",
  企业微信: "WeCom",
  cursor: "Cursor",
  "vs code": "Visual Studio Code",
  vscode: "Visual Studio Code",
};

const NON_LOCAL_APP_TARGET_PATTERN =
  /(https?:\/\/|www\.|\.[a-z]{2,6}(\/|$)|网页|网站|网址|链接|新闻|页面|看看|查一下|搜索|然后|并且|并|再|新建|创建|添加|写|输[入出]|记[一录下]|发[送个条给]|按|点击|保存|复制|粘贴|删除|里|中的|文件|目录|\/)/i;

/**
 * Tier 0 deterministic local intent engine (0 LLM tokens, < 20ms latency).
 * Intercepts high-frequency control commands before spending any LLM quota.
 */
export class Tier0LocalRuleEngine {
  match(rawText: string): Tier0Match | null {
    const started = performance.now();
    const text = rawText.trim();
    if (!text || text.length > 48) return null;

    if (/^(静音|开启静音|静音模式|别说话|mute|silent mode)$/i.test(text)) {
      return {
        ruleId: "tier0.output.silent",
        actionLabel: "切换纯浮窗静音模式",
        action: {
          kind: "set_output_mode",
          mode: "silent_hud",
          reply: "已切换至「纯浮窗静音模式」（Tier 0 本地秒级执行，0 Token）。",
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    if (/^(取消静音|开启语音|恢复语音|语音模式|unmute|voice mode)$/i.test(text)) {
      return {
        ruleId: "tier0.output.smart_follow",
        actionLabel: "恢复智能跟随输出",
        action: {
          kind: "set_output_mode",
          mode: "smart_follow",
          reply: "已恢复「智能跟随输出模式」（Tier 0 本地执行，0 Token）。",
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    if (/^(切到|切换|进入)?(虚拟小窗|虚拟浏览器|小窗模式|virtual mode)$/i.test(text)) {
      return {
        ruleId: "tier0.exec.virtual",
        actionLabel: "切换虚拟小窗操控模式",
        action: {
          kind: "set_execution_mode",
          mode: "virtual_stage",
          reply: "执行模式已切为「仅虚拟小窗口操控」（0 Token）。",
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    if (/^(切到|切换|进入)?(本机操控|本机模式|本机原生|host mode)$/i.test(text)) {
      return {
        ruleId: "tier0.exec.host",
        actionLabel: "切换本机原生操控模式",
        action: {
          kind: "set_execution_mode",
          mode: "host_native",
          reply: "执行模式已切为「本机原生操控」（0 Token）。",
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    if (/^(切到|切换|进入)?(自动模式|自动切换|auto mode)$/i.test(text)) {
      return {
        ruleId: "tier0.exec.auto",
        actionLabel: "切换 Agent 自动模式",
        action: {
          kind: "set_execution_mode",
          mode: "auto",
          reply: "执行模式已切为「Agent 自动切换」（0 Token）。",
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    if (/^(现在几点|几点了|当前时间|what time is it)$/i.test(text)) {
      const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
      return {
        ruleId: "tier0.system.time",
        actionLabel: "查询本地系统时间",
        action: {
          kind: "local_time",
          reply: `当前本地时间：${nowStr}（Tier 0 本地响应，0 Token）。`,
        },
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
      };
    }

    const openMatch = text.match(/^(?:帮我|请)?(?:打开|启动|open)\s*(.+)$/i);
    if (openMatch?.[1]) {
      const rawTarget = openMatch[1].trim().replace(/[。！!?？.]+$/, "");
      if (NON_LOCAL_APP_TARGET_PATTERN.test(rawTarget)) {
        return null;
      }
      const canonical =
        APP_ALIASES[rawTarget.toLowerCase()] ?? rawTarget;
      if (canonical.length > 0 && canonical.length <= 32) {
        return {
          ruleId: "tier0.app.open",
          actionLabel: `启动本地应用 ${canonical}`,
          action: {
            kind: "open_app",
            appName: canonical,
            reply: `正在为你启动 ${canonical}（Tier 0 本地直控，0 Token）。`,
          },
          latencyMs: Math.max(1, Math.round(performance.now() - started)),
        };
      }
    }

    return null;
  }
}
