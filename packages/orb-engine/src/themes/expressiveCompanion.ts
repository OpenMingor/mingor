import type { OrbSignalFrame, OrbState } from "@mingor/shared";
import type { OrbThemeConfig, OrbThemePlugin } from "../types.js";

export type CompanionVariant = "mist-wisp" | "obsidian-sprite" | "celadon-spirit";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface PaletteSpec {
  coreLight: Rgb;
  bodyMid: Rgb;
  bodyDark: Rgb;
  rim: Rgb;
  aura: Rgb;
  eye: Rgb;
  eyeGlow: Rgb;
}

interface VariantMeta {
  id: CompanionVariant;
  name: string;
  chineseName: string;
  description: string;
  badge: string;
  bodyShape: "wisp" | "sphere";
  palettes: Record<OrbState, PaletteSpec>;
}

const rgb = (r: number, g: number, b: number): Rgb => ({ r, g, b });

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function finiteOr(v: number | undefined, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return {
    r: lerp(a.r, b.r, t),
    g: lerp(a.g, b.g, t),
    b: lerp(a.b, b.b, t),
  };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function rgba(c: Rgb, alpha: number): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${alpha.toFixed(3)})`;
}

function clonePalette(p: PaletteSpec): PaletteSpec {
  return {
    coreLight: { ...p.coreLight },
    bodyMid: { ...p.bodyMid },
    bodyDark: { ...p.bodyDark },
    rim: { ...p.rim },
    aura: { ...p.aura },
    eye: { ...p.eye },
    eyeGlow: { ...p.eyeGlow },
  };
}

function lerpPalette(cur: PaletteSpec, target: PaletteSpec, t: number): void {
  cur.coreLight = lerpRgb(cur.coreLight, target.coreLight, t);
  cur.bodyMid = lerpRgb(cur.bodyMid, target.bodyMid, t);
  cur.bodyDark = lerpRgb(cur.bodyDark, target.bodyDark, t);
  cur.rim = lerpRgb(cur.rim, target.rim, t);
  cur.aura = lerpRgb(cur.aura, target.aura, t);
  cur.eye = lerpRgb(cur.eye, target.eye, t);
  cur.eyeGlow = lerpRgb(cur.eyeGlow, target.eyeGlow, t);
}

const MIST_WISP_PALETTES: Record<OrbState, PaletteSpec> = {
  idle: {
    coreLight: rgb(148, 174, 194),
    bodyMid: rgb(52, 62, 74),
    bodyDark: rgb(22, 27, 35),
    rim: rgb(186, 224, 246),
    aura: rgb(125, 211, 252),
    eye: rgb(244, 250, 255),
    eyeGlow: rgb(165, 243, 252),
  },
  listening: {
    coreLight: rgb(138, 206, 210),
    bodyMid: rgb(42, 68, 78),
    bodyDark: rgb(18, 30, 38),
    rim: rgb(126, 236, 230),
    aura: rgb(45, 212, 191),
    eye: rgb(232, 255, 252),
    eyeGlow: rgb(94, 234, 212),
  },
  thinking: {
    coreLight: rgb(156, 178, 222),
    bodyMid: rgb(48, 58, 82),
    bodyDark: rgb(20, 24, 38),
    rim: rgb(176, 206, 255),
    aura: rgb(139, 152, 255),
    eye: rgb(238, 248, 255),
    eyeGlow: rgb(147, 197, 253),
  },
  acting: {
    coreLight: rgb(128, 198, 228),
    bodyMid: rgb(38, 60, 78),
    bodyDark: rgb(16, 24, 34),
    rim: rgb(103, 232, 249),
    aura: rgb(34, 211, 238),
    eye: rgb(186, 250, 255),
    eyeGlow: rgb(34, 211, 238),
  },
  waiting_approval: {
    coreLight: rgb(232, 192, 128),
    bodyMid: rgb(104, 78, 42),
    bodyDark: rgb(38, 28, 16),
    rim: rgb(252, 211, 124),
    aura: rgb(245, 158, 11),
    eye: rgb(255, 244, 214),
    eyeGlow: rgb(251, 191, 36),
  },
  privacy_locked: {
    coreLight: rgb(88, 96, 110),
    bodyMid: rgb(38, 42, 50),
    bodyDark: rgb(18, 20, 25),
    rim: rgb(120, 132, 148),
    aura: rgb(100, 116, 139),
    eye: rgb(168, 182, 198),
    eyeGlow: rgb(148, 163, 184),
  },
};

const OBSIDIAN_SPRITE_PALETTES: Record<OrbState, PaletteSpec> = {
  idle: {
    coreLight: rgb(88, 96, 112),
    bodyMid: rgb(30, 34, 42),
    bodyDark: rgb(11, 13, 18),
    rim: rgb(168, 188, 214),
    aura: rgb(148, 163, 184),
    eye: rgb(245, 248, 252),
    eyeGlow: rgb(203, 213, 225),
  },
  listening: {
    coreLight: rgb(92, 146, 162),
    bodyMid: rgb(24, 42, 50),
    bodyDark: rgb(10, 16, 22),
    rim: rgb(103, 232, 249),
    aura: rgb(45, 212, 191),
    eye: rgb(228, 254, 255),
    eyeGlow: rgb(103, 232, 249),
  },
  thinking: {
    coreLight: rgb(108, 116, 154),
    bodyMid: rgb(28, 32, 48),
    bodyDark: rgb(11, 13, 22),
    rim: rgb(182, 174, 255),
    aura: rgb(167, 139, 250),
    eye: rgb(240, 246, 255),
    eyeGlow: rgb(165, 180, 252),
  },
  acting: {
    coreLight: rgb(74, 138, 166),
    bodyMid: rgb(22, 36, 48),
    bodyDark: rgb(10, 15, 22),
    rim: rgb(56, 228, 248),
    aura: rgb(34, 211, 238),
    eye: rgb(165, 248, 255),
    eyeGlow: rgb(34, 211, 238),
  },
  waiting_approval: {
    coreLight: rgb(174, 132, 74),
    bodyMid: rgb(62, 46, 24),
    bodyDark: rgb(22, 16, 10),
    rim: rgb(251, 191, 36),
    aura: rgb(245, 158, 11),
    eye: rgb(255, 242, 204),
    eyeGlow: rgb(251, 191, 36),
  },
  privacy_locked: {
    coreLight: rgb(68, 74, 84),
    bodyMid: rgb(26, 29, 36),
    bodyDark: rgb(12, 14, 18),
    rim: rgb(96, 106, 120),
    aura: rgb(71, 85, 105),
    eye: rgb(156, 166, 180),
    eyeGlow: rgb(100, 116, 139),
  },
};

const CELADON_SPIRIT_PALETTES: Record<OrbState, PaletteSpec> = {
  idle: {
    coreLight: rgb(214, 242, 232),
    bodyMid: rgb(134, 176, 164),
    bodyDark: rgb(56, 86, 82),
    rim: rgb(228, 252, 244),
    aura: rgb(110, 231, 183),
    eye: rgb(255, 255, 255),
    eyeGlow: rgb(209, 250, 229),
  },
  listening: {
    coreLight: rgb(200, 248, 238),
    bodyMid: rgb(94, 178, 168),
    bodyDark: rgb(38, 86, 84),
    rim: rgb(167, 243, 208),
    aura: rgb(52, 211, 153),
    eye: rgb(246, 255, 252),
    eyeGlow: rgb(110, 231, 183),
  },
  thinking: {
    coreLight: rgb(210, 232, 248),
    bodyMid: rgb(112, 154, 186),
    bodyDark: rgb(46, 68, 96),
    rim: rgb(208, 234, 255),
    aura: rgb(125, 211, 252),
    eye: rgb(250, 252, 255),
    eyeGlow: rgb(186, 230, 253),
  },
  acting: {
    coreLight: rgb(184, 244, 248),
    bodyMid: rgb(76, 158, 174),
    bodyDark: rgb(32, 74, 92),
    rim: rgb(165, 243, 252),
    aura: rgb(34, 211, 238),
    eye: rgb(224, 255, 255),
    eyeGlow: rgb(34, 211, 238),
  },
  waiting_approval: {
    coreLight: rgb(250, 226, 174),
    bodyMid: rgb(186, 138, 72),
    bodyDark: rgb(88, 58, 24),
    rim: rgb(253, 230, 138),
    aura: rgb(245, 158, 11),
    eye: rgb(255, 248, 228),
    eyeGlow: rgb(251, 191, 36),
  },
  privacy_locked: {
    coreLight: rgb(148, 162, 158),
    bodyMid: rgb(84, 94, 92),
    bodyDark: rgb(38, 44, 44),
    rim: rgb(172, 184, 180),
    aura: rgb(120, 136, 134),
    eye: rgb(214, 224, 220),
    eyeGlow: rgb(160, 174, 170),
  },
};

export const COMPANION_VARIANTS: Record<CompanionVariant, VariantMeta> = {
  "mist-wisp": {
    id: "mist-wisp",
    name: "Mist Wisp",
    chineseName: "云墨小幽灵",
    description:
      "Mingor default sculptural frosted-mist spirit with flowing tails and 3D expressive eyes",
    badge: "Default",
    bodyShape: "wisp",
    palettes: MIST_WISP_PALETTES,
  },
  "obsidian-sprite": {
    id: "obsidian-sprite",
    name: "Obsidian Sprite",
    chineseName: "黑曜灵珠",
    description:
      "Satin dark obsidian 3D sphere with curved luminous eyes and orbital instrumentation",
    badge: "Pro",
    bodyShape: "sphere",
    palettes: OBSIDIAN_SPRITE_PALETTES,
  },
  "celadon-spirit": {
    id: "celadon-spirit",
    name: "Celadon Spirit",
    chineseName: "青瓷琉璃灵",
    description:
      "Translucent pale-jade porcelain spirit with serene warm-jade glow and expressive gaze",
    badge: "Jade",
    bodyShape: "sphere",
    palettes: CELADON_SPIRIT_PALETTES,
  },
};

/**
 * Self-developed lightweight 3D-projected expressive companion renderer.
 * Uses analytical 3D spherical eye projection, spring-damped head/tail physics,
 * and HiDPI Canvas2D translucent lighting so multiple live instances run at <1% CPU.
 */
export class ExpressiveCompanionTheme implements OrbThemePlugin {
  readonly id: CompanionVariant;
  readonly name: string;
  readonly chineseName: string;
  readonly description: string;
  readonly badge: string;
  readonly rendererType = "canvas2d" as const;

  private readonly meta: VariantMeta;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private config: OrbThemeConfig = {};

  private palette: PaletteSpec;
  private lastTs = 0;

  // Spring physics states
  private yaw = 0;
  private yawVel = 0;
  private pitch = 0;
  private pitchVel = 0;
  private tilt = 0;
  private tiltVel = 0;
  private squash = 0;
  private squashVel = 0;
  private smoothAmp = 0.06;
  private tailSway = 0;
  private tailVel = 0;
  private actingBlend = 0;
  private thinkingBlend = 0;
  private listeningBlend = 0;
  private approvalBlend = 0;
  private sleepBlend = 0;

  // Autonomous gaze & blinking
  private nextBlinkAt = 2400;
  private blinkStartAt = -1000;
  private doubleBlinkPending = false;
  private driftYaw = 0;
  private driftPitch = 0;
  private nextDriftAt = 1800;

  constructor(variant: CompanionVariant) {
    this.meta = COMPANION_VARIANTS[variant];
    this.id = this.meta.id;
    this.name = this.meta.name;
    this.chineseName = this.meta.chineseName;
    this.description = this.meta.description;
    this.badge = this.meta.badge;
    this.palette = clonePalette(this.meta.palettes.idle);
  }

  mount(container: HTMLElement, config?: OrbThemeConfig): void {
    this.config = config ?? {};
    const canvas = document.createElement("canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    container.innerHTML = "";
    container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.lastTs = 0;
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
    const ts = signal.timestamp;
    const dt =
      this.lastTs === 0 ? 0.016 : clamp((ts - this.lastTs) / 1000, 0.004, 0.05);
    this.lastTs = ts;

    const reduceMotion = Boolean(this.config.reduceMotion);
    const eyeTrackingEnabled =
      signal.eyeTrackingEnabled ?? this.config.eyeTracking ?? true;
    const audioResonanceEnabled =
      signal.audioResonanceEnabled ?? this.config.audioResonance ?? true;

    const effectiveSleep =
      signal.state === "privacy_locked" ||
      (signal.state === "idle" && Boolean(signal.idleAsleep));
    const paletteKey: OrbState = effectiveSleep
      ? "privacy_locked"
      : signal.state;

    // Smooth palette transitions
    const colorLerpSpeed = Math.min(1, dt * 6.5);
    lerpPalette(this.palette, this.meta.palettes[paletteKey], colorLerpSpeed);

    // Smooth mode weights for fluid morphing
    const blendSpeed = Math.min(1, dt * 7.2);
    this.listeningBlend = lerp(
      this.listeningBlend,
      signal.state === "listening" ? 1 : 0,
      blendSpeed,
    );
    this.thinkingBlend = lerp(
      this.thinkingBlend,
      signal.state === "thinking" ? 1 : 0,
      blendSpeed,
    );
    this.actingBlend = lerp(
      this.actingBlend,
      signal.state === "acting" ? 1 : 0,
      blendSpeed,
    );
    this.approvalBlend = lerp(
      this.approvalBlend,
      signal.state === "waiting_approval" ? 1 : 0,
      blendSpeed,
    );
    this.sleepBlend = lerp(this.sleepBlend, effectiveSleep ? 1 : 0, blendSpeed);

    // Smooth audio energy (sanitized against NaN/Infinity from audio pipelines)
    const safeAmp = clamp(finiteOr(signal.audioAmplitude, 0.05), 0, 1);
    const safeBands: [number, number, number] = [
      clamp(finiteOr(signal.bands?.[0], safeAmp), 0, 1),
      clamp(finiteOr(signal.bands?.[1], safeAmp), 0, 1),
      clamp(finiteOr(signal.bands?.[2], safeAmp), 0, 1),
    ];
    const rawAmp = audioResonanceEnabled ? safeAmp : 0.05;
    this.smoothAmp = lerp(
      finiteOr(this.smoothAmp, 0.06),
      rawAmp,
      Math.min(1, dt * 14),
    );

    // Autonomous gaze wandering during idle/listening when pointer is neutral
    if (ts >= this.nextDriftAt) {
      const seed = Math.sin(ts * 0.0017) * 43758.5453;
      const randA = seed - Math.floor(seed);
      const seed2 = Math.cos(ts * 0.0023) * 28411.1234;
      const randB = seed2 - Math.floor(seed2);
      this.driftYaw = (randA - 0.5) * 0.38;
      this.driftPitch = (randB - 0.5) * 0.2;
      this.nextDriftAt = ts + 2200 + randA * 2400;
    }

    // Autonomous natural blinking
    if (!effectiveSleep && signal.state !== "acting" && ts >= this.nextBlinkAt) {
      this.blinkStartAt = ts;
      const r = Math.abs(Math.sin(ts * 0.013));
      if (!this.doubleBlinkPending && r > 0.78) {
        this.doubleBlinkPending = true;
        this.nextBlinkAt = ts + 210;
      } else {
        this.doubleBlinkPending = false;
        this.nextBlinkAt = ts + 2500 + r * 3200;
      }
    }
    const blinkElapsed = ts - this.blinkStartAt;
    let blinkFactor = 0;
    if (blinkElapsed >= 0 && blinkElapsed < 145) {
      blinkFactor = Math.sin((blinkElapsed / 145) * Math.PI);
    }

    // Target 3D head orientation (spring damped)
    const ptrX = eyeTrackingEnabled ? clamp(signal.pointerOffset[0], -1, 1) : 0;
    const ptrY = eyeTrackingEnabled ? clamp(signal.pointerOffset[1], -1, 1) : 0;
    const dragX = signal.dragOffset ? clamp(signal.dragOffset[0], -1, 1) : 0;
    const dragY = signal.dragOffset ? clamp(signal.dragOffset[1], -1, 1) : 0;
    const hasPointer = Math.abs(ptrX) > 0.02 || Math.abs(ptrY) > 0.02;

    let targetYaw = hasPointer ? ptrX * 0.42 : this.driftYaw;
    let targetPitch = hasPointer ? -ptrY * 0.28 : this.driftPitch;
    let targetTilt = hasPointer ? ptrX * 0.1 : this.driftYaw * 0.16;

    if (signal.state === "listening") {
      targetTilt = -0.15 + ptrX * 0.08 + Math.sin(ts * 0.004) * 0.03;
      targetYaw = hasPointer ? ptrX * 0.35 : -0.08;
      targetPitch = -0.04;
    } else if (signal.state === "thinking") {
      targetYaw = Math.sin(ts * 0.0022) * 0.26;
      targetPitch = -0.22 + Math.cos(ts * 0.0031) * 0.06;
      targetTilt = 0.11 * Math.sin(ts * 0.0022);
    } else if (signal.state === "acting") {
      targetYaw = 0.14 + Math.sin(ts * 0.0055) * 0.12;
      targetPitch = 0.04;
      targetTilt = 0.11;
    } else if (signal.state === "waiting_approval") {
      targetYaw = Math.sin(ts * 0.009) * 0.1;
      targetPitch = -0.05;
      targetTilt = Math.sin(ts * 0.009) * 0.06;
    } else if (effectiveSleep) {
      targetYaw = 0.06;
      targetPitch = 0.2;
      targetTilt = -0.08;
    }

    // Drag inertia drives expressive forward lean, trailing tails, and squash-stretch
    targetYaw += dragX * 0.72;
    targetPitch += dragY * 0.42;
    targetTilt += dragX * 0.38;
    const targetSquash = clamp(
      -dragY * 0.16 + Math.abs(dragX) * 0.06,
      -0.18,
      0.18,
    );

    if (reduceMotion) {
      this.yaw = targetYaw;
      this.pitch = targetPitch;
      this.tilt = targetTilt;
      this.squash = 0;
    } else {
      const kHead = 74;
      const dHead = 9.5;
      this.yawVel += ((targetYaw - this.yaw) * kHead - this.yawVel * dHead) * dt;
      this.yaw += this.yawVel * dt;

      this.pitchVel +=
        ((targetPitch - this.pitch) * kHead - this.pitchVel * dHead) * dt;
      this.pitch += this.pitchVel * dt;

      // Under-damped spring for lively jelly wobble & settle when dragging stops
      const kTilt = 96;
      const dTilt = 6.2;
      this.tiltVel += ((targetTilt - this.tilt) * kTilt - this.tiltVel * dTilt) * dt;
      this.tilt += this.tiltVel * dt;

      const kSquash = 115;
      const dSquash = 6.8;
      this.squashVel +=
        ((targetSquash - this.squash) * kSquash - this.squashVel * dSquash) * dt;
      this.squash += this.squashVel * dt;

      // Flowing wisp tails lag strongly behind motion with soft secondary oscillation
      const tailTarget =
        -dragX * 0.92 - this.yawVel * 0.22 - this.actingBlend * 0.34;
      this.tailVel += ((tailTarget - this.tailSway) * 66 - this.tailVel * 4.6) * dt;
      this.tailSway += this.tailVel * dt;
    }

    // Clear transparent canvas
    ctx.clearRect(0, 0, w, h);

    const minDim = Math.min(w, h);
    const scaleUnit = minDim * 0.31;
    const breathSpeed = effectiveSleep ? 0.0014 : 0.0026;
    const breathAmp = reduceMotion ? 0 : effectiveSleep ? 0.035 : 0.055;
    const floatY =
      Math.sin(ts * breathSpeed) * scaleUnit * breathAmp +
      this.sleepBlend * scaleUnit * 0.08;

    const audioPulse = audioResonanceEnabled
      ? this.smoothAmp * (0.045 + this.listeningBlend * 0.055)
      : 0;
    const cx = w * 0.5 + dragX * minDim * 0.035;
    const cy = h * 0.5 + floatY + dragY * minDim * 0.025;

    ctx.save();

    // 1. Soft floor shadow (floating depth cue)
    this.drawFloatingShadow(ctx, cx, h * 0.855, scaleUnit, floatY);

    // 2. Back ambient aura & state rings (behind body)
    this.drawAmbientAura(ctx, cx, cy, scaleUnit, audioPulse);

    if (this.listeningBlend > 0.02) {
      this.drawListeningWaves(ctx, cx, cy, scaleUnit, ts, safeBands);
    }

    if (this.approvalBlend > 0.02) {
      this.drawApprovalRings(ctx, cx, cy, scaleUnit, ts);
    }

    if (this.actingBlend > 0.02) {
      this.drawActingDial(ctx, cx, cy, scaleUnit, ts, signal.progress);
    }

    if (this.thinkingBlend > 0.02) {
      this.drawThinkingOrbit(ctx, cx, cy, scaleUnit, ts, "back");
    }

    // 3. Sculptural 3D body with spring tilt, jelly squash/stretch & audio elasticity
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.tilt);
    const stretchX = 1 + audioPulse * 0.55 - this.squash * 0.65;
    const stretchY = 1 - audioPulse * 0.25 + this.squash;
    ctx.scale(stretchX, stretchY);

    if (this.meta.bodyShape === "wisp") {
      this.drawMistWispBody(ctx, scaleUnit, ts);
    } else {
      this.drawSphereBody(ctx, scaleUnit);
    }

    // 4. 3D-projected luminous eyes / visor / stars / sleeping arcs
    this.drawExpressiveEyes(ctx, scaleUnit, ts, blinkFactor);

    ctx.restore();

    // 5. Front orbital halo pass (passes cleanly in front of the companion)
    if (this.thinkingBlend > 0.02) {
      this.drawThinkingOrbit(ctx, cx, cy, scaleUnit, ts, "front");
    }

    // 6. Gentle floating sleep dust motes when locked/sleeping
    if (this.sleepBlend > 0.35) {
      this.drawSleepShimmer(ctx, cx, cy, scaleUnit, ts);
    }

    ctx.restore();
  }

  private drawFloatingShadow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    shadowY: number,
    r: number,
    floatY: number,
  ): void {
    const heightFactor = clamp(1 - floatY / (r * 0.6), 0.78, 1.15);
    const rx = r * 0.64 * heightFactor;
    const ry = r * 0.14 * heightFactor;
    const grad = ctx.createRadialGradient(cx, shadowY, 0, cx, shadowY, rx);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.14)");
    grad.addColorStop(0.55, "rgba(0, 0, 0, 0.04)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.save();
    ctx.translate(cx, shadowY);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  private drawAmbientAura(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    audioPulse: number,
  ): void {
    const activeAura =
      this.listeningBlend * 0.16 +
      this.actingBlend * 0.13 +
      this.approvalBlend * 0.18 +
      audioPulse * 0.72;
    const alpha = activeAura * (1 - this.sleepBlend * 0.55);
    if (alpha < 0.015) return;
    const outer = r * (1.36 + audioPulse * 1.8 + this.approvalBlend * 0.12);
    const grad = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, outer);
    grad.addColorStop(0, rgba(this.palette.aura, alpha));
    grad.addColorStop(0.55, rgba(this.palette.aura, alpha * 0.28));
    grad.addColorStop(1, rgba(this.palette.aura, 0));
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  private drawListeningWaves(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    ts: number,
    bands: [number, number, number],
  ): void {
    ctx.save();
    const b = this.listeningBlend;
    const isWisp = this.meta.bodyShape === "wisp";
    for (let i = 0; i < 3; i++) {
      const bandVal = clamp(finiteOr(bands[i], this.smoothAmp), 0, 1);
      const phase = (((ts * 0.0014 + i * 0.33) % 1) + 1) % 1;
      const rad = Math.max(1, r * (1.08 + phase * 0.48 + bandVal * 0.14));
      const alpha = (1 - phase) * (0.48 + bandVal * 0.35) * b;

      ctx.strokeStyle = rgba(this.palette.rim, alpha);
      ctx.lineWidth = Math.max(1.2, r * (0.026 - i * 0.004));
      ctx.lineCap = "round";

      if (isWisp) {
        // Side acoustic arcs like Concept 02 (Listening)
        const arcSpan = 0.68 + bandVal * 0.22;
        ctx.beginPath();
        ctx.arc(cx, cy - r * 0.08, rad, -arcSpan, arcSpan);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy - r * 0.08, rad, Math.PI - arcSpan, Math.PI + arcSpan);
        ctx.stroke();
      } else {
        // Full concentric teal ripple rings like Concept 01 (Listening)
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawApprovalRings(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    ts: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(ts * 0.0065);
    const b = this.approvalBlend;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r * (1.22 + pulse * 0.06), 0, Math.PI * 2);
    ctx.strokeStyle = rgba(this.palette.rim, (0.58 + pulse * 0.28) * b);
    ctx.lineWidth = Math.max(1.6, r * 0.032);
    ctx.shadowColor = rgba(this.palette.aura, 0.75 * b);
    ctx.shadowBlur = r * 0.22;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * (1.36 + pulse * 0.09), 0, Math.PI * 2);
    ctx.strokeStyle = rgba(this.palette.aura, (0.28 + pulse * 0.14) * b);
    ctx.lineWidth = Math.max(1, r * 0.016);
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  private drawActingDial(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    ts: number,
    progress?: number,
  ): void {
    const b = this.actingBlend;
    const dialR = r * 1.28;
    ctx.save();
    ctx.translate(cx, cy);

    // Precision instrument track
    ctx.beginPath();
    ctx.arc(0, 0, dialR, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(this.palette.rim, 0.22 * b);
    ctx.lineWidth = Math.max(1, r * 0.018);
    ctx.stroke();

    // Fine tick marks on the right/upper instrument perimeter
    const tickCount = 24;
    for (let i = 0; i < tickCount; i++) {
      const angle = (i / tickCount) * Math.PI * 2 - Math.PI / 2;
      const major = i % 6 === 0;
      const inner = dialR + r * 0.015;
      const outer = dialR + r * (major ? 0.095 : 0.048);
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.strokeStyle = rgba(this.palette.rim, (major ? 0.55 : 0.26) * b);
      ctx.lineWidth = Math.max(1, r * (major ? 0.02 : 0.012));
      ctx.stroke();
    }

    // Sweeping glowing progress arc
    const p = typeof progress === "number" ? progress : (ts * 0.00038) % 1;
    const startA = -Math.PI * 0.5 + ((ts * 0.0011) % (Math.PI * 2)) * 0.15;
    const sweep = Math.PI * (0.45 + p * 1.15);
    ctx.beginPath();
    ctx.arc(0, 0, dialR, startA, startA + sweep);
    ctx.strokeStyle = rgba(this.palette.eye, 0.92 * b);
    ctx.lineWidth = Math.max(2, r * 0.036);
    ctx.lineCap = "round";
    ctx.shadowColor = rgba(this.palette.aura, 0.85 * b);
    ctx.shadowBlur = r * 0.18;
    ctx.stroke();

    ctx.restore();
  }

  private drawThinkingOrbit(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    ts: number,
    pass: "back" | "front",
  ): void {
    const b = this.thinkingBlend;
    const isSphere = this.meta.bodyShape === "sphere";
    const orbits = isSphere
      ? [
          { rot: -0.42, rx: r * 1.38, ry: r * 0.44, speed: 0.0018, phase: 0 },
          { rot: 0.46, rx: r * 1.34, ry: r * 0.42, speed: -0.0015, phase: 2.1 },
        ]
      : [{ rot: -0.34, rx: r * 1.34, ry: r * 0.36, speed: 0.0018, phase: 0.4 }];

    ctx.save();
    for (const orb of orbits) {
      ctx.save();
      ctx.translate(cx, cy - (isSphere ? 0 : r * 0.06));
      ctx.rotate(orb.rot);

      const start = pass === "back" ? Math.PI : 0;
      const end = pass === "back" ? Math.PI * 2 : Math.PI;

      ctx.beginPath();
      ctx.ellipse(0, 0, orb.rx, orb.ry, 0, start, end);
      ctx.strokeStyle = rgba(
        this.palette.rim,
        (pass === "front" ? 0.68 : 0.28) * b,
      );
      ctx.lineWidth = Math.max(1.2, r * (pass === "front" ? 0.026 : 0.018));
      if (pass === "front") {
        ctx.shadowColor = rgba(this.palette.aura, 0.6 * b);
        ctx.shadowBlur = r * 0.12;
      }
      ctx.stroke();

      // Orbiting luminous spark particle
      const theta = (ts * orb.speed + orb.phase) % (Math.PI * 2);
      const normTheta = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const isFrontDot = normTheta >= 0 && normTheta <= Math.PI;
      if ((pass === "front" && isFrontDot) || (pass === "back" && !isFrontDot)) {
        const px = Math.cos(normTheta) * orb.rx;
        const py = Math.sin(normTheta) * orb.ry;
        this.drawFourPointStar(
          ctx,
          px,
          py,
          r * (pass === "front" ? 0.1 : 0.065),
          rgba(this.palette.eye, 0.92 * b),
          rgba(this.palette.eyeGlow, 0.75 * b),
        );
      }

      ctx.restore();
    }
    ctx.restore();
  }

  private drawSphereBody(ctx: CanvasRenderingContext2D, r: number): void {
    // 1. Primary 3D volumetric satin sphere gradient
    const lightX = -r * 0.34 - this.yaw * r * 0.2;
    const lightY = -r * 0.38 - this.pitch * r * 0.2;
    const bodyGrad = ctx.createRadialGradient(
      lightX,
      lightY,
      r * 0.08,
      0,
      0,
      r * 1.05,
    );
    bodyGrad.addColorStop(0, rgba(this.palette.coreLight, 0.96));
    bodyGrad.addColorStop(0.42, rgba(this.palette.bodyMid, 0.98));
    bodyGrad.addColorStop(0.84, rgba(this.palette.bodyDark, 0.99));
    bodyGrad.addColorStop(1, rgba(this.palette.rim, 0.42));

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // 2. Clipped subsurface specular sheen + bottom bounce reflection
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();

    const spec = ctx.createRadialGradient(
      -r * 0.32,
      -r * 0.46,
      r * 0.04,
      -r * 0.26,
      -r * 0.38,
      r * 0.62,
    );
    spec.addColorStop(0, "rgba(255, 255, 255, 0.34)");
    spec.addColorStop(0.5, "rgba(255, 255, 255, 0.07)");
    spec.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = spec;
    ctx.fillRect(-r, -r, r * 2, r * 2);

    const bounce = ctx.createRadialGradient(
      0,
      r * 0.88,
      r * 0.05,
      0,
      r * 0.75,
      r * 0.85,
    );
    bounce.addColorStop(0, rgba(this.palette.rim, 0.26));
    bounce.addColorStop(1, rgba(this.palette.rim, 0));
    ctx.fillStyle = bounce;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    // 3. Crisp Fresnel rim light stroke
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(
      this.palette.rim,
      0.34 + this.listeningBlend * 0.22 + this.approvalBlend * 0.34,
    );
    ctx.lineWidth = Math.max(1.2, r * 0.032);
    ctx.stroke();
  }

  private drawMistWispBody(
    ctx: CanvasRenderingContext2D,
    r: number,
    ts: number,
  ): void {
    const waveA = Math.sin(ts * 0.0036) * r * 0.085;
    const waveB = Math.cos(ts * 0.0042 + 1.1) * r * 0.08;
    const sway = this.tailSway * r * 0.62;
    const tuck = this.sleepBlend;

    // Sculptural rounded head + soft side wisp arms + 3 undulating translucent tails
    const topY = -r * 0.96;
    const headR = r * 0.68;
    const waistY = r * 0.26;
    const tailY = r * (1.02 - tuck * 0.18);

    const buildPath = () => {
      ctx.beginPath();
      // Start at top crown
      ctx.moveTo(0, topY);
      // Right cranial dome
      ctx.bezierCurveTo(
        headR * 0.88,
        topY,
        headR * 1.02,
        -r * 0.44,
        headR * 0.9,
        -r * 0.02,
      );
      // Right soft wisp arm (lifts gracefully in thinking state, tucks when sleeping)
      const rightArmLift = this.thinkingBlend * r * 0.28 - tuck * r * 0.14;
      const rightArmOut = r * (0.94 - tuck * 0.2 + this.thinkingBlend * 0.08);
      ctx.bezierCurveTo(
        headR * 1.02,
        r * 0.16 - rightArmLift * 0.5,
        rightArmOut,
        r * 0.44 - rightArmLift,
        r * (0.76 - tuck * 0.14) + sway * 0.25,
        r * 0.54 - rightArmLift * 0.65,
      );
      // Curve back into right skirt & tail 3
      ctx.bezierCurveTo(
        r * 0.66 + sway * 0.35,
        r * 0.68,
        r * 0.64 + sway * 0.6,
        tailY - r * 0.16,
        r * 0.48 + sway * 0.85 + waveA * 0.5,
        tailY - r * 0.06 + waveB * 0.4,
      );
      // Center-right valley to main flowing center tail
      ctx.bezierCurveTo(
        r * 0.3 + sway * 0.75,
        r * 0.74,
        r * 0.22 + sway * 0.95 + waveB * 0.5,
        tailY + r * 0.12,
        sway * 1.15 + waveA,
        tailY + r * 0.1 - tuck * r * 0.12,
      );
      // Center-left valley to left tail
      ctx.bezierCurveTo(
        -r * 0.24 + sway * 0.85,
        tailY + r * 0.08,
        -r * 0.34 + sway * 0.75,
        r * 0.74,
        -r * 0.54 + sway * 0.75 - waveB * 0.5,
        tailY - r * 0.08 + waveA * 0.4,
      );
      // Left skirt & gentle left wisp arm
      const leftArmOut = r * (0.94 - tuck * 0.2 + this.actingBlend * 0.08);
      ctx.bezierCurveTo(
        -r * 0.68 + sway * 0.35,
        r * 0.7,
        -leftArmOut,
        r * 0.46,
        -headR * 0.92,
        waistY - r * 0.18,
      );
      // Left cranial dome back to top crown
      ctx.bezierCurveTo(
        -headR * 1.02,
        -r * 0.44,
        -headR * 0.88,
        topY,
        0,
        topY,
      );
      ctx.closePath();
    };

    // 1. Translucent smoked-jade glass body fill
    buildPath();
    const grad = ctx.createRadialGradient(
      -r * 0.22 - this.yaw * r * 0.15,
      -r * 0.44 - this.pitch * r * 0.15,
      r * 0.08,
      0,
      r * 0.05,
      r * 1.32,
    );
    grad.addColorStop(0, rgba(this.palette.coreLight, 0.92));
    grad.addColorStop(0.45, rgba(this.palette.bodyMid, 0.88));
    grad.addColorStop(0.82, rgba(this.palette.bodyDark, 0.82));
    grad.addColorStop(1, rgba(this.palette.bodyDark, 0.38));
    ctx.fillStyle = grad;
    ctx.fill();

    // 2. Clipped inner luminous pearl mist core + soft studio rim falloff
    ctx.save();
    buildPath();
    ctx.clip();

    const innerMist = ctx.createRadialGradient(
      0,
      r * 0.16,
      r * 0.06,
      0,
      r * 0.22,
      r * 0.92,
    );
    innerMist.addColorStop(
      0,
      rgba(
        this.palette.rim,
        0.34 + this.listeningBlend * 0.12 + this.approvalBlend * 0.22,
      ),
    );
    innerMist.addColorStop(0.55, rgba(this.palette.aura, 0.12));
    innerMist.addColorStop(1, rgba(this.palette.aura, 0));
    ctx.fillStyle = innerMist;
    ctx.fillRect(-r * 1.4, -r * 1.2, r * 2.8, r * 2.6);

    // Top crown soft specular glass highlight
    const crownGloss = ctx.createRadialGradient(
      -r * 0.22,
      -r * 0.62,
      r * 0.02,
      -r * 0.18,
      -r * 0.56,
      r * 0.56,
    );
    crownGloss.addColorStop(0, "rgba(255, 255, 255, 0.42)");
    crownGloss.addColorStop(0.55, "rgba(255, 255, 255, 0.08)");
    crownGloss.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = crownGloss;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 1.4);

    ctx.restore();

    // 3. Sculpted luminous glass rim outline
    buildPath();
    ctx.strokeStyle = rgba(
      this.palette.rim,
      0.46 + this.listeningBlend * 0.2 + this.approvalBlend * 0.26,
    );
    ctx.lineWidth = Math.max(1.2, r * 0.032);
    ctx.shadowColor = rgba(this.palette.aura, 0.42);
    ctx.shadowBlur = r * 0.18;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 4. Subtle trailing speed mist wisps when acting
    if (this.actingBlend > 0.25) {
      ctx.save();
      ctx.strokeStyle = rgba(this.palette.rim, 0.35 * this.actingBlend);
      ctx.lineWidth = Math.max(1, r * 0.022);
      ctx.lineCap = "round";
      for (let i = 0; i < 2; i++) {
        const yOff = r * (0.62 + i * 0.18);
        const drift = ((ts * 0.04 + i * 18) % 24) * (r * 0.014);
        ctx.beginPath();
        ctx.moveTo(-r * 0.72 - drift, yOff);
        ctx.lineTo(-r * 1.05 - drift, yOff + r * 0.04);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /**
   * Projects curved luminous eyes onto the 3D surface of the companion.
   * Handles smooth morphing between pill eyes, curious listening gaze,
   * 4-point thinking stars, sleek acting visor slit, alert approval brows,
   * and peaceful sleeping arcs.
   */
  private drawExpressiveEyes(
    ctx: CanvasRenderingContext2D,
    r: number,
    ts: number,
    blinkFactor: number,
  ): void {
    const faceR = this.meta.bodyShape === "wisp" ? r * 0.66 : r * 0.88;
    const faceCenterY = this.meta.bodyShape === "wisp" ? -r * 0.26 : -r * 0.02;

    // Project 3D face normal direction for subtle limb wrap & foreshortening
    const eyeSpacingAngle = 0.285;
    const yawClamp = clamp(this.yaw, -0.78, 0.78);
    const pitchClamp = clamp(this.pitch, -0.48, 0.48);

    // Visor mode dominates when actingBlend > 0.55
    if (this.actingBlend > 0.55) {
      const alpha = clamp((this.actingBlend - 0.55) / 0.45, 0, 1);
      this.drawActingVisor(ctx, faceR, faceCenterY, yawClamp, pitchClamp, ts, alpha);
      return;
    }

    const eyeOffsets = [-eyeSpacingAngle, eyeSpacingAngle];
    for (let idx = 0; idx < 2; idx++) {
      const baseAngle = eyeOffsets[idx]!;
      const totalYaw = baseAngle + yawClamp;
      const cosY = Math.cos(totalYaw);
      const sinY = Math.sin(totalYaw);
      const cosP = Math.cos(pitchClamp);
      const sinP = Math.sin(pitchClamp);

      // Hide gracefully if wrapped past the 3D horizon
      if (cosY <= 0.12) continue;
      const horizonFade = clamp((cosY - 0.12) / 0.48, 0, 1);

      const ex = sinY * faceR * 0.86;
      const ey = faceCenterY + sinP * faceR * 0.52;
      const foreshortenX = clamp(cosY, 0.38, 1);
      const foreshortenY = clamp(cosP, 0.72, 1);

      ctx.save();
      ctx.translate(ex, ey);
      ctx.globalAlpha = horizonFade;

      // Thinking star eyes (✦ ✦)
      if (this.thinkingBlend > 0.55) {
        const starAlpha = clamp((this.thinkingBlend - 0.55) / 0.45, 0, 1);
        const pulse = 1 + Math.sin(ts * 0.008 + idx * 1.5) * 0.12;
        const size = r * (idx === 0 ? 0.22 : 0.175) * pulse * (1 - blinkFactor * 0.82);
        ctx.scale(foreshortenX, foreshortenY);
        this.drawFourPointStar(
          ctx,
          0,
          0,
          size,
          rgba(this.palette.eye, 0.98 * starAlpha),
          rgba(this.palette.eyeGlow, 0.85 * starAlpha),
        );
        ctx.restore();
        continue;
      }

      // Sleeping closed curved arcs (︶ ︶)
      if (this.sleepBlend > 0.55) {
        const arcW = r * 0.155 * foreshortenX;
        const arcH = r * 0.065;
        ctx.beginPath();
        ctx.moveTo(-arcW, -arcH * 0.2);
        ctx.quadraticCurveTo(0, arcH * 1.15, arcW, -arcH * 0.2);
        ctx.strokeStyle = rgba(this.palette.eye, 0.88);
        ctx.lineWidth = Math.max(1.8, r * 0.042);
        ctx.lineCap = "round";
        ctx.shadowColor = rgba(this.palette.eyeGlow, 0.35);
        ctx.shadowBlur = r * 0.08;
        ctx.stroke();
        ctx.restore();
        continue;
      }

      // Approval alert dome / angled amber eyes
      if (this.approvalBlend > 0.55) {
        const ew = r * 0.145 * foreshortenX;
        const eh = r * 0.165 * foreshortenY * (1 - blinkFactor * 0.85);
        ctx.rotate(idx === 0 ? -0.14 : 0.14);
        ctx.beginPath();
        ctx.moveTo(-ew, eh * 0.45);
        ctx.quadraticCurveTo(0, -eh * 1.1, ew, eh * 0.45);
        ctx.quadraticCurveTo(0, eh * 0.05, -ew, eh * 0.45);
        ctx.closePath();
        ctx.fillStyle = rgba(this.palette.eye, 0.98);
        ctx.shadowColor = rgba(this.palette.eyeGlow, 0.9);
        ctx.shadowBlur = r * 0.24;
        ctx.fill();
        ctx.restore();
        continue;
      }

      // Standard Idle / Listening luminous 3D vertical pill eyes
      const listenBoost = 1 + this.listeningBlend * 0.15 + this.smoothAmp * 0.18;
      // Subtle expressive asymmetry when listening curiously
      const curiousScale =
        this.listeningBlend > 0.1 && idx === 0 ? 1.07 : 1.0;
      const eyeW = r * 0.105 * foreshortenX * listenBoost * curiousScale;
      const eyeH =
        r *
        0.195 *
        foreshortenY *
        listenBoost *
        curiousScale *
        (1 - blinkFactor * 0.9);

      // Gentle 3D surface tilt near limb
      ctx.rotate(-sinY * 0.18);

      const radius = Math.min(eyeW, Math.max(1.2, eyeH));
      roundedRectPath(ctx, -eyeW, -eyeH, eyeW * 2, eyeH * 2, radius);
      ctx.fillStyle = rgba(this.palette.eye, 0.98);
      ctx.shadowColor = rgba(
        this.palette.eyeGlow,
        0.65 + this.listeningBlend * 0.28,
      );
      ctx.shadowBlur = r * (0.2 + this.listeningBlend * 0.12);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawActingVisor(
    ctx: CanvasRenderingContext2D,
    faceR: number,
    faceCenterY: number,
    yaw: number,
    pitch: number,
    ts: number,
    alpha: number,
  ): void {
    const vx = Math.sin(yaw) * faceR * 0.55;
    const vy = faceCenterY + Math.sin(pitch) * faceR * 0.35;
    const visorW = faceR * 0.96 * Math.cos(yaw * 0.5);
    const visorH = faceR * 0.28;

    ctx.save();
    ctx.translate(vx, vy);
    ctx.globalAlpha = alpha;

    // Dark glass visor housing
    roundedRectPath(
      ctx,
      -visorW * 0.5,
      -visorH * 0.5,
      visorW,
      visorH,
      visorH * 0.48,
    );
    ctx.fillStyle = "rgba(8, 18, 28, 0.84)";
    ctx.strokeStyle = rgba(this.palette.rim, 0.72);
    ctx.lineWidth = Math.max(1.2, faceR * 0.032);
    ctx.fill();
    ctx.stroke();

    // Inner glowing electric-cyan scanner slit
    const slitW = visorW * 0.78;
    const slitH = visorH * 0.36;
    roundedRectPath(
      ctx,
      -slitW * 0.5,
      -slitH * 0.5,
      slitW,
      slitH,
      slitH * 0.5,
    );
    ctx.fillStyle = rgba(this.palette.eye, 0.96);
    ctx.shadowColor = rgba(this.palette.eyeGlow, 0.95);
    ctx.shadowBlur = faceR * 0.28;
    ctx.fill();

    // Traveling scan gleam inside the visor
    const scanPos = Math.sin(ts * 0.008) * (slitW * 0.36);
    ctx.beginPath();
    ctx.arc(scanPos, 0, slitH * 0.75, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fill();

    ctx.restore();
  }

  private drawFourPointStar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    fill: string,
    glow: string,
  ): void {
    const inner = size * 0.24;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(inner * 0.65, -inner * 0.65, size, 0);
    ctx.quadraticCurveTo(inner * 0.65, inner * 0.65, 0, size);
    ctx.quadraticCurveTo(-inner * 0.65, inner * 0.65, -size, 0);
    ctx.quadraticCurveTo(-inner * 0.65, -inner * 0.65, 0, -size);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.shadowColor = glow;
    ctx.shadowBlur = size * 1.1;
    ctx.fill();
    ctx.restore();
  }

  private drawSleepShimmer(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    ts: number,
  ): void {
    const b = clamp((this.sleepBlend - 0.35) / 0.65, 0, 1);
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const p = ((ts * 0.00038 + i * 0.33) % 1);
      const x = cx + r * (0.58 + i * 0.16) + Math.sin(p * Math.PI * 2) * r * 0.06;
      const y = cy - r * (0.38 + p * 0.75);
      const alpha = Math.sin(p * Math.PI) * 0.55 * b;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.2, r * (0.025 + i * 0.007)), 0, Math.PI * 2);
      ctx.fillStyle = rgba(this.palette.rim, alpha);
      ctx.fill();
    }
    ctx.restore();
  }

  unmount(): void {
    this.ctx = null;
    this.canvas?.remove();
    this.canvas = null;
  }
}
