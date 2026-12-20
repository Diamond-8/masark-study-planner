// Copies the decoder files pdf.js loads at runtime (scanned images, CJK/legacy fonts).
import { cpSync, rmSync } from 'node:fs';
rmSync('public/pdfjs', { recursive: true, force: true });
for (const dir of ['wasm', 'cmaps', 'standard_fonts']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
}
