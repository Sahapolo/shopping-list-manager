// รายการร่วม: POST { action?: 'create' | 'rotate', ... } พร้อม Authorization: Bearer <รหัสในลิงก์ชวน>
// ฐานข้อมูลเก็บแค่ค่าแฮชของรหัส
const { create, rotate, sync, Fail } = require('../lib/shared.js');
const MAX = 4 * 1024 * 1024;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

exports.POST = async req => {
  const origin = req.headers.get('origin');
  if (origin && URL.parse(origin)?.host !== req.headers.get('host')) return json({ error: 'forbidden' }, 403);
  if (+req.headers.get('content-length') > MAX) return json({ error: 'too large' }, 413);
  let body;
  try {
    const raw = await req.text();
    if (raw.length > MAX) return json({ error: 'too large' }, 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object') throw 0;
  } catch { return json({ error: 'bad json' }, 400); }
  const key = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  try {
    if (body.action === 'create') return json(await create(key, body));
    if (body.action === 'rotate') return json(await rotate(key, body.next));
    return json(await sync(key, body));
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    console.error('list failed', e.code || '', e.message);
    return json({ error: 'failed' }, 500);
  }
};
