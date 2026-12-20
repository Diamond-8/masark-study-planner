// Guided setup for Windows: installs, signs in to Cloudflare, deploys, and stores the two secrets.
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUTPUT = resolve('.wrangler-output.ndjson');
const RESULT = 'open-on-iphone.html';
const step = (n, text) => console.log(`\n=== Step ${n} of 5: ${text} ===\n`);
const stop = (text) => { console.error(`\nSTOPPED: ${text}\nFix it, then type "setup" again. Nothing is lost.`); process.exit(1); };
/** Commands are fixed strings, never user input. npm and npx are .cmd files on Windows, so a shell is needed. */
const run = (command, options = {}) => spawnSync(command, { shell: true, stdio: 'inherit', ...options }).status === 0;

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 19)) stop(`Node.js ${process.versions.node} is too old. Install the LTS version from https://nodejs.org`);

step(1, 'installing (a few minutes the first time)');
if (!run('npm install --no-audit --no-fund')) stop('The installation failed. Check your internet connection.');

step(2, 'Cloudflare sign-in. Your browser opens: sign in and press Allow');
if (!run('npx wrangler login')) stop('The Cloudflare sign-in was not completed.');

step(3, 'putting your app online. If it asks for a workers.dev name, type any free name');
rmSync(OUTPUT, { force: true });
if (!run('npm run deploy', { env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: OUTPUT } })) stop('The app could not be put online. Read the message above.');
const targets = existsSync(OUTPUT)
  ? readFileSync(OUTPUT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.type === 'deploy').flatMap((x) => x.targets ?? [])
  : [];
rmSync(OUTPUT, { force: true });
const found = targets.find((t) => /workers\.dev/.test(t));
if (!found) stop('The app address was not found. Make sure your Cloudflare account has a workers.dev name.');
const url = found.startsWith('http') ? found : `https://${found}`;

step(4, 'your free Gemini key. Create it at https://aistudio.google.com/apikey\nPaste it here and press Enter. The text stays hidden');
if (!run('npx wrangler secret put GEMINI_API_KEY')) stop('The Gemini key was not saved.');

// Digits are quick to type on a phone; 16 random ones cannot be guessed.
const code = Array.from({ length: 4 }, () => String(randomInt(10_000)).padStart(4, '0')).join('-');
if (!run('npx wrangler secret put ACCESS_CODE', { input: `${code}\n`, stdio: ['pipe', 'inherit', 'inherit'] })) stop('The access code was not saved.');

step(5, 'checking');
const headers = { 'content-type': 'application/json', 'x-access-code': code };
let ready = false;
for (let i = 0; i < 24 && !ready; i++) {
  ready = await fetch(`${url}/api/check`, { headers }).then((r) => r.ok, () => false);
  if (!ready) await new Promise((r) => setTimeout(r, 5000));
}
if (!ready) console.log('The app does not answer yet. A new address can need some minutes.');
else {
  const res = await fetch(`${url}/api/generate`, {
    method: 'POST', headers, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }] }),
  }).catch(() => null);
  if (res?.ok) console.log('Everything works.');
  else if (res?.status === 429) console.log('The app works. The free Gemini limit is used up for now.');
  else {
    console.log(`Gemini answered with an error (${res?.status ?? 'no answer'}): ${(await res?.text() ?? '').slice(0, 300)}`);
    console.log('If the key is wrong, run: npx wrangler secret put GEMINI_API_KEY');
  }
}

const { default: QRCode } = await import('qrcode');
const svg = await QRCode.toString(url, { type: 'svg', margin: 1 });
writeFileSync(RESULT, `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>مسار على الآيفون</title>
<style>body{font:20px/1.8 system-ui;max-width:36rem;margin:2rem auto;padding:0 1rem;color:#17253f}svg{width:17rem;display:block;margin:1rem auto}code{font-size:1.5rem;direction:ltr;unicode-bidi:isolate}</style>
<h1>مسار على الآيفون</h1><ol><li>صوّر الرمز بكاميرا الآيفون، وافتح الرابط في Safari.</li>${svg}<li>اضغط زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية».</li><li>افتح «مسار» من الأيقونة وأكمل الإعداد.</li><li>رمز الدخول: <code>${code}</code></li></ol>
<p>الرابط: <a dir="ltr" href="${url}">${url}</a></p><p>احتفظ برمز الدخول لنفسك، فمن يعرفه يستطيع استهلاك حصتك المجانية.</p></html>`);
console.log(`\nDONE\nAddress:     ${url}\nAccess code: ${code}\nThe page ${RESULT} opens now with a QR code for your iPhone.`);
if (process.platform === 'win32') run(`start "" "${RESULT}"`);
