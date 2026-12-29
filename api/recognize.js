// POST รูป JPEG -> { name, cat, unit, choices, text }   |   GET -> โหลดโมเดลรอไว้
// ไม่บันทึกรูป และไม่ส่งรูปออกไปบริการอื่น
const { recognize, load } = require('../lib/recognizer.js');
const MAX = 1.5 * 1024 * 1024;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

exports.GET = async () => {
  await load();
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};

exports.POST = async req => {
  const origin = req.headers.get('origin');
  if (origin && URL.parse(origin)?.host !== req.headers.get('host')) return json({ error: 'forbidden' }, 403);
  if (+req.headers.get('content-length') > MAX) return json({ error: 'too large' }, 413);
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > MAX) return json({ error: 'too large' }, 413);
  if (buf.length < 100 || buf.readUIntBE(0, 3) !== 0xffd8ff) return json({ error: 'jpeg only' }, 415);
  try {
    const t = Date.now(), out = await recognize(buf);
    console.log('recognize ms', Date.now() - t, 'rss MB', Math.round(process.memoryUsage().rss / 1e6));
    return json(out);
  } catch (e) {
    console.error('recognize failed', e.message);
    return json({ error: 'failed' }, 500);
  }
};
