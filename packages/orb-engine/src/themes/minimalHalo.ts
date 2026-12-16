import type { OrbSignalFrame, OrbState } from "@mingor/shared";
import type { OrbThemeConfig, OrbThemePlugin } from "../types.js";

const HALO_COLORS: Record<OrbState, string> = {
  idle: "#38bdf8",
  listening: "#34d399",
  thinking: "#a78bfa",
  acting: "#22d3ee",
  waiting_approval: "#f59e0b",
  privacy_locked: "#94a3b8",
};

export class MinimalHaloTheme implements OrbThemePlugin {
  readonly id = "minimal-halo";
  readonly name = "Minimal Halo";
  readonly description = "Low-power minimalist vector breathing ring for silent office focus";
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

    // Subtle dark frosted core
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.fill();

    // Glowing ring stroke
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.032);
    ctx.shadowColor = color;
    ctx.shadowBlur = Math.min(w, h) * 0.14;
    ctx.stroke();

    // Progress arc when acting
    if (typeof signal.progress === "number") {
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        r * 1.12,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * signal.progress,
      );
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.015);
      ctx.shadowBlur = 0;
      ctx.stroke();
    }
  }

  unmount(): void {
    this.ctx = null;
    this.canvas?.remove();
    this.canvas = null;
  }
}
