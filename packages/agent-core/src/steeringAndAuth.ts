import type { UserTurnInput } from "@mingor/shared";

export type SteeringDisposition = "steer" | "abort";

export interface SteeringEvent {
  disposition: SteeringDisposition;
  input: UserTurnInput;
}

/**
 * Preemptible steering queue allowing mid-flight voice or text corrections
 * (e.g. "change that to tomorrow afternoon instead") without killing the whole task.
 */
export class SteerableTaskQueue {
  private readonly queue: SteeringEvent[] = [];

  enqueue(event: SteeringEvent): void {
    this.queue.push(event);
  }

  drain(): SteeringEvent[] {
    return this.queue.splice(0, this.queue.length);
  }

  hasAbortSignal(): boolean {
    return this.queue.some((e) => e.disposition === "abort");
  }

  size(): number {
    return this.queue.length;
  }
}

/**
 * Constant-time token verification for local 127.0.0.1 sidecar IPC handshake.
 */
export function verifySidecarToken(expected: string, candidate: string): boolean {
  if (expected.length !== candidate.length || expected.length < 32) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ candidate.charCodeAt(i);
  }
  return diff === 0;
}
