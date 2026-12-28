// The firefly's shape, for the logo and for the browser tab. `scripts/make-icons.mjs` draws the app icons from the same lines.
// A slim body, long veined wings swept back, and its light in the tail. The lines fly to the right; the mark itself is their
// mirror image, so that it flies ahead of the name and leaves its light behind for the letters.
export const FIREFLY = {
  /** x, y, width and height of the finished mark, after mirroring. */
  box: [-16, -14.4, 38, 25] as const,
  /** Near wings first, then the far one: outline, and the veins in it. */
  wings: [
    { d: "M3.6-.8C2.2-6.2-3.6-11.4-11.4-12.6-9.4-7.6-3.4-2.6 3.6-.8Z", veins: "M3.6-.8C-1.6-3.8-7-8.2-10.9-12.2M1.4-3.7C-1.2-7.2-5.2-10.4-9.4-11.9M-1.2-2.6C-4-4.2-7.6-7-9.9-9.9", near: 1 },
    { d: "M2.2-.6C-2-4.4-8.6-6.6-15.4-5.8-11.6-2.4-4.6-.4 2.2-.6Z", veins: "M2.2-.6C-3.6-2.2-9.6-4.2-14.8-5.6M-1.6-2.8C-5.2-4.6-9.4-5.7-13.4-5.7M-2.8-1.1C-6.4-1.5-10-2.6-12.6-4.1", near: 0.9 },
    { d: "M3.4.4C.4 3.4-4.4 6.4-10 6.8-7.8 3.8-2.4.9 3.4.4Z", veins: "M3.4.4C-.8 2.2-5.4 4.6-9.5 6.5", near: 0.38 },
  ],
  /** Head, body and trail in one line. */
  body: "M10.6-1.1C9.2-1.9 7.2-1.9 5-1.4 1.6-.7-1.6-1-4.4-.7-9.6-.1-16 2-21.4 5.6-16 3.8-10 2.4-4.6 1.7-1.4 1.3 2 .9 5 .6 7.4.4 9.4 0 10.6-1.1Z",
  feelers: "M10-1.5C10.8-3.2 12.2-4.4 14.2-4.9M10.4-1.3C11.6-2.3 13.1-2.8 15-2.7",
  light: { x: -4.2, y: 0.45, rx: 2.2, ry: 0.7 },
} as const;
