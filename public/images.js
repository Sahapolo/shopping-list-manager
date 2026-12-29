// ค้นรูปจากคลังภาพฟรี ไม่ต้องใช้ API key
// ลำดับ: Wikipedia ไทย + แปลชื่อเป็นอังกฤษ (MyMemory) -> Wikipedia อังกฤษ + Wikimedia Commons -> Openverse (สำรอง)
async function getJSON(url, params) {
  const r = await fetch(url + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const d = await r.json();
  if (d.error) throw new Error(d.error.code); // Wikimedia ตอบ 200 พร้อม error ตอนระบบยุ่ง
  return d;
}

async function toEnglish(text) {
  if (!/[\u0E00-\u0E7F]/.test(text)) return text;
  const known = { // คำที่เครื่องแปลมักแปลผิด
    'กุ้ง': 'raw shrimp', 'ปลาหมึก': 'raw squid', 'หมึก': 'raw squid', 'ปลา': 'fresh fish', 'ไข่': 'eggs', 'ไข่ไก่': 'eggs',
    'เนื้อ': 'raw beef', 'เนื้อวัว': 'raw beef', 'หมูสับ': 'ground pork', 'วุ้นเส้น': 'glass noodles', 'น้ำปลา': 'fish sauce',
    'ข้าวสาร': 'rice grains', 'น้ำแข็ง': 'ice cubes', 'เบียร์': 'beer', 'น้ำอัดลม': 'soda bottles', 'มะนาว': 'limes',
    'พริก': 'chili peppers', 'เห็ด': 'mushrooms', 'ต้นหอม': 'scallions', 'ผักชี': 'cilantro', 'ปูอัด': 'crab sticks',
  };
  if (known[text]) return known[text];
  try {
    const d = await getJSON('https://api.mymemory.translated.net/get', { q: text, langpair: 'th|en' });
    const t = d.responseData && d.responseData.translatedText;
    if (d.responseStatus == 200 && t && !/[\u0E00-\u0E7F]/.test(t)) return t;
  } catch {}
  return text;
}

async function fromOpenverse(q) {
  const d = await getJSON('https://api.openverse.org/v1/images/', { q, page_size: 12, license_type: 'commercial,modification' });
  return d.results.map(x => ({
    // Flickr: ใช้ขนาดกลางแทนไฟล์ใหญ่ เพื่อประหยัดเน็ต
    url: x.url.replace(/(staticflickr\.com\/.*)_b\.jpg$/, '$1.jpg'),
    title: x.title || q,
    credit: { by: x.creator || 'ไม่ระบุ', lic: `${x.license} ${x.license_version || ''}`.trim().toUpperCase(), page: x.foreign_landing_url },
  }));
}

const SEARCH = q => ({ generator: 'search', gsrsearch: q + ' filetype:bitmap', gsrnamespace: 6, gsrlimit: 12 });
// หมวดชื่อเดียวกับสินค้า ใช้แทนเมื่อระบบค้นหาของ Commons ไม่ว่าง
const CATEGORY = q => ({ generator: 'categorymembers', gcmtitle: 'Category:' + q[0].toUpperCase() + q.slice(1), gcmtype: 'file', gcmlimit: 20 });
async function fromCommons(by) {
  const d = await getJSON('https://commons.wikimedia.org/w/api.php', {
    action: 'query', format: 'json', origin: '*', ...by, prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 330,
  });
  return Object.values((d.query && d.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).filter(p => p.imageinfo && /\.(jpe?g|png|webp)$/i.test(p.title)).map(p => {
    const m = p.imageinfo[0], e = m.extmetadata || {};
    const by = new DOMParser().parseFromString((e.Artist && e.Artist.value) || '', 'text/html').body.textContent.trim();
    return { url: m.thumburl, title: p.title.replace(/^File:/, ''), credit: { by: by || 'ไม่ระบุ', lic: (e.LicenseShortName && e.LicenseShortName.value) || '', page: m.descriptionurl } };
  });
}

// รูปหลักของบทความ Wikipedia ที่ชื่อตรงกับสินค้า (มักตรงกว่าผลค้นหาทั่วไป)
async function fromWikipedia(lang, title) {
  const d = await getJSON(`https://${lang}.wikipedia.org/w/api.php`, {
    action: 'query', format: 'json', origin: '*', titles: title, redirects: 1,
    prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: 330, pilicense: 'free',
  });
  return Object.values((d.query && d.query.pages) || {}).filter(p => p.thumbnail).map(p => ({
    url: p.thumbnail.source, title: p.title,
    credit: { by: 'Wikimedia Commons', lic: 'ดูที่หน้าที่มา', page: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(p.pageimage) },
  }));
}

// คืนรายการรูป; โยน error เฉพาะเมื่อไม่ได้รูปและมีแหล่งที่ติดต่อไม่ได้ (จะได้ลองใหม่ภายหลัง)
async function searchImages(name) {
  name = name.trim();
  const thai = /[\u0E00-\u0E7F]/.test(name);
  let failed = 0;
  const attempt = p => p.catch(() => { failed++; return []; });
  const [th, q] = await Promise.all([thai ? attempt(fromWikipedia('th', name)) : [], toEnglish(name)]);
  const [en, commons] = await Promise.all([attempt(fromWikipedia('en', q)), attempt(fromCommons(SEARCH(q)))]);
  let all = [...th, ...en, ...commons];
  if (!commons.length) all.push(...await attempt(fromCommons(CATEGORY(q))));
  // Openverse ค้นฟรีได้เพียง 10 ครั้ง/วัน จึงใช้เป็นตัวสำรองเท่านั้น
  if (!all.length) all = await attempt(fromOpenverse(q));
  const seen = new Set();
  all = all.filter(x => /^https:/.test(x.url) && !seen.has(x.credit.page) && seen.add(x.credit.page));
  if (!all.length && failed) throw new Error('search unavailable');
  return all;
}
