// The story as pictures: a poster of the check to send to someone, 1200 × 630, and the ground and tree of every printed
// slide. Drawn on a canvas, by the 3D when it is there and flat when it isn't.
import { frontOf, leavesOf, linesOf } from "../../tree/FlatTree";
import { branchLooks, isAsleep, lightLooks, POSES, seatsOf } from "../../tree/looks";
import type { TreeModel } from "../../tree/model";
import { FULL } from "../../tree/plant";
import { stage } from "../../tree/stage";
import type { Paper } from "../../tree/stage";
import type { Slide } from "./slides";

const W = 1200;
const H = 630;

/** A colour a canvas understands: tokens may be written as mixes of other tokens. */
function colour(value: string): string {
  const probe = document.createElement("i");
  probe.style.color = value;
  document.body.append(probe);
  const read = getComputedStyle(probe).color;
  probe.remove();
  return read;
}

/** The square a tree is drawn in. */
interface Place {
  left: number;
  top: number;
  side: number;
}

/** One colour of ground, lightest behind the tree. */
function drawGround(g: CanvasRenderingContext2D, paper: Paper, { left, top, side }: Place) {
  const { width, height } = g.canvas;
  const [x, y] = [left + side / 2, top + side * 0.42];
  const light = g.createRadialGradient(x, y, side * 0.08, x, y, width * 0.62);
  light.addColorStop(0, colour(`color-mix(in srgb, var(--${paper}) 92%, var(--moon))`));
  light.addColorStop(0.45, colour(`var(--${paper})`));
  light.addColorStop(1, colour(`color-mix(in srgb, var(--${paper}) 45%, var(--night))`));
  g.fillStyle = light;
  g.fillRect(0, 0, width, height);
}

function drawTree(g: CanvasRenderingContext2D, model: TreeModel, { left, top, side }: Place, { highlight, hoped }: Pick<Slide, "highlight" | "hoped"> = {}) {
  const seats = seatsOf(model.branches);
  const branches = branchLooks(model.branches, { highlight, outline: !!highlight, hoped });
  const lights = lightLooks(model.branches, seats);
  if (stage.drawing) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = side;
    stage.drawing.portrait(canvas, { branches, lights, seats, open: isAsleep(model) ? 0 : 1, grown: 1, pose: POSES.opposite, at: { x: 0.5, y: 0.5, size: 0.92 }, time: 2 });
    stage.drawing.forget(canvas);
    g.drawImage(canvas, left, top);
    return;
  }
  g.save();
  g.translate(left + side / 2, top + side / 2);
  g.scale((side * 0.46) / FULL, (side * 0.46) / FULL);
  g.lineCap = g.lineJoin = "round";
  const lines = linesOf(branches.length);
  const [bark, wood, leaf, glow, sap] = ["--bark", "--bark-light", "--leaf-light", "--glow", "--sap"].map((name) => colour(`var(${name})`));
  const last = [...lines.keys()].sort((a, b) => lines[a].near - lines[b].near);
  for (const i of last) {
    const l = lines[i];
    const { lit, heard } = branches[i];
    const shape = new Path2D(l.wood);
    g.setLineDash([]);
    g.strokeStyle = bark;
    g.lineWidth = 0.02;
    g.stroke(shape);
    g.fillStyle = wood;
    g.fill(shape);
    g.fillStyle = heard ? sap : leaf;
    for (const light of [false, true]) g.fill(new Path2D(leavesOf(l, lit, false, light)));
    if (!lit) continue;
    g.fillStyle = g.strokeStyle = glow;
    for (const light of [false, true]) g.fill(new Path2D(leavesOf(l, lit, true, light)));
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", l.vein);
    const long = path.getTotalLength();
    g.setLineDash([long * l.at(frontOf(lit)).share, long]);
    g.stroke(new Path2D(l.vein));
  }
  g.restore();
}

/** The ground and the tree of a printed slide, the size of the page. */
export function drawSlide(canvas: HTMLCanvasElement, slide: Slide) {
  canvas.width = 1560;
  canvas.height = 877;
  const g = canvas.getContext("2d");
  if (!g) return;
  const place = { left: 780, top: 56, side: 760 };
  drawGround(g, slide.paper, place);
  drawTree(g, slide.model, place, slide);
}

export async function savePicture(model: TreeModel, words: { name: string; headline: string; note: string }, file: string) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  if (!g) return;
  const place = { left: W - 690, top: -34, side: 740 };
  drawGround(g, "forest", place);
  drawTree(g, model, place);

  const family = getComputedStyle(document.documentElement).getPropertyValue("--sans").trim();
  const ink = colour("var(--on-paper)");
  const set = (weight: number, size: number, wide = true) => {
    g.font = `${weight} ${size}px ${family}`;
    if ("fontStretch" in g) g.fontStretch = wide ? "semi-expanded" : "normal";
    if ("letterSpacing" in g) g.letterSpacing = wide ? `${-0.034 * size}px` : "0px";
  };
  await document.fonts.load(`760 80px ${family}`);

  set(720, 36);
  g.fillStyle = colour("var(--you)");
  g.fillText(words.name, 60, 100, 560);

  g.fillStyle = ink;
  let size = 88;
  let lines: string[] = [];
  // As large as fits in four lines.
  for (; size > 40; size -= 4) {
    set(760, size);
    lines = [];
    let line = "";
    for (const word of words.headline.split(" ")) {
      const longer = line ? `${line} ${word}` : word;
      if (line && g.measureText(longer).width > 560) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    lines.push(line);
    if (lines.length <= 4 && lines.every((l) => g.measureText(l).width <= 580)) break;
  }
  lines.forEach((l, i) => g.fillText(l, 60, 160 + size * (0.82 + i * 0.94)));

  set(760, 26);
  g.fillText("BrandLens", 61, H - 52);
  const after = 61 + g.measureText("BrandLens").width + 18;
  set(500, 22, false);
  g.fillStyle = colour("var(--on-paper-2)");
  g.fillText(words.note, after, H - 52);

  c.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file;
    a.click();
    URL.revokeObjectURL(url);
  });
}
