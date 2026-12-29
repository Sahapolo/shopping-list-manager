// จับคู่ข้อความบนฉลากกับคลังคำ ทนตัวอักษรอ่านผิดได้เล็กน้อยเฉพาะคำยาว
const clean = s => s.normalize('NFC').toLowerCase().replace(/ํา/g, 'ำ').replace(/เเ/g, 'แ').replace(/[^\u0E01-\u0E4Ea-z]/g, '');

// ระยะแก้ไขน้อยที่สุดระหว่าง key กับช่วงใดก็ได้ใน line
function near(key, line) {
  let prev = new Array(line.length + 1).fill(0);
  for (let i = 1; i <= key.length; i++) {
    const cur = [i];
    for (let j = 1; j <= line.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (key[i - 1] === line[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(...prev);
}

function matchText(lines, items) {
  const hits = new Map();
  for (const l of lines) {
    if (/^\s*(รส|กลิ่น)|ส่วนประกอบ|ส่วนผสม/.test(l.text)) continue;   // รสชาติและส่วนผสมไม่ใช่ชื่อสินค้า
    const whole = clean(l.text), parts = l.text.split(/\s+/).map(clean);
    items.forEach((it, i) => {
      for (const word of [it.name, ...it.alias]) {
        const key = clean(word);
        let err;
        if (key.length < 5) { if (!parts.includes(key)) continue; err = 0; }   // คำสั้นเช่น "ปู" ต้องตรงทั้งคำ
        else { err = near(key, whole); if (err > Math.floor(key.length / 6)) continue; }
        const score = (key.length - err * 3) * Math.sqrt(l.size) * l.conf;
        if (!(hits.get(i)?.score >= score)) hits.set(i, { i, score, key, line: whole });
      }
    });
  }
  const all = [...hits.values()];
  // "ซอสพริก" ชนะ "พริก" เมื่ออยู่ในบรรทัดเดียวกัน
  return all.filter(a => !all.some(b => b !== a && b.line === a.line && b.key.length > a.key.length && b.key.includes(a.key))).sort((a, b) => b.score - a.score);
}
module.exports = { matchText, clean };
