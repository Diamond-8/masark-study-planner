/** Reads PDF and PPTX files on the device. Slides with almost no text are kept as images for OCR. */
import JSZip from 'jszip';
import { HOSTED } from './platform';

export interface ExtractedSlide { n: number; text: string; image?: { mime: string; data: ArrayBuffer } }

/** Below this many characters a slide is probably a picture or a scan. */
const MIN_TEXT = 40;
const MAX_IMAGE_SIDE = 1300;

export class ExtractError extends Error {
  constructor(public code: 'unsupported' | 'encrypted' | 'corrupt' | 'empty') { super(code); }
}

const loadPdfJs = async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
};

const near = (path: string) => new URL(`pdfjs/${path}`, document.baseURI.split('#')[0]).href;

export async function openPdf(data: ArrayBuffer) {
  const pdfjs = await loadPdfJs();
  // pdf.js transfers the buffer to its worker, so give it a copy.
  return pdfjs.getDocument({
    data: new Uint8Array(data.slice(0)),
    wasmUrl: near('wasm/'), useWasm: !HOSTED, cMapUrl: near('cmaps/'), cMapPacked: true, standardFontDataUrl: near('standard_fonts/'),
  }).promise;
}

type Pdf = Awaited<ReturnType<typeof openPdf>>;

export async function renderPdfPage(pdf: Pdf, n: number, maxSide = MAX_IMAGE_SIDE): Promise<Blob> {
  const page = await pdf.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: maxSide / Math.max(base.width, base.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.75));
  page.cleanup();
  canvas.width = canvas.height = 0; // Safari frees canvas memory late otherwise
  if (!blob) throw new ExtractError('corrupt');
  return blob;
}

async function extractPdf(data: ArrayBuffer, onProgress: (done: number, total: number) => void): Promise<ExtractedSlide[]> {
  let pdf: Pdf;
  try {
    pdf = await openPdf(data);
  } catch (e) {
    throw new ExtractError((e as Error).name === 'PasswordException' ? 'encrypted' : 'corrupt');
  }
  const slides: ExtractedSlide[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = cleanText(content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join(''));
      const image = text.length < MIN_TEXT
        ? { mime: 'image/jpeg', data: await (await renderPdfPage(pdf, n)).arrayBuffer() }
        : undefined;
      slides.push({ n, text, image });
      page.cleanup();
      onProgress(n, pdf.numPages);
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  return slides;
}

const parseXml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const byLocal = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)];

const resolvePath = (base: string, target: string): string => {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
};

async function relations(zip: JSZip, path: string) {
  const file = zip.file(path.replace(/([^/]+)$/, '_rels/$1.rels'));
  const map = new Map<string, { type: string; path: string }>();
  if (!file) return map;
  for (const r of byLocal(parseXml(await file.async('string')), 'Relationship')) {
    if (r.getAttribute('TargetMode') === 'External') continue;
    map.set(r.getAttribute('Id') ?? '', { type: r.getAttribute('Type') ?? '', path: resolvePath(path, r.getAttribute('Target') ?? '') });
  }
  return map;
}

/** Paragraph text in document order; table rows become "a | b | c". */
function slideText(doc: Document): string {
  const paragraph = (p: Element) =>
    [...p.getElementsByTagNameNS('*', '*')].map((e) => (e.localName === 't' ? e.textContent ?? '' : e.localName === 'br' ? '\n' : '')).join('');
  const lines: string[] = [];
  for (const p of byLocal(doc, 'p')) {
    if (!p.closest('*|tbl')) lines.push(paragraph(p));
  }
  for (const row of byLocal(doc, 'tr')) {
    lines.push(byLocal(row, 'tc').map((c) => byLocal(c, 'p').map(paragraph).join(' ')).join(' | '));
  }
  return cleanText(lines.join('\n'));
}

async function shrinkImage(blob: Blob): Promise<{ mime: string; data: ArrayBuffer } | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // transparent PNGs would turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.75));
    return out && { mime: 'image/jpeg', data: await out.arrayBuffer() };
  } catch {
    return null; // EMF/WMF and broken images cannot be decoded by browsers
  }
}

async function extractPptx(data: ArrayBuffer, onProgress: (done: number, total: number) => void): Promise<ExtractedSlide[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new ExtractError('corrupt'); // also password-protected files, which are not zips
  }
  const main = 'ppt/presentation.xml';
  const root = zip.file(main);
  if (!root) throw new ExtractError('corrupt');
  const rels = await relations(zip, main);
  const paths = byLocal(parseXml(await root.async('string')), 'sldId')
    .map((s) => rels.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '')?.path)
    .filter((p): p is string => !!p && !!zip.file(p));

  const slides: ExtractedSlide[] = [];
  for (const [i, path] of paths.entries()) {
    let text = slideText(parseXml(await zip.file(path)!.async('string')));
    const slideRels = [...(await relations(zip, path)).values()];
    let image: ExtractedSlide['image'];
    if (text.length < MIN_TEXT) {
      // The biggest picture on a nearly empty slide is almost always its content.
      const pictures = slideRels.filter((r) => r.type.endsWith('/image') && /\.(png|jpe?g|gif|webp|bmp)$/i.test(r.path) && zip.file(r.path));
      const blobs = await Promise.all(pictures.map((r) => zip.file(r.path)!.async('blob')));
      const biggest = blobs.sort((a, b) => b.size - a.size)[0];
      if (biggest && biggest.size > 8_000) image = (await shrinkImage(biggest)) ?? undefined;
    }
    const notes = slideRels.find((r) => r.type.endsWith('/notesSlide'));
    if (notes && zip.file(notes.path)) {
      const body = slideText(parseXml(await zip.file(notes.path)!.async('string'))).replace(/^\d+$/gm, '').trim();
      if (body) text += `\n[Speaker notes] ${body}`;
    }
    slides.push({ n: i + 1, text: text.trim(), image });
    onProgress(i + 1, paths.length);
  }
  return slides;
}

export const cleanText = (s: string): string =>
  // Only Arabic presentation forms and fi/fl ligatures are normalised: full NFKC would turn x² into x2.
  s.replace(/[\uFB00-\uFB06\uFB50-\uFDFF\uFE70-\uFEFC]+/g, (m) => m.normalize('NFKC')).replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export const kindOf = (name: string): 'pdf' | 'pptx' | null =>
  /\.pdf$/i.test(name) ? 'pdf' : /\.pptx$/i.test(name) ? 'pptx' : null;

export async function extractSlides(name: string, data: ArrayBuffer, onProgress: (done: number, total: number) => void) {
  const kind = kindOf(name);
  if (!kind) throw new ExtractError('unsupported');
  const slides = await (kind === 'pdf' ? extractPdf : extractPptx)(data, onProgress);
  if (!slides.some((s) => s.text || s.image)) throw new ExtractError('empty');
  return { kind, slides };
}
