// ดาวน์โหลดโมเดลตอน build แล้วตรวจ checksum ก่อนใช้
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '..', 'models');
fs.mkdirSync(dir, { recursive: true });
const sha = b => createHash('sha256').update(b).digest('hex');
await Promise.all(JSON.parse(fs.readFileSync(path.join(here, 'models.json'))).map(async m => {
  const to = path.join(dir, m.as);
  if (fs.existsSync(to) && sha(fs.readFileSync(to)) === m.sha256) return console.log('ok (cached)', m.as);
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(m.url, { signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = Buffer.from(await r.arrayBuffer());
      if (sha(b) !== m.sha256) throw new Error('checksum mismatch ' + sha(b));
      fs.writeFileSync(to, b);
      return console.log('ok', m.as, b.length);
    } catch (e) { if (i === 3) throw new Error(m.as + ': ' + e.message); }
  }
}));
// เก็บเฉพาะไบนารีของเครื่องที่รันอยู่ เพื่อให้ฟังก์ชันบน Vercel ไม่เกิน 250 MB
const bin = path.join(here, '../node_modules/onnxruntime-node/bin/napi-v6');
if (fs.existsSync(path.join(bin, process.platform, process.arch)))
  for (const os of fs.readdirSync(bin)) for (const arch of fs.readdirSync(path.join(bin, os)))
    if (os !== process.platform || arch !== process.arch) fs.rmSync(path.join(bin, os, arch), { recursive: true, force: true });
// ไฟล์สำหรับการ์ดจอที่แพ็กเกจโหลดเพิ่มบน Linux ไม่ได้ใช้ (รันด้วย CPU)
const mine = path.join(bin, process.platform, process.arch);
if (fs.existsSync(mine)) for (const f of fs.readdirSync(mine)) if (/providers_(cuda|tensorrt)/.test(f)) fs.rmSync(path.join(mine, f));
