let sharedCueCtx: AudioContext | null = null;

function getCueContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCueCtx || sharedCueCtx.state === "closed") {
    sharedCueCtx = new Ctor();
  }
  if (sharedCueCtx.state === "suspended") {
    void sharedCueCtx.resume().catch(() => {});
  }
  return sharedCueCtx;
}

function playSoftTwoTone(
  f1: number,
  f2: number,
  peakGain: number,
  totalSec: number,
): void {
  const ctx = getCueContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(f2, now + totalSec * 0.72);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + totalSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + totalSec + 0.015);
  } catch {
    // Audio playback is best-effort and never blocks interaction
  }
}

/**
 * Gentle upward chime when microphone capture begins (suppressed in silent_hud mode).
 */
export function playMicStartCue(silent: boolean): void {
  if (silent) return;
  playSoftTwoTone(560, 820, 0.055, 0.095);
}

/**
 * Gentle downward chime when voice capture completes and transcription starts.
 */
export function playMicStopCue(silent: boolean): void {
  if (silent) return;
  playSoftTwoTone(720, 490, 0.048, 0.085);
}
