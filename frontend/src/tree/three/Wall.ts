import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4 } from "three";

/** The most plants that can stand on the ground at once: the front page's five. */
export const FEET = 5;
/** Lights that show what is in the dark: the fireflies near the plant, the guide, and your pointer. */
export const LAMPS = 5;

/**
 * What is behind the plant: the dark, and nothing else but the ground it stands on, drawn in contour lines. Another page's
 * black spreads over it from wherever was pressed, and earth can rise from below.
 */
export class Wall {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private now = new Color();

  /** Where plants meet the ground: across, up, how tall, and how much light they pour on it (below 0: a rival's). */
  readonly feet = Array.from({ length: FEET }, () => new Vector4());
  /** Across, up, how bright, how wide. */
  readonly lamps = Array.from({ length: LAMPS }, () => new Vector4());

  constructor(gold: Color, ice: Color, key: Color) {
    const material = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uA: { value: new Color() }, uB: { value: new Color() }, uSoil: { value: new Color() }, uGold: { value: gold }, uIce: { value: ice }, uKey: { value: key }, uFrom: { value: new Vector2() },
        uSpread: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 }, uGround: { value: new Vector2(-1, -2) }, uLook: { value: new Vector2() }, uTall: { value: 900 },
        uTree: { value: new Vector3(0.5, 0.5, 0.4) }, uWarm: { value: 0 }, uFeet: { value: this.feet }, uLamps: { value: this.lamps },
      },
      vertexShader: "varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }",
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        uniform vec3 uA, uB, uSoil, uGold, uIce, uKey, uTree;
        uniform vec4 uFeet[${FEET}], uLamps[${LAMPS}];
        uniform vec2 uFrom, uLook, uGround;
        uniform float uSpread, uAspect, uTime, uWarm, uTall;
        const mat2 TURN = mat2(0.80, 0.60, -0.60, 0.80);
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        }
        float mist(vec2 p) {
          float s = 0.55 * noise(p);
          p = TURN * p * 2.1 + 7.0; s += 0.30 * noise(p);
          p = TURN * p * 2.05 + 3.0; return s + 0.15 * noise(p);
        }
        /** A hairline where a value passes a whole number. */
        float hairline(float x, float thick) {
          float w = fwidth(x);
          return smoothstep(thick * w, 0.0, abs(fract(x - 0.5) - 0.5)) * smoothstep(0.5, 0.18, w);
        }
        void main() {
          vec2 p = vec2(vAt.x * uAspect, vAt.y);
          vec3 c = uA;
          float seam = 0.0;
          if (uSpread > 0.0) {
            float past = distance(p, uFrom) + (mist(p * 5.0) - 0.5) * 0.3 * min(1.0, uSpread * 2.5) - uSpread;
            c = mix(c, uB, smoothstep(0.004, -0.004, past));
            seam = exp(-abs(past) * 60.0) * smoothstep(0.0, 0.06, uSpread) * smoothstep(2.2, 0.4, uSpread);
          }
          // What light there is, from the lamps and from the plant itself.
          float light = 0.0;
          for (int i = 0; i < ${LAMPS}; i++) {
            vec2 d = p - uLamps[i].xy;
            light += uLamps[i].z * exp(-dot(d, d) / (uLamps[i].w * uLamps[i].w));
          }
          vec2 q = (p - uTree.xy) / uTree.z;
          float own = uWarm * exp(-dot(q, q) * 0.9);
          float smoke = mist(p * vec2(1.7, 2.6) + vec2(uTime * 0.014, -uTime * 0.008) + 0.5 * mist(p * 1.4 - uTime * 0.01));
          c *= 0.75 + 0.5 * smoke;
          c += uGold * (own * 0.0025 + light * 0.004) * (0.35 + 1.1 * smoke * smoke) + uGold * seam * 0.02;

          // The ground, as a surveyor would draw it: lines of equal height round every foot.
          float shade = 0.0;
          vec3 lines = vec3(0.0);
          for (int i = 0; i < ${FEET}; i++) {
            vec4 foot = uFeet[i];
            float there = min(1.0, abs(foot.w) * 10.0);
            if (there < 0.01 || foot.z < 0.01) continue;
            vec2 at = (p - foot.xy + uLook * 0.006) / foot.z;
            float depth = at.y * (at.y > 0.0 ? 11.0 : 6.6);
            float r = length(vec2(at.x, depth));
            float a = atan(depth, at.x);
            float hill = r + 0.16 * (mist(vec2(cos(a), sin(a)) * 1.6 + r * 0.7 + float(i) * 5.0) - 0.5) * min(1.0, r * 1.6);
            float ring = hairline(hill * 6.2, 1.25) + 0.6 * hairline(hill * 1.24, 1.8);
            float fade = exp(-r * 1.15) * smoothstep(0.10, 0.26, r);
            vec3 tint = mix(uGold, uIce, step(foot.w, 0.0));
            lines += there * ring * fade * (uKey * 0.035 + tint * (0.10 + 0.42 * abs(foot.w)) * exp(-r * 0.9));
            shade = max(shade, there * smoothstep(0.02, -0.12, at.y) * smoothstep(1.6, 0.3, abs(at.x)));
          }
          c *= 1.0 - 0.35 * shade;
          c += lines * (1.0 + light * 2.0);

          // A cut through the earth: beds of different grain, a stone here and there, everything drawn in hairlines.
          if (uGround.x > -0.2 && uGround.y < 1.0) {
            float top = uGround.x + 0.012 * (noise(vec2(p.x * 6.0, 3.0)) - 0.5) + 0.004 * (noise(vec2(p.x * 40.0, 9.0)) - 0.5);
            float under = smoothstep(top + 0.0012, top - 0.0012, vAt.y) * step(uGround.y, vAt.y);
            float deep = top - vAt.y;
            float bed = deep * 9.0 + 0.85 * mist(vec2(p.x * 1.5, deep * 2.2 + 3.0));
            float grain = hash(floor(vec2(p.x, deep) * uTall / 3.0));
            vec3 soil = uSoil * (0.85 + 0.35 * mist(p * vec2(9.0, 14.0))) * (1.0 - 0.5 * smoothstep(0.0, 0.7, deep));
            soil += uKey * 0.050 * hairline(bed, 1.2) * smoothstep(0.012, 0.05, deep) * (0.35 + 0.9 * mist(vec2(p.x * 4.0, floor(bed) * 3.1)));
            soil += uKey * 0.045 * step(0.985 - 0.012 * mod(floor(bed), 3.0), grain) * smoothstep(0.01, 0.04, deep);
            vec2 s = vec2(p.x, deep) * 9.0, si = floor(s), sf = fract(s) - 0.5;
            float r = hash(si + 3.7);
            float stone = abs(length((sf - 0.4 * (vec2(hash(si), hash(si + 9.1)) - 0.5)) * vec2(1.0, 1.5 + r)) - (0.07 + 0.13 * r));
            soil += uKey * 0.10 * smoothstep(1.6, 0.2, stone / fwidth(s.x)) * step(0.80, hash(si + 21.3)) * smoothstep(0.03, 0.09, deep);
            soil += mix(uKey, uGold, 0.5) * 0.45 * smoothstep(1.6, 0.0, abs(deep) * uTall);
            soil += uGold * light * 0.006;
            c = mix(c, soil, under);
          }
          c = mix(1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
          c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.013;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  get uniforms() {
    return this.mesh.material.uniforms;
  }

  /** `from` in picture units: x across (0 to the aspect ratio), y up (0–1). Null changes colour at once. */
  hang(color: Color, from: { x: number; y: number } | null) {
    const u = this.uniforms;
    // Whatever is mostly showing becomes the ground underneath.
    if (u.uSpread.value > 0) u.uA.value.copy(this.now);
    this.now.copy(color);
    if (!from) {
      u.uA.value.copy(color);
      u.uSpread.value = 0;
      return;
    }
    if (u.uA.value.equals(color)) return;
    u.uB.value.copy(color);
    u.uFrom.value.set(from.x, from.y);
    u.uSpread.value = 0.001;
  }

  /** One frame of a new colour spreading. True while it still is. */
  step(dt: number): boolean {
    const u = this.uniforms;
    if (u.uSpread.value <= 0) return false;
    // Quick at first, then it settles against the far corner.
    u.uSpread.value += dt * (0.35 + u.uSpread.value * 3.1);
    const far = Math.hypot(Math.max(u.uFrom.value.x, u.uAspect.value - u.uFrom.value.x), Math.max(u.uFrom.value.y, 1 - u.uFrom.value.y));
    if (u.uSpread.value > far + 0.2) {
      u.uA.value.copy(u.uB.value);
      u.uSpread.value = 0;
    }
    return true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
