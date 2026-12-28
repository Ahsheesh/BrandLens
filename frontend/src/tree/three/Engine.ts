// Draws the stage. The page says where each tree's box is and what the tree looks like; this follows, with springs.
// Nothing in here decides anything about the business.
import { Color, Group, LinearSRGBColorSpace, NoToneMapping, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, WebGLRenderer } from "three";
import type { IUniform } from "three";
import { ease, FULL, GROUND } from "../plant";
import { LENS, stage } from "../stage";
import type { Drawing, Point, Portrait, RootSpec, TreeSpec } from "../stage";
import { Fireflies, Guide } from "./Fireflies";
import { Root } from "./Root";
import type { Uniforms } from "./shapes";
import { Tree } from "./Tree";
import { FEET, Wall } from "./Wall";

/** `TALL`: how much of the world the camera sees from top to bottom, where the plants stand. */
const { fov: FOV, away: AWAY, tall: TALL } = LENS;
/** Seconds a tree takes to grow when it is seen for the first time. */
const GROWING = 2.6;

/** The colours the shaders share, and the tokens they come from. */
const COLORS = {
  uWire: "--wire", uWireDark: "--wire-dark", uKey: "--moon", uHeard: "--sap",
  uGold: "--glow", uGoldDeep: "--glow-deep", uGoldHot: "--glow-hot", uGoldShade: "--glow-shade", uIce: "--cool", uIceDeep: "--cool-deep", uIceHot: "--cool-hot", uIceShade: "--cool-shade",
  uSlate: "--theirs", uSlateDeep: "--theirs-deep", uSlateHot: "--theirs-hot", uSlateShade: "--theirs-shade",
  uAsh: "--stone", uAshDeep: "--stone-deep", uAshHot: "--stone-hot", uAshShade: "--stone-shade",
} as const;

const token = (name: string) => new Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#808080");

/** Five numbers that say where a tree stands and how it is held. */
type Held = [x: number, y: number, size: number, yaw: number, pitch: number, roll: number];

class Standing {
  tree: Tree;
  spec: TreeSpec;
  place: unknown;
  /** How far it still is from where it should be, and how fast that shrinks. */
  slip: Held = [0, 0, 0, 0, 0, 0];
  slipV: Held = [0, 0, 0, 0, 0, 0];
  held: Held | null = null;
  open: number;
  grown: number;
  /** How old the plant is, 0–1, and how flat its crown, on their way to what the page says. */
  years: number;
  fan: number;
  /** Seconds since it was first seen. */
  age = 0;
  /** Seconds since the page let go of it. */
  alone = 0;
  speed: Float32Array;
  drag = new Vector2();
  settled = false;
  /** Branches dropping their leaves by themselves, and for how long already. */
  shedding = new Map<number, number>();

  constructor(spec: TreeSpec, air: Uniforms, world: Group) {
    this.spec = spec;
    this.place = spec.place;
    this.tree = new Tree(spec.branches.length, spec.seats, air);
    this.years = spec.age ?? 1;
    this.fan = spec.fan ?? 0;
    this.speed = new Float32Array(spec.branches.length);
    this.grown = spec.unfold ? 0 : spec.risen;
    this.open = spec.open;
    if (!spec.unfold) this.jump();
    world.add(this.tree.group);
  }

  /** Straight to how it should look, with nothing in between. */
  jump() {
    const { life, wear, more, answers } = this.tree;
    this.spec.branches.forEach((b, i) => {
      life.set([b.lit, b.focus, b.whose, b.hope], i * 4);
      wear.set([b.shed > 1 ? 0.2 : 1, b.shed, b.heard, 0], i * 4);
      more.set([b.cold ?? 0, b.cold === undefined ? 0 : 1], i * 4);
    });
    this.spec.lights.forEach((l, i) => answers.set([l.on, l.you, l.landed ?? 1], i * 4));
    this.years = this.spec.age ?? 1;
    this.fan = this.spec.fan ?? 0;
    this.open = this.spec.open;
    this.grown = this.spec.risen;
    this.slip.fill(0);
    this.slipV.fill(0);
    this.speed.fill(0);
    this.shedding.clear();
    this.tree.touch();
    this.settled = false;
  }
}

/** A live root on its way to a card. It hangs: brush past and it swings. */
class Reaching {
  root: Root;
  spec: RootSpec;
  a = new Vector3();
  b = new Vector3();
  va = new Vector3();
  vb = new Vector3();
  grown = 0;
  lit = 0;
  beads = [0, 0.27, 0.53, 0.8];
  others = [0.14, 0.6];
  constructor(spec: RootSpec, air: Uniforms, world: Group) {
    this.spec = spec;
    this.root = new Root(air);
    world.add(this.root.mesh);
  }
}

export interface EngineOptions {
  /** Draw even without a graphics card (`?3d=on`). */
  forced: boolean;
  calm: boolean;
  onGiveUp: () => void;
}

export class Engine implements Drawing {
  private gl: WebGLRenderer;
  private scene = new Scene();
  private world = new Group();
  private studio = new Group();
  private camera = new PerspectiveCamera(FOV, 1, 0.1, 60);
  private air: Uniforms;
  private wall: Wall;
  private flies: Fireflies;
  private guide: Guide;
  /** The fireflies that light things up: the guide, and three that stay with the plant. */
  private lamps = Array.from({ length: 4 }, () => new Vector4());
  private standing = new Map<string, Standing>();
  private reaching = new Map<string, Reaching>();
  private portraits = new Map<HTMLCanvasElement, { tree: Tree; seats: Portrait["seats"] }>();
  private canvas: HTMLCanvasElement;
  private options: EngineOptions;
  private wide = 1;
  private high = 1;
  private left = 0;
  private top = 0;
  /** CSS pixels per world unit. */
  private per = 100;
  private sharp: number;
  private look = new Vector2();
  private lookAt = new Vector2();
  private hand = 0;
  private wind = 0;
  /** Where the light comes from, for the wall and the fireflies: middle and size of your own tree. */
  private middle = new Vector3(0, 0, 1);
  private warm = 0;
  private lead: Standing | null = null;
  private beat = 0;
  private restless = 2;
  private pace = { time: 0, frames: 0, age: 0, poor: 0 };

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
    this.canvas = canvas;
    this.options = options;
    this.gl = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: !options.forced });
    const ctx = this.gl.getContext();
    const info = ctx.getExtension("WEBGL_debug_renderer_info");
    const card = info ? String(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    if (!options.forced && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(card)) {
      this.gl.dispose();
      throw new Error("no graphics card");
    }
    this.sharp = Math.min(window.devicePixelRatio || 1, 1.75);
    // The shaders write finished colours themselves.
    this.gl.outputColorSpace = LinearSRGBColorSpace;
    this.gl.toneMapping = NoToneMapping;
    this.gl.setClearColor(0x000000, 0);
    this.camera.position.set(0, 0, AWAY);

    this.air = { uTime: { value: 0 }, uHigh: { value: 900 }, uFlies: { value: this.lamps } };
    for (const name of Object.keys(COLORS)) this.air[name] = { value: new Color() };
    this.wall = new Wall(this.air.uGold.value, this.air.uIce.value, this.air.uKey.value);
    this.flies = new Fireflies(46, this.air);
    this.guide = new Guide(this.air);
    this.scene.add(this.world, this.studio, this.wall.mesh, this.flies.mesh, this.guide.mesh);
    this.dress(null);
    this.resize();
  }

  // ---- what the page can ask for ----

  paper(from: Point | null) {
    this.dress(from);
  }

  /** Colours from the page's tokens: another part of the app, or another theme. */
  dress(from: Point | null) {
    for (const [name, key] of Object.entries(COLORS)) (this.air as Record<string, IUniform<Color>>)[name].value.copy(token(key));
    const ground = token(`--${stage.hung}`);
    this.wall.hang(ground, from ? { x: (from.x - this.left) / this.high, y: 1 - (from.y - this.top) / this.high } : null);
    this.wall.uniforms.uSoil.value.copy(token("--soil"));
    this.restless = 2;
  }

  resize() {
    const box = this.canvas.getBoundingClientRect();
    this.wide = Math.max(1, box.width);
    this.high = Math.max(1, box.height);
    this.per = this.high / TALL;
    this.gl.setPixelRatio(this.sharp);
    this.gl.setSize(this.wide, this.high, false);
    this.camera.aspect = this.wide / this.high;
    this.camera.updateProjectionMatrix();
    this.wall.uniforms.uAspect.value = this.wide / this.high;
    this.wall.uniforms.uTall.value = this.high;
    this.air.uHigh.value = this.high * this.sharp;
    this.flies.uniforms.uRoom.value.set((TALL * this.camera.aspect) / 2, TALL / 2, 2.2);
    this.restless = 2;
  }

  calm(on: boolean) {
    this.options.calm = on;
    this.restless = 2;
  }

  point(at: Point | null) {
    if (at) this.lookAt.set(((at.x - this.left) / this.wide) * 2 - 1, 1 - ((at.y - this.top) / this.high) * 2);
    else this.lookAt.set(0, 0);
    this.hand = at ? 1 : 0;
    this.restless = Math.max(this.restless, 0.8);
  }

  gust(strength: number) {
    this.wind = Math.max(this.wind, strength);
    this.restless = Math.max(this.restless, 1);
  }

  shed(key: string, branch: number, wait = 0) {
    const s = this.standing.get(key);
    if (!s || s.shedding.has(branch) || branch >= s.tree.n) return;
    s.shedding.set(branch, -wait);
    this.restless = 3;
  }

  leafAt(key: string, of: number): Point | null {
    const s = this.standing.get(key);
    if (!s?.held || of >= s.tree.n) return null;
    s.tree.group.updateMatrixWorld();
    const at = V.set(...s.tree.leafAt(of)).applyMatrix4(s.tree.group.matrixWorld).project(this.camera);
    return { x: this.left + ((at.x + 1) / 2) * this.wide, y: this.top + ((1 - at.y) / 2) * this.high };
  }

  pick(key: string, at: Point) {
    const s = this.standing.get(key);
    if (!s?.held) return null;
    // As far off as a fingertip, or a fifth of a branch on a large tree.
    const near = Math.max(30, 0.24 * s.held[2] * this.per) / (this.high / 2);
    return s.tree.pick(((at.x - this.left) / this.wide) * 2 - 1, 1 - ((at.y - this.top) / this.high) * 2, this.wide / this.high, near, this.camera);
  }

  portrait(canvas: HTMLCanvasElement, p: Portrait) {
    // A picture larger than the window is drawn as large as the window allows, then enlarged.
    const fits = Math.min(1, this.canvas.width / canvas.width, this.canvas.height / canvas.height);
    const w = Math.floor(canvas.width * fits);
    const h = Math.floor(canvas.height * fits);
    if (!w || !h) return;
    let kept = this.portraits.get(canvas);
    if (!kept || kept.tree.n !== p.branches.length || kept.seats !== p.seats) {
      kept?.tree.dispose();
      kept = { tree: new Tree(p.branches.length, p.seats, this.air), seats: p.seats };
      this.portraits.set(canvas, kept);
    }
    const { tree } = kept;
    let warm = 0;
    p.branches.forEach((b, i) => {
      tree.life.set([b.lit, b.focus, b.whose, b.hope], i * 4);
      tree.wear.set([b.shed > 1 ? 0.2 : 1, b.shed, b.heard, 0], i * 4);
      tree.more.set([b.cold ?? 0, b.cold === undefined ? 0 : 1], i * 4);
      warm += b.lit / p.branches.length;
    });
    tree.touch();
    Object.assign(tree.uniforms, { uTime: { value: p.time } });
    tree.uniforms.uOpen.value = p.open;
    tree.uniforms.uWarm.value = warm;
    tree.grow((p.age ?? 1) * p.grown);
    const aspect = w / h;
    tree.group.position.set((p.at.x - 0.5) * TALL * aspect, (0.5 - p.at.y) * TALL, 0);
    tree.group.scale.setScalar((p.at.size * TALL * aspect) / 2 / FULL);
    tree.group.rotation.set(p.pose.pitch, p.pose.yaw, p.pose.roll);
    this.studio.add(tree.group);

    this.world.visible = this.wall.mesh.visible = this.flies.mesh.visible = this.guide.mesh.visible = false;
    const ratio = this.gl.getPixelRatio();
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.gl.setViewport(0, 0, w / ratio, h / ratio);
    this.gl.setScissor(0, 0, w / ratio, h / ratio);
    this.gl.setScissorTest(true);
    this.air.uHigh.value = h;
    this.gl.render(this.scene, this.camera);
    this.air.uHigh.value = this.high * this.sharp;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, canvas.width, canvas.height);
    }
    this.studio.remove(tree.group);
    this.world.visible = this.wall.mesh.visible = this.flies.mesh.visible = this.guide.mesh.visible = true;
    this.camera.aspect = this.wide / this.high;
    this.camera.updateProjectionMatrix();
    this.restless = Math.max(this.restless, 0.1);
  }

  forget(canvas: HTMLCanvasElement) {
    this.portraits.get(canvas)?.tree.dispose();
    this.portraits.delete(canvas);
  }

  // ---- a frame ----

  private toWorld(p: Point, z: number, out: Vector3): Vector3 {
    // Further back things are drawn smaller, so they stand further out to end up at the same place on the screen.
    const k = (AWAY - z) / AWAY;
    return out.set(((p.x - this.left - this.wide / 2) / this.per) * k, ((this.high / 2 - (p.y - this.top)) / this.per) * k, z);
  }

  draw(time: number, dt: number) {
    const calm = this.options.calm;
    const box = this.canvas.getBoundingClientRect();
    this.left = box.left;
    this.top = box.top;
    if (box.bottom < 0 || box.top > window.innerHeight) return;

    let moving = this.wall.step(calm ? 10 : dt);
    // The tree turns a little as you move, so you see that it is round.
    this.look.lerp(this.lookAt, calm ? 0 : 1 - Math.exp(-dt * 2.2));
    this.wind *= Math.exp(-dt * 1.3);
    this.air.uTime.value = calm ? 12 : time;

    for (const [key, spec] of stage.trees) {
      let s = this.standing.get(key);
      if (s && (s.spec.seats !== spec.seats || s.tree.n !== spec.branches.length)) {
        // Another number of branches is another tree. It takes over where the old one stood.
        const was = s;
        this.remove(key);
        s = new Standing(spec, this.air, this.world);
        Object.assign(s, { held: was.held, grown: was.grown, years: was.years, fan: was.fan, open: was.open, age: Math.max(was.age, GROWING * 0.5) });
        const same = Math.min(was.tree.n, s.tree.n);
        s.tree.life.fill(0);
        s.tree.life.set(was.tree.life.subarray(0, same * 4));
        if (was.tree.n === s.tree.n) {
          s.tree.wear.set(was.tree.wear);
          s.tree.more.set(was.tree.more);
          Object.assign(s, { shedding: was.shedding, speed: was.speed });
        } else for (let i = same; i < s.tree.n; i++) s.tree.wear[i * 4] = 0;
        s.tree.touch();
        this.standing.set(key, s);
      }
      if (!s) {
        s = new Standing(spec, this.air, this.world);
        this.standing.set(key, s);
      }
      s.spec = spec;
      s.alone = 0;
    }
    let warm = 0;
    let lead: Standing | null = null;
    for (const [key, s] of this.standing) {
      if (!stage.trees.has(key)) {
        s.alone += dt;
        if (calm || s.alone > 1.1) {
          this.remove(key);
          continue;
        }
      }
      moving = this.hold(s, dt) || moving;
      if (s.tree.group.visible && (!lead || (s.spec.kind === "you" && lead.spec.kind !== "you"))) lead = s;
    }
    this.lead = lead;
    if (lead?.held) {
      const [x, y, size] = lead.held;
      const at = this.middle;
      const k = at.z === 1 || calm ? 1 : 1 - Math.exp(-dt * 5);
      at.set(at.x + (x - at.x) * k, at.y + (y + 0.25 * size - at.y) * k, at.z + (size * FULL * 0.62 - at.z) * k);
      warm = lead.tree.uniforms.uWarm.value * lead.grown;
    }
    this.warm += (warm - this.warm) * (calm ? 1 : 1 - Math.exp(-dt * 2));

    for (const [key, spec] of stage.roots) {
      let r = this.reaching.get(key);
      if (!r) this.reaching.set(key, (r = new Reaching(spec, this.air, this.world)));
      r.spec = spec;
      moving = this.swing(r, dt) || moving;
    }
    for (const [key, r] of this.reaching) if (!stage.roots.has(key)) {
      this.world.remove(r.root.mesh);
      r.root.dispose();
      this.reaching.delete(key);
    }

    this.restless = moving ? Math.max(this.restless, 0.35) : this.restless - dt;
    // With only the evening to show, half the frames are enough.
    if (this.restless <= 0 && (calm || this.beat++ % 2)) return;
    this.paint(time, dt);
    this.keepPace(dt);
  }

  private paint(time: number, dt: number) {
    const calm = this.options.calm;
    const u = this.wall.uniforms;
    u.uTime.value = calm ? 40 : time;
    u.uLook.value.copy(this.look);
    u.uWarm.value = this.warm;
    u.uTree.value.set((this.middle.x / TALL) + this.camera.aspect / 2, this.middle.y / TALL + 0.5, Math.max(0.12, this.middle.z / TALL));
    this.stand();
    const soil = stage.ground;
    u.uGround.value.set(soil ? 1 - (soil.top - this.top) / this.high : -1, soil ? 1 - (soil.bottom - this.top) / this.high : -2);
    this.lightUp(time, dt);

    const cover = this.uncovered();
    if (!cover) return;
    this.gl.setViewport(0, 0, this.wide, this.high);
    this.gl.setScissorTest(true);
    this.gl.setScissor(0, this.high - cover.y, cover.x, cover.y);
    this.gl.render(this.scene, this.camera);
  }

  /** The fireflies: who stays with the plant, where the guide is going, and what they shine on. */
  private lightUp(time: number, dt: number) {
    const calm = this.options.calm;
    const now = calm ? 12 : time;
    const { lead } = this;
    const f = this.flies.uniforms;
    const size = lead?.held?.[2] ?? 1;
    const top = lead ? lead.tree.shape.top * size : 1;
    const foot = lead?.held ? lead.held[1] + GROUND * size : -1;
    const soft = calm ? 1 : 1 - Math.exp(-dt * 2.6);
    f.uHome.value.lerp(V.set(this.middle.x, foot + top * 0.62, 0.15), soft);
    f.uReach.value += (Math.max(0.5, top * 0.62) - f.uReach.value) * soft;
    // A seedling has a few of them. A tree has them all.
    f.uGather.value += ((lead ? 0.24 + 0.62 * ease(0.3, 1, lead.years) : 0) - f.uGather.value) * soft * 0.5;
    f.uHand.value.set((this.look.x * TALL * this.camera.aspect) / 2, (this.look.y * TALL) / 2, 0, f.uHand.value.w + ((calm ? 0 : this.hand) - f.uHand.value.w) * (1 - Math.exp(-dt * 1.6)));

    const wanted = stage.guided;
    const to = wanted ? this.toWorld(wanted, 0.5, V) : lead?.held && !lead.alone ? V.set(this.middle.x + 0.5 * top, foot + top * 0.95, 0.6) : null;
    this.guide.step(to, wanted ? 0.1 : 0.24, f.uHome.value, wanted?.look ?? 0, now, Math.min(dt, 0.04), calm);
    this.lamps[0].set(this.guide.at.x, this.guide.at.y, this.guide.at.z, 0.42 * this.guide.glowing);
    for (let i = 1; i < 4; i++) this.flies.near(i * 2, now, this.lamps[i]);
    // The same lights on the dark behind, and the pointer with them.
    const { lamps } = this.wall;
    this.lamps.forEach((l, i) => {
      const k = TALL * ((AWAY - l.z) / AWAY);
      lamps[i].set(l.x / k + this.camera.aspect / 2, l.y / k + 0.5, l.w * (i ? 2.2 : 1.6), i ? 0.1 : 0.17);
    });
    lamps[4].set(((this.look.x + 1) / 2) * this.camera.aspect, (this.look.y + 1) / 2, 0.75 * f.uHand.value.w, 0.2);
  }

  /** Where the trees meet the ground: dark in front of them, and a pool of the light they carry. */
  private stand() {
    const { feet } = this.wall;
    let n = 0;
    for (const { tree, held, spec } of this.standing.values()) {
      if (!held || !tree.group.visible || n === FEET) continue;
      const k = TALL * ((AWAY - tree.group.position.z) / AWAY);
      const light = (0.12 + 0.88 * tree.uniforms.uWarm.value) * (spec.rings ?? 1);
      feet[n++].set(held[0] / k + this.camera.aspect / 2, (held[1] + GROUND * held[2]) / k + 0.5, (held[2] * Math.max(0.5, tree.shape.top * 0.62)) / k, spec.kind === "you" ? light : -light);
    }
    while (n < FEET) feet[n++].set(0, -9, 0, 0);
  }

  /** How far the picture shows before a page's sheet covers it. Nothing is drawn under the sheet. */
  private uncovered(): { x: number; y: number } | null {
    const sheet = document.querySelector("[data-covers]");
    if (!sheet) return { x: this.wide, y: this.high };
    const box = sheet.getBoundingClientRect();
    const beside = box.left - this.left > this.wide * 0.2;
    if (beside) return { x: Math.min(this.wide, box.left - this.left + 60), y: this.high };
    if (box.top - this.top <= 0 && box.bottom >= this.top + this.high) return null;
    return { x: this.wide, y: Math.min(this.high, Math.max(1, box.top - this.top + 60)) };
  }

  /** Moves one tree a frame closer to how the page wants it. True while it is still on its way. */
  private hold(s: Standing, dt: number): boolean {
    const { spec, tree } = s;
    const calm = this.options.calm;
    const spot = s.alone ? null : spec.spot();
    const z = spec.depth ?? 0;
    let moving = false;
    const before = s.held;
    s.age += dt;

    if (spot) {
      const at = this.toWorld(spot, z, V);
      const size = (spot.size / 2 / this.per / FULL) * ((AWAY - z) / AWAY);
      const goal: Held = [at.x, at.y, size, spec.pose.yaw, spec.pose.pitch, spec.pose.roll];
      if (s.held && s.place !== spec.place && !calm) for (let i = 0; i < 6; i++) s.slip[i] = s.held[i] - goal[i];
      s.place = spec.place;
      const next = goal.map((g, i) => {
        // A spring with a little give: it arrives, leans past, and settles.
        const pull = -26 * s.slip[i] - 9 * s.slipV[i];
        s.slipV[i] += pull * dt;
        s.slip[i] += s.slipV[i] * dt;
        if (Math.abs(s.slip[i]) < 0.0005 && Math.abs(s.slipV[i]) < 0.003) s.slip[i] = s.slipV[i] = 0;
        else moving = true;
        return g + s.slip[i];
      }) as Held;
      if (before) {
        const vx = (next[0] - before[0]) / Math.max(dt, 0.001);
        const vy = (next[1] - before[1]) / Math.max(dt, 0.001);
        s.drag.lerp(V2.set(Math.max(-1, Math.min(1, vx * 0.07)), Math.max(-1, Math.min(1, vy * 0.07))), 1 - Math.exp(-dt * 9));
      }
      s.held = next;
    } else if (!s.held) {
      tree.group.visible = false;
      return false;
    }
    if (calm) s.drag.set(0, 0);

    const risen = s.alone > 0.1 ? 0 : spec.risen;
    if (calm) s.grown = risen;
    else if (s.grown < risen) {
      // Quick out of the ground, slower towards the tips.
      s.grown = Math.min(risen, s.grown + (dt / GROWING) * (1.9 - 1.5 * s.grown));
    } else s.grown += (risen - s.grown) * (1 - Math.exp(-dt * 4.5));
    s.open += (spec.open - s.open) * (calm ? 1 : 1 - Math.exp(-dt * 2.4));
    const years = spec.age ?? 1;
    s.years += (years - s.years) * (calm ? 1 : 1 - Math.exp(-dt * 7));
    const fan = spec.fan ?? 0;
    s.fan = Math.abs(fan - s.fan) < 0.002 ? fan : s.fan + (fan - s.fan) * (calm ? 1 : 1 - Math.exp(-dt * 4));
    if (Math.abs(risen - s.grown) > 0.002 || Math.abs(spec.open - s.open) > 0.002 || Math.abs(years - s.years) > 0.001 || s.fan !== fan) moving = true;

    tree.group.visible = s.grown > 0.004;
    const [x, y, size, yaw, pitch, roll] = s.held!;
    tree.group.position.set(x, y, z);
    tree.group.scale.setScalar(Math.max(0.001, size));
    tree.group.rotation.set(pitch - this.look.y * 0.05, yaw + this.look.x * 0.3 - s.drag.x * 0.35, roll - s.drag.x * 0.05);
    tree.detail(size);
    tree.uniforms.uWind.value = calm ? 0 : 1 + this.wind * 3.4 + s.drag.length() * 2;
    tree.uniforms.uOpen.value = s.open;
    tree.grow(s.years * ease(-0.12, 1, s.grown) ** 0.8, s.fan);
    tree.dream(spec.dream ?? 0, Math.max(1.2, this.sharp * 1.15));
    return this.live(s, dt) || moving;
  }

  /** Light climbing, leaves falling, answers waking up. */
  private live(s: Standing, dt: number): boolean {
    const { spec, tree } = s;
    const { life, wear, more, answers } = tree;
    if (this.options.calm) {
      s.jump();
      tree.uniforms.uWarm.value = spec.branches.reduce((sum, b) => sum + b.lit, 0) / Math.max(1, tree.n);
      return false;
    }
    let moving = false;
    let warm = 0;
    // Light waits until there is a branch to climb.
    const wait = spec.unfold ? GROWING * 0.62 : 0;
    const follow = (row: Float32Array, k: number, goal: number, speed: number) => {
      const gap = goal - row[k];
      if (Math.abs(gap) < 0.0015) row[k] = goal;
      else {
        row[k] += gap * (1 - Math.exp(-dt * speed));
        moving = true;
      }
    };
    spec.branches.forEach((b, i) => {
      const k = i * 4;
      const held = s.age < wait + i * 0.05;
      const swapped = life[k + 2] !== b.whose;
      // A branch that changes hands goes dark first.
      if (swapped && life[k] < 0.03) life[k + 2] = b.whose;
      const letting = s.shedding.get(i);
      const goal = held || swapped || (letting !== undefined && letting > 0) ? 0 : b.lit;
      wear[k + 3] = Math.max(0, s.speed[i]);
      const gap = goal - life[k];
      if (Math.abs(gap) > 0.0008 || Math.abs(s.speed[i]) > 0.004) {
        const step = dt / 2;
        for (let half = 0; half < 2; half++) {
          s.speed[i] += ((goal - life[k]) * (swapped ? 120 : 26) - s.speed[i] * (swapped ? 21 : 8.4)) * step;
          life[k] += s.speed[i] * step;
        }
        if (life[k] < 0) life[k] = s.speed[i] = 0;
        moving = true;
      } else life[k] = goal;
      if (held && b.lit) moving = true;
      follow(life, k + 1, b.focus, 10);
      follow(life, k + 3, b.hope, 6);
      follow(wear, k + 2, held ? 0 : b.heard, 5);
      follow(more, k, b.cold ?? 0, 6);
      follow(more, k + 1, b.cold === undefined ? 0 : 1, 4);
      if (letting !== undefined) {
        // It lets go, stands bare for a moment, and has its leaves again.
        const now = letting + dt * (letting < 0 ? 1 : 0.52);
        moving = true;
        if (now > 2) s.shedding.delete(i);
        else s.shedding.set(i, now);
        wear[k + 1] = now > 2 ? 0 : Math.max(0, now);
        if (now > 2) wear[k] = 0.55;
      } else {
        follow(wear, k + 1, b.shed, b.shed ? 1.4 : 9);
        follow(wear, k, b.shed > 1 ? 0.2 : 1, b.shed > 1 ? 1.2 : 2.6);
      }
      warm += life[k] / tree.n;
    });
    spec.lights.forEach((l, i) => {
      const k = i * 4;
      const { of, nth } = spec.seats[i];
      const held = s.age < wait + 0.5 + of * 0.05 + nth * 0.06 || s.shedding.has(of);
      follow(answers, k, held ? 0 : l.on, 6);
      const landed = l.landed ?? 1;
      if (answers[k + 1] !== l.you || answers[k + 2] !== landed) {
        answers[k + 1] = l.you;
        answers[k + 2] = landed;
        moving = true;
      }
    });
    tree.uniforms.uWarm.value = warm;
    if (moving || !s.settled) tree.touch();
    s.settled = !moving;
    return moving;
  }

  private swing(r: Reaching, dt: number): boolean {
    const { spec, root } = r;
    const from = spec.from();
    const to = spec.to();
    root.mesh.visible = !!from && !!to && r.grown + spec.grown > 0.01;
    if (!from || !to) return false;
    const calm = this.options.calm;
    const level = !!spec.run;
    this.toWorld(from, -0.1, root.p0);
    this.toWorld(to, level ? -0.3 : -0.5, root.p3);
    const reach = root.p0.distanceTo(root.p3);
    // It leaves the trunk sideways, hangs, and comes into the card square to its edge.
    const [ox, oy] = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] }[spec.side];
    const restA = V.copy(root.p0);
    const restB = X.copy(root.p3);
    if (level) {
      // Along the ground first; then up beside the crown, the more so the higher the card is; and level where it arrives.
      const dx = root.p3.x - root.p0.x;
      const high = Math.max(0, Math.min(1, (root.p3.y - root.p0.y) / (Math.abs(dx) * 1.15)));
      restA.add(W.set(dx * (0.46 + 0.48 * high), -Math.abs(dx) * (0.2 - 0.04 * high), 0.3));
      restB.add(W.set(ox * Math.abs(dx) * (0.5 - 0.27 * high), 0, 0.1));
      this.toWorld({ x: to.x + spec.run!(), y: to.y }, -0.3, root.p4);
    } else {
      restA.add(W.set((root.p3.x - root.p0.x) * 0.2, -reach * 0.16, 0.5));
      restB.add(W.set(ox * reach * 0.44, oy * reach * 0.44 - (oy ? 0 : 0.17 * reach), 0.2));
    }
    if (calm || (r.a.lengthSq() === 0 && r.b.lengthSq() === 0)) {
      r.a.copy(restA);
      r.b.copy(restB);
    } else {
      for (const [now, v, rest] of [[r.a, r.va, restA], [r.b, r.vb, restB]] as const) {
        v.addScaledVector(W.copy(rest).sub(now), 46 * dt).multiplyScalar(Math.exp(-3.4 * dt));
        now.addScaledVector(v, dt);
      }
    }
    root.p1.copy(r.a);
    root.p2.copy(r.b);
    r.grown += (spec.grown - r.grown) * (calm ? 1 : 1 - Math.exp(-dt * 2.4));
    if (Math.abs(spec.grown - r.grown) < 0.002) r.grown = spec.grown;
    r.lit += ((spec.lit ? 1 : 0) - r.lit) * (1 - Math.exp(-dt * 7));
    const u = root.uniforms;
    const bent = (reach + root.p0.distanceTo(root.p1) + root.p1.distanceTo(root.p2) + root.p2.distanceTo(root.p3)) / 2;
    u.uLevel.value = level ? 1 : 0;
    u.uSplit.value = level ? bent / (bent + root.p3.distanceTo(root.p4)) : 1;
    u.uGrown.value = r.grown;
    u.uThick.value = 0.0155 + 0.004 * r.lit;
    u.uLit.value = r.lit;
    u.uFlow.value = spec.inward ? -1 : 1;
    // Light runs all the time, and four times as fast when you point at the card.
    const speed = dt * (0.15 + 0.5 * r.lit) * (3.4 / Math.max(2, reach));
    const run = (row: number[]) => {
      for (let i = 0; i < row.length; i++) row[i] = (row[i] + speed * (1 + 0.17 * i)) % 1.25;
    };
    if (!calm) {
      run(r.beads);
      run(r.others);
    }
    const show = r.grown > 0.96 && !calm;
    const at = (p: number | undefined, on = true) => (p === undefined || !show || !on ? -1 : (spec.inward ? 1.12 - p : p - 0.12));
    const busy = r.lit > 0.35;
    u.uBeads.value.set(at(r.beads[0]), at(r.beads[2]), at(r.beads[1], busy), at(r.beads[3], busy));
    u.uBeads2.value.set(at(r.others[0]), at(r.others[1], busy), -1, -1);
    return Math.abs(spec.grown - r.grown) > 0.002 || r.va.lengthSq() + r.vb.lengthSq() > 0.0004 || r.lit > 0.02;
  }

  /** Nudges the roots the pointer has just brushed past. */
  brush(at: Point, by: Point) {
    if (!this.reaching.size) return;
    const p = this.toWorld(at, -0.2, V2_3);
    for (const r of this.reaching.values()) {
      const near = Math.min(p.distanceTo(r.a), p.distanceTo(r.b));
      if (near > 0.9) continue;
      const push = (0.9 - near) * 0.05;
      r.va.add(W.set(by.x * push, -by.y * push, 0));
      r.vb.add(W.set(by.x * push, -by.y * push, 0));
      this.restless = 1;
    }
  }

  private remove(key: string) {
    const s = this.standing.get(key);
    if (!s) return;
    this.world.remove(s.tree.group);
    s.tree.dispose();
    this.standing.delete(key);
  }

  /** Too slow to be pleasant: a softer picture first, and the flat drawing if that isn't enough. */
  private keepPace(dt: number) {
    const p = this.pace;
    p.age += dt;
    if (this.options.forced || p.age < 2.5 || dt >= 0.1 || this.restless <= 0) return;
    p.time += dt;
    p.frames++;
    if (p.time < 1.6) return;
    const each = p.time / p.frames;
    p.time = p.frames = 0;
    if (each > 1 / 40 && this.sharp > 0.8) {
      this.sharp = Math.max(0.8, this.sharp - 0.3);
      this.resize();
    } else if (each > 1 / 14) {
      if (++p.poor >= 3) this.options.onGiveUp();
    } else p.poor = 0;
  }

  /** Everything built and ready before it is shown, so the first frame doesn't stutter. */
  async warmUp() {
    await this.gl.compileAsync(this.scene, this.camera);
  }

  dispose() {
    for (const key of [...this.standing.keys()]) this.remove(key);
    for (const r of this.reaching.values()) r.root.dispose();
    for (const p of this.portraits.values()) p.tree.dispose();
    this.flies.dispose();
    this.guide.dispose();
    this.wall.dispose();
    this.gl.dispose();
  }
}

const V = new Vector3();
const W = new Vector3();
const X = new Vector3();
const V2 = new Vector2();
const V2_3 = new Vector3();
