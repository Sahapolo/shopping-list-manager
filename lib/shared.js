// รายการร่วมใน Postgres (ตาราง shop_lists, shop_items) เรียกจาก api/list.js
const { createHash } = require('node:crypto');
const { Pool } = require('pg');
const { FIELDS, applyCat } = require('../public/sync-core.js');

const LIMIT = { lists: 20, items: 500, rows: 3000, bytes: 12e6, cats: 60, page: 2e6 };
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS shop_lists (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key_hash text UNIQUE NOT NULL,
    rev int NOT NULL DEFAULT 0, title text NOT NULL, cats jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS shop_items (list_id bigint NOT NULL REFERENCES shop_lists ON DELETE CASCADE, id text NOT NULL,
    rev int NOT NULL, seq bigint NOT NULL, data jsonb NOT NULL, deleted boolean NOT NULL DEFAULT false, PRIMARY KEY (list_id, id));
  CREATE INDEX IF NOT EXISTS shop_items_rev ON shop_items (list_id, rev, seq);`;

class Fail extends Error { constructor(status, code) { super(code); this.status = status; } }
const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL;
let pool;
function db() {
  if (!url()) throw new Fail(501, 'no database');
  if (!pool) {
    pool = new Pool({ connectionString: url(), max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 9000 });
    pool.on('error', () => {});   // การเชื่อมต่อที่ว่างอยู่ถูกตัด ครั้งหน้าจะต่อใหม่เอง
  }
  return pool;
}
async function tx(fn, tries = 0) {
  let c, broken;
  try {
    c = await db().connect();
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    broken = !(e instanceof Fail) && !/^[0-9A-Z]{5}$/.test(e.code || '');
    if (c && !broken) await c.query('ROLLBACK').catch(() => { broken = true; });
    if (tries || e instanceof Fail) throw e;
    if (e.code === '42P01') {   // ยังไม่มีตาราง: สร้างครั้งแรก
      if (c) { c.release(); c = null; }
      await tx(async x => { await x.query('SELECT pg_advisory_xact_lock(7203114)'); await x.query(SCHEMA); }, 1);
    } else if (!broken && e.code !== '57P01') throw e;
    if (c) { c.release(true); c = null; }
    return await tx(fn, 1);
  } finally { if (c) c.release(broken); }
}

const KEY = /^[\w-]{24}$/, ID = /^[\w-]{1,40}$/;
const hashKey = k => {
  if (typeof k !== 'string' || !KEY.test(k)) throw new Fail(401, 'bad key');
  return createHash('sha256').update(k).digest('hex');
};
const text = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\ud800-\udfff]/gu, ' ').trim().slice(0, max) : undefined;
// ค่าที่ไม่ถูกต้องจะถูกข้าม ไม่ตีกลับทั้งชุด ไม่อย่างนั้นเครื่องนั้นจะซิงก์ไม่ได้อีกเลย
const check = {
  name: v => text(v, 80) || undefined, cat: v => ID.test(v) ? v : undefined, unit: v => text(v, 20), by: v => text(v, 20),
  qty: v => Number.isFinite(v) && v > 0 && v <= 1e6 ? v : undefined,
  price: v => v === null || (Number.isFinite(v) && v >= 0 && v <= 1e7) ? v : undefined,
  img: v => typeof v === 'string' && (v === '' || /^img\/[\w-]+\.jpg$/.test(v) || (/^https:\/\/[^\s"'<>]+$/.test(v) && v.length < 2000)
    || (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 150000)) ? v : undefined,
  credit: v => v === null ? null : v && typeof v === 'object' ? { by: text(v.by, 200) ?? '', lic: text(v.lic, 100) ?? '', page: /^https?:\/\//.test(v.page) ? text(v.page, 1000) : '' } : undefined,
  auto: v => typeof v === 'boolean' ? v : undefined, done: v => typeof v === 'boolean' ? v : undefined,
};
function clean(set) {
  const o = {};
  for (const f of FIELDS) if (set && f in set) { const v = check[f](set[f]); if (v !== undefined) o[f] = v; }
  return o;
}
function cleanCats(cats) {
  const out = [];
  for (const c of Array.isArray(cats) ? cats.slice(0, LIMIT.cats) : []) {
    const name = text(c?.name, 40);
    if (name && ID.test(c.id) && !out.some(x => x.id === c.id)) out.push({ id: c.id, name });
  }
  if (!out.some(c => c.id === 'other')) out.push({ id: 'other', name: 'อื่น ๆ' });
  return out;
}

async function create(key, { title, cats }) {
  const h = hashKey(key);
  return tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(7203115)');
    if ((await c.query('SELECT 1 FROM shop_lists WHERE key_hash = $1', [h])).rowCount) return { ok: true };   // ส่งซ้ำเพราะเน็ตหลุด
    if ((await c.query('SELECT count(*)::int n FROM shop_lists')).rows[0].n >= LIMIT.lists) throw new Fail(403, 'too many lists');
    await c.query('INSERT INTO shop_lists (key_hash, title, cats) VALUES ($1, $2, $3)', [h, text(title, 60) || 'รายการร่วม', JSON.stringify(cleanCats(cats))]);
    return { ok: true };
  });
}
async function rotate(key, next) {
  const from = hashKey(key), to = hashKey(next);
  return tx(async c => {
    if (!(await c.query('UPDATE shop_lists SET key_hash = $2 WHERE key_hash = $1', [from, to])).rowCount) throw new Fail(401, 'unknown list');
    return { ok: true };
  });
}

// ติ๊กซ้ำของที่มีคนซื้อไปแล้ว ให้คงชื่อคนแรกไว้
const MERGE = (old, add) => `${old} || CASE WHEN ${old}->>'done' = 'true' AND ${add}->>'done' = 'true' THEN ${add} - 'by' ELSE ${add} END`;
async function write(c, list, ops) {
  const put = [], patch = [], del = [], seen = new Set();
  let { title, cats } = list;
  for (const op of ops) {
    if (op?.t === 'title') title = text(op.v, 60) || title;
    else if (op?.t === 'cat') { const name = text(op.name, 40); if (name && ID.test(op.id) && (cats.length < LIMIT.cats || cats.some(x => x.id === op.id))) cats = applyCat(cats, { t: 'cat', id: op.id, name }); }
    else if (op?.t === 'catdel') cats = applyCat(cats, op);
    else if (op?.t === 'catorder' && Array.isArray(op.ids)) cats = applyCat(cats, { t: 'catorder', ids: [...new Set(op.ids)] });
    else if ((op?.t === 'item' || op?.t === 'del') && ID.test(op.id) && !seen.has(op.id)) {
      seen.add(op.id);
      if (op.t === 'del') { del.push(op.id); continue; }
      const set = clean(op.set);
      if (!op.new) patch.push({ id: op.id, set });
      else if (set.name) put.push({ id: op.id, set: { cat: 'other', qty: 1, unit: '', price: null, img: '', credit: null, auto: false, done: false, by: '', ...set } });
    }
  }
  const { rev } = (await c.query('UPDATE shop_lists SET rev = rev + 1, title = $2, cats = $3 WHERE id = $1 RETURNING rev', [list.id, title, JSON.stringify(cats)])).rows[0];
  if (put.length) await c.query(`INSERT INTO shop_items (list_id, id, rev, seq, data) SELECT $1, x->>'id', $2::int, $2::bigint * 10000 + n, x->'set' FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY t(x, n)
    ON CONFLICT (list_id, id) DO UPDATE SET data = ${MERGE('shop_items.data', 'excluded.data')}, deleted = false, rev = excluded.rev`, [list.id, rev, JSON.stringify(put)]);
  if (patch.length) await c.query(`UPDATE shop_items i SET data = ${MERGE('i.data', "(x->'set')")}, rev = $2 FROM jsonb_array_elements($3::jsonb) x WHERE i.list_id = $1 AND i.id = x->>'id' AND NOT i.deleted`, [list.id, rev, JSON.stringify(patch)]);
  if (del.length) await c.query(`UPDATE shop_items SET data = '{}', deleted = true, rev = $2 WHERE list_id = $1 AND id = ANY($3)`, [list.id, rev, del]);
  if (put.length || patch.length) {
    const u = (await c.query('SELECT count(*)::int n, count(*) FILTER (WHERE NOT deleted)::int live, coalesce(sum(length(data::text)), 0)::float8 size FROM shop_items WHERE list_id = $1', [list.id])).rows[0];
    if (u.live > LIMIT.items || u.n > LIMIT.rows || u.size > LIMIT.bytes) throw new Fail(413, 'list too big');
  }
  return { ...list, rev, title, cats };
}
async function sync(key, { cursor, ops }) {
  const h = hashKey(key), [cr, cs] = Array.isArray(cursor) && cursor.length === 2 && cursor.every(Number.isSafeInteger) ? cursor : [0, 0];
  ops = Array.isArray(ops) ? ops.slice(0, 2000) : [];
  return tx(async c => {
    let list = (await c.query(`SELECT id, rev, title, cats FROM shop_lists WHERE key_hash = $1${ops.length ? ' FOR UPDATE' : ''}`, [h])).rows[0];
    if (!list) throw new Fail(401, 'unknown list');
    if (ops.length) list = await write(c, list, ops);
    const out = { id: String(list.id), title: list.title, cats: list.cats, items: [], deleted: [], cursor: [list.rev, Number.MAX_SAFE_INTEGER], more: false };
    if (cr >= list.rev && cs === Number.MAX_SAFE_INTEGER) return out;
    // ส่งทีละไม่เกินราว 2 MB เพราะ Vercel จำกัดขนาดคำตอบ
    const rows = (await c.query(`SELECT id, rev, seq::float8 seq, data, deleted, before FROM (SELECT *, coalesce(sum(length(data::text)) OVER (ORDER BY rev, seq ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)::float8 before
      FROM shop_items WHERE list_id = $1 AND (rev, seq) > ($2::int, $3::bigint)) t ORDER BY rev, seq`.replace(') t ORDER', `) t WHERE before < ${LIMIT.page * 2} ORDER`), [list.id, cr, cs])).rows;
    for (const r of rows) {
      if (r.before >= LIMIT.page) { out.more = true; break; }
      if (r.deleted) out.deleted.push(r.id); else out.items.push({ id: r.id, seq: r.seq, data: r.data });
      out.last = [r.rev, r.seq];
    }
    if (out.more) out.cursor = out.last;
    delete out.last;
    return out;
  });
}
module.exports = { create, rotate, sync, Fail, LIMIT };
