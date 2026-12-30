const KEY = 'ny-shopping-v1', META = 'ny-shopping-meta-v1';   // META: ชื่อโปรเจกต์ หมวด และหมวดที่เว็บจำไว้
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { check: 'M5 12.5l4.5 4.5L19 7.5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', edit: 'M4 20l1-4L16 5l3 3L8 19z' };

let meta = loadMeta();
let items = load();
const searching = new Set();

function loadMeta() {
  let m;
  try { m = JSON.parse(localStorage.getItem(META)); } catch {}
  const cats = Array.isArray(m?.cats) ? m.cats.filter(c => c?.id && c.name) : [];
  if (!cats.some(c => c.id === 'other')) cats.splice(0, cats.length, ...DEFAULT_CATEGORIES.map(c => ({ ...c })));
  CATEGORIES = cats;
  return { title: !m?.title || m.title === 'ซื้อของปีใหม่' ? DEFAULT_TITLE : m.title,   // ชื่อเริ่มต้นเดิมให้เปลี่ยนตาม
    cats, learned: m?.learned && typeof m.learned === 'object' ? m.learned : {} };
}
function saveMeta(quiet) {   // quiet: บันทึกของที่เพิ่งรับมา ไม่ต้องส่งกลับ
  meta.cats = CATEGORIES;
  try { localStorage.setItem(META, JSON.stringify(meta)); if (!quiet) changedHere(); return true; }
  catch { toast('บันทึกไม่ได้ พื้นที่ในเบราว์เซอร์เต็มหรือถูกปิดไว้'); return false; }
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(s)) return s.map(i => CATEGORIES.some(c => c.id === i.cat) ? i : { ...i, cat: 'other' });
  } catch {}
  return seedItems();
}
function save(quiet) {
  try { localStorage.setItem(KEY, JSON.stringify(items)); if (!quiet) changedHere(); return true; }
  catch { toast('บันทึกไม่ได้ พื้นที่ในเบราว์เซอร์เต็มหรือถูกปิดไว้'); return false; }
}
const commit = () => { const ok = save(); render(); return ok; };
const clone = () => JSON.parse(JSON.stringify(items));
// เลิกทำเฉพาะสิ่งที่ตัวเองเปลี่ยน ไม่ย้อนของที่คนอื่นแก้ระหว่างนั้น (เรียกหลังเปลี่ยนเสร็จ)
function undoer(before) {
  const after = clone(), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return () => {
    const old = new Map(before.map(i => [i.id, i])), mid = new Map(after.map(i => [i.id, i]));
    items = items.filter(i => old.has(i.id) || !mid.has(i.id));
    for (const i of items) {
      const a = old.get(i.id), b = mid.get(i.id);
      if (a && b) for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[f], b[f]) && same(i[f], b[f])) { if (a[f] === undefined) delete i[f]; else i[f] = a[f]; }
    }
    before.forEach((i, n) => { if (!mid.has(i.id) && !items.some(x => x.id === i.id)) items.splice(Math.min(n, items.length), 0, i); });
    commit();
  };
}

function thumbHTML(i) {
  const inner = i.img ? `<img src="${esc(i.img)}" alt="" loading="lazy">` : esc((i.name.match(/[ก-ฮA-Za-z0-9]/) || ['?'])[0]);
  return `<span class="thumb${searching.has(i.id) ? ' wait' : ''}">${inner}</span>`;
}
function row(i, no) {
  const n = esc(i.name), unit = esc(i.unit);
  const price = hasPrice(i) ? `<span class="pr">${baht(satang(i))} บาท${i.qty === 1 ? '' : ` <small>(${num(i.price)} × ${num(i.qty)})</small>`}</span>` : '';
  return `<li class="${i.done ? 'done' : ''}" data-id="${esc(i.id)}">
    <button class="tick" data-act="tick" role="checkbox" aria-checked="${i.done}" aria-label="${no ? `${no}. ` : ''}${n}${hasPrice(i) ? ` ${baht(satang(i))} บาท` : ''}"><span class="box">${svg(I.check)}</span>${thumbHTML(i)}<span class="nm">${no ? `<i>${no}.</i>` : ''}<u>${n}</u>${price}${i.done && i.by ? `<span class="who">${esc(i.by)} ซื้อแล้ว</span>` : ''}</span></button>
    <div class="qty"><button data-act="dec" aria-label="ลดจำนวน ${n}"${i.qty <= 1 ? ' disabled' : ''}>${svg(I.minus)}</button><b>${i.qty} ${unit}</b><button data-act="inc" aria-label="เพิ่มจำนวน ${n}">${svg(I.plus)}</button></div>
    <button class="icon edit" data-act="edit" aria-label="แก้ไข ${n}">${svg(I.edit)}</button></li>`;
}
function render() {
  const done = items.filter(i => i.done), left = items.filter(i => !i.done), no = numbers(items), t = totals(items);
  const q = loose($('q').value), hit = a => q ? a.filter(i => loose(i.name).includes(q)) : a;
  $('qx').hidden = !$('q').value;
  $('sCount').textContent = `${t.count} รายการ · จำนวนรวม ${num(t.qty)}`;
  $('sMore').textContent = `ซื้อแล้ว ${baht(t.bought)} บาท${t.noPrice ? ` · ยังไม่ใส่ราคา ${t.noPrice}` : ''}`;
  $('sAll').innerHTML = `รวม <b>${baht(t.all)}</b> บาท`;
  $('title').textContent = document.title = meta.title;
  $('doneN').textContent = done.length;
  $('totalN').textContent = items.length && !left.length ? `จาก ${items.length} รายการ ครบแล้ว` : `จาก ${items.length} รายการ${done.length ? ` · เหลือ ${left.length}` : ''}`;
  $('fill').style.transform = `scaleX(${items.length ? done.length / items.length : 0})`;
  const sec = (t, a) => a.length ? `<section><h2>${esc(t)}<span>${a.length}</span></h2><ul>${a.map(i => row(i, no.get(i.id))).join('')}</ul></section>` : '';
  $('list').innerHTML = CATEGORIES.map(c => sec(c.name, hit(left).filter(i => i.cat === c.id))).join('') + sec('ซื้อแล้ว', inOrder(hit(done)))
    || (q ? `<div class="empty">ไม่พบ “${esc($('q').value.trim())}” ในรายการ<br><button class="newq" data-new>เพิ่มเป็นรายการใหม่</button></div>` : '<p class="empty">ยังไม่มีรายการ<br>กด “เพิ่มรายการ” เพื่อเริ่ม</p>');
}

$('q').addEventListener('input', () => { render(); scrollTo(0, 0); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); });
$('qx').onclick = () => { $('q').value = ''; render(); $('q').focus(); };

$('list').addEventListener('click', e => {
  if (e.target.closest('[data-new]')) {
    openEditor(); $('fName').value = $('q').value.trim(); drawDup(); autoCat(); lookup(0);
    return;
  }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const i = items.find(x => x.id === b.closest('li').dataset.id), act = b.dataset.act;
  if (act === 'edit') return openEditor(i);
  if (act === 'tick') setDone(i, !i.done);
  if (act === 'inc') i.qty = +(i.qty + 1).toFixed(2);
  if (act === 'dec' && i.qty > 1) i.qty = Math.max(1, +(i.qty - 1).toFixed(2));
  commit();
  const again = document.querySelector(`li[data-id="${CSS.escape(i.id)}"] [data-act=${act}]`);
  if (again) again.focus({ preventScroll: true });
});
// รูปที่โหลดไม่ได้ ให้กลับไปแสดงตัวอักษรแทน
document.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  if (e.target.closest('#grid')) e.target.closest('button').remove();
  else e.target.remove();
}, true);

let toastTimer;
function toast(msg, undo) {
  const t = $('toast'), b = t.querySelector('button');
  t.querySelector('span').textContent = msg;
  b.hidden = !undo;
  b.onclick = () => { t.hidden = true; undo(); };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 7000 : 3500);
}

// ---------- หารูปอัตโนมัติ ----------
async function autoImage(id) {
  const it = items.find(i => i.id === id);
  if (!it || searching.has(id)) return;
  const name = it.name;
  searching.add(id); render();
  let found = null;
  try { found = await searchImages(name); } catch {}
  searching.delete(id);
  const now = items.find(i => i.id === id);
  if (now && now.pending) {
    if (now.name !== name) return autoImage(id);
    if (found) { // null = ติดต่อไม่ได้ เก็บ pending ไว้ลองใหม่
      delete now.pending;
      if (found[0]) { now.img = found[0].url; now.credit = found[0].credit; now.auto = true; }
      else toast(`ไม่พบรูปของ “${name}” เลือกหรือถ่ายเองได้ในหน้าแก้ไข`);
      save();
    }
  }
  render();
}
async function retryPending() { for (const i of items.filter(i => i.pending)) await autoImage(i.id); }
addEventListener('online', retryPending);

// ---------- เพิ่ม / แก้ไข ----------
let editing = null, draft = {}, pickRun = 0;
function drawCatOptions(value = $('fCat').value) {
  $('fCat').replaceChildren(...CATEGORIES.map(c => new Option(c.name, c.id)));
  $('fCat').value = CATEGORIES.some(c => c.id === value) ? value : 'other';
}
// เลือกหมวดให้ตอนเพิ่มสินค้า ถ้าผู้ใช้ยังไม่ได้เลือกเอง
function autoCat(hint) {
  if (editing || touched.cat) return;
  const name = $('fName').value.trim(), found = name ? detectCat(name, meta.learned, items) ?? (CATEGORIES.some(c => c.id === hint) ? hint : null) : null;
  $('fCat').value = found ?? 'other';
  $('cHint').textContent = !name ? '' : found ? 'เลือกหมวดให้แล้ว เปลี่ยนได้' : `ยังไม่แน่ใจหมวด ใส่ “${$('fCat').selectedOptions[0].text}” ไว้ก่อน`;
}

function openEditor(i, photo) {
  editing = i ? i.id : null;
  draft = i ? { img: i.img, credit: i.credit, auto: i.auto || i.img.startsWith('img/'), picked: false, forName: i.img ? i.name : '' } : { img: '', picked: false };
  $('edTitle').textContent = i ? 'แก้ไขรายการ' : 'เพิ่มรายการ';
  $('fName').value = i ? i.name : '';
  $('fQty').value = i ? i.qty : 1;
  $('fUnit').value = i ? i.unit : 'ชิ้น';
  $('fPrice').value = i && hasPrice(i) ? i.price : '';
  drawDup(); drawLine();
  drawCatOptions(i ? i.cat : 'other'); $('cHint').textContent = '';
  $('delBtn').hidden = !i;
  $('picker').hidden = true; $('grid').innerHTML = ''; $('read').hidden = true; touched = {};
  pickRun++; photoRun++; lookRun++; clearTimeout(typeTimer); $('fThumb').classList.remove('wait');
  drawDraft();
  $('editor').showModal();
  if (!i && !photo) $('fName').focus();
  orig = i ? formValues() : null;
  if (i && !i.img) lookup(0);
}
let orig = null;
const formValues = () => ({ name: $('fName').value.trim(), qty: +(+$('fQty').value).toFixed(2) || 1, price: readPrice(), unit: $('fUnit').value.trim(), cat: $('fCat').value, img: draft.img, credit: draft.credit, auto: !!draft.auto });
function drawDraft() {
  $('fThumb').innerHTML = draft.img ? `<img src="${esc(draft.img)}" alt="รูปที่เลือก">` : svg('M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4');
  const c = draft.credit;
  if (c) $('fHint').innerHTML = `ภาพ: ${esc(c.by)} (${esc(c.lic)}) ${/^https?:/.test(c.page || '') ? `<a href="${esc(c.page)}" target="_blank" rel="noopener">ที่มา</a>` : ''}`;
  else $('fHint').textContent = draft.img ? '' : 'พิมพ์ชื่อแล้วรูปจะขึ้นเอง';
}
async function runPicker() {
  const q = $('pq').value.trim(), run = ++pickRun;
  if (!q) { $('pmsg').textContent = 'พิมพ์ชื่อสินค้าก่อน'; return; }
  $('grid').innerHTML = ''; $('pmsg').textContent = 'กำลังค้นหารูป…';
  let found, err;
  try { found = await searchImages(q); } catch { err = true; }
  if (run !== pickRun) return;
  $('pmsg').textContent = err ? 'ค้นรูปไม่ได้ตอนนี้ ตรวจสัญญาณเน็ตแล้วลองใหม่' : found.length ? 'แตะรูปที่ต้องการ' : 'ไม่พบรูป ลองใช้คำอื่นหรือภาษาอังกฤษ';
  for (const x of found || []) {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', x.title);
    b.innerHTML = `<img src="${esc(x.url)}" alt="">`;
    b.onclick = () => { lookRun++; clearTimeout(typeTimer); $('fThumb').classList.remove('wait'); draft = { img: x.url, credit: x.credit, auto: false, picked: true }; $('picker').hidden = true; drawDraft(); };
    $('grid').append(b);
  }
}
$('findBtn').onclick = () => { $('picker').hidden = false; $('pq').value = $('fName').value; runPicker(); };
$('pgo').onclick = runPicker;
$('pq').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runPicker(); } };

// ---------- เตือนสินค้าซ้ำ และราคารวมของรายการ ----------
function drawDup() {
  const box = $('dup'), { same, near } = findSimilar($('fName').value, items, editing), no = numbers(items);
  const text = i => `“${i.name}” ${i.done ? '' : `ลำดับ ${no.get(i.id)} `}(${i.qty} ${i.unit}${i.done ? `${i.by ? ` ${i.by}` : ''} ซื้อแล้ว` : ''})`;
  box.hidden = !same.length && !near.length;
  box.className = same.length ? 'same' : '';
  box.innerHTML = '';
  if (box.hidden) return;
  const p = document.createElement('p');
  p.textContent = same.length ? `มีอยู่แล้ว: ${text(same[0])}` : `มีชื่อใกล้เคียง: ${near.slice(0, 3).map(text).join(', ')}${near.length > 3 ? ` และอีก ${near.length - 3} รายการ` : ''}`;
  box.append(p);
  if (!same.length || editing) return;
  const old = same[0], add = +$('fQty').value > 0 ? +$('fQty').value : 1, qty = +(old.qty + add).toFixed(2), b = document.createElement('button');
  b.type = 'button'; b.textContent = `เพิ่มจำนวนในรายการเดิมเป็น ${qty} ${old.unit}`;
  b.onclick = () => {
    const before = clone(), now = items.find(x => x.id === old.id), wasDone = now.done, price = readPrice();
    now.qty = qty; setDone(now, false);   // ซื้อเพิ่ม จึงกลับมาอยู่ในของที่ต้องซื้อ
    if (!hasPrice(now) && price !== undefined) now.price = price;
    $('q').value = '';
    if (!commit()) { items = before; render(); return; }
    $('editor').close(); show(now.id);
    toast(`${now.name} เป็น ${qty} ${now.unit} แล้ว${wasDone ? ' และย้ายกลับไปที่ยังไม่ซื้อ' : ''}`, undoer(before));
  };
  box.append(b);
}
function readPrice() {
  const v = $('fPrice').value.trim();
  return v === '' ? undefined : +(+v).toFixed(2);
}
function drawLine() {
  const i = { price: readPrice(), qty: +$('fQty').value };
  $('fLine').hidden = !hasPrice(i) || !(i.qty > 0);
  $('fLine').textContent = `รวมรายการนี้ ${baht(satang(i))} บาท`;
}
function show(id) {
  const el = document.querySelector(`li[data-id="${CSS.escape(id)}"]`);
  if (el) el.scrollIntoView({ block: 'center' });
}
$('fQty').addEventListener('input', () => { drawDup(); drawLine(); });
$('fPrice').addEventListener('input', drawLine);

// ---------- รูปขึ้นเองขณะพิมพ์ชื่อ ----------
let typeTimer, lookRun = 0;
function lookup(wait) {
  clearTimeout(typeTimer);
  const run = ++lookRun, name = $('fName').value.trim();
  $('fThumb').classList.remove('wait');
  if (draft.picked || (draft.img && !draft.auto) || !name || name === draft.forName) return drawDraft();
  typeTimer = setTimeout(async () => {
    $('fThumb').classList.add('wait'); $('fHint').textContent = 'กำลังหารูป…';
    let found = null;
    try { found = await searchImages(name); } catch {}
    if (run !== lookRun) return;
    $('fThumb').classList.remove('wait');
    draft = found?.[0] ? { img: found[0].url, credit: found[0].credit, auto: true, picked: false, forName: name } : { img: '', picked: false };
    drawDraft();
    if (!draft.img) $('fHint').textContent = found ? 'ไม่พบรูป ลอง “เลือกรูปอื่น” หรือถ่ายเอง' : 'หารูปไม่ได้ตอนนี้ บันทึกไว้ก่อนได้ เว็บจะหาให้อีกครั้ง';
  }, wait);
}
$('fName').addEventListener('input', () => { drawDup(); autoCat(); lookup(700); });

// ---------- ถ่ายรูปแล้วอ่านชื่อสินค้า ----------
let photoRun = 0, touched = {};
$('fUnit').addEventListener('input', () => { touched.unit = true; });
$('fCat').addEventListener('change', () => { touched.cat = true; $('cHint').textContent = ''; });

function shrink(bmp, side, square) {
  const s = Math.min(bmp.width, bmp.height), k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = square ? side : Math.round(bmp.width * k);
  c.height = square ? side : Math.round(bmp.height * k);
  const g = c.getContext('2d');
  if (square) g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, side, side);
  else g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
function fill(x, chosen) {
  $('fName').value = x.name;
  if (x.unit && (chosen || !touched.unit)) $('fUnit').value = x.unit;
  autoCat(x.cat);
  drawDup();
}
function drawRead(msg, list = []) {
  $('read').hidden = false; $('rMsg').textContent = msg; $('chips').innerHTML = '';
  for (const x of list) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = x.name; b.onclick = () => fill(x, true);
    $('chips').append(b);
  }
}
async function usePhoto(f) {
  const run = ++photoRun;
  let bmp;
  try { bmp = await createImageBitmap(f); }
  catch { if (run === photoRun) $('fHint').textContent = 'เปิดรูปนี้ไม่ได้ ลองไฟล์ JPG หรือ PNG'; return; }
  if (run !== photoRun) return;
  lookRun++; clearTimeout(typeTimer); $('fThumb').classList.remove('wait');
  draft = { img: shrink(bmp, 320, true).toDataURL('image/jpeg', 0.75), auto: false, picked: true };
  $('picker').hidden = true; drawDraft();
  if ($('fName').value.trim()) return;   // มีชื่ออยู่แล้ว ใช้แค่รูป
  drawRead('กำลังอ่านชื่อจากรูป…');
  let r;
  try {
    const body = await new Promise(ok => shrink(bmp, 1280).toBlob(ok, 'image/jpeg', 0.85));
    const res = await fetch('api/recognize', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body, signal: AbortSignal.timeout(50000) });
    if (!res.ok) throw new Error(res.status);
    r = await res.json();
  } catch (e) {
    if (run === photoRun) drawRead(e.message === '429' ? 'ถ่ายถี่เกินไป รอสักครู่ หรือพิมพ์ชื่อเองได้เลย' : 'อ่านรูปไม่ได้ตอนนี้ เก็บรูปไว้ให้แล้ว พิมพ์ชื่อเองได้เลย');
    return;
  }
  if (run !== photoRun) return;
  const typed = $('fName').value.trim();   // ไม่ทับชื่อที่พิมพ์ระหว่างรอ
  if (!typed && r.name) fill(r);
  const seen = new Set([typed ? '' : r.name]);
  const list = [...(typed && r.name ? [r] : []), ...r.choices, ...r.text.map(name => ({ name }))].filter(x => !seen.has(x.name) && seen.add(x.name));
  drawRead(!r.name && !list.length ? 'อ่านชื่อไม่ออก พิมพ์ชื่อเองได้เลย' : typed || !r.name ? 'ไม่แน่ใจว่าเป็นอะไร แตะชื่อที่ใช่ หรือพิมพ์เอง' : 'ใส่ชื่อจากรูปแล้ว ถ้าไม่ตรงแตะชื่ออื่นหรือพิมพ์แก้', list);
}
$('fFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) usePhoto(f); };
$('camFile').onclick = () => { fetch('api/recognize').catch(() => {}); };   // ให้เซิร์ฟเวอร์เตรียมตัวระหว่างเล็งกล้อง
$('camFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) { openEditor(null, true); usePhoto(f); } };

$('form').onsubmit = e => {
  e.preventDefault();
  const name = $('fName').value.trim();
  if (!name) { $('fName').value = ''; $('fName').reportValidity(); return; }
  const before = clone(), twin = findSimilar(name, items, editing).same[0];
  let i = items.find(x => x.id === editing);
  const v = formValues();
  // แก้ไข: เขียนเฉพาะช่องที่เปลี่ยน จะได้ไม่ทับที่คนอื่นแก้ระหว่างเปิดหน้านี้ค้างไว้
  if (i) { for (const f in v) if (JSON.stringify(v[f]) === JSON.stringify(orig?.[f])) delete v[f]; }
  else { i = { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), done: false }; items.push(i); }
  Object.assign(i, v);
  // กดบันทึกก่อนรูปมา หรือรูปอัตโนมัติเป็นของชื่อเก่า: ให้หาต่อหลังบันทึก
  if (!draft.picked && (!i.img || (draft.auto && draft.forName !== name))) { i.img = ''; delete i.credit; i.pending = true; }
  else delete i.pending;
  if (touched.cat) {   // จำหมวดที่ผู้ใช้เลือกเอง เก็บล่าสุดไม่เกิน 300 ชื่อ
    const k = plain(name);
    delete meta.learned[k];
    if (k) meta.learned = Object.fromEntries([...Object.entries(meta.learned), [k, i.cat]].slice(-300));
    saveMeta();
  }
  if (!editing) $('q').value = '';
  if (!commit()) { items = before; render(); return; }
  $('editor').close();
  if (!editing) show(i.id);
  if (twin && !editing) toast(`เพิ่มแล้ว แต่ “${name}” ซ้ำกับ${twin.done ? 'ของที่ซื้อแล้ว' : `ลำดับ ${numbers(items).get(twin.id)}`}`, undoer(before));
  if (i.pending) autoImage(i.id);
};
$('delBtn').onclick = () => {
  const before = clone(), at = items.findIndex(x => x.id === editing);
  $('editor').close();
  if (at < 0) return toast('รายการนี้ถูกลบไปแล้ว');
  const [gone] = items.splice(at, 1);
  commit();
  toast(`ลบ “${gone.name}” แล้ว`, undoer(before));
};
$('addBtn').onclick = () => openEditor();

// ---------- ชื่อโปรเจกต์ ----------
function editTitle() { $('menu').close(); $('tName').value = meta.title; $('titleDlg').showModal(); $('tName').select(); }
$('titleBtn').onclick = $('mTitleEdit').onclick = editTitle;
$('tForm').onsubmit = e => {
  e.preventDefault();
  const t = $('tName').value.trim(), old = meta.title;
  if (!t) { $('tName').value = ''; $('tName').reportValidity(); return; }
  meta.title = t;
  if (!saveMeta()) meta.title = old;
  render(); $('titleDlg').close();
};

// ---------- จัดการหมวด ----------
const catCount = id => items.filter(i => i.cat === id).length;
function catsChanged() { const ok = saveMeta(); render(); drawCatOptions(); drawCats(); return ok; }
function drawCats() {
  $('cList').innerHTML = CATEGORIES.map((c, n) => `<div class="cat" data-id="${esc(c.id)}"><input value="${esc(c.name)}" maxlength="40" aria-label="ชื่อหมวด ${esc(c.name)}" autocomplete="off" enterkeyhint="done">
    <button type="button" data-c="up" aria-label="เลื่อน ${esc(c.name)} ขึ้น"${n ? '' : ' disabled'}>${svg('M12 19V5M6 11l6-6 6 6')}</button><button type="button" data-c="down" aria-label="เลื่อน ${esc(c.name)} ลง"${n < CATEGORIES.length - 1 ? '' : ' disabled'}>${svg('M12 5v14M6 13l6 6 6-6')}</button>
    <button type="button" data-c="del" aria-label="ลบหมวด ${esc(c.name)}"${c.id === 'other' ? ' disabled' : ''}>${svg('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13')}</button></div>`).join('');
}
const catMsg = (text, buttons) => msgTo('cMsg', text, buttons);
function msgTo(id, text, buttons = []) {
  $(id).hidden = !text; $(id).textContent = text;
  if (!buttons.length) { if (text) $(id).scrollIntoView({ block: 'nearest' }); return; }
  const row = document.createElement('div');
  for (const [label, fn, red] of buttons) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; if (red) b.className = 'red'; b.onclick = fn; row.append(b);
  }
  $(id).append(row);
  $(id).scrollIntoView({ block: 'nearest' });
}
const takenBy = (name, id) => CATEGORIES.find(c => c.id !== id && plain(c.name) === plain(name) && c.name.replace(/\s/g, '') !== '' && (plain(name) || c.name === name));
function openCats() { $('menu').close(); catMsg(''); $('cNew').value = ''; drawCats(); $('cats').showModal(); }
$('mCats').onclick = $('catBtn').onclick = openCats;
$('cats').addEventListener('cancel', () => document.activeElement?.blur?.());   // กดย้อนกลับขณะแก้ชื่อ ให้บันทึกก่อน
$('cList').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) e.target.blur?.(); });
$('cList').addEventListener('change', e => {
  const c = CATEGORIES.find(x => x.id === e.target.closest('.cat').dataset.id), name = e.target.value.trim(), old = c.name;
  if (!name || name === old) { e.target.value = old; return; }
  if (takenBy(name, c.id)) { e.target.value = old; catMsg(`มีหมวด “${name}” อยู่แล้ว`); return; }
  c.name = name; e.target.value = name; catMsg('');
  if (!saveMeta()) c.name = old;
  render(); drawCatOptions();   // ไม่วาดรายการหมวดใหม่ เพื่อไม่ให้ปุ่มที่กำลังแตะหายไป
});
$('cList').addEventListener('click', e => {
  const b = e.target.closest('[data-c]');
  if (!b) return;
  const id = b.closest('.cat').dataset.id, at = CATEGORIES.findIndex(c => c.id === id), act = b.dataset.c;
  if (act === 'del') return askDelete(CATEGORIES[at]);
  const to = at + (act === 'up' ? -1 : 1);
  [CATEGORIES[at], CATEGORIES[to]] = [CATEGORIES[to], CATEGORIES[at]];
  catMsg(''); catsChanged();
  const row = $('cList').children[to];
  (row.querySelector(`[data-c=${act}]:not(:disabled)`) || row.querySelector('[data-c]:not(:disabled)')).focus({ preventScroll: true });
});
function askDelete(c) {
  const n = catCount(c.id), other = CATEGORIES.find(x => x.id === 'other').name;
  if (!n) return removeCat(c.id);
  catMsg(`ลบหมวด “${c.name}”? สินค้า ${n} รายการจะย้ายไป “${other}”`, [['ลบหมวด', () => removeCat(c.id), true], ['ยกเลิก', () => catMsg('')]]);
}
function removeCat(id) {
  const at = CATEGORIES.findIndex(c => c.id === id), [gone] = CATEGORIES.splice(at, 1), moved = items.filter(i => i.cat === id).map(i => i.id), sel = $('fCat').value;
  items.forEach(i => { if (i.cat === id) i.cat = 'other'; });
  save(); catsChanged();
  if (sel === id) { touched.cat = false; autoCat(); }
  catMsg(`ลบ “${gone.name}” แล้ว`, [['เลิกทำ', () => {
    CATEGORIES.splice(Math.min(at, CATEGORIES.length), 0, gone);
    items.forEach(i => { if (moved.includes(i.id) && i.cat === 'other') i.cat = id; });
    save(); catsChanged(); catMsg('');
    if (sel === id) $('fCat').value = id;
  }]]);
}
$('cForm').onsubmit = e => {
  e.preventDefault();
  const name = $('cNew').value.trim();
  if (!name) return $('cNew').focus();
  if (takenBy(name)) return catMsg(`มีหมวด “${name}” อยู่แล้ว`);
  const c = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name };
  CATEGORIES.splice(CATEGORIES.at(-1).id === 'other' ? -1 : CATEGORIES.length, 0, c);   // ให้ “อื่น ๆ” อยู่ท้าย
  if (!catsChanged()) { CATEGORIES = CATEGORIES.filter(x => x !== c); catsChanged(); return; }
  $('cNew').value = '';
  catMsg(`เพิ่มหมวด “${name}” แล้ว`);
  if ($('editor').open) { $('fCat').value = c.id; touched.cat = true; $('cHint').textContent = ''; }   // สร้างจากหน้าเพิ่มสินค้า ใช้กับสินค้านี้เลย
};

// ---------- เมนู ----------
$('menuBtn').onclick = () => $('menu').showModal();
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => {
  if (e.target === d || e.target.closest('[data-close]')) d.close();
}));
$('editor').addEventListener('close', () => { pickRun++; photoRun++; lookRun++; clearTimeout(typeTimer); });
function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toMarkdown(items, meta.title)], { type: 'text/markdown;charset=utf-8' }));
  a.download = 'shopping-list.md'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('mDown').onclick = () => { download(); $('menu').close(); };
$('mCopy').onclick = async () => {
  $('menu').close();
  try { await navigator.clipboard.writeText(toMarkdown(items, meta.title)); toast('คัดลอกแล้ว'); }
  catch { toast('คัดลอกไม่ได้ ใช้ดาวน์โหลดไฟล์ .md แทน'); }
};
function replaceAll(next, msg, cats) {
  const before = clone(), oldCats = CATEGORIES;
  if (cats) { CATEGORIES = cats; saveMeta(); }
  items = next; commit(); $('menu').close();
  const undo = undoer(before);
  toast(msg, () => { if (cats) { CATEGORIES = oldCats; saveMeta(); } undo(); });
}
$('mUntick').onclick = () => replaceAll(clone().map(i => ({ ...i, done: false, by: '' })), 'ยกเลิกติ๊กทั้งหมดแล้ว');
$('mReset').onclick = () => replaceAll(seedItems(), 'กลับไปใช้รายการและหมวดเริ่มต้นแล้ว', DEFAULT_CATEGORIES.map(c => ({ ...c })));
addEventListener('storage', e => { if ([KEY, META, SYNC].includes(e.key)) { shared = readJSON(SYNC); drawSync(); meta = loadMeta(); items = load(); drawCatOptions(); render(); } });
