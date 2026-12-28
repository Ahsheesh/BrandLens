// Small things every drawing here is made of.
import { BufferAttribute, BufferGeometry, CustomBlending, InstancedBufferGeometry, OneFactor, OneMinusSrcAlphaFactor } from "three";
import type { IUniform } from "three";

export type Uniforms = Record<string, IUniform>;

/** Light is added to what is behind it; whatever has a body of its own covers it. */
export const LUMINOUS = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

export function made(points: number[], faces: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(faces);
  return g;
}

/** `rows` × `columns` squares. `at` says where each corner is. */
export function sheet(rows: number, columns: number, at: (row: number, column: number) => readonly [number, number, number], onto?: { points: number[]; faces: number[] }) {
  const { points, faces } = onto ?? { points: [], faces: [] };
  const first = points.length / 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) points.push(...at(j, i));
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const a = first + j * (columns + 1) + i;
      faces.push(a, a + 1, a + columns + 1, a + columns + 1, a + 1, a + columns + 2);
    }
  return { points, faces };
}

/** A square facing you, −1 to 1. `z` tells the shader what it is for. */
export const square = (z = 0) => sheet(1, 1, (j, i) => [i * 2 - 1, j * 2 - 1, z]);

/** A trail of `rows` pieces with a square at its head. */
export function comet(rows: number): BufferGeometry {
  const both = sheet(rows, 1, (j, i) => [i * 2 - 1, j / rows, 0]);
  sheet(1, 1, (j, i) => [i * 2 - 1, j * 2 - 1, 1], both);
  return made(both.points, both.faces);
}

export function many(base: BufferGeometry, count: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", base.getAttribute("position"));
  g.setIndex(base.getIndex());
  g.instanceCount = count;
  return g;
}
