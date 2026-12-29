// อ่านรูปสินค้า: SigLIP2 ดูหน้าตา + PP-OCRv5 อ่านฉลากไทย รันในเครื่องเดียวกัน ไม่เรียกบริการนอก
const fs = require('node:fs');
const path = require('node:path');
const ort = require('onnxruntime-node');
const sharp = require('sharp');
const { matchText } = require('./match.js');
const vocab = require('./vocab.json');

const DIR = path.join(__dirname, '..', 'models');
const D = 768;
const owner = vocab.owner;
const vec = (() => {
  const q = new Int8Array(new Uint8Array(Buffer.from(vocab.vec, 'base64')).buffer);
  const f = new Float32Array(q.length);
  for (let r = 0; r < owner.length; r++) {
    let n = 0;
    for (let j = 0; j < D; j++) n += q[r * D + j] ** 2;
    n = Math.sqrt(n);
    for (let j = 0; j < D; j++) f[r * D + j] = q[r * D + j] / n;
  }
  return f;
})();

let ready;
const load = () => ready ??= (async () => {
  const open = f => ort.InferenceSession.create(path.join(DIR, f), { logSeverityLevel: 3 });
  const [see, det, rec] = await Promise.all(['siglip.onnx', 'det.onnx', 'rec.onnx'].map(open));
  return { see, det, rec, chars: readChars(fs.readFileSync(path.join(DIR, 'rec.yml'), 'utf8')) };
})().catch(e => { ready = null; throw e; });

function readChars(yml) {
  const lines = yml.split(/\r?\n/), out = [''];
  for (let i = lines.findIndex(l => /character_dict:/.test(l)) + 1; i < lines.length && /^\s*- /.test(lines[i]); i++) {
    let c = lines[i].replace(/^\s*- /, '');
    if (/^'.*'$/.test(c)) c = c.slice(1, -1).replace(/''/g, "'");
    else if (/^".*"$/.test(c)) c = JSON.parse(c);
    out.push(c);
  }
  return [...out, ' '];
}

const rgb = (img, w, h) => img.clone().resize(w, h, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer();
const planes = (buf, w, h, order, mean, std) => {
  const n = w * h, a = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) a[c * n + i] = (buf[i * 3 + order[c]] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', a, [1, 3, h, w]);
};
const HALF = [.5, .5, .5];

async function look(m, img, W, H) {
  // ทั้งภาพ และเฉพาะกลางภาพ เผื่อถ่ายไกล
  const s = Math.round(Math.min(W, H) * .8);
  const mid = img.clone().extract({ left: (W - s) >> 1, top: (H - s) >> 1, width: s, height: s });
  const mid2 = sharp(await mid.png({ compressionLevel: 0 }).toBuffer());
  const best = new Float32Array(vocab.items.length).fill(-1);
  const sum = new Float32Array(D);
  for (const v of [img, mid2]) {
    const o = await m.see.run({ pixel_values: planes(await rgb(v, 224, 224), 224, 224, [0, 1, 2], HALF, HALF) });
    const e = o.pooler_output.data, n = Math.hypot(...e);
    for (let j = 0; j < D; j++) sum[j] += e[j] / n;
  }
  const n = Math.hypot(...sum);
  for (let r = 0; r < owner.length; r++) {
    let d = 0;
    for (let j = 0; j < D; j++) d += vec[r * D + j] * sum[j];
    if (d / n > best[owner[r]]) best[owner[r]] = d / n;
  }
  const rank = [...best].map((score, i) => ({ i, score })).sort((a, b) => b.score - a.score);
  const z = rank.reduce((t, x) => t + Math.exp((x.score - rank[0].score) * 100), 0);
  return rank.slice(0, 5).map(x => ({ ...x, p: Math.exp((x.score - rank[0].score) * 100) / z }));
}

async function readLabel(m, img, W, H) {
  const k = Math.min(1, 960 / Math.max(W, H));
  const w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32);
  const map = Object.values(await m.det.run({ x: planes(await rgb(img, w, h), w, h, [2, 1, 0], [.485, .456, .406], [.229, .224, .225]) }))[0].data;
  const boxes = regions(map, w, h).slice(0, 14);
  const lines = [];
  for (const b of boxes) {
    const x = Math.max(0, Math.floor(b.x0 * W / w)), y = Math.max(0, Math.floor(b.y0 * H / h));
    const bw = Math.min(W - x, Math.ceil((b.x1 - b.x0) * W / w)), bh = Math.min(H - y, Math.ceil((b.y1 - b.y0) * H / h));
    if (bw < 8 || bh < 8 || bh > bw * 2.5) continue;
    const rw = Math.max(48, Math.min(1200, Math.round(48 * bw / bh)));
    const crop = img.clone().extract({ left: x, top: y, width: bw, height: bh });
    const out = Object.values(await m.rec.run({ x: planes(await rgb(crop, rw, 48), rw, 48, [2, 1, 0], HALF, HALF) }))[0];
    const [, T, C] = out.dims; let s = '', conf = 0, cnt = 0, prev = 0;
    for (let t = 0; t < T; t++) {
      let bi = 0, bv = -1;
      for (let c = 0; c < C; c++) { const v = out.data[t * C + c]; if (v > bv) { bv = v; bi = c; } }
      if (bi && bi !== prev) { s += m.chars[bi] ?? ''; conf += bv; cnt++; }
      prev = bi;
    }
    if (cnt && conf / cnt > .6) lines.push({ text: s.trim(), conf: conf / cnt, size: bh / H, y });
  }
  return lines;
}

// หากลุ่มพิกเซลข้อความที่ติดกัน แล้วขยายกรอบเล็กน้อยตามวิธีของ PP-OCR
function regions(p, w, h) {
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let i = 0; i < p.length; i++) {
    if (seen[i] || p[i] <= .3) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, sum = 0, n = 0;
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const q = stack.pop(), x = q % w, y = (q / w) | 0;
      sum += p[q]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && !seen[q - 1] && p[q - 1] > .3) { seen[q - 1] = 1; stack.push(q - 1); }
      if (x < w - 1 && !seen[q + 1] && p[q + 1] > .3) { seen[q + 1] = 1; stack.push(q + 1); }
      if (y && !seen[q - w] && p[q - w] > .3) { seen[q - w] = 1; stack.push(q - w); }
      if (y < h - 1 && !seen[q + w] && p[q + w] > .3) { seen[q + w] = 1; stack.push(q + w); }
    }
    if (n < 30 || sum / n < .55) continue;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, d = bw * bh * 1.6 / (2 * (bw + bh));
    out.push({ x0: Math.max(0, x0 - d), y0: Math.max(0, y0 - d), x1: Math.min(w, x1 + d), y1: Math.min(h, y1 + d), a: bw * bh });
  }
  return out.sort((a, b) => b.a - a.a);
}

async function recognize(buf, debug) {
  const m = await load();
  const { data, info } = await sharp(buf, { limitInputPixels: 25e6 }).rotate().resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const img = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  const seen = await look(m, img, info.width, info.height);
  const lines = await readLabel(m, img, info.width, info.height);
  return decide(seen, lines, debug);
}

function decide(seen, lines, debug) {
  const p = i => seen.find(x => x.i === i)?.p ?? 0;
  // เชื่อฉลากก่อน ยกเว้นคำสั้นที่ภาพไม่สนับสนุนเลย หรือภาพชัดมากว่าเป็นอย่างอื่น
  const words = matchText(lines, vocab.items).filter(x => (x.key.length >= 4 || p(x.i)) && (seen[0].p < .75 || p(x.i) >= .02));
  const it = i => { const { name, cat, unit } = vocab.items[i]; return { name, cat, unit }; };
  const order = [...new Set([...words.map(x => x.i), ...seen.map(x => x.i)])];
  const sure = words.length > 0 || seen[0].p >= .35;
  const main = sure ? it(order[0]) : null;
  return {
    name: main?.name ?? '', cat: main?.cat ?? '', unit: main?.unit ?? '',
    choices: order.slice(main ? 1 : 0, main ? 5 : 4).map(it),
    text: lines.filter(l => l.conf > .8 && l.text.replace(/[^\u0E01-\u0E2Ea-zA-Z]/g, '').length >= 3).sort((a, b) => b.size - a.size).slice(0, 3).map(l => l.text.slice(0, 60)),
    ...(debug && { debug: { seen: seen.map(x => [vocab.items[x.i].name, +x.p.toFixed(2)]), words: words.map(x => vocab.items[x.i].name), lines: lines.map(l => l.text) } }),
  };
}
module.exports = { recognize, load };
