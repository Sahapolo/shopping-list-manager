// สร้าง public/names.js (ชื่อสินค้า -> หมวด สำหรับเลือกหมวดอัตโนมัติ) จาก vocab.txt : node scripts/build-names.mjs
import fs from 'node:fs';
const out = {}; let g;
for (const raw of fs.readFileSync(new URL('vocab.txt', import.meta.url), 'utf8').split(/\r?\n/)) {
  const l = raw.trim();
  if (l[0] === '[') g = l.slice(1, -1);
  else if (l.startsWith('#:')) g = l.slice(2).trim();   // กลุ่มย่อยของ other
  else if (l && l[0] !== '#') { const [name, , , alias] = l.split('|'); (out[g] ??= []).push(name.trim(), ...alias.split(',').map(s => s.trim()).filter(Boolean)); }
}
fs.writeFileSync(new URL('../public/names.js', import.meta.url), '// สร้างจาก scripts/vocab.txt ด้วย scripts/build-names.mjs ห้ามแก้มือ\nconst NAMES = ' + JSON.stringify(out, null, 1).replace(/\n  /g, ' ').replace(/\n \]/g, ']') + ';\nif (typeof module !== \'undefined\') module.exports = { NAMES };\n');
