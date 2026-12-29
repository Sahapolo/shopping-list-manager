// รายการร่วม: ส่งเฉพาะสิ่งที่เปลี่ยนไปฐานข้อมูล แล้วรับของเครื่องอื่นมารวม (ตัวแปร items/meta อยู่ใน app.js)
const SYNC = 'ny-shopping-sync-v1', SOLO = 'ny-shopping-solo-v1', ME = 'ny-shopping-me';
const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, '-').replace(/\//g, '_');
const freshBase = () => ({ items: {}, seq: {}, title: '', cats: [] });
let shared = readJSON(SYNC), me = localStorage.getItem(ME) || '';   // shared: { key, next?, id, cursor, base, dead? }
let syncTimer, syncing = false, syncState = 'wait', failed = 0, lastTouch = Date.now();

const setDone = (i, v) => { i.done = v; i.by = v && shared ? me : ''; };
function keepShared() {
  try { shared ? localStorage.setItem(SYNC, JSON.stringify(shared)) : localStorage.removeItem(SYNC); return true; } catch { return false; }
}
async function call(key, body) {
  const res = await fetch('api/list', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Object.assign(new Error('api'), { status: res.status });
  return res.json();
}

function pendingOps(now, title, cats) {
  const { base } = shared, ops = catOps(base.cats, cats);
  if (title !== base.title) ops.unshift({ t: 'title', v: title });
  for (const i of items) {
    const a = now[i.id], b = base.items[i.id], set = {};
    for (const f of FIELDS) if (!b || a[f] !== b[f]) set[f] = norm(f, i[f]);
    if (Object.keys(set).length) ops.push({ t: 'item', id: i.id, new: !b, set });
  }
  for (const id in base.items) if (!now[id]) ops.push({ t: 'del', id });
  return ops;
}
const hasPending = () => pendingOps(Object.fromEntries(items.map(i => [i.id, compact(i)])), meta.title, CATEGORIES).length > 0;

function merge(r, snap, sent, title, cats) {
  const { base } = shared, taken = [];
  let changed = false;
  for (const { id, seq, data } of r.items) {
    const c = compact(data), was = base.items[id], known = sent.has(id) ? snap[id] : was;
    let have = items.find(i => i.id === id);
    base.items[id] = c; base.seq[id] = seq;
    if (!have) {
      if (known || snap[id]) continue;   // เครื่องนี้เพิ่งลบไป รอบหน้าจะส่งคำสั่งลบ
      items.push({ id, ...data }); changed = true;
      continue;
    }
    if (known) {
      const mine = compact(have);
      for (const f of FIELDS) if (mine[f] === known[f] && mine[f] !== c[f]) { have[f] = data[f]; changed = true; if (f === 'img' && data.img) delete have.pending; }
    }
    if (sent.has(id) && snap[id]?.done && was && !was.done && c.done && c.by !== snap[id].by) taken.push(`${c.by || 'อีกคน'}ซื้อ “${c.name}” ไปแล้ว`);
  }
  for (const id of r.deleted) {
    const known = sent.has(id) ? snap[id] : base.items[id];
    delete base.items[id]; delete base.seq[id];
    if (known && items.some(i => i.id === id)) { items = items.filter(i => i.id !== id); changed = true; }
  }
  // ชื่อและหมวด: วางสิ่งที่แก้ระหว่างรอทับบนของล่าสุดจากฐานข้อมูล
  base.title = r.title; base.cats = r.cats;
  if (meta.title === title && r.title !== title) { meta.title = r.title; changed = true; }
  const nextCats = catOps(cats, CATEGORIES).reduce(applyCat, r.cats);
  if (JSON.stringify(nextCats) !== JSON.stringify(CATEGORIES)) { CATEGORIES = nextCats.map(c => ({ ...c })); changed = true; }
  for (const i of items) if (!CATEGORIES.some(c => c.id === i.cat)) { i.cat = 'other'; changed = true; }
  const order = i => base.seq[i.id] ?? Infinity, ids = items.map(i => i.id).join();
  items = items.map((i, n) => [i, n]).sort((a, b) => (order(a[0]) === order(b[0]) ? a[1] - b[1] : order(a[0]) - order(b[0]))).map(x => x[0]);
  if (items.map(i => i.id).join() !== ids) changed = true;
  shared.id = r.id; shared.cursor = r.cursor;
  // บันทึกสินค้าก่อนตัวเทียบเสมอ ถ้าปิดเว็บกลางคันจะแค่ส่งซ้ำ ไม่ย้อนของเครื่องอื่น
  if (save(true) && saveMeta(true)) keepShared();
  if (changed) { render(); drawCatOptions(); if ($('cats').open && !$('cList').contains(document.activeElement)) drawCats(); }
  if (taken.length) toast(taken.length > 1 ? `${taken[0]} และอีก ${taken.length - 1} รายการ` : taken[0]);
}

async function syncNow() {
  clearTimeout(syncTimer);
  if (!shared || shared.dead || syncing) return;
  syncing = true;
  const run = shared;
  let wait = Date.now() - lastTouch > 300000 ? 15000 : 3000;
  try {
    const snap = Object.fromEntries(items.map(i => [i.id, compact(i)])), title = meta.title, cats = CATEGORIES.map(c => ({ ...c }));
    const ops = [], all = pendingOps(snap, title, cats);
    let size = 0;
    for (const op of all) { size += JSON.stringify(op).length; if (ops.length && size > 1.5e6) break; ops.push(op); }
    if (ops.length) drawSync('wait');
    let r;
    try { r = await call(run.key, { cursor: run.cursor, ops }); }
    catch (e) {
      if (e.status !== 401 || !run.next) throw e;
      r = await call(run.next, { cursor: run.cursor, ops });   // เปลี่ยนลิงก์สำเร็จแล้วแต่คำตอบหายระหว่างทาง
      run.key = run.next; delete run.next;
    }
    if (shared !== run) return;
    merge(r, snap, new Set(ops.filter(o => o.t === 'item' || o.t === 'del').map(o => o.id)), title, cats);
    failed = 0;
    const more = r.more || hasPending();
    drawSync(more ? 'wait' : 'ok');
    if (more) wait = 100;
  } catch (e) {
    if (shared !== run) return;
    if (e.status === 401) { run.dead = true; keepShared(); drawSync('dead'); toast('ลิงก์ชวนถูกเปลี่ยนแล้ว ขอลิงก์ใหม่จากคนที่ชวน'); return; }
    if (e.status === 413 && !failed) toast('รายการใหญ่เกินไป ลบรายการหรือรูปที่ไม่ใช้ก่อน');
    failed++; wait = Math.min(30000, 3000 * 2 ** Math.min(failed, 4));
    drawSync('off');
  } finally {
    syncing = false;
    if (shared && !shared.dead) { clearTimeout(syncTimer); if (!document.hidden) syncTimer = setTimeout(syncNow, shared === run ? wait : 0); }
  }
}
function changedHere() {   // เรียกจาก save()/saveMeta()
  if (!shared || shared.dead) return;
  if (syncState === 'ok') drawSync('wait');
  if (!syncing) { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 150); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
addEventListener('online', syncNow);
addEventListener('pointerdown', () => { const idle = Date.now() - lastTouch > 300000; lastTouch = Date.now(); if (idle) syncNow(); }, { passive: true });

// ---------- หน้าจอ ----------
function drawSync(state) {
  if (state) syncState = state;
  $('syncBtn').hidden = !shared;
  $('syncBtn').className = shared?.dead ? 'dead' : syncState;
  $('syncBtn').textContent = shared?.dead ? 'ลิงก์หมดอายุ' : { ok: 'รายการร่วม', wait: 'กำลังซิงก์', off: 'ยังไม่ซิงก์' }[syncState] ?? 'รายการร่วม';
  $('mShare').textContent = shared ? 'รายการร่วม' : 'ชวนคนมาช่วยซื้อ';
}
const inviteLink = () => `${location.origin}${location.pathname}#join=${shared.key}`;
let joinKey = '';
function drawShare() {
  const joining = !!joinKey, on = !!shared && !joining;
  $('shTitle').textContent = joining ? 'มีคนชวนคุณมาช่วยซื้อของ' : on ? 'รายการร่วม' : 'ชวนคนมาช่วยซื้อ';
  $('shText').textContent = joining ? `ใส่ชื่อของคุณ เพื่อให้คนอื่นรู้ว่าใครซื้ออะไรแล้ว${shared ? ' คุณจะออกจากรายการร่วมเดิม' : ' รายการเดิมในเครื่องนี้จะเก็บไว้ให้'}`
    : !on ? 'รายการในเครื่องนี้จะย้ายไปอยู่ในฐานข้อมูล ทุกคนที่มีลิงก์ชวนจะเห็นและแก้รายการเดียวกัน'
    : shared.dead ? 'ลิงก์ของเครื่องนี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่แล้วเปิดในเครื่องนี้ รายการยังอยู่ในเครื่อง แต่ไม่ซิงก์'
    : 'ใครมีลิงก์นี้จะเห็นและแก้รายการได้ ส่งให้เฉพาะคนที่ไว้ใจ';
  $('shName').value = me;
  $('shGo').textContent = joining ? 'เข้าร่วม' : on ? 'บันทึกชื่อ' : 'สร้างลิงก์ชวน';
  $('shOn').hidden = !on; $('shLive').hidden = !on || !!shared.dead;
  msgTo('shMsg', '');
  if (!$('share').open) $('share').showModal();
}
$('mShare').onclick = $('syncBtn').onclick = () => { $('menu').close(); joinKey = ''; drawShare(); };
$('share').addEventListener('close', () => { joinKey = ''; });

const problem = e => e.status === 401 ? 'ลิงก์ชวนนี้ใช้ไม่ได้แล้ว ขอลิงก์ใหม่จากคนที่ชวน' : e.status === 501 ? 'เว็บนี้ยังไม่ได้ต่อฐานข้อมูล' : e.status === 403 ? 'สร้างรายการร่วมครบจำนวนแล้ว' : 'ติดต่อฐานข้อมูลไม่ได้ ตรวจเน็ตแล้วลองใหม่';
function start(key, base) {
  shared = { key, id: '', cursor: [0, 0], base: base ?? freshBase() };
  failed = 0; drawSync('wait');
}
async function createShared() {
  const key = newKey();
  await call(key, { action: 'create', title: meta.title, cats: CATEGORIES });
  start(key);
  if (!keepShared()) { shared = null; drawSync(); throw new Error('storage'); }
  await syncNow();
}
async function joinShared(key) {
  const first = await call(key, { cursor: shared?.dead ? shared.cursor : [0, 0] });
  if (shared && first.id === shared.id) { shared.key = key; delete shared.next; delete shared.dead; keepShared(); failed = 0; drawSync('wait'); return syncNow(); }   // รายการเดิม แค่ลิงก์ใหม่
  if (!shared) { try { localStorage.setItem(SOLO, JSON.stringify({ items, meta })); } catch { throw new Error('storage'); } }
  start(key);
  items = []; CATEGORIES = []; $('q').value = '';
  merge(first, {}, new Set(), meta.title, []);
  return syncNow();
}
$('shForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('shName').value.trim(), key = joinKey, creating = !key && !shared;
  if (!name) { $('shName').value = ''; $('shName').reportValidity(); return; }
  me = name; try { localStorage.setItem(ME, me); } catch {}
  if (!key && !creating) return msgTo('shMsg', 'บันทึกชื่อแล้ว ใช้กับของที่ติ๊กต่อจากนี้');
  $('shGo').disabled = true; msgTo('shMsg', key ? 'กำลังเข้าร่วม…' : 'กำลังสร้าง…');
  try {
    if (key) { await joinShared(key); joinKey = ''; $('share').close(); toast('เข้าร่วมแล้ว ทุกคนเห็นรายการเดียวกัน'); }
    else { await createShared(); drawShare(); msgTo('shMsg', 'สร้างแล้ว กด “ส่งลิงก์ชวน” ได้เลย'); }
  } catch (err) { msgTo('shMsg', err.message === 'storage' ? 'พื้นที่ในเบราว์เซอร์เต็ม' : problem(err)); }
  $('shGo').disabled = false;
};
async function copyLink() {
  try { await navigator.clipboard.writeText(inviteLink()); msgTo('shMsg', 'คัดลอกลิงก์ชวนแล้ว'); }
  catch { msgTo('shMsg', inviteLink()); }
}
$('shCopy').onclick = copyLink;
$('shSend').onclick = async () => {
  if (!navigator.share) return copyLink();
  try { await navigator.share({ title: meta.title, text: `มาช่วยกันซื้อของ “${meta.title}” (เปิดใน Chrome หรือ Safari)`, url: inviteLink() }); } catch (e) { if (e.name !== 'AbortError') copyLink(); }
};
$('shNew').onclick = () => msgTo('shMsg', 'ลิงก์เก่าจะใช้ไม่ได้ และทุกคนที่เข้าร่วมอยู่ต้องเปิดลิงก์ใหม่', [['สร้างลิงก์ใหม่', async () => {
  const run = shared;
  run.next = newKey(); keepShared();   // จำไว้ก่อนส่ง เผื่อเน็ตหลุดหลังเปลี่ยนสำเร็จ
  try { await call(run.key, { action: 'rotate', next: run.next }); run.key = run.next; delete run.next; keepShared(); msgTo('shMsg', 'ได้ลิงก์ใหม่แล้ว อย่าลืมส่งให้ทุกคน'); }
  catch (e) { msgTo('shMsg', problem(e)); }
}, true], ['ยกเลิก', () => msgTo('shMsg', '')]]);
$('shLeave').onclick = () => {
  const solo = readJSON(SOLO);
  msgTo('shMsg', `${!shared.dead && hasPending() ? 'มีการแก้ไขที่ยังไม่ได้ซิงก์และจะไม่ถึงคนอื่น ' : ''}${solo ? 'เครื่องนี้จะกลับไปใช้รายการเดิมก่อนเข้าร่วม' : 'เครื่องนี้จะเก็บสำเนารายการไว้ แต่ไม่ซิงก์กับคนอื่นอีก ถ้าไม่มีลิงก์ชวนจะกลับเข้ามาไม่ได้'}`, [['ออกจากรายการร่วม', () => {
    shared = null; clearTimeout(syncTimer); keepShared();
    if (Array.isArray(solo?.items)) {
      localStorage.setItem(KEY, JSON.stringify(solo.items)); localStorage.setItem(META, JSON.stringify(solo.meta)); localStorage.removeItem(SOLO);
      meta = loadMeta(); items = load(); drawCatOptions();
    }
    render(); drawSync(); $('share').close(); toast('ออกจากรายการร่วมแล้ว');
  }, true], ['ยกเลิก', () => msgTo('shMsg', '')]]);
};
function readInvite() {
  const m = /^#join=([\w-]{24})$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);   // ไม่ทิ้งรหัสไว้ในแถบที่อยู่
  if (shared && !shared.dead && shared.key === m[1]) return toast('เครื่องนี้อยู่ในรายการร่วมนี้แล้ว');
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  joinKey = m[1]; drawShare();
}
addEventListener('hashchange', readInvite);

// ---------- เริ่มทำงาน (โหลดเป็นไฟล์สุดท้าย) ----------
render();
drawSync();
readInvite();
syncNow();
retryPending();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
