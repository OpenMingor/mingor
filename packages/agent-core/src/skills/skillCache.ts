import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MingorSkillSchema,
  type MingorSkill,
  type SkillStep,
} from "@mingor/shared";

export interface SkillStepRunner {
  navigate(url: string): Promise<void>;
  clickSelector(selector: string): Promise<boolean>;
  typeSelector(
    selector: string,
    text: string,
    pressEnter: boolean,
  ): Promise<boolean>;
  runBuiltinTool(
    toolName: string,
    params: Record<string, unknown>,
  ): Promise<{ ok: boolean; output: string }>;
}

export type SkillSelfHealHandler = (
  failedStep: Extract<SkillStep, { kind: "browser_click" | "browser_type" }>,
) => Promise<string | null>;

export interface SkillReplayReport {
  skillId: string;
  ok: boolean;
  stepsExecuted: number;
  healedSteps: number;
  tokensSpent: number;
  logs: string[];
}

/**
 * Deterministic Skill Caching & Self-Healing Replay Engine.
 * Replays recurring desktop/browser workflows at 0 LLM tokens, invoking a
 * localized single-step self-heal callback ONLY when a UI selector breaks.
 */
export class SkillCacheEngine {
  private readonly skills = new Map<string, MingorSkill>();

  constructor(private readonly storagePath?: string) {
    this.loadFromDisk();
  }

  private resolvePath(): string {
    return (
      this.storagePath ?? path.join(os.homedir(), ".mingor", "skills.json")
    );
  }

  private loadFromDisk(): void {
    const file = this.resolvePath();
    if (!fs.existsSync(file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown[];
      if (Array.isArray(raw)) {
        for (const item of raw) {
          const parsed = MingorSkillSchema.safeParse(item);
          if (parsed.success) {
            this.skills.set(parsed.data.id, parsed.data);
          }
        }
      }
    } catch {
      // Ignore corrupt cache gracefully
    }
  }

  private persistToDisk(): void {
    const file = this.resolvePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify(Array.from(this.skills.values()), null, 2),
      "utf-8",
    );
  }

  list(): MingorSkill[] {
    return Array.from(this.skills.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
  }

  get(id: string): MingorSkill | undefined {
    return this.skills.get(id);
  }

  save(skill: MingorSkill): MingorSkill {
    const validated = MingorSkillSchema.parse(skill);
    this.skills.set(validated.id, validated);
    this.persistToDisk();
    return validated;
  }

  delete(id: string): boolean {
    const removed = this.skills.delete(id);
    if (removed) this.persistToDisk();
    return removed;
  }

  match(userText: string): MingorSkill | null {
    const normalized = userText.trim().toLowerCase();
    if (!normalized) return null;
    for (const skill of this.skills.values()) {
      for (const phrase of skill.triggerPhrases) {
        const p = phrase.trim().toLowerCase();
        if (p.length >= 2 && normalized.includes(p)) {
          return skill;
        }
      }
    }
    return null;
  }

  async replay(
    skillId: string,
    runner: SkillStepRunner,
    selfHeal?: SkillSelfHealHandler,
  ): Promise<SkillReplayReport> {
    const skill = this.skills.get(skillId);
    if (!skill) {
      return {
        skillId,
        ok: false,
        stepsExecuted: 0,
        healedSteps: 0,
        tokensSpent: 0,
        logs: [`Skill not found: ${skillId}`],
      };
    }

    const logs: string[] = [];
    let stepsExecuted = 0;
    let healedSteps = 0;
    let mutatedSkill = false;
    const updatedSteps: SkillStep[] = [...skill.steps];

    for (let i = 0; i < updatedSteps.length; i++) {
      const step = updatedSteps[i]!;
      if (step.kind === "browser_navigate") {
        await runner.navigate(step.url);
        logs.push(`Step ${i + 1}: navigated -> ${step.url}`);
        stepsExecuted += 1;
      } else if (step.kind === "browser_click") {
        let clicked = await runner.clickSelector(step.selector);
        if (!clicked && selfHeal) {
          const healedSelector = await selfHeal(step);
          if (healedSelector) {
            clicked = await runner.clickSelector(healedSelector);
            if (clicked) {
              updatedSteps[i] = { ...step, selector: healedSelector };
              healedSteps += 1;
              mutatedSkill = true;
              logs.push(
                `Step ${i + 1}: self-healed selector "${step.selector}" -> "${healedSelector}"`,
              );
            }
          }
        }
        if (!clicked) {
          logs.push(`Step ${i + 1}: failed clicking selector "${step.selector}"`);
          return {
            skillId,
            ok: false,
            stepsExecuted,
            healedSteps,
            tokensSpent: 0,
            logs,
          };
        }
        logs.push(`Step ${i + 1}: clicked ${updatedSteps[i]!.kind === "browser_click" ? (updatedSteps[i] as { selector: string }).selector : step.selector}`);
        stepsExecuted += 1;
      } else if (step.kind === "browser_type") {
        let typed = await runner.typeSelector(
          step.selector,
          step.text,
          step.pressEnter,
        );
        if (!typed && selfHeal) {
          const healedSelector = await selfHeal(step);
          if (healedSelector) {
            typed = await runner.typeSelector(
              healedSelector,
              step.text,
              step.pressEnter,
            );
            if (typed) {
              updatedSteps[i] = { ...step, selector: healedSelector };
              healedSteps += 1;
              mutatedSkill = true;
              logs.push(
                `Step ${i + 1}: self-healed input "${step.selector}" -> "${healedSelector}"`,
              );
            }
          }
        }
        if (!typed) {
          logs.push(`Step ${i + 1}: failed typing into "${step.selector}"`);
          return {
            skillId,
            ok: false,
            stepsExecuted,
            healedSteps,
            tokensSpent: 0,
            logs,
          };
        }
        logs.push(`Step ${i + 1}: typed text into input`);
        stepsExecuted += 1;
      } else if (step.kind === "builtin_tool") {
        const res = await runner.runBuiltinTool(step.toolName, step.params);
        if (!res.ok) {
          logs.push(`Step ${i + 1}: tool ${step.toolName} blocked/failed: ${res.output}`);
          return {
            skillId,
            ok: false,
            stepsExecuted,
            healedSteps,
            tokensSpent: 0,
            logs,
          };
        }
        logs.push(`Step ${i + 1}: tool ${step.toolName} ok`);
        stepsExecuted += 1;
      }
    }

    const refreshed: MingorSkill = {
      ...skill,
      steps: updatedSteps,
      replayCount: skill.replayCount + 1,
      updatedAt: mutatedSkill ? Date.now() : skill.updatedAt,
    };
    this.skills.set(skill.id, refreshed);
    this.persistToDisk();

    return {
      skillId,
      ok: true,
      stepsExecuted,
      healedSteps,
      tokensSpent: 0,
      logs,
    };
  }
}
