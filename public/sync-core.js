// กติกาที่หน้าเว็บและเซิร์ฟเวอร์ใช้ร่วมกันในการซิงก์
const FIELDS = ['name', 'cat', 'qty', 'unit', 'price', 'img', 'credit', 'auto', 'done', 'by'];
const norm = (f, v) => f === 'price' ? (Number.isFinite(v) ? v : null) : f === 'auto' || f === 'done' ? !!v : f === 'credit' ? v ?? null : v ?? '';
// รูปถ่ายยาวหลายหมื่นตัวอักษร เก็บแค่ลายนิ้วมือไว้เทียบว่าเปลี่ยนไหม
function hash(s) {
  let a = 5381, b = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 31) ^ c; }
  return `h:${s.length}:${a >>> 0}:${b >>> 0}`;
}
function compact(i) {
  const o = {};
  for (const f of FIELDS) {
    const v = norm(f, i[f]);
    o[f] = f === 'credit' ? (v ? [v.by, v.lic, v.page].map(x => x ?? '').join('\n') : '') : typeof v === 'string' && v.length > 300 ? hash(v) : v;
  }
  return o;
}

// หมวด: ส่งเป็นคำสั่งย่อย สองคนเพิ่มหมวดพร้อมกันจะได้ไม่ทับกัน
function applyCat(cats, op) {
  const at = cats.findIndex(c => c.id === op.id);
  if (op.t === 'cat') {
    if (at >= 0) return cats.map(c => c.id === op.id ? { id: c.id, name: op.name } : c);
    const c = { id: op.id, name: op.name };
    return cats.at(-1)?.id === 'other' ? [...cats.slice(0, -1), c, cats.at(-1)] : [...cats, c];
  }
  if (op.t === 'catdel') return op.id === 'other' ? cats : cats.filter(c => c.id !== op.id);
  if (op.t === 'catorder') {
    const known = op.ids.map(id => cats.find(c => c.id === id)).filter(Boolean), extra = cats.filter(c => !op.ids.includes(c.id));
    return known.at(-1)?.id === 'other' ? [...known.slice(0, -1), ...extra, known.at(-1)] : [...known, ...extra];
  }
  return cats;
}
function catOps(from, to) {
  const ops = to.filter(c => from.find(x => x.id === c.id)?.name !== c.name).map(c => ({ t: 'cat', id: c.id, name: c.name }));
  for (const c of from) if (!to.some(x => x.id === c.id)) ops.push({ t: 'catdel', id: c.id });
  const ids = to.map(c => c.id);
  if (ops.reduce(applyCat, from).map(c => c.id).join() !== ids.join()) ops.push({ t: 'catorder', ids });
  return ops;
}

if (typeof module !== 'undefined') module.exports = { FIELDS, compact, applyCat, catOps };
