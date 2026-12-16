import type { OrbSignalFrame, OrbState } from "@mingor/shared";
import type { OrbThemeConfig, OrbThemePlugin } from "../types.js";

const VERTEX_SHADER = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uAudio;
uniform vec3 uBands;
uniform vec2 uPointer;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uSpeed;
uniform float uDesaturate;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.04;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = (vUv - 0.5) * 2.0;
  vec2 p = uv - uPointer * 0.06;
  float r = length(p);
  float angle = atan(p.y, p.x);

  float t = uTime * uSpeed;
  float audioPulse = uAudio * 0.10;
  float wave = sin(angle * 3.0 + t * 2.1) * (0.015 + uBands.x * 0.035)
             + cos(angle * 5.0 - t * 1.6) * (0.010 + uBands.y * 0.025);

  float radius = 0.68 + audioPulse + wave;
  float sphereMask = smoothstep(radius + 0.035, radius - 0.025, r);

  // Domain-warped fluid aurora field inside the sphere
  vec2 q = vec2(
    fbm(p * 1.9 + vec2(t * 0.35, -t * 0.25)),
    fbm(p * 1.9 + vec2(-t * 0.28, t * 0.42) + 4.3)
  );
  float f = fbm(p * 2.4 + q * (1.8 + uAudio * 1.1) + vec2(t * 0.18, -t * 0.14));

  vec3 fluid = mix(uColorA, uColorB, smoothstep(0.18, 0.82, f));
  fluid = mix(fluid, uColorC, smoothstep(0.35, 0.95, q.x * q.y * 1.7 + uBands.z * 0.3));

  // Pseudo-3D spherical lighting & Fresnel glass rim
  float normR = clamp(r / max(radius, 0.001), 0.0, 1.0);
  float z = sqrt(max(0.0, 1.0 - normR * normR));
  vec3 normal = normalize(vec3(p / max(radius, 0.001), z));
  float fresnel = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.3);
  float specular = pow(max(dot(normal, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), 14.0);

  vec3 innerCol = fluid * (0.72 + 0.45 * z) + uColorC * fresnel * 0.92 + vec3(1.0) * specular * 0.55;

  // Soft outer ambient glow
  float outerGlow = exp(-max(r - radius * 0.88, 0.0) * 5.2) * (0.42 + uAudio * 0.35);
  vec3 glowCol = mix(uColorA, uColorB, 0.5 + 0.5 * sin(angle + t));

  vec3 finalRgb = mix(glowCol * outerGlow, innerCol, sphereMask);
  float luma = dot(finalRgb, vec3(0.299, 0.587, 0.114));
  finalRgb = mix(finalRgb, vec3(luma), uDesaturate);

  float alpha = clamp(max(sphereMask, outerGlow * 0.9), 0.0, 1.0);
  fragColor = vec4(finalRgb, alpha);
}
`;

interface Palette {
  a: [number, number, number];
  b: [number, number, number];
  c: [number, number, number];
  speed: number;
  desaturate: number;
}

const STATE_PALETTES: Record<OrbState, Palette> = {
  idle: {
    a: [0.16, 0.46, 0.98],
    b: [0.46, 0.28, 0.96],
    c: [0.22, 0.92, 0.96],
    speed: 0.7,
    desaturate: 0.0,
  },
  listening: {
    a: [0.06, 0.78, 0.95],
    b: [0.14, 0.94, 0.68],
    c: [0.58, 0.98, 1.0],
    speed: 1.35,
    desaturate: 0.0,
  },
  thinking: {
    a: [0.54, 0.24, 0.98],
    b: [0.95, 0.28, 0.74],
    c: [0.36, 0.85, 1.0],
    speed: 2.0,
    desaturate: 0.0,
  },
  acting: {
    a: [0.08, 0.62, 1.0],
    b: [0.18, 0.95, 0.86],
    c: [0.85, 0.98, 1.0],
    speed: 1.75,
    desaturate: 0.0,
  },
  waiting_approval: {
    a: [0.96, 0.54, 0.12],
    b: [0.98, 0.78, 0.22],
    c: [1.0, 0.94, 0.68],
    speed: 1.1,
    desaturate: 0.0,
  },
  privacy_locked: {
    a: [0.48, 0.52, 0.58],
    b: [0.34, 0.38, 0.44],
    c: [0.72, 0.76, 0.82],
    speed: 0.35,
    desaturate: 0.85,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(
  cur: [number, number, number],
  target: [number, number, number],
  t: number,
): [number, number, number] {
  return [
    lerp(cur[0], target[0], t),
    lerp(cur[1], target[1], t),
    lerp(cur[2], target[2], t),
  ];
}

export class AuroraFluidTheme implements OrbThemePlugin {
  readonly id = "aurora-fluid";
  readonly name = "Aurora Fluid";
  readonly chineseName = "流动极光球";
  readonly description = "WebGL2 domain-warped fluid aurora sphere with Fresnel glow";
  readonly badge = "WebGL2";
  readonly rendererType = "webgl2" as const;

  private canvas: HTMLCanvasElement | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private currentPalette: Palette = { ...STATE_PALETTES.idle };
  private smoothAudio = 0;
  private startTime = 0;

  mount(container: HTMLElement, _config?: OrbThemeConfig): void {
    const canvas = document.createElement("canvas");
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    container.innerHTML = "";
    container.appendChild(canvas);
    this.canvas = canvas;
    this.startTime = performance.now();

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });

    if (gl && this.initWebGL(gl)) {
      this.gl = gl;
    } else {
      this.fallbackCtx = canvas.getContext("2d");
    }
  }

  private initWebGL(gl: WebGL2RenderingContext): boolean {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return false;

    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      return false;
    }
    this.program = program;
    this.uniforms = {
      uTime: gl.getUniformLocation(program, "uTime"),
      uAudio: gl.getUniformLocation(program, "uAudio"),
      uBands: gl.getUniformLocation(program, "uBands"),
      uPointer: gl.getUniformLocation(program, "uPointer"),
      uColorA: gl.getUniformLocation(program, "uColorA"),
      uColorB: gl.getUniformLocation(program, "uColorB"),
      uColorC: gl.getUniformLocation(program, "uColorC"),
      uSpeed: gl.getUniformLocation(program, "uSpeed"),
      uDesaturate: gl.getUniformLocation(program, "uDesaturate"),
    };
    return true;
  }

  private compileShader(
    gl: WebGL2RenderingContext,
    type: number,
    src: string,
  ): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.canvas) return;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    if (this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  update(signal: OrbSignalFrame): void {
    const target = STATE_PALETTES[signal.state];
    const blend = 0.08;
    this.currentPalette = {
      a: lerp3(this.currentPalette.a, target.a, blend),
      b: lerp3(this.currentPalette.b, target.b, blend),
      c: lerp3(this.currentPalette.c, target.c, blend),
      speed: lerp(this.currentPalette.speed, target.speed, blend),
      desaturate: lerp(this.currentPalette.desaturate, target.desaturate, blend),
    };
    this.smoothAudio = lerp(this.smoothAudio, signal.audioAmplitude, 0.22);

    const elapsedSec = (signal.timestamp - this.startTime) * 0.001;
    if (this.gl && this.program) {
      const gl = this.gl;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.program);
      gl.uniform1f(this.uniforms["uTime"] ?? null, elapsedSec);
      gl.uniform1f(this.uniforms["uAudio"] ?? null, this.smoothAudio);
      gl.uniform3fv(this.uniforms["uBands"] ?? null, signal.bands);
      gl.uniform2fv(this.uniforms["uPointer"] ?? null, signal.pointerOffset);
      gl.uniform3fv(this.uniforms["uColorA"] ?? null, this.currentPalette.a);
      gl.uniform3fv(this.uniforms["uColorB"] ?? null, this.currentPalette.b);
      gl.uniform3fv(this.uniforms["uColorC"] ?? null, this.currentPalette.c);
      gl.uniform1f(this.uniforms["uSpeed"] ?? null, this.currentPalette.speed);
      gl.uniform1f(
        this.uniforms["uDesaturate"] ?? null,
        this.currentPalette.desaturate,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    // Automatic Canvas2D fallback when hardware WebGL2 is unavailable
    if (this.fallbackCtx && this.canvas) {
      const ctx = this.fallbackCtx;
      const w = this.canvas.width;
      const h = this.canvas.height;
      ctx.clearRect(0, 0, w, h);
      const r = Math.min(w, h) * (0.34 + this.smoothAudio * 0.05);
      const grad = ctx.createRadialGradient(
        w * 0.44,
        h * 0.42,
        r * 0.1,
        w * 0.5,
        h * 0.5,
        r,
      );
      const [ar, ag, ab] = this.currentPalette.a.map((v) => Math.round(v * 255));
      const [br, bg, bb] = this.currentPalette.b.map((v) => Math.round(v * 255));
      const [cr, cg, cb] = this.currentPalette.c.map((v) => Math.round(v * 255));
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},0.95)`);
      grad.addColorStop(0.55, `rgba(${ar},${ag},${ab},0.92)`);
      grad.addColorStop(1, `rgba(${br},${bg},${bb},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  unmount(): void {
    if (this.gl && this.program) {
      this.gl.deleteProgram(this.program);
    }
    this.program = null;
    this.gl = null;
    this.fallbackCtx = null;
    this.canvas?.remove();
    this.canvas = null;
  }
}
