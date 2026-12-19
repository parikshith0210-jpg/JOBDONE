export type Paper = "A4" | "LETTER";
export const PAPER: Record<Paper, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  LETTER: { w: 215.9, h: 279.4 },
};

/** Photo height presets in mm: what gets cut and pasted into the record. */
export const SIZES = [
  { value: 50, label: "S" },
  { value: 70, label: "M" },
  { value: 90, label: "L" },
];

export interface Photo {
  id: string;
  name: string;
  orig: Blob; // untouched source
  blob: Blob; // rotated, print-ready JPEG
  src: string; // object URL of blob
  w: number;
  h: number;
  hash: string;
  rot: 0 | 90 | 180 | 270;
  off: boolean; // left off the sheet
}

export interface Placed {
  photo: Photo;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MARGIN = 10;
export const GAP = 7;
export const CUT_PAD = 1.5;

const uid = () => Math.random().toString(36).slice(2, 10);

async function toBitmap(b: Blob) {
  return createImageBitmap(b, { imageOrientation: "from-image" });
}

async function dhash(bmp: ImageBitmap) {
  const c = document.createElement("canvas");
  c.width = 9;
  c.height = 8;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(bmp, 0, 0, 9, 8);
  const d = x.getImageData(0, 0, 9, 8).data;
  const g = (i: number) => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  let s = "";
  for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) s += g(r * 9 + q) > g(r * 9 + q + 1) ? "1" : "0";
  return s;
}

const hamming = (a: string, b: string) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
};

/** Ids of photos that look like an earlier photo (near-identical shots). */
export function findDuplicates(photos: Photo[]) {
  const dup = new Set<string>();
  photos.forEach((p, i) => {
    for (let j = 0; j < i; j++) if (hamming(p.hash, photos[j].hash) <= 6) return void dup.add(p.id);
  });
  return dup;
}

/** Rotate and cap resolution (2400px keeps 300 DPI up to ~20 cm). */
async function bake(orig: Blob, rot: number) {
  const bmp = await toBitmap(orig);
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const sw = Math.round(bmp.width * k);
  const sh = Math.round(bmp.height * k);
  const swap = rot % 180 !== 0;
  const c = document.createElement("canvas");
  c.width = swap ? sh : sw;
  c.height = swap ? sw : sh;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.translate(c.width / 2, c.height / 2);
  x.rotate((rot * Math.PI) / 180);
  x.drawImage(bmp, -sw / 2, -sh / 2, sw, sh);
  bmp.close();
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.93));
  return { blob, w: c.width, h: c.height };
}

export async function makePhoto(orig: Blob, name: string): Promise<Photo> {
  const bmp = await toBitmap(orig);
  const hash = await dhash(bmp);
  bmp.close();
  const { blob, w, h } = await bake(orig, 0);
  return { id: uid(), name, orig, blob, src: URL.createObjectURL(blob), w, h, hash, rot: 0, off: false };
}

export async function rotatePhoto(p: Photo): Promise<Photo> {
  const rot = ((p.rot + 90) % 360) as Photo["rot"];
  const { blob, w, h } = await bake(p.orig, rot);
  URL.revokeObjectURL(p.src);
  return { ...p, rot, blob, w, h, src: URL.createObjectURL(blob) };
}

const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));

/**
 * Pulls the embedded photos out of a PDF (original pixels, not a screenshot of
 * the page). Pages with no embedded photos fall back to a rendered page image.
 */
export async function extractPdfImages(file: File): Promise<Blob[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out: Blob[] = [];
  const { OPS } = pdfjs;
  for (let n = 1; n <= Math.min(pdf.numPages, 30); n++) {
    const page = await pdf.getPage(n);
    const ops = await page.getOperatorList();
    let found = 0;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
      const id = ops.argsArray[i][0] as string;
      const store = id.startsWith("g_") ? page.commonObjs : page.objs;
      const img: any = await new Promise((res) => store.get(id, res));
      if (!img || img.width < 120 || img.height < 120) continue;
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext("2d")!;
      if (img.bitmap) x.drawImage(img.bitmap, 0, 0);
      else if (img.data) {
        const px = img.width * img.height;
        const rgba = new Uint8ClampedArray(px * 4);
        const d = img.data as Uint8Array;
        for (let k = 0; k < px; k++) {
          if (img.kind === 3) rgba.set(d.subarray(k * 4, k * 4 + 4), k * 4);
          else if (img.kind === 2) {
            rgba[k * 4] = d[k * 3];
            rgba[k * 4 + 1] = d[k * 3 + 1];
            rgba[k * 4 + 2] = d[k * 3 + 2];
            rgba[k * 4 + 3] = 255;
          } else {
            const v = d[k] ?? 0;
            rgba[k * 4] = rgba[k * 4 + 1] = rgba[k * 4 + 2] = v;
            rgba[k * 4 + 3] = 255;
          }
        }
        x.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
      } else continue;
      out.push(await canvasBlob(c));
      found++;
    }
    if (!found) {
      const vp = page.getViewport({ scale: 2 });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      const x = c.getContext("2d")!;
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: x, viewport: vp }).promise;
      out.push(await canvasBlob(c));
    }
  }
  return out;
}

/**
 * Sizes every photo for the record, then packs them left to right, centred
 * row by row, starting a new page when one fills up.
 * matchHeights: every photo is `heightMm` tall (very wide shots are capped so
 * they never run oversized). Otherwise the longest side is `heightMm`.
 */
export function layout(photos: Photo[], paper: Paper, heightMm: number, matchHeights: boolean) {
  const { w: pw, h: ph } = PAPER[paper];
  const cw = pw - MARGIN * 2;
  const pages: Placed[][] = [[]];
  let row: Placed[] = [];
  let rowW = 0;
  let y = MARGIN;

  const flush = () => {
    if (!row.length) return;
    const rh = Math.max(...row.map((r) => r.h));
    if (y + rh > ph - MARGIN && pages[pages.length - 1].length) {
      pages.push([]);
      y = MARGIN;
    }
    let x = MARGIN + (cw - rowW) / 2;
    for (const r of row) {
      r.x = x;
      r.y = y + (rh - r.h) / 2;
      x += r.w + GAP;
      pages[pages.length - 1].push(r);
    }
    y += rh + GAP;
    row = [];
    rowW = 0;
  };

  for (const p of photos) {
    let k = matchHeights ? Math.min(heightMm / p.h, (heightMm * 1.3) / p.w) : heightMm / Math.max(p.w, p.h);
    k = Math.min(k, cw / p.w, (ph - MARGIN * 2) / p.h);
    const w = p.w * k;
    if (row.length && rowW + GAP + w > cw) flush();
    row.push({ photo: p, x: 0, y: 0, w, h: p.h * k });
    rowW += (row.length > 1 ? GAP : 0) + w;
  }
  flush();
  return { pages: pages.filter((p) => p.length), pw, ph };
}

export async function exportPdf(
  pages: Placed[][],
  pw: number,
  ph: number,
  guides: boolean,
  onProgress: (done: number, total: number) => void
) {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const mm = 72 / 25.4;
  const total = pages.reduce((n, p) => n + p.length, 0);
  const cache = new Map<string, Awaited<ReturnType<typeof doc.embedJpg>>>();
  let done = 0;
  for (const items of pages) {
    const page = doc.addPage([pw * mm, ph * mm]);
    for (const it of items) {
      const key = it.photo.id + it.photo.rot;
      let img = cache.get(key);
      if (!img) {
        img = await doc.embedJpg(new Uint8Array(await it.photo.blob.arrayBuffer()));
        cache.set(key, img);
      }
      page.drawImage(img, { x: it.x * mm, y: (ph - it.y - it.h) * mm, width: it.w * mm, height: it.h * mm });
      if (guides)
        page.drawRectangle({
          x: (it.x - CUT_PAD) * mm,
          y: (ph - it.y - it.h - CUT_PAD) * mm,
          width: (it.w + CUT_PAD * 2) * mm,
          height: (it.h + CUT_PAD * 2) * mm,
          borderColor: rgb(0.4, 0.4, 0.4),
          borderWidth: 0.6,
          borderDashArray: [3, 2.5],
        });
      onProgress(++done, total);
      await new Promise((r) => setTimeout(r));
    }
  }
  const bytes = await doc.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
