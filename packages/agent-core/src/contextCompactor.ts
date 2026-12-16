import type { ImageAttachment, TokenBudgetPolicy } from "@mingor/shared";
import { wrapUntrustedData } from "@mingor/security-guard";

export interface AgentStepRecord {
  stepIndex: number;
  actionSummary: string;
  rawDomOrAxTree?: string;
  sourceLabel?: string;
  visualAttachments?: ImageAttachment[];
}

export interface CompactedStepMessage {
  stepIndex: number;
  text: string;
  attachments: ImageAttachment[];
}

/**
 * Eliminates O(N^2) multimodal token explosion by stripping historical screenshots
 * and raw DOM/AX trees from any step older than `keepRawVisualHistorySteps` (<= 1).
 */
export class ContextCompactor {
  compact(
    steps: AgentStepRecord[],
    policy: TokenBudgetPolicy,
  ): CompactedStepMessage[] {
    const keepRawCount = Math.min(1, Math.max(0, policy.keepRawVisualHistorySteps));
    const cutoffIndex = steps.length - keepRawCount;

    return steps.map((step, idx) => {
      const keepRaw = idx >= cutoffIndex;
      if (!keepRaw) {
        return {
          stepIndex: step.stepIndex,
          text: `Step ${step.stepIndex}: ${step.actionSummary} [historical visual/DOM stripped for token efficiency]`,
          attachments: [],
        };
      }

      const parts = [`Step ${step.stepIndex}: ${step.actionSummary}`];
      if (step.rawDomOrAxTree) {
        parts.push(
          wrapUntrustedData(
            step.sourceLabel ?? "ui_snapshot",
            step.rawDomOrAxTree,
          ),
        );
      }
      return {
        stepIndex: step.stepIndex,
        text: parts.join("\n"),
        attachments: step.visualAttachments ?? [],
      };
    });
  }
}
