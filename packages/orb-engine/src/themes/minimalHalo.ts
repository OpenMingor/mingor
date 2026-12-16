import type { OrbSignalFrame, OrbState } from "@mingor/shared";
import type { OrbThemeConfig, OrbThemePlugin } from "../types.js";

const HALO_COLORS: Record<OrbState, string> = {
  idle: "#e2e8f0",
  listening: "#2dd4bf",
  thinking: "#a78bfa",
  acting: "#22d3ee",
  waiting_approval: "#f59e0b",
  privacy_locked: "#64748b",
};

export class MinimalHaloTheme implements OrbThemePlugin {
  readonly id = "minimal-halo";
  readonly name = "Minimal Halo";
  readonly chineseName = "极简商务光环";
  readonly description = "Pure geometric luminous ring with zero eyes for ultra-quiet focus";
  readonly badge = "Silent";
  readonly rendererType = "canvas2d" as const;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  mount(container: HTMLElement, _config?: OrbThemeConfig): void {
    const canvas = document.createElement("canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    container.innerHTML = "";
    container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.canvas) return;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
  }

  update(signal: OrbSignalFrame): void {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.min(w, h) * 0.31;
    const breath = Math.sin(signal.timestamp * 0.003) * 0.03 + signal.audioAmplitude * 0.09;
    const r = baseR * (1 + breath);
    const color = HALO_COLORS[signal.state];

    ctx.clearRect(0, 0, w, h);

    // Obsidian studio core with soft radial depth
    const coreGrad = ctx.createRadialGradient(
      cx - r * 0.25,
      cy - r * 0.3,
      r * 0.06,
      cx,
      cy,
      r * 0.92,
    );
    coreGrad.addColorStop(0, "rgba(28, 32, 42, 0.92)");
    coreGrad.addColorStop(1, "rgba(10, 12, 17, 0.96)");
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();

    // Crisp outer luminous geometric ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.5, Math.min(w, h) * 0.036);
    ctx.shadowColor = color;
    ctx.shadowBlur = Math.min(w, h) * 0.14;
    ctx.stroke();
    ctx.restore();

    // Subtle hairline inner ring
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.008);
    ctx.stroke();

    // Progress arc when acting
    if (typeof signal.progress === "number") {
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        r * 1.18,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * signal.progress,
      );
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.018);
      ctx.lineCap = "round";
      ctx.shadowColor = "#22d3ee";
      ctx.shadowBlur = Math.min(w, h) * 0.08;
      ctx.stroke();
      ctx.restore();
    }
  }

  unmount(): void {
    this.ctx = null;
    this.canvas?.remove();
    this.canvas = null;
  }
}
