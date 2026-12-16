import { describe, expect, it } from "vitest";
import { ExecutionRouter } from "./index.js";

describe("@mingor/drivers ExecutionRouter", () => {
  const router = new ExecutionRouter();

  it("respects virtual_stage hard isolation even on local keywords", () => {
    const decision = router.route(
      {
        turnId: "t1",
        inputChannel: "text",
        text: "帮我打开微信查一下文件",
        attachments: [],
        timestamp: Date.now(),
      },
      "virtual_stage",
    );
    expect(decision.target).toBe("virtual_browser");
    expect(decision.requirePipVisible).toBe(true);
  });

  it("splits web vs local tasks cleanly in auto mode", () => {
    const webRes = router.route(
      {
        turnId: "t2",
        inputChannel: "voice",
        text: "帮我搜索明晚飞上海的航班并比价",
        attachments: [],
        timestamp: Date.now(),
      },
      "auto",
    );
    expect(webRes.target).toBe("virtual_browser");
    expect(webRes.requirePipVisible).toBe(true);

    const localRes = router.route(
      {
        turnId: "t3",
        inputChannel: "text",
        text: "帮我看看当前窗口这个报错怎么修",
        attachments: [],
        timestamp: Date.now(),
      },
      "auto",
    );
    expect(localRes.target).toBe("host_native");
    expect(localRes.requirePipVisible).toBe(false);
  });
});
