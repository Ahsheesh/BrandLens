import { Mesh, ShaderMaterial, Vector3, Vector4 } from "three";
import type { BufferGeometry } from "three";
import { ROOT_FRAGMENT, ROOT_VERTEX } from "./shaders";
import { made, many, sheet } from "./shapes";
import type { Uniforms } from "./shapes";

let shared: BufferGeometry | null = null;
const tube = () => {
  const { points, faces } = sheet(110, 7, (j, i) => [(i / 7) * Math.PI * 2, j / 110, 0]);
  return made(points, faces);
};

/** A live wire: three threads round one curve, with light running along them. Move `p0`–`p3` and it follows. */
export class Root {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly p0 = new Vector3();
  readonly p1 = new Vector3();
  readonly p2 = new Vector3();
  readonly p3 = new Vector3();
  /** Where it ends when it runs straight on from `p3`. */
  readonly p4 = new Vector3();
  readonly uniforms: Uniforms;

  constructor(air: Uniforms) {
    this.uniforms = {
      ...air,
      uP0: { value: this.p0 }, uP1: { value: this.p1 }, uP2: { value: this.p2 }, uP3: { value: this.p3 }, uP4: { value: this.p4 }, uSplit: { value: 1 }, uLevel: { value: 0 },
      uThick: { value: 0.02 }, uGrown: { value: 1 }, uLit: { value: 0 }, uFlow: { value: 1 }, uAlive: { value: 1 },
      uBeads: { value: new Vector4(-1, -1, -1, -1) }, uBeads2: { value: new Vector4(-1, -1, -1, -1) },
    };
    this.mesh = new Mesh(many((shared ??= tube()), 3), new ShaderMaterial({ uniforms: this.uniforms, vertexShader: ROOT_VERTEX, fragmentShader: ROOT_FRAGMENT }));
    this.mesh.frustumCulled = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
