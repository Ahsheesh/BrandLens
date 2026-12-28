import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, DynamicDrawUsage, FloatType, Group, InstancedBufferAttribute, Mesh, NearestFilter, Points, RGBAFormat, ShaderMaterial, Vector3 } from "three";
import type { Camera, InstancedBufferGeometry } from "three";
import { FORK, FULL, grow, GROUND, leafOf, leafPoint, plantOf, POINTS, ROOT, seeded, shapeFor } from "../plant";
import type { LightSeat, Plant, Shape } from "../plant";
import { HINT_FRAGMENT, HINT_VERTEX, LEAF_FRAGMENT, LEAF_VERTEX, LIGHT_FRAGMENT, LIGHT_VERTEX, SINK, WIRE_FRAGMENT, WIRE_VERTEX } from "./shaders";
import { LUMINOUS, made, many, sheet, square } from "./shapes";
import type { Uniforms } from "./shapes";

/** Two sizes of everything: for a plant across the room, and for one right in front of you. */
type Detail = "fine" | "plain";
const LIMB = { fine: { pieces: 2, sides: 12 }, plain: { pieces: 1, sides: 8 } } as const;
const TWIG = { fine: { pieces: 1, sides: 5 }, plain: { pieces: 1, sides: 4 } } as const;
const BLADE = { fine: [14, 4], plain: [9, 2] } as const;

/** Tubes along every limb, twig and rootlet. Where the points are is read from a picture, so this is made once. */
function wiresOf(plant: Plant, detail: Detail): BufferGeometry {
  const all = { points: [] as number[], faces: [] as number[] };
  const thread: number[] = [];
  plant.threads.forEach((t, i) => {
    const tube = ({ pieces, sides }: { pieces: number; sides: number }, from: number, to: number) => {
      const rows = (to - from) * pieces;
      sheet(rows, sides, (j, k) => [k / sides, from + j / pieces, i], all);
      for (let k = 0; k < (rows + 1) * (sides + 1); k++) thread.push(t.of, t.nth, seeded(t.seed));
    };
    if (t.nth === 0) return tube(LIMB[detail], 0, POINTS - 1);
    if (t.nth < 3) tube({ ...TWIG[detail], pieces: LIMB[detail].pieces }, 0, ROOT - 1);
    tube(TWIG[detail], FORK, POINTS - 1);
  });
  const g = made(all.points, all.faces);
  g.setAttribute("aThread", new BufferAttribute(new Float32Array(thread), 3));
  return g;
}

/** Plants with the same number of questions share their threads; they are let go when the last one leaves. */
const shapes = new Map<string, { wires: BufferGeometry; users: number }>();
function borrow(plant: Plant, detail: Detail) {
  const key = `${plant.n}/${detail}`;
  let kept = shapes.get(key);
  if (!kept) shapes.set(key, (kept = { wires: wiresOf(plant, detail), users: 0 }));
  kept.users++;
  return kept.wires;
}
function giveBack(n: number, detail: Detail) {
  const key = `${n}/${detail}`;
  const kept = shapes.get(key);
  if (!kept || --kept.users > 0) return;
  // A page further on often wants the same one again.
  setTimeout(() => {
    if (kept.users > 0 || shapes.get(key) !== kept) return;
    kept.wires.dispose();
    shapes.delete(key);
  }, 4000);
}

/**
 * One plant. Every question is a branch with a spray of leaves: open as far as its answers name you, shut beyond. Change
 * `life`, `wear` and `answers`, call `touch()`; give it an age with `grow()`; and steer the rest through `uniforms`.
 */
export class Tree {
  readonly group = new Group();
  readonly n: number;
  readonly seats: readonly LightSeat[];
  /** Per question: lit (0–1), focus (−0.2 aside, 1 pointed at), whose (0 you, 1 a rival), hope (0–1). */
  readonly life: Float32Array;
  /** Per question: there (0–1), shed (0 has its leaves, 1.4 all gone), heard (0–1), and how fast its light is coming. */
  readonly wear: Float32Array;
  /** Per question: how many of its answers name only somebody else (0–1), and whether every leaf stays open to show it. */
  readonly more: Float32Array;
  /** Per answer: awake, says your name, landed (0 still flying in), seed. */
  readonly answers: Float32Array;
  readonly uniforms: Uniforms;
  shape: Shape;

  private plant: Plant;
  private now: Detail = "plain";
  private state: Float32Array;
  private stateMap: DataTexture;
  private nodes!: DataTexture;
  private wires: Mesh<BufferGeometry, ShaderMaterial>;
  private leaves: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private flying: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private hint: Points<BufferGeometry, ShaderMaterial> | null = null;
  private rows!: InstancedBufferAttribute[];
  private goal: InstancedBufferAttribute;
  private flight: InstancedBufferAttribute;

  constructor(n: number, seats: readonly LightSeat[], air: Uniforms) {
    this.n = Math.max(1, n);
    this.seats = seats;
    this.state = new Float32Array(this.n * 12);
    this.life = this.state.subarray(0, this.n * 4);
    this.wear = this.state.subarray(this.n * 4, this.n * 8);
    this.more = this.state.subarray(this.n * 8);
    for (let i = 0; i < this.n; i++) this.wear[i * 4] = 1;
    this.stateMap = new DataTexture(this.state, this.n, 3, RGBAFormat, FloatType);
    this.stateMap.magFilter = this.stateMap.minFilter = NearestFilter;
    this.stateMap.needsUpdate = true;
    this.uniforms = { ...air, uLife: { value: this.stateMap }, uNode: { value: null }, uWind: { value: 1 }, uTall: { value: 1 }, uOpen: { value: 1 }, uWarm: { value: 0 }, uStrength: { value: 0 }, uPer: { value: 2 } };

    this.plant = plantOf(this.n);
    this.shape = shapeFor(this.plant);
    this.wires = new Mesh(borrow(this.plant, this.now), new ShaderMaterial({ uniforms: this.uniforms, vertexShader: WIRE_VERTEX, fragmentShader: WIRE_FRAGMENT }));
    this.leaves = new Mesh(this.bladesFor(), new ShaderMaterial({ uniforms: this.uniforms, vertexShader: LEAF_VERTEX, fragmentShader: LEAF_FRAGMENT, side: DoubleSide }));

    const { points, faces } = square();
    const sparks = many(made(points, faces), seats.length);
    this.answers = new Float32Array(seats.length * 4);
    seats.forEach((_, i) => this.answers.set([0, 0, 1, seeded(i + 200)], i * 4));
    this.goal = new InstancedBufferAttribute(new Float32Array(seats.length * 3), 3).setUsage(DynamicDrawUsage);
    this.flight = new InstancedBufferAttribute(this.answers, 4).setUsage(DynamicDrawUsage);
    sparks.setAttribute("aSpot", this.goal);
    sparks.setAttribute("aAnswer", this.flight);
    sparks.setAttribute("aOf", new InstancedBufferAttribute(new Float32Array(seats.map((s) => s.of)), 1));
    this.flying = new Mesh(sparks, new ShaderMaterial({ uniforms: this.uniforms, vertexShader: LIGHT_VERTEX, fragmentShader: LIGHT_FRAGMENT, ...LUMINOUS }));
    this.flying.renderOrder = 2;

    for (const mesh of [this.wires, this.leaves, this.flying]) {
      // The shaders move the points, so three can't tell from the outside whether a mesh is in view.
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  /** One leaf shape, drawn once per leaf. Its rows lie closer together at both ends, where the outline turns. */
  private bladesFor(): InstancedBufferGeometry {
    const { leaves, threads } = this.plant;
    const [long, wide] = BLADE[this.now];
    const { points, faces } = sheet(long, wide, (j, i) => [(1 - Math.cos((Math.PI * j) / long)) / 2, (i * 2) / wide - 1, 0]);
    const g = many(made(points, faces), leaves.length);
    const { spot, way, face, axis } = this.shape;
    this.rows = (Object.entries({ aSpot: spot, aWay: way, aFace: face, aAxis: axis }) as [string, Float32Array][]).map(([name, array]) => {
      const row = new InstancedBufferAttribute(array, 4).setUsage(DynamicDrawUsage);
      g.setAttribute(name, row);
      return row;
    });
    g.setAttribute("aOf", new InstancedBufferAttribute(new Float32Array(leaves.flatMap((l) => [l.of, l.rank, l.seed])), 3));
    this.nodes?.dispose();
    this.nodes = new DataTexture(new Float32Array(POINTS * threads.length * 8), POINTS, threads.length * 2, RGBAFormat, FloatType);
    this.nodes.magFilter = this.nodes.minFilter = NearestFilter;
    this.uniforms.uNode.value = this.nodes;
    return g;
  }

  /** Finer threads and leaves for a plant that is drawn large. */
  detail(size: number) {
    const want: Detail = size > (this.now === "fine" ? 0.6 : 0.72) ? "fine" : "plain";
    if (want === this.now) return;
    giveBack(this.n, this.now);
    this.now = want;
    this.plant = plantOf(this.n, want === "fine");
    const { age, fan } = this.shape;
    this.shape = shapeFor(this.plant);
    this.wires.geometry = borrow(this.plant, want);
    this.leaves.geometry.dispose();
    this.leaves.geometry = this.bladesFor();
    if (age >= 0) this.grow(age, fan);
  }

  /** How old it is, 0 (a seed) to 1 (a full-grown tree), and how far its crown is spread out flat. */
  grow(age: number, fan = 0) {
    const { plant, shape: s } = this;
    if (Math.abs(age - s.age) < 0.0004 && Math.abs(fan - s.fan) < 0.0008) return;
    grow(plant, age, s, fan);
    const data = this.nodes.image.data as Float32Array;
    const row = POINTS * 4;
    for (let t = 0; t < plant.threads.length; t++) {
      data.set(s.node.subarray(t * row, (t + 1) * row), 2 * t * row);
      data.set(s.turn.subarray(t * row, (t + 1) * row), (2 * t + 1) * row);
    }
    this.nodes.needsUpdate = true;
    this.uniforms.uTall.value = s.top;
    this.seats.forEach((seat, i) => this.goal.array.set(leafPoint(s, leafOf(plant, seat), 0.55, 0), i * 3));
    for (const r of [this.goal, ...this.rows]) r.needsUpdate = true;
  }

  /** Shows the tree it could become, as faint points in the dark behind it. */
  dream(strength: number, per: number) {
    this.uniforms.uStrength.value = strength;
    this.uniforms.uPer.value = per;
    if (strength <= 0) {
      if (this.hint) this.hint.visible = false;
      return;
    }
    if (!this.hint) {
      const plant = plantOf(this.n);
      const s = grow(plant, 1, shapeFor(plant));
      const at: number[] = [];
      plant.leaves.forEach((_, i) => {
        if (s.spot[i * 4 + 3] > 0.05) at.push(...leafPoint(s, i, 0.5, 0), seeded(i));
      });
      plant.threads.forEach((t, k) => {
        if (t.nth > 1) return;
        for (let j = 9; j < POINTS; j += 1) for (const half of [0, 0.5]) {
          const a = (k * POINTS + j) * 4;
          const b = (k * POINTS + Math.min(POINTS - 1, j + 1)) * 4;
          at.push(...[0, 1, 2].map((c) => s.node[a + c] + (s.node[b + c] - s.node[a + c]) * half), seeded(k * 50 + j));
        }
      });
      const g = new BufferGeometry();
      const four = new BufferAttribute(new Float32Array(at), 4);
      g.setAttribute("aSpot", four);
      g.setAttribute("position", new BufferAttribute(new Float32Array((at.length / 4) * 3), 3));
      this.hint = new Points(g, new ShaderMaterial({ uniforms: this.uniforms, vertexShader: HINT_VERTEX, fragmentShader: HINT_FRAGMENT, ...LUMINOUS }));
      this.hint.frustumCulled = false;
      this.hint.renderOrder = -1;
      this.group.add(this.hint);
    }
    this.hint.visible = true;
  }

  /** After changing `life`, `wear` or `answers`. */
  touch() {
    this.stateMap.needsUpdate = true;
    this.flight.needsUpdate = true;
  }

  /** The end of a question's branch, in the plant's own space: a little lower when its light is out, as in the shader. */
  leafAt(of: number): [number, number, number] {
    const i = Math.min(this.n - 1, of);
    const { tip, top } = this.shape;
    const [x, y, z] = tip.subarray(i * 3, i * 3 + 3);
    const lit = Math.min(1, Math.max(this.life[i * 4] / 0.35, this.more[i * 4 + 1]));
    return [x, y - ((1 - lit * lit * (3 - 2 * lit)) * SINK * (x * x + z * z)) / top, z];
  }

  /**
   * The question whose leaves are nearest to a point on the screen (-1..1 both ways). `near` is how far off it may be, on
   * the same scale (x is stretched by the picture's shape, `aspect`).
   */
  pick(x: number, y: number, aspect: number, near: number, camera: Camera): number | null {
    this.group.updateMatrixWorld();
    let branch: number | null = null;
    let best = near;
    const { spot } = this.shape;
    this.plant.leaves.forEach((leaf, i) => {
      if (spot[i * 4 + 3] < 0.03) return;
      P.set(...leafPoint(this.shape, i, 0.5, 0)).applyMatrix4(this.group.matrixWorld);
      // Leaves in front win over the ones behind them.
      const behind = 0.012 * Math.max(0, 1 - P.z);
      P.project(camera);
      const d = Math.hypot((P.x - x) * aspect, P.y - y) + behind;
      if (d < best) [best, branch] = [d, leaf.of];
    });
    return branch;
  }

  dispose() {
    giveBack(this.n, this.now);
    this.leaves.geometry.dispose();
    this.flying.geometry.dispose();
    this.hint?.geometry.dispose();
    this.hint?.material.dispose();
    this.stateMap.dispose();
    this.nodes.dispose();
    for (const mesh of [this.wires, this.leaves, this.flying]) mesh.material.dispose();
  }
}

const P = new Vector3();
export { FULL, GROUND };
