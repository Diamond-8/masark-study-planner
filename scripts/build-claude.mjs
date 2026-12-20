// Builds the version that runs as a private page inside Claude.
import { execSync } from 'node:child_process';
import { cpSync, readdirSync, rmSync } from 'node:fs';
execSync('npx vite build', { stdio: 'inherit', env: { ...process.env, VITE_TARGET: 'claude' } });
// Scanned pages use image formats that pdf.js decodes with these plain scripts.
for (const f of readdirSync('node_modules/pdfjs-dist/wasm').filter((x) => x.endsWith('.js'))) {
  cpSync(`node_modules/pdfjs-dist/wasm/${f}`, `dist-claude/pdfjs/wasm/${f}`);
}
// The older .woff copies are only for browsers that this app does not support.
for (const f of readdirSync('dist-claude/assets').filter((x) => x.endsWith('.woff'))) rmSync(`dist-claude/assets/${f}`);
