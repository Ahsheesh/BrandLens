import { CanvasTexture, DoubleSide, InstancedBufferAttribute, Mesh, ShaderMaterial, Vector3, Vector4 } from "three";
import type { BufferGeometry } from "three";
import { FIREFLY } from "../../shell/firefly";
import { seeded } from "../plant";
import { FLY_FRAGMENT, FLY_VERTEX, GUIDE_FRAGMENT, GUIDE_VERTEX, PATH } from "./shaders";
import { comet, LUMINOUS, many } from "./shapes";
import type { Uniforms } from "./shapes";

/** The swarm: small, slow lights, each with a thin trail. The more of a tree there is, the more of them stay with it. */
export class Fireflies {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private homes: Float32Array;

  constructor(count: number, air: Uniforms) {
    const g = many(comet(14), count);
    this.homes = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) this.homes.set([(i + 0.5 * seeded(i)) / count, seeded(i + 401), seeded(i + 801), seeded(i + 1201)], i * 4);
    g.setAttribute("aFly", new InstancedBufferAttribute(this.homes, 4));
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...air, uRoom: { value: new Vector3(6, 4, 2) }, uHome: { value: new Vector3() }, uReach: { value: 1 }, uGather: { value: 0.3 }, uHand: { value: new Vector4() }, uTail: { value: 1.2 }, uBright: { value: 1 } },
        vertexShader: FLY_VERTEX,
        fragmentShader: FLY_FRAGMENT,
        ...LUMINOUS,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  get uniforms() {
    return this.mesh.material.uniforms;
  }

  /** Where one of those that stay with the plant is now, and how bright: the same sum as in the shader. */
  near(i: number, now: number, out: Vector4) {
    const [x, y, z, w] = this.homes.subarray(i * 4, i * 4 + 4);
    const { uHome, uReach } = this.uniforms;
    const t = now * (0.1 + 0.1 * w) + x * 90;
    const reach = uReach.value as number;
    const a = y * 6.283 + t * 0.6;
    const r = reach * (0.35 + 0.85 * Math.sqrt(z));
    const sx = Math.sin(t * 1.7 + y * 9) + 0.55 * Math.sin(t * 3.9 + z * 7) + 0.16 * Math.sin(t * 9.3 + x * 20);
    const sy = Math.sin(t * 1.3 + z * 8) + 0.5 * Math.cos(t * 3.1 + x * 6) + 0.16 * Math.cos(t * 8.1 + y * 20);
    const blink = 0.5 + 0.5 * Math.sin(now * (0.7 + 1.1 * z) + x * 60);
    const k = Math.min(1, Math.max(0, (blink - 0.25) / 0.65));
    out.set(uHome.value.x + Math.cos(a) * r + sx * reach * 0.22, uHome.value.y + (w - 0.42) * reach * 1.25 + sy * reach * 0.16, uHome.value.z + Math.sin(a) * r * 0.7 + Math.cos(t * 1.1 + x * 9) * reach * 0.16, 0.01 + 0.09 * k * k * (3 - 2 * k));
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const GOAL = new Vector3();
/** How firmly it is drawn to where it should be, and how far its way there bends. It lands softly and never shoots past. */
const PULL = 5.6;
const BEND = 0.42;
/** Its trail is never longer than this, however fast it goes. */
const TRAIL = 0.95;

/** The logo, taken apart so that its wings can beat: the body in red, the near wings in green, the far one in blue. */
function markPicture() {
  const { wings, body, feelers } = FIREFLY;
  const c = document.createElement("canvas");
  const per = 10;
  c.width = 38 * per;
  c.height = 25 * per;
  const g = c.getContext("2d")!;
  g.setTransform(per, 0, 0, per, 22 * per, 14.4 * per);
  g.globalCompositeOperation = "lighter";
  g.lineCap = g.lineJoin = "round";
  wings.forEach((w, i) => {
    g.fillStyle = g.strokeStyle = i < 2 ? "rgb(0 255 0)" : "rgb(0 0 255)";
    g.globalAlpha = 0.34;
    g.fill(new Path2D(w.d));
    g.globalAlpha = 0.9;
    g.lineWidth = 0.55;
    g.stroke(new Path2D(w.d));
    g.lineWidth = 0.3;
    g.stroke(new Path2D(w.veins));
  });
  g.globalAlpha = 1;
  const tail = g.createLinearGradient(-4, 0, -21, 4);
  tail.addColorStop(0, "rgb(255 0 0)");
  tail.addColorStop(1, "rgb(255 0 0 / 0)");
  g.fillStyle = tail;
  g.fill(new Path2D(body));
  g.strokeStyle = "rgb(200 0 0)";
  g.lineWidth = 0.35;
  g.stroke(new Path2D(feelers));
  return new CanvasTexture(c);
}

/** The one that shows the way. It flies ahead to whatever the page is about, in curves, and leaves its trail in the dark. */
export class Guide {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly at = new Vector3(-6, 3, 0.6);
  private speed = new Vector3();
  /** Where it has been, and the part of that which is drawn. */
  private been = Array.from({ length: PATH }, () => new Vector4(-6, 3, 0.6, 0));
  private path = this.been.map((p) => p.clone());
  private since = 0;
  /** The goal it set off for, and which way round it goes. */
  private bound = new Vector3(99, 0, 0);
  private turn = 1;
  /** Which way it looks: 1 right, -1 left as in the logo. It turns round only when it sets off somewhere. */
  private side = -1;
  private heading = -1;
  private bright = 0;

  constructor(air: Uniforms) {
    this.mesh = new Mesh(
      comet(PATH * 2),
      new ShaderMaterial({ uniforms: { ...air, uPath: { value: this.path }, uSize: { value: 0.21 }, uSide: { value: 1 }, uMark: { value: markPicture() } }, vertexShader: GUIDE_VERTEX, fragmentShader: GUIDE_FRAGMENT, side: DoubleSide, ...LUMINOUS, depthTest: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /**
   * `to`: where it should be, or null to let it leave. `room`: how widely it hovers there. `around`: what it flies
   * around rather than across. `look`: which way it looks once it is there.
   */
  step(to: Vector3 | null, room: number, around: Vector3, look: number, time: number, dt: number, calm: boolean) {
    this.bright += ((to ? 1 : 0) - this.bright) * (1 - Math.exp(-dt * 2.5));
    if (to) {
      // It never sits still: a lying eight, slow and a little uneven.
      GOAL.set(to.x + room * Math.sin(time * 0.9), to.y + room * 0.55 * Math.sin(time * 1.8 + 0.6) + room * 0.2 * Math.sin(time * 0.53), to.z + room * 0.5 * Math.cos(time * 0.7));
      if (calm) this.at.copy(to);
      else {
        const dx = GOAL.x - this.at.x;
        const dy = GOAL.y - this.at.y;
        if (this.bound.distanceTo(to) > 0.6) this.turn = dx * (around.y - this.at.y) - dy * (around.x - this.at.x) > 0 ? -1 : 1;
        this.bound.copy(to);
        // A sideways pull makes an arc of every way it goes, on the side away from the plant.
        const bend = BEND * this.turn;
        const pull = PULL * PULL;
        this.speed.x += ((dx - dy * bend) * pull - this.speed.x * 2 * PULL) * dt;
        this.speed.y += ((dy + dx * bend) * pull - this.speed.y * 2 * PULL) * dt;
        this.speed.z += ((GOAL.z - this.at.z) * pull - this.speed.z * 2 * PULL) * dt;
        this.at.addScaledVector(this.speed, dt);
      }
    }
    if (Math.abs(this.speed.x) > 0.9) this.heading = Math.sign(this.speed.x);
    else if (look && to && this.at.distanceTo(to) < 0.5) this.heading = look;
    this.side += (this.heading - this.side) * (calm ? 1 : 1 - Math.exp(-dt * 12));
    this.mesh.material.uniforms.uSide.value = this.side;
    this.since += dt;
    this.been[0].set(this.at.x, this.at.y, this.at.z, this.bright * (0.86 + 0.14 * Math.sin(time * 5.1)));
    let long = 0;
    this.been.forEach((p, i) => {
      if (i) long += Math.hypot(p.x - this.been[i - 1].x, p.y - this.been[i - 1].y, p.z - this.been[i - 1].z);
      this.path[i].copy(p);
      this.path[i].w *= Math.max(0, 1 - long / TRAIL);
    });
    // A new place every so often; the ones in between slide along, so the trail never jumps.
    if (this.since > 0.024 || calm) {
      this.since = 0;
      for (let i = PATH - 1; i > 0; i--) this.been[i].copy(this.been[i - 1]);
    }
  }

  get glowing() {
    return this.bright;
  }

  dispose() {
    this.mesh.material.uniforms.uMark.value.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
