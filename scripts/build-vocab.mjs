// แปลง vocab.txt เป็น lib/vocab.json (รันเฉพาะตอนแก้คลังคำ ไม่ได้รันบน Vercel)
// ใช้: node scripts/build-vocab.mjs <โฟลเดอร์ที่มี text.onnx, tokenizer.json, tokenizer_config.json และ node_modules>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2]);
const ort = createRequire(import.meta.url)('onnxruntime-node');
const lib = await import(pathToFileURL(createRequire(path.join(dir, 'x.js')).resolve('@huggingface/tokenizers')));
const Tokenizer = lib.Tokenizer ?? lib.default.Tokenizer;
const read = f => JSON.parse(fs.readFileSync(path.join(dir, f)));
const tok = new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json'));
const text = await ort.InferenceSession.create(path.join(dir, 'text.onnx'));

const items = []; let cat;
for (const raw of fs.readFileSync(path.join(root, 'scripts/vocab.txt'), 'utf8').split(/\r?\n/)) {
  const l = raw.trim();
  if (!l || l[0] === '#') continue;
  if (l[0] === '[') { cat = l.slice(1, -1); continue; }
  const [name, en, unit, alias] = l.split('|').map(s => s.trim());
  items.push({ name, cat, unit, en: en.split(';').map(s => s.trim()), alias: alias ? alias.split(',').map(s => s.trim()) : [] });
}
const phrases = items.flatMap((it, i) => it.en.map(p => [i, p]));
const templates = ['this is a photo of %.', '%', 'a product photo of %.'];
const norm = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const embed = async texts => {
  const ids = new BigInt64Array(texts.length * 64);
  texts.forEach((t, r) => tok.encode(t.toLowerCase()).ids.slice(0, 64).forEach((x, c) => { ids[r * 64 + c] = BigInt(x); }));
  const o = await text.run({ input_ids: new ort.Tensor('int64', ids, [texts.length, 64]) });
  const d = o.pooler_output.data;
  return texts.map((_, r) => norm(Array.from(d.slice(r * 768, r * 768 + 768), Number)));
};
console.log('sample ids', tok.encode('this is a photo of garlic.').ids, 'inputs', text.inputNames);
const out = new Int8Array(phrases.length * 768);
for (let s = 0; s < phrases.length; s += 16) {
  const part = phrases.slice(s, s + 16);
  const e = await embed(part.flatMap(([, p]) => templates.map(t => t.replace('%', p))));
  part.forEach((_, k) => {
    const v = norm(e[k * 3].map((x, j) => x + e[k * 3 + 1][j] + e[k * 3 + 2][j]));
    const m = Math.max(...v.map(Math.abs));
    v.forEach((x, j) => { out[(s + k) * 768 + j] = Math.round(x / m * 127); });
  });
}
fs.writeFileSync(path.join(root, 'lib/vocab.json'), JSON.stringify({ items: items.map(({ en, ...x }) => x), owner: phrases.map(p => p[0]), vec: Buffer.from(out.buffer).toString('base64') }));
console.log(items.length, 'items', phrases.length, 'phrases');
