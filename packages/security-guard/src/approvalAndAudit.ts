import type { ApprovalRequest, AuditDecision, AuditEntry } from "@mingor/shared";

export interface ApprovalResolution {
  approved: boolean;
  decision: AuditDecision;
  reason: string;
}

interface PendingApproval {
  request: ApprovalRequest;
  resolve: (result: ApprovalResolution) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Suspends mutating tool calls until an explicit user decision arrives
 * (click / shortcut / voice confirm), timing out safely or aborting on Kill Switch.
 */
export class ApprovalGate {
  private readonly pending = new Map<string, PendingApproval>();

  requestApproval(
    request: ApprovalRequest,
    timeoutMs = 60_000,
  ): Promise<ApprovalResolution> {
    return new Promise<ApprovalResolution>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(request.actionId)) {
          resolve({
            approved: false,
            decision: "aborted_timeout",
            reason: `Approval timed out after ${timeoutMs}ms`,
          });
        }
      }, timeoutMs);

      this.pending.set(request.actionId, { request, resolve, timer });
    });
  }

  resolve(actionId: string, approved: boolean): boolean {
    const entry = this.pending.get(actionId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(actionId);
    entry.resolve({
      approved,
      decision: approved ? "user_approved" : "user_denied",
      reason: approved ? "Approved by user" : "Denied by user",
    });
    return true;
  }

  rejectAll(reason = "Emergency stop triggered"): number {
    let count = 0;
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.resolve({
        approved: false,
        decision: "user_denied",
        reason,
      });
      count += 1;
    }
    return count;
  }

  listPending(): ApprovalRequest[] {
    return Array.from(this.pending.values()).map((p) => p.request);
  }
}

/**
 * Bounded in-memory (and persistable) audit log recording every evaluated tool call,
 * its unforgeable raw mechanical parameters, risk level, and user/policy decision.
 */
export class AuditTimeline {
  private readonly entries: AuditEntry[] = [];

  constructor(private readonly maxEntries = 500) {}

  record(entry: Omit<AuditEntry, "id" | "timestamp">): AuditEntry {
    const full: AuditEntry = {
      ...entry,
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    };
    this.entries.unshift(full);
    if (this.entries.length > this.maxEntries) {
      this.entries.length = this.maxEntries;
    }
    return full;
  }

  list(limit = 100): AuditEntry[] {
    return this.entries.slice(0, Math.max(0, limit));
  }

  clear(): void {
    this.entries.length = 0;
  }
}
