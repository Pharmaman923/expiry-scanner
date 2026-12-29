// Image preparation for OCR. Pure functions over pixel arrays so the exact same
// code runs in the browser (canvas ImageData) and in the Node test harness.
// An "img" is { data: Uint8ClampedArray RGBA, width, height }.
// A "gray" is { data: Uint8ClampedArray (1 byte per pixel), width, height }.

export function toGray(img) {
  const n = img.width * img.height;
  const out = new Uint8ClampedArray(n);
  const d = img.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    // Rec. 601 luma
    out[i] = (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114) | 0;
  }
  return { data: out, width: img.width, height: img.height };
}

export function cropGray(g, x, y, w, h) {
  x = Math.max(0, Math.min(g.width - 1, Math.round(x)));
  y = Math.max(0, Math.min(g.height - 1, Math.round(y)));
  w = Math.max(1, Math.min(g.width - x, Math.round(w)));
  h = Math.max(1, Math.min(g.height - y, Math.round(h)));
  const out = new Uint8ClampedArray(w * h);
  for (let row = 0; row < h; row++) {
    const src = (y + row) * g.width + x;
    out.set(g.data.subarray(src, src + w), row * w);
  }
  return { data: out, width: w, height: h };
}

// Bilinear resize.
export function resizeGray(g, tw, th) {
  tw = Math.max(1, Math.round(tw));
  th = Math.max(1, Math.round(th));
  if (tw === g.width && th === g.height) return g;
  const out = new Uint8ClampedArray(tw * th);
  const sx = g.width / tw;
  const sy = g.height / th;
  for (let y = 0; y < th; y++) {
    const fy = Math.min(g.height - 1, (y + 0.5) * sy - 0.5);
    const y0 = Math.max(0, Math.floor(fy));
    const y1 = Math.min(g.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = Math.min(g.width - 1, (x + 0.5) * sx - 0.5);
      const x0 = Math.max(0, Math.floor(fx));
      const x1 = Math.min(g.width - 1, x0 + 1);
      const wx = fx - x0;
      const a = g.data[y0 * g.width + x0];
      const b = g.data[y0 * g.width + x1];
      const c = g.data[y1 * g.width + x0];
      const e = g.data[y1 * g.width + x1];
      out[y * tw + x] = (a + (b - a) * wx) * (1 - wy) + (c + (e - c) * wx) * wy;
    }
  }
  return { data: out, width: tw, height: th };
}

// Percentile contrast stretch, ignoring the extreme tails so a shadow does not
// wash the print out.
export function autocontrast(g, lo = 0.02, hi = 0.98) {
  const hist = new Uint32Array(256);
  const n = g.width * g.height;
  for (let i = 0; i < n; i++) hist[g.data[i]]++;
  const loN = n * lo;
  const hiN = n * hi;
  let acc = 0;
  let black = 0;
  let white = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= loN) { black = v; break; }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= hiN) { white = v; break; }
  }
  if (white - black < 24) return g; // flat image: leave it alone
  const scale = 255 / (white - black);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = (v - black) * scale;
  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) out[i] = lut[g.data[i]];
  return { data: out, width: g.width, height: g.height };
}

// Unsharp mask, strengthens thin printed strokes.
export function sharpen(g, amount = 0.6) {
  const { width: w, height: h, data } = g;
  const out = new Uint8ClampedArray(w * h);
  const k = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let i = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          sum += data[yy * w + xx] * k[i++];
        }
      }
      const orig = data[y * w + x];
      out[y * w + x] = orig + (sum - orig) * amount;
    }
  }
  return { data: out, width: w, height: h };
}

// Otsu threshold to black/white, for low-contrast or shadowed prints.
export function binarize(g) {
  const hist = new Uint32Array(256);
  const n = g.width * g.height;
  for (let i = 0; i < n; i++) hist[g.data[i]]++;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v];
    if (wB === 0) continue;
    const wF = n - wB;
    if (wF === 0) break;
    sumB += v * hist[v];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = v; }
  }
  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) out[i] = g.data[i] > thr ? 255 : 0;
  return { data: out, width: g.width, height: g.height };
}

// Grey image -> RGBA ImageData-shaped object (for canvas putImageData / PNG encode).
export function toRGBA(g) {
  const n = g.width * g.height;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const v = g.data[i];
    out[j] = v; out[j + 1] = v; out[j + 2] = v; out[j + 3] = 255;
  }
  return { data: out, width: g.width, height: g.height };
}

// The regions we try, as fractions of the frame. Labels sit all over a box, so
// the whole frame comes first, then the middle band and the lower band.
export const REGIONS = [
  { name: 'full', x: 0, y: 0, w: 1, h: 1, scale: 1 },
  { name: 'mid', x: 0.05, y: 0.2, w: 0.9, h: 0.45, scale: 2 },
  { name: 'low', x: 0.02, y: 0.5, w: 0.96, h: 0.48, scale: 2 },
  { name: 'high', x: 0.02, y: 0.02, w: 0.96, h: 0.45, scale: 2 },
];

// Prepare one region of a grey frame for OCR. targetWidth keeps small prints
// large enough for the engine while bounding the work.
export function prepareRegion(frame, region, targetWidth = 1400, mode = 'gray') {
  const cw = frame.width * region.w;
  const ch = frame.height * region.h;
  let g = cropGray(frame, frame.width * region.x, frame.height * region.y, cw, ch);
  const scale = Math.min(3, Math.max(region.scale, targetWidth / Math.max(1, g.width)));
  if (scale > 1.05) g = resizeGray(g, g.width * scale, g.height * scale);
  g = autocontrast(g);
  if (mode === 'bin') return binarize(g);
  if (mode === 'sharp') return sharpen(autocontrast(g), 0.7);
  return g;
}
