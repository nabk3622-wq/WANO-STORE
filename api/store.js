content = r"""'use strict';
const crypto = require('crypto');

const COOKIE = 'wano_session';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MEMBER_COLUMNS = 'id,member_number,name,role,status,weekly_salary_nova,balance_nova,supervisor_appointed_by,supervisor_appointed_at,created_at,updated_at';

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(data));
}
function bodyOf(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) {} }
  return {};
}
function config() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, secret = process.env.WANO_SESSION_SECRET;
  if (!url || !key || !secret) { const e = new Error('BACKEND_NOT_CONFIGURED'); e.status = 503; throw e; }
  return { url: url.replace(/\/+$/, ''), key, secret };
}
async function db(api, path, options) {
  options = options || {};
  const response = await fetch(api.url + '/rest/v1/' + path, {
    method: options.method || 'GET',
    headers: Object.assign({ apikey: api.key, Authorization: 'Bearer ' + api.key, 'Content-Type': 'application/json' }, options.headers || {}),
    body: options.body, cache: 'no-store'
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = raw; }
  if (!response.ok) { const e = new Error('DATABASE_ERROR'); e.status = response.status >= 400 && response.status < 500 ? 400 : 502; e.details = data; throw e; }
  return data;
}
async function rpc(api, name, values) {
  return db(api, 'rpc/' + name, { method: 'POST', body: JSON.stringify(values) });
}
function sign(api, value) { return crypto.createHmac('sha256', api.secret).update(value).digest('base64url'); }
function makeCookie(api, user) {
  const payload = Buffer.from(JSON.stringify({
    id: user.id, name: user.name, role: user.role,
    member_number: user.member_number || null,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })).toString('base64url');
  return COOKIE + '=' + payload + '.' + sign(api, payload) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + SESSION_SECONDS;
}
function readSession(api, req) {
  const parts = String((req.headers && req.headers.cookie) || '').split(';');
  const item = parts.find(x => x.trim().startsWith(COOKIE + '='));
  if (!item) return null;
  const token = item.trim().slice(COOKIE.length + 1).split('.');
  if (token.length !== 2) return null;
  const expected = Buffer.from(sign(api, token[0])), actual = Buffer.from(token[1]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const s = JSON.parse(Buffer.from(token[0], 'base64url').toString('utf8'));
    if (!s.id || !s.name || !s.role || s.exp <= Date.now() / 1000) return null;
    if (!['MANAGER', 'SUPERVISOR', 'MEMBER'].includes(s.role)) return null;
    return s;
  } catch (_) { return null; }
}
function requireRole(session, roles) {
  if (!session) { const e = new Error('AUTH_REQUIRED'); e.status = 401; throw e; }
  if (!roles.includes(session.role)) { const e = new Error('FORBIDDEN'); e.status = 403; throw e; }
}
function mapMember(m) {
  return {
    id: m.id, member_number: Number(m.member_number), name: m.name,
    role: m.role, status: m.status,
    weekly_salary: Number(m.weekly_salary_nova || 0),
    balance: Number(m.balance_nova || 0),
    supervisor_appointed_by: m.supervisor_appointed_by || null,
    supervisor_appointed_at: m.supervisor_appointed_at || null,
    created_at: m.created_at, updated_at: m.updated_at
    // Do not expose member_code_hash or plaintext member codes.
  };
}
function mapProduct(p) {
  return {
    id: p.id, name: p.name, description: p.description || '',
    price: Number(p.price_nova || 0), rarity: p.rarity || 'عادي',
    validity_days: Number(p.validity_days || 30),
    offer_start: p.offer_start, offer_end: p.offer_end,
    image_url: p.image_path || '',
    is_nova_special: Boolean(p.is_nova_special), is_active: Boolean(p.is_active),
    sort_order: Number(p.sort_order || 0), updated_by: p.updated_by || '',
    updated_at: p.updated_at, created_at: p.created_at
  };
}
function errorMessage(e) {
  if (e.message === 'BACKEND_NOT_CONFIGURED') return 'إعدادات Supabase أو جلسات الدخول غير مكتملة في Vercel.';
  if (e.message === 'AUTH_REQUIRED') return 'انتهت جلسة الدخول. سجّل الدخول من جديد.';
  if (e.message === 'FORBIDDEN') return 'ليست لديك صلاحية لتنفيذ هذه العملية.';
  const detail = JSON.stringify(e.details || {});
  const map = {
    MEMBER_CODE_ALREADY_EXISTS: 'كود العضوية مستخدم مسبقاً.',
    INVALID_MEMBER_NAME: 'اسم العضو غير صحيح.',
    INVALID_MEMBER_CODE: 'كود العضوية يجب أن يكون بين 4 و80 حرفاً.',
    INVALID_MEMBER_AMOUNT: 'الراتب أو الرصيد غير صحيح.',
    INSUFFICIENT_NOVA: 'رصيد NOVA غير كافٍ.',
    MEMBER_NOT_ACTIVE: 'حساب العضو غير نشط.',
    PRODUCT_NOT_AVAILABLE: 'هذا العرض غير متاح.',
    OFFER_NOT_ACTIVE: 'هذا العرض خارج فترة الصلاحية.'
  };
  for (const key of Object.keys(map)) if (detail.includes(key)) return map[key];
  return 'تعذر تنفيذ العملية. تحقق من اتصال قاعدة البيانات ثم أعد المحاولة.';
}
async function bootstrap(api, session) {
  const now = encodeURIComponent(new Date().toISOString());
  const products = await db(api, 'products?select=*&is_active=eq.true&offer_start=lte.' + now + '&offer_end=gte.' + now + '&order=sort_order.asc,created_at.desc');
  let members = [];
  if (session && ['MANAGER', 'SUPERVISOR'].includes(session.role)) {
    members = await db(api, 'members?select=' + MEMBER_COLUMNS + '&order=member_number.asc');
  } else if (session && session.role === 'MEMBER') {
    members = await db(api, 'members?select=' + MEMBER_COLUMNS + '&id=eq.' + encodeURIComponent(session.id) + '&limit=1');
  }
  return {
    user: session ? { id: session.id, name: session.name, role: session.role, member_number: session.member_number || null } : null,
    members: members.map(mapMember), products: products.map(mapProduct)
  };
}
module.exports = async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  try {
    const api = config();
    const action = String((req.query && req.query.action) || '');
    const session = readSession(api, req);
    if (req.method === 'GET' && action === 'bootstrap') return send(res, 200, await bootstrap(api, session));
    if (req.method !== 'POST') return send(res, 405, { message: 'طريقة الطلب غير مدعومة.' });
    const origin = req.headers && req.headers.origin, host = req.headers && req.headers.host;
    if (origin && host) {
      let originHost = ''; try { originHost = new URL(origin).host; } catch (_) {}
      if (originHost && originHost !== host) return send(res, 403, { message: 'تم رفض الطلب.' });
    }
    const body = bodyOf(req);
    if (action === 'login') {
      const name = String(body.name || '').trim(), code = String(body.code || '').trim();
      if (!name || !code) return send(res, 400, { message: 'أدخل بيانات الدخول.' });
      let user;
      if (body.mode === 'manager') {
        const result = await rpc(api, 'authenticate_wano_admin', { p_username: name, p_password: code });
        if (!result || !result.ok || !result.admin) return send(res, 401, { message: 'اسم المدير أو كلمة المرور غير صحيحة.' });
        user = { id: result.admin.id, name: result.admin.display_name, role: 'MANAGER' };
      } else {
        const result = await rpc(api, 'authenticate_wano_member', { p_name: name, p_member_code: code });
        if (!result || !result.ok || !result.member) {
          return send(res, 401, { message: result && result.reason === 'ACCOUNT_INACTIVE' ? 'هذا الحساب موقوف حالياً.' : 'الاسم أو كود العضوية غير صحيح.' });
        }
        user = { id: result.member.id, name: result.member.name, role: result.member.role, member_number: result.member.member_number };
      }
      res.setHeader('Set-Cookie', makeCookie(api, user));
      return send(res, 200, { ok: true, user });
    }
    if (action === 'logout') {
      res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
      return send(res, 200, { ok: true });
    }
    if (action === 'create-member') {
      requireRole(session, ['MANAGER']);
      const result = await rpc(api, 'create_wano_member', {
        p_name: String(body.name || '').trim(),
        p_member_code: String(body.member_code || '').trim().toUpperCase(),
        p_weekly_salary_nova: Number(body.weekly_salary),
        p_initial_balance_nova: Number(body.initial_balance),
        p_executed_by: session.name
      });
      return send(res, 201, { ok: true, member: mapMember(result) });
    }
    if (action === 'save-product') {
      requireRole(session, ['MANAGER', 'SUPERVISOR']);
      const p = body.product || {}, start = new Date(p.offer_start), end = new Date(p.offer_end);
      const image = String(p.image_url || '');
      if (!String(p.name || '').trim() || !Number.isFinite(Number(p.price)) || Number(p.price) < 0 ||
          !Number.isInteger(Number(p.validity_days)) || Number(p.validity_days) < 1 ||
          !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
        return send(res, 400, { message: 'تحقق من اسم البنر والسعر والمدة والتواريخ.' });
      }
      if (image.length > 1800000) return send(res, 413, { message: 'حجم صورة البنر كبير. اختر صورة أصغر.' });
      const row = {
        name: String(p.name).trim().slice(0, 140), description: String(p.description || '').slice(0, 2000),
        price_nova: Number(p.price), rarity: String(p.rarity || 'عادي').slice(0, 40),
        validity_days: Number(p.validity_days), offer_start: start.toISOString(), offer_end: end.toISOString(),
        image_path: image, is_nova_special: Boolean(p.is_nova_special), is_active: true, updated_by: session.name
      };
      let saved;
      if (p.id) {
        saved = await db(api, 'products?id=eq.' + encodeURIComponent(p.id), {
          method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row)
        });
      } else {
        saved = await db(api, 'products', {
          method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row)
        });
      }
      if (!saved || !saved.length) return send(res, 404, { message: 'لم يتم العثور على البنر.' });
      return send(res, 200, { ok: true, product: mapProduct(saved[0]) });
    }
    if (action === 'delete-product') {
      requireRole(session, ['MANAGER']);
      const id = String(body.id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return send(res, 400, { message: 'معرّف البنر غير صحيح.' });
      }
      const result = await db(api, 'products?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ is_active: false, updated_by: session.name })
      });
      if (!result || !result.length) return send(res, 404, { message: 'البنر غير موجود.' });
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { message: 'العملية المطلوبة غير معروفة.' });
  } catch (error) {
    return send(res, error.status || 500, { error: 'STORE_API_ERROR', message: errorMessage(error) });
  }
};
"""
path = "/mnt/data/store.js"
with open(path, "w", encoding="utf-8") as f:
    f.write(content)
print("Created", path, "with", len(content), "characters")
