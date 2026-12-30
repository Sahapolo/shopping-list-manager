// ข้อมูลตั้งต้น: แก้รายการเริ่มต้นและหมวดได้ที่ไฟล์นี้
const DEFAULT_TITLE = 'จัดการรายการซื้อของ';
const DEFAULT_CATEGORIES = [
  { id: 'meat', name: 'เนื้อสัตว์' },
  { id: 'veg', name: 'ผักและเครื่องสมุนไพร' },
  { id: 'chilled', name: 'ของแช่เย็น/แช่แข็ง' },
  { id: 'pantry', name: 'เครื่องปรุงและของแห้ง' },
  { id: 'other', name: 'อื่น ๆ' },   // ต้องมีเสมอ เป็นที่รองรับสินค้าเมื่อลบหมวด
];
let CATEGORIES = DEFAULT_CATEGORIES.map(c => ({ ...c }));   // ผู้ใช้แก้ได้ในเว็บ

// [รหัสรูปใน img/, ชื่อ, หมวด, จำนวน, หน่วย]
const SEED = [
  ['pork', 'หมู', 'meat', 1, 'กก.'],
  ['chickenbreast', 'อกไก่', 'meat', 1, 'กก.'],
  ['chickenwing', 'ปีกไก่', 'meat', 1, 'กก.'],
  ['chickenthigh', 'สะโพกไก่', 'meat', 1, 'กก.'],
  ['bones', 'กระดูกโครงต้มน้ำซุป', 'meat', 1, 'กก.'],
  ['shallot', 'หอมแดง', 'veg', 1, 'ถุง'],
  ['garlic', 'กระเทียม', 'veg', 1, 'ถุง'],
  ['onion', 'หอมใหญ่', 'veg', 1, 'ถุง'],
  ['cabbage', 'กะหล่ำปลี', 'veg', 1, 'หัว'],
  ['lettuce', 'ผักกาด', 'veg', 1, 'หัว'],
  ['morningglory', 'ผักบุ้ง', 'veg', 1, 'กำ'],
  ['holybasil', 'กะเพรา', 'veg', 1, 'กำ'],
  ['tomyum', 'เครื่องต้มยำ', 'veg', 1, 'ชุด'],
  ['meatball', 'ลูกชิ้น', 'chilled', 1, 'แพ็ก'],
  ['sausage', 'ไส้กรอก', 'chilled', 1, 'แพ็ก'],
  ['eggtofu', 'เต้าหู้ไข่', 'chilled', 1, 'หลอด'],
  ['fries', 'เฟรนช์ฟรายส์', 'chilled', 1, 'ถุง'],
  ['coconutmilk', 'กะทิ', 'pantry', 1, 'กล่อง'],
  ['oil', 'น้ำมันสำหรับทอด', 'pantry', 1, 'ขวด'],
  ['greencurry', 'พริกแกงเขียวหวาน', 'pantry', 1, 'ถุง'],
  ['ketchup', 'ซอสมะเขือเทศ', 'pantry', 1, 'ขวด'],
  ['suki', 'น้ำจิ้มสุกี้', 'pantry', 1, 'ขวด'],
  ['broth', 'น้ำซุปฟ้าไทย', 'pantry', 1, 'ขวด'],
  ['breadcrumbs', 'เกล็ดขนมปัง', 'pantry', 1, 'ถุง'],
  ['flour', 'แป้งสำหรับทอด', 'pantry', 1, 'ถุง'],
];

function seedItems() {
  return SEED.map(([key, name, cat, qty, unit]) => ({
    id: key, name, cat, qty, unit, img: `img/${key}.jpg`, auto: false, done: false,
  }));
}

// เรียงตามหมวด เลขลำดับนับเฉพาะของที่ยังไม่ซื้อ ของที่ซื้อแล้วไม่มีเลข
const inOrder = items => CATEGORIES.flatMap(c => items.filter(i => i.cat === c.id));
const numbers = items => new Map(inOrder(items.filter(i => !i.done)).map((i, n) => [i.id, n + 1]));

// ---------- เงิน: คิดเป็นสตางค์เพื่อไม่ให้ทศนิยมเพี้ยน ----------
const hasPrice = i => Number.isFinite(i.price);
const satang = i => hasPrice(i) ? Math.round(i.price * i.qty * 100) : 0;
const num = n => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const baht = s => (s / 100).toLocaleString('en-US', { minimumFractionDigits: s % 100 ? 2 : 0, maximumFractionDigits: 2 });
function totals(items) {
  const sum = (a, f) => a.reduce((t, i) => t + f(i), 0);
  return {
    count: items.length, qty: +sum(items, i => i.qty).toFixed(2),
    all: sum(items, satang), bought: sum(items.filter(i => i.done), satang), noPrice: items.filter(i => !hasPrice(i)).length,
  };
}

// ---------- ชื่อซ้ำ / ใกล้เคียง ----------
const plain = s => String(s).normalize('NFC').toLowerCase().replace(/เเ/g, 'แ').replace(/\u0E4D\u0E32/g, '\u0E33').replace(/[^\u0E01-\u0E4E\u0E50-\u0E59a-z0-9]/g, '');
const loose = s => plain(s).replace(/[\u0E47-\u0E4E]/g, '');   // ไม่สนวรรณยุกต์
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function findSimilar(name, items, exceptId) {
  const p = plain(name), a = loose(name), same = [], near = [];
  if (!p) return { same, near };
  for (const i of items) {
    if (i.id === exceptId) continue;
    if (plain(i.name) === p) { same.push(i); continue; }
    const b = loose(i.name), short = Math.min(a.length, b.length), d = distance(a, b);
    const inside = short >= 3 && (a.includes(b) || b.includes(a));
    if (inside || d === 0 || (short >= 4 && d <= (short >= 9 ? 2 : 1))) near.push([d, i]);
  }
  return { same, near: near.sort((x, y) => x[0] - y[0]).map(x => x[1]) };
}

// ---------- เลือกหมวดจากชื่อ ----------
// คำขึ้นต้นที่บอกหมวดได้ ใช้เมื่อชื่อไม่อยู่ในคลัง
const PREFIX = {
  meat: 'หมู,ไก่,เนื้อ,ปลา,กุ้ง,หอย,ไข่,เป็ด,กระดูก,ซี่โครง,ตับ',
  veg: 'ผัก,เห็ด,พริก,ถั่วงอก,หน่อไม้,มะเขือ,หัวหอม',
  chilled: 'ลูกชิ้น,ไส้กรอก,เต้าหู้,ชีส,นม,โยเกิร์ต,เนย,เกี๊ยว',
  pantry: 'ซอส,น้ำจิ้ม,น้ำพริก,พริกแกง,เครื่องแกง,เครื่องปรุง,ผง,แป้ง,เส้น,น้ำมัน,น้ำตาล,น้ำซุป,ซุป,ข้าว,ถั่ว,ซีอิ๊ว,ปลากระป๋อง,บะหมี่,มาม่า',
  fruit: 'ผลไม้', snack: 'ขนม,เค้ก,คุกกี้,ลูกอม,ไอติม', drink: 'เครื่องดื่ม,น้ำหวาน,น้ำผลไม้,ชาเขียว,กาแฟ,เบียร์',
  home: 'น้ำยา,กระดาษ,ถุงขยะ,ถุงพลาสติก,สบู่,แชมพู,แปรง,ไม้กวาด,ผ้า', party: 'ดอกไม้,ของขวัญ,เทียน,ไฟ',
};
// กลุ่มย่อยใช้ได้เมื่อผู้ใช้สร้างหมวดชื่อตรงกัน ไม่มีก็ไปที่ other
const GROUP = { fruit: /ผลไม้/, snack: /ขนม|เบเกอรี่|ของว่าง/, drink: /เครื่องดื่ม|น้ำดื่ม/, home: /ของใช้|ทำความสะอาด|ในบ้าน/, party: /ปาร์ตี้|ตกแต่ง|งานเลี้ยง/ };
let dict;
function detectCat(name, learned = {}, items = []) {
  const p = plain(name), a = loose(name), known = id => CATEGORIES.some(c => c.id === id);
  if (p.length < 2) return null;
  const real = g => g in GROUP ? CATEGORIES.find(c => c.id !== 'other' && GROUP[g].test(c.name))?.id ?? 'other' : known(g) ? g : null;
  // 1) ที่ผู้ใช้เคยเลือก แล้วค่อยดูสินค้าชื่อเดียวกันในรายการ
  if (known(learned[p])) return learned[p];
  const twin = items.find(i => plain(i.name) === p);
  if (twin && known(twin.cat)) return twin.cat;
  const close = Object.keys(learned).filter(k => known(learned[k]) && k.length >= 3 && (p.startsWith(k) || k.startsWith(p) && p.length >= 4 || (k.length >= 5 && distance(a, loose(k)) <= 1)));
  if (close.length) return learned[close.sort((x, y) => y.length - x.length)[0]];
  // 2) ชื่อหมวดที่สร้างเองอยู่ในชื่อสินค้า
  const own = CATEGORIES.find(c => !DEFAULT_CATEGORIES.some(d => d.id === c.id) && plain(c.name).length >= 3 && p.includes(plain(c.name)));
  if (own) return own.id;
  // 3) คลังสินค้าและคำขึ้นต้น: ตรงทั้งคำ > ขึ้นต้นด้วยคำยาวสุด > สะกดใกล้เคียง > มีคำอยู่ข้างใน
  dict ??= [...SEED.map(s => [plain(s[1]), s[2]]), ...Object.entries(NAMES).flatMap(([g, ws]) => ws.map(w => [plain(w), g])), ...Object.entries(PREFIX).flatMap(([g, ws]) => ws.split(',').map(w => [plain(w), g, true]))];
  const longest = list => list.sort((x, y) => y[0].length - x[0].length)[0];
  const hit = dict.find(([w, , pre]) => !pre && w === p)
    ?? longest(dict.filter(([w, , pre]) => (pre || w.length >= 3) && p.startsWith(w)))
    ?? (a.length >= 5 ? dict.find(([w]) => w.length >= 5 && distance(a, loose(w)) <= 1) : undefined)
    ?? longest(dict.filter(([w]) => w.length >= 4 && p.includes(w)));
  return hit ? real(hit[1]) : null;
}

// แปลงรายการเป็น Markdown (ใช้ทั้งปุ่มในเว็บและไฟล์ shopping-list.md)
function toMarkdown(items, title = DEFAULT_TITLE) {
  const clean = s => String(s).replace(/\s+/g, ' ').trim();
  const t = totals(items), no = numbers(items);
  const out = [`# ${clean(title)}`, '', `- ซื้อแล้ว ${items.filter(i => i.done).length}/${t.count} รายการ`, `- จำนวนรวม ${num(t.qty)}`,
    `- ราคารวม ${baht(t.all)} บาท (ซื้อแล้ว ${baht(t.bought)} บาท, ยังไม่ใส่ราคา ${t.noPrice} รายการ)`, ''];
  for (const c of CATEGORIES) {
    const group = items.filter(i => i.cat === c.id);
    if (!group.length) continue;
    out.push(`## ${clean(c.name)}`, '');
    for (const i of group) out.push(`- [${i.done ? 'x' : ' '}] ${i.done ? '' : `${no.get(i.id)}. `}${clean(i.name)} — ${i.qty} ${clean(i.unit)}`.trimEnd()
      + (hasPrice(i) ? ` — หน่วยละ ${num(i.price)} บาท รวม ${baht(satang(i))} บาท` : '') + (i.done && i.by ? ` — ซื้อโดย ${clean(i.by)}` : ''));
    out.push('');
  }
  return out.join('\n');
}

if (typeof module !== 'undefined') module.exports = { CATEGORIES, detectCat, setCats: c => { CATEGORIES = c; }, SEED, seedItems, toMarkdown, totals, numbers, findSimilar, baht };
