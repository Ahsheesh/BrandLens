// How the plant is drawn, in GLSL: flat tones with clean edges and thin drawn lines, like a painted cel. Nothing on it
// glows; only the fireflies are lights. Its shape comes from plant.ts as a small texture (points of the threads) and one row
// per leaf; swaying, opening and shutting happen on the graphics card.
import { GROUND, POINTS } from "../plant";

const f = (n: number) => n.toFixed(4);

/** How far a branch sinks when its light is out. */
export const SINK = 0.5;

/** The colours, the light, and the last step of every fragment shader. */
const AIR = /* glsl */ `
  uniform vec3 uGold, uGoldDeep, uGoldHot, uGoldShade, uIce, uIceDeep, uIceHot, uIceShade, uAsh, uAshDeep, uAshHot, uAshShade, uSlate, uSlateDeep, uSlateHot, uSlateShade, uWire, uWireDark, uKey, uHeard;
  uniform vec4 uFlies[4]; // fireflies near enough to light things up: where, and how bright
  const vec3 SUN = vec3(-0.40, 0.78, 0.48);
  float sq(float x) { return x * x; }
  float flylight(vec3 at) {
    float sum = 0.0;
    for (int i = 0; i < 4; i++) { vec3 L = uFlies[i].xyz - at; sum += uFlies[i].w / (0.12 + 9.0 * dot(L, L)); }
    return sum;
  }
  /** Two tones with a clean edge between them. */
  float cut(float edge, float x) { float w = fwidth(x) * 0.8 + 0.004; return smoothstep(edge - w, edge + w, x); }
  vec3 shown(vec3 c) { return mix(1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308))); }`;

/** What every part knows: the state of its question, and the wind. */
const LIFE = /* glsl */ `
  // per question: lit, focus, whose, hope / grown, shed, heard, how fast its light is coming / only a rival, every leaf open
  uniform highp sampler2D uLife;
  uniform float uTime, uWind, uTall;
  vec4 lifeOf(float i) { return texelFetch(uLife, ivec2(int(i + 0.5), 0), 0); }
  vec4 wearOf(float i) { return texelFetch(uLife, ivec2(int(i + 0.5), 1), 0); }
  vec4 moreOf(float i) { return texelFetch(uLife, ivec2(int(i + 0.5), 2), 0); }
  /** The higher up, the more it gives. */
  vec3 swayed(vec3 p) {
    float h = max(0.0, p.y - (${f(GROUND)}));
    float flex = h * h / (uTall + 0.35) + 0.12 * length(p.xz) * step(0.02, h);
    vec3 w = vec3(
      sin(uTime * 0.61 + p.y * 0.7 + p.x * 0.4) + 0.45 * sin(uTime * 1.43 + p.x * 1.7 + p.z),
      0.35 * sin(uTime * 0.9 + p.x * 1.6 + p.z * 1.1),
      0.8 * cos(uTime * 0.5 + p.x * 0.9 + p.y * 0.5));
    return p + w * flex * 0.022 * uWind;
  }
  /** A branch whose light is out sinks: not at the stem, and most at its end. */
  vec3 sunk(vec3 p, float lit) {
    p.y -= (1.0 - smoothstep(0.0, 0.35, lit)) * SINK * dot(p.xz, p.xz) / uTall * smoothstep(0.1, 0.4, (p.y - (${f(GROUND)})) / uTall);
    return p;
  }`.replace("SINK", f(SINK));

/* ---- wood ---- */

export const WIRE_VERTEX = /* glsl */ `
  attribute vec3 aThread; // question, which of its threads, seed
  uniform highp sampler2D uNode;
  uniform float uHigh;
  varying vec3 vN, vAt, vMore; // vMore: which thread, seed, heard
  varying vec4 vLife, vWire; // vWire: round, length so far, along (0 root tip .. 1 leaf), half its width in pixels
  varying vec3 vFace;
  ${LIFE}
  vec4 node(int j, int t) { return texelFetch(uNode, ivec2(clamp(j, 0, ${POINTS - 1}), 2 * t), 0); }
  void main() {
    // position: way round, which point, which thread.
    int t = int(position.z + 0.5), j = int(position.y);
    float k = position.y - float(j);
    vec4 a = node(j - 1, t), b = node(j, t), c = node(j + 1, t), d = node(j + 2, t);
    // On the smooth curve through the points, and the way it runs there.
    vec4 here = b + 0.5 * k * (c - a + k * (2.0 * a - 5.0 * b + 4.0 * c - d + k * (3.0 * (b - c) + d - a)));
    vec3 way = 0.5 * (c.xyz - a.xyz) + k * (2.0 * a.xyz - 5.0 * b.xyz + 4.0 * c.xyz - d.xyz + k * 1.5 * (3.0 * (b.xyz - c.xyz) + d.xyz - a.xyz));
    vec4 t0 = texelFetch(uNode, ivec2(j, 2 * t + 1), 0), t1 = texelFetch(uNode, ivec2(min(j + 1, ${POINTS - 1}), 2 * t + 1), 0);
    way = length(way) > 1e-6 ? normalize(way) : vec3(0.0, 1.0, 0.0);
    vec3 N = mix(t0.xyz, t1.xyz, k);
    N = normalize(N - way * dot(N, way) + vec3(1e-5));
    float round = position.x * 6.28318;
    vec3 outward = N * cos(round) + cross(way, N) * sin(round);
    vLife = lifeOf(aThread.x);
    // Where every leaf is open, no branch looks as if its light were out.
    vLife.x = max(vLife.x, moreOf(aThread.x).y);
    float thick = max(0.0, here.w) * (1.0 + 0.25 * max(0.0, vLife.y));
    vec4 world = modelMatrix * vec4(swayed(sunk(here.xyz, vLife.x)) + outward * thick, 1.0);
    // In the trunk the light falls on all the limbs as if they were one body.
    float trunk = step(aThread.y, 0.5) * (1.0 - smoothstep(0.05, 0.15, length(here.xz) / uTall));
    vN = normalize(mat3(modelMatrix) * normalize(outward + 1.5 * trunk * normalize(vec3(here.x, 0.0, here.z) + 1e-5)));
    vFace = normalize(mat3(modelMatrix) * outward);
    vAt = world.xyz;
    vMore = vec3(aThread.yz, wearOf(aThread.x).z);
    gl_Position = projectionMatrix * viewMatrix * world;
    vWire = vec4(position.x, mix(t0.w, t1.w, k), position.y / ${f(POINTS - 1)}, thick * length(modelMatrix[1].xyz) * projectionMatrix[1][1] * 0.5 * uHigh / gl_Position.w);
  }`;

export const WIRE_FRAGMENT = /* glsl */ `
  uniform float uTime, uTall;
  varying vec3 vN, vAt, vMore, vFace;
  varying vec4 vLife, vWire;
  ${AIR}
  void main() {
    float run = vWire.y, along = vWire.z, px = vWire.w, nv = clamp(dot(normalize(vFace), normalize(cameraPosition - vAt)), 0.0, 1.0);
    float lit = vLife.x, whose = vLife.z, focus = max(0.0, vLife.y), aside = max(0.0, -vLife.y) * 3.0;
    vec3 glow = mix(uGold, uIce, whose), deep = mix(uGoldDeep, uIceDeep, whose), hot = mix(uGoldHot, uIceHot, whose), dusk = mix(uGoldShade, uIceShade, whose);
    float on = smoothstep(0.0, 0.25, lit), lum = dot(normalize(vN), SUN) * 0.5 + 0.5 + 0.5 * flylight(vAt);

    // Three flat tones, a shade browner than the leaves.
    vec3 c = mix(mix(uWireDark * 0.7, mix(dusk, deep, 0.18), on), mix(uWire * 0.24, deep * 0.72, on), cut(0.42, lum));
    c = mix(c, mix(uWire * 0.55, mix(deep, glow, 0.36), on), cut(0.70, lum));
    // Bark: a few strokes along the limb, broken where the hand lifted.
    float at = abs(fract(vWire.x * 3.0 + vMore.y * 7.0) - 0.5) / 3.0 * 6.283 * px * nv;
    float stroke = smoothstep(1.0, 0.3, at) * smoothstep(0.25, 0.55, sin(run * 7.0 + floor(vWire.x * 3.0 + vMore.y * 7.0) * 2.4 + vMore.y * 40.0)) * smoothstep(5.0, 9.0, px);
    c *= 1.0 - 0.42 * stroke;
    // A thin dark line where one limb lies against the next, as wide on a twig as on the trunk.
    float edge = px * (1.0 - sqrt(max(0.0, 1.0 - nv * nv)));
    c = mix(c, mix(uWireDark * 0.35, dusk * 0.42, on), smoothstep(1.35, 0.45, edge) * smoothstep(0.7, 1.6, px));
    // On the branch that is being asked, drops of light run up from the roots to the leaves.
    float drop = abs(fract(run * 0.9 / uTall - uTime * 0.09 + vMore.y * 0.61) - 0.5) * uTall / 0.9;
    c = mix(c, mix(glow, hot, 0.25 + 0.5 * focus), smoothstep(0.075, 0.06, drop / (0.35 + 0.65 * smoothstep(0.80, 1.0, nv))) * smoothstep(0.88, 0.93, nv) * on * focus * step(vMore.x, 0.5) * 0.8);
    c = mix(c, uHeard * 0.8, 0.7 * smoothstep(0.0, 0.1, vMore.z - along * 0.9));
    c = mix(c, glow, 0.5 * vLife.w * smoothstep(0.6, 1.0, sin(run * 16.0 - uTime * 3.0)));
    // It comes out of the dark, and its roots go back into it: sooner where they are under the ground.
    c *= mix(0.22, 1.0, smoothstep(0.0, 0.24, along)) * (1.0 - 0.5 * aside);
    gl_FragColor = vec4(shown(c), 1.0);
  }`;

/* ---- the leaves ---- */

const LEAF_SHAPE = "float halfWidth(float u) { return u <= 0.0 || u >= 1.0 ? 0.0 : 0.80 * pow(u, 0.58) * pow(1.0 - u, 0.88); }";

export const LEAF_VERTEX = /* glsl */ `
  attribute vec4 aSpot; // where, how long
  attribute vec4 aWay;  // which way, how much it hangs
  attribute vec4 aFace; // which way it faces, how folded
  attribute vec4 aAxis; // which way its twig runs
  attribute vec3 aOf;   // question, place in the order of opening, seed
  uniform float uOpen;
  varying vec2 vLeaf;   // along (0 to 1), across (-1 to 1)
  varying vec3 vUp, vSide, vRound, vAt;
  varying vec4 vLife, vMore; // vMore: how open, seed, heard, how far out in the crown
  varying float vFlash, vStone, vMine;
  ${LEAF_SHAPE}
  ${LIFE}
  void main() {
    vLife = lifeOf(aOf.x);
    vec4 wear = wearOf(aOf.x), more = moreOf(aOf.x);
    // With every leaf open they take the colours of the answers: from the stem outwards yours, a rival's, nobody's.
    float mine = step(aOf.y, vLife.x), theirs = step(aOf.y, vLife.x + more.x) - mine;
    vLife.z = mix(vLife.z, theirs, step(0.5, more.y));
    vStone = step(0.5, more.y) * (1.0 - mine - theirs);
    vMine = more.y;
    float seed = aOf.z, u = position.x, q = position.y;
    // The leaves of a branch open one after another, from the stem outwards, and shut the other way round.
    float share = max(clamp((vLife.x * 1.16 - aOf.y) / 0.16, 0.0, 1.0) * step(0.003, vLife.x), more.y) * uOpen;
    float open = share * share * (3.0 - 2.0 * share) * (1.0 + 0.20 * sin(3.14159 * share)), shut = 1.0 - min(1.0, open);
    float L = aSpot.w * (0.6 + 0.4 * wear.x) * (1.0 - 0.22 * shut) * (1.0 + 0.10 * max(0.0, vLife.y)) * (1.0 - smoothstep(0.3, 1.1, wear.y));

    // Shut, it lies along its twig and wraps round it, one over the other, like the scales of a bud.
    vec3 A = aAxis.xyz, away = normalize(aWay.xyz - A * dot(aWay.xyz, A) + 1e-4);
    vec3 D = normalize(mix(aWay.xyz, A + away * (0.05 + 0.13 * seed), shut));
    vec3 N = mix(aFace.xyz, -away, shut) + cross(D, away) * 0.4 * sin(3.14159 * shut);
    N = normalize(N - D * dot(N, D));
    vec3 S = cross(D, N);
    float k = mix(aWay.w, -0.35, shut) + sin(uTime * (1.1 + seed) + seed * 40.0) * 0.10 * uWind * (1.0 - 0.7 * shut);
    k = abs(k) < 0.02 ? 0.02 : k;
    float fold = mix(aFace.w, 0.85, shut) - 0.5 * max(0.0, open - 1.0), bend = k * u, v = q * halfWidth(u);
    vec3 up = N * cos(bend) + D * sin(bend);
    vec3 p = aSpot.xyz + L * (D * (sin(bend) / k + 0.05 * (1.0 - shut)) - N * (1.0 - cos(bend)) / k + S * v * cos(fold) + up * abs(v) * sin(fold));
    // Letting go: it turns, drifts and sinks.
    float fall = wear.y * (0.6 + 0.8 * seed);
    p += vec3(sin(fall * 5.0 + seed * 20.0) * 0.18, -0.9 * fall * fall, cos(fall * 4.0 + seed * 9.0) * 0.12) * step(0.001, wear.y);

    mat3 turn = mat3(modelMatrix);
    vec4 world = modelMatrix * vec4(swayed(sunk(p, max(vLife.x, more.y))), 1.0);
    vec3 round = (p - vec3(0.02 * uTall, ${f(GROUND)} + 0.55 * uTall, 0.0)) / (uTall * vec3(0.5, 0.40, 0.5));
    vUp = normalize(turn * up) * cos(fold);
    vSide = normalize(turn * S) * sin(fold);
    vRound = normalize(turn * (normalize(round + 1e-4) + 0.45 * D + away * 1.4 * shut));
    vAt = world.xyz;
    vLeaf = vec2(u, q);
    vMore = vec4(share, seed, wear.z, length(round));
    vFlash = sin(3.14159 * share) * min(1.0, wear.w * 0.8);
    gl_Position = L < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * world;
  }`;

export const LEAF_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vLeaf;
  varying vec3 vUp, vSide, vRound, vAt;
  varying vec4 vLife, vMore;
  varying float vFlash, vStone, vMine;
  ${LEAF_SHAPE}
  ${AIR}
  void main() {
    float u = vLeaf.x, q = vLeaf.y, w = halfWidth(u), a = abs(q) * w, seed = vMore.y;
    float slope = (halfWidth(u + 0.01) - halfWidth(u - 0.01)) / 0.02;
    /** Leaf lengths per pixel, and pixels to the edge. */
    float px = 0.5 * (fwidth(u) + fwidth(q) * w) + 1e-4, edge = (w - a) / sqrt(1.0 + min(9.0, slope * slope)) / px;
    float whose = vLife.z, focus = max(0.0, vLife.y), aside = max(0.0, -vLife.y) * 3.0;
    vec3 glow = mix(uGold, uIce, whose), deep = mix(uGoldDeep, uIceDeep, whose), hot = mix(uGoldHot, uIceHot, whose), dusk = mix(uGoldShade, uIceShade, whose);
    // On your own plant somebody else's leaves keep to the background, and nobody's even more.
    if (vMine > 0.5 && whose > 0.5) { glow = uSlate; deep = uSlateDeep; hot = uSlateHot; dusk = uSlateShade; }
    if (vStone > 0.5) { glow = uAsh; deep = uAshDeep; hot = uAshHot; dusk = uAshShade; }
    // Where the colour says who was named, it has to hold in the shade as well.
    dusk = mix(dusk, deep, 0.62 * vMine);

    // Lit as one round bush first, as a leaf second. Its two halves never have quite the same tone.
    vec3 N = normalize(vUp - vSide * sign(q));
    N *= sign(dot(N, cameraPosition - vAt));
    float lum = dot(normalize(0.50 * N + 0.85 * vRound), SUN) * 0.5 + 0.5, near = flylight(vAt);
    lum += (q > 0.0 ? 0.05 : -0.05) + 0.15 * (seed - 0.5) - 0.30 * (1.0 - smoothstep(0.35, 0.92, vMore.w)) + 0.42 * near + 0.07 * focus;

    // Open: four flat tones, from dusk to the light on top.
    vec3 c = mix(dusk, mix(dusk, deep, 0.75), cut(0.34, lum));
    c = mix(c, mix(deep, glow, 0.52), cut(0.53, lum));
    c = mix(c, mix(glow, hot, 0.40), cut(0.80, lum));
    // As it opens, light runs through it once.
    c = mix(c, hot, 0.45 * vFlash);
    // Lines in a darker shade of the same colour, never black: the rib, and the outline.
    vec3 ink = c * mix(vec3(1.0), deep / max(deep.r, max(deep.g, deep.b)), 0.45);
    c = mix(c, ink * 0.74, smoothstep(1.5, 0.5, a / px) * step(u, 0.9));
    vec3 line = mix(ink * 0.34, dusk * 0.55, 0.35);
    c = mix(c, line, smoothstep(1.7, 0.7, edge));

    // Shut: the colour of bark, lit only by whoever flies past.
    float on = smoothstep(0.05, 0.60, vMore.x), low = lum - 0.42 * near;
    vec3 bark = mix(uWireDark, uIceShade, 0.8 * whose);
    vec3 asleep = mix(bark * 0.30, bark * 0.75, cut(0.42, low));
    asleep = mix(asleep, bark * 1.5, cut(0.72, low));
    asleep = mix(asleep, deep * 0.8, cut(0.30, near));
    vec3 rim = asleep * 0.35;
    // Could still open: light runs along its edge.
    rim = mix(rim, glow, vLife.w * (0.25 + 0.75 * smoothstep(0.2, 1.0, sin(u * 5.0 + seed * 9.0 - uTime * 2.4))));
    asleep = mix(asleep, uHeard * 0.55, step(0.004, vMore.z) * smoothstep(0.0, 0.2, vMore.z * 1.2 - 0.2 * seed - u * 0.4));
    asleep = mix(asleep, rim, smoothstep(1.7, 0.7, edge));
    c = mix(asleep, c, on) * (1.0 - 0.55 * aside);
    gl_FragColor = vec4(shown(c), 1.0);
  }`;

/* ---- the tree it could become: a cloud of faint points ---- */

export const HINT_VERTEX = /* glsl */ `
  attribute vec4 aSpot;
  uniform float uPer;
  varying float vSeed;
  ${LIFE}
  void main() {
    vSeed = aSpot.w;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(swayed(aSpot.xyz), 1.0);
    gl_PointSize = uPer * (0.9 + 1.2 * fract(vSeed * 13.0));
  }`;
export const HINT_FRAGMENT = /* glsl */ `
  uniform float uTime, uStrength;
  varying float vSeed;
  ${AIR}
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = 1.0 - dot(q, q);
    if (d < 0.0) discard;
    float a = uStrength * (0.45 + 0.55 * sq(0.5 + 0.5 * sin(uTime * (0.4 + vSeed) + vSeed * 50.0))) * smoothstep(0.0, 0.6, d);
    gl_FragColor = vec4(shown(uWire * 0.8) * a, 0.0);
  }`;

/* ---- an answer on its way in ---- */

export const LIGHT_VERTEX = /* glsl */ `
  attribute vec3 aSpot;   // the leaf it goes to
  attribute vec4 aAnswer; // awake, says your name, landed, seed
  attribute float aOf;
  varying vec2 vAt;
  varying vec3 vLook; // how bright, says your name, whose
  ${LIFE}
  void main() {
    float seed = aAnswer.w, away = 1.0 - aAnswer.z;
    // Out of the dark in a wide curl, and down onto its leaf.
    float turn = seed * 6.283 + away * (3.4 + 2.0 * seed);
    vec3 p = swayed(aSpot) + away * away * uTall * vec3(cos(turn) * (0.9 + 1.2 * seed), 0.3 + 0.8 * fract(seed * 7.0) + 0.3 * sin(turn * 1.7), sin(turn) * 0.7);
    vAt = position.xy;
    vLook = vec3(aAnswer.x * smoothstep(0.0, 0.12, away) * smoothstep(1.0, 0.8, away), aAnswer.y, lifeOf(aOf).z);
    vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
    view.xy += position.xy * 0.085;
    view.z += 0.05;
    gl_Position = vLook.x < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
  }`;

/** A firefly: a small round light, and very little round it. */
const SPARK = /* glsl */ `
  vec3 spark(vec3 glow, vec3 hot, float d) { return mix(glow, hot, smoothstep(0.24, 0.10, d)) * (smoothstep(0.22, 0.13, d) + 0.03 * sq(1.0 - d)); }`;

export const LIGHT_FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vLook;
  ${AIR}
  ${SPARK}
  void main() {
    float d = length(vAt);
    if (d > 1.0) discard;
    gl_FragColor = vec4(shown(spark(mix(uGold, uIce, vLook.z), mix(uGoldHot, uIceHot, vLook.z), d)) * vLook.x, 0.0);
  }`;

/* ---- live wires from the plant to the page ---- */

export const ROOT_VERTEX = /* glsl */ `
  uniform vec3 uP0, uP1, uP2, uP3, uP4;
  uniform float uThick, uGrown, uTime, uSplit, uLevel; // after uSplit it runs straight on, level, as the edge of a card
  varying vec3 vN, vAt, vWire; // vWire: round, along, which strand
  vec3 curve(float t) {
    if (t > uSplit) return mix(uP3, uP4, (t - uSplit) / (1.0 - uSplit));
    t /= uSplit;
    float s = 1.0 - t;
    return s * s * s * uP0 + 3.0 * s * s * t * uP1 + 3.0 * s * t * t * uP2 + t * t * t * uP3;
  }
  void main() {
    float t = min(position.y, uGrown), strand = float(gl_InstanceID);
    vec3 way = normalize(curve(min(1.0, t + 0.004)) - curve(max(0.0, t - 0.004)) + vec3(1e-6));
    vec3 side = normalize(cross(way, vec3(0.0, 0.0, 1.0)) + vec3(1e-6)), up = cross(side, way);
    // Three threads that lie loosely round each other, closer together at both ends.
    float a = t * 11.0 + strand * 2.094 + 0.15 * sin(uTime * 0.6 + strand);
    // A root of the plant where it starts; one fine line by the time it is the edge of a card.
    float level = uLevel * smoothstep(uSplit - 0.2, uSplit, t);
    vec3 off = (side * cos(a) + up * sin(a)) * uThick * (0.95 + 2.1 * sin(3.14159 * min(1.0, position.y / uSplit))) * (1.0 - level);
    vN = side * cos(position.x) + up * sin(position.x);
    float tip = max(smoothstep(0.0, 0.03, uGrown - position.y + 0.0001), step(0.999, uGrown));
    float thick = uThick * mix(1.0, mix(2.0, 0.56, smoothstep(0.0, 0.62, t)), uLevel);
    vAt = curve(t) + off + vN * thick * (strand < 0.5 ? 0.78 : 0.44 * (1.0 - level)) * tip;
    vWire = vec3(position.x / 6.28318, position.y, strand);
    gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
  }`;

export const ROOT_FRAGMENT = /* glsl */ `
  uniform float uGrown, uLit, uFlow, uAlive;
  uniform vec4 uBeads, uBeads2;
  varying vec3 vN, vAt, vWire;
  ${AIR}
  /** A bead of light with a short tail behind it. */
  float bead(float at, float along) {
    float d = (at - along) * uFlow;
    return at < 0.0 ? 0.0 : exp(-sq(d * 110.0)) + 0.5 * step(0.0, d) * exp(-d * 24.0);
  }
  void main() {
    if (vWire.y > uGrown) discard;
    float along = vWire.y, lead = step(vWire.z, 0.5), lum = dot(normalize(vN), SUN) * 0.5 + 0.5 + 0.5 * flylight(vAt);
    vec3 c = mix(uWire * mix(0.45, 0.75, uLit), mix(uWire * 1.25, uGold, uLit), lead) * mix(0.5, 1.0, cut(0.36, lum));
    float s = bead(uBeads2.x, along) + bead(uBeads2.y, along);
    for (int i = 0; i < 4; i++) s += bead(uBeads[i], along);
    c = mix(c, mix(uGold, uGoldHot, min(1.0, s)), min(1.0, s) * uAlive * mix(0.3, 1.0, lead));
    // Bright where it is still growing.
    c = mix(c, uGoldHot, exp(-abs(along - uGrown) * 60.0) * step(uGrown, 0.995));
    gl_FragColor = vec4(shown(c), 1.0);
  }`;

/* ---- fireflies ---- */

/** A firefly is a light and the trail it leaves: itself a moment ago, and a moment before that. */
export const FLY_VERTEX = /* glsl */ `
  attribute vec4 aFly;
  uniform float uTime, uTail, uGather, uReach;
  uniform vec3 uRoom, uHome; // half the room; where the plant's middle is
  uniform vec4 uHand;
  varying vec2 vAt;
  varying float vBack, vShine, vHead;
  vec3 flight(vec4 s, float now) {
    float t = now * (0.10 + 0.10 * s.w) + s.x * 90.0;
    vec3 swirl = vec3(
      sin(t * 1.7 + s.y * 9.0) + 0.55 * sin(t * 3.9 + s.z * 7.0) + 0.16 * sin(t * 9.3 + s.x * 20.0),
      sin(t * 1.3 + s.z * 8.0) + 0.5 * cos(t * 3.1 + s.x * 6.0) + 0.16 * cos(t * 8.1 + s.y * 20.0),
      cos(t * 1.1 + s.x * 9.0));
    vec3 p = vec3((s.y * 2.0 - 1.0) * uRoom.x, (s.z * 2.0 - 1.0) * uRoom.y, (s.w * 2.0 - 1.0) * uRoom.z) + swirl * vec3(0.75, 0.42, 0.4);
    // Those that have found the plant stay with it.
    float a = s.y * 6.283 + t * 0.6, r = uReach * (0.35 + 0.85 * sqrt(s.z));
    vec3 home = uHome + vec3(cos(a) * r, (s.w - 0.42) * uReach * 1.25, sin(a) * r * 0.7) + swirl * uReach * vec3(0.22, 0.16, 0.16);
    p = mix(p, home, smoothstep(0.0, 0.08, uGather - s.x));
    // Towards the pointer, but never all the way.
    vec2 to = uHand.xy - p.xy;
    p.xy += to * uHand.w * 0.55 * exp(-dot(to, to) * 0.35) * (0.3 + 0.7 * s.z);
    return p;
  }
  void main() {
    // position: across, along the trail (0 the firefly, 1 its end), and whether this is the light itself.
    vHead = position.z;
    vBack = vHead > 0.5 ? 0.0 : position.y;
    vAt = position.xy;
    float t = uTime - vBack * uTail * (0.4 + 0.8 * aFly.w);
    // It blinks slowly, in its own time; the trail remembers.
    vShine = 0.08 + 0.92 * smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(t * (0.7 + 1.1 * aFly.z) + aFly.x * 60.0));
    vec3 p = flight(aFly, t);
    vec4 view = viewMatrix * vec4(p, 1.0);
    if (vHead > 0.5) view.xy += position.xy * (0.060 + 0.045 * aFly.z);
    else {
      vec2 way = (viewMatrix * vec4(flight(aFly, t + 0.03) - p, 0.0)).xy;
      way = length(way) > 1e-6 ? normalize(way) : vec2(1.0, 0.0);
      view.xy += vec2(-way.y, way.x) * position.x * 0.0070 * (1.0 - 0.8 * vBack);
    }
    gl_Position = projectionMatrix * view;
  }`;

export const FLY_FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying float vBack, vShine, vHead;
  uniform float uBright;
  ${AIR}
  ${SPARK}
  void main() {
    vec3 c;
    if (vHead > 0.5) {
      float d = length(vAt);
      if (d > 1.0) discard;
      c = spark(uGold, uGoldHot, d);
    } else c = mix(uGoldDeep, uGold, 1.0 - vBack) * (1.0 - vAt.x * vAt.x) * sq(1.0 - vBack) * 0.30;
    gl_FragColor = vec4(shown(c) * vShine * uBright, 0.0);
  }`;

/* ---- the one that shows the way ---- */

/** How many places it remembers. */
export const PATH = 40;
/** Half the mark's width and height, and its middle, in the units of shell/firefly.ts. */
export const GUIDE_VERTEX = /* glsl */ `
  uniform vec4 uPath[${PATH}]; // where it has been, newest first; w is how bright it was
  uniform float uSize, uSide;
  varying vec2 vAt;
  varying float vBack, vShine, vHead;
  void main() {
    vHead = position.z;
    vAt = position.xy;
    vec4 view;
    if (vHead > 0.5) {
      view = viewMatrix * vec4(uPath[0].xyz, 1.0);
      vec2 way = (viewMatrix * vec4(uPath[0].xyz - uPath[4].xyz, 0.0)).xy;
      // It flies level and only leans into its way, never on its back.
      float lean = clamp(way.y / (abs(way.x) + 0.12), -0.6, 0.6) * smoothstep(0.0, 0.2, length(way));
      vec2 q = position.xy * uSize * vec2(1.52, 1.0);
      q = vec2(q.x * cos(lean) - q.y * sin(lean), q.x * sin(lean) + q.y * cos(lean));
      view.xy += vec2(q.x * uSide, q.y);
      vBack = 0.0;
      vShine = uPath[0].w;
    } else {
      float k = position.y * ${f(PATH - 2)};
      int i = int(k);
      vec4 at = mix(uPath[i], uPath[i + 1], k - float(i));
      view = viewMatrix * vec4(at.xyz, 1.0);
      vec2 way = (viewMatrix * vec4(uPath[i].xyz - uPath[i + 1].xyz, 0.0)).xy;
      way = length(way) > 1e-5 ? normalize(way) : vec2(1.0, 0.0);
      view.xy += vec2(-way.y, way.x) * position.x * uSize * 0.045 * (1.0 - 0.85 * position.y);
      vBack = position.y;
      vShine = at.w;
    }
    gl_Position = projectionMatrix * view;
  }`;

/** The logo itself, flying. Its picture (Fireflies.ts) has the body in red, the near wings in green, the far one in blue. */
export const GUIDE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uMark;
  varying vec2 vAt;
  varying float vBack, vShine, vHead;
  ${AIR}
  vec4 mark(vec2 p) { return texture2D(uMark, clamp(p * 0.5 + 0.5, 0.0, 1.0)); }
  void main() {
    if (vHead < 0.5) {
      vec3 t = mix(uGoldDeep, uGold, sq(1.0 - vBack)) * (1.0 - vAt.x * vAt.x) * pow(1.0 - vBack, 1.8) * 0.4;
      gl_FragColor = vec4(shown(t) * vShine, 0.0);
      return;
    }
    // Wings beat round the place where they grow from the back.
    const vec2 ROOT = vec2(0.32, -0.09);
    float beat = 0.5 + 0.5 * sin(uTime * 30.0);
    vec2 up = ROOT + (vAt - ROOT) * vec2(1.0, 1.0 / mix(0.50, 1.04, beat)), low = ROOT + (vAt - ROOT) * vec2(1.0, 1.0 / mix(1.05, 0.55, beat));
    float body = mark(vAt).r, near = mark(up).g, far = mark(low).b;
    vec2 tail = (vAt - vec2(-0.06, -0.19)) * vec2(1.52, 1.0);
    float a = min(1.0, body + 0.70 * near + 0.35 * far);
    vec3 c = mix(mix(uGold, uGoldHot, 0.45), mix(uGold, uGoldHot, smoothstep(-0.6, 0.5, vAt.x)), body) * a;
    c += uGold * 0.16 * exp(-dot(tail, tail) * 9.0);
    gl_FragColor = vec4(shown(c), a) * vShine;
  }`;
