'use strict';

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
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) {}
  }
  return {};
}

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.WANO_SESSION_SECRET;
  if (!url || !key || !secret) {
    const error = new Error('BACKEND_NOT_CONFIGURED');
    error.status = 503;
    throw error;
  }
  return { url: url.replace(/\/+$/, ''), key, secret };
}

async function db(api, path, options) {
  options = options || {};
  const response = await fetch(api.url + '/rest/v1/' + path, {
    method: options.method || 'GET',
    headers: Object.assign({
      apikey: api.key,
      Authorization: 'Bearer ' + api.key,
      'Content-Type': 'application/json'
    }, options.headers || {}),
    body: options.body,
    cache: 'no-store'
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = raw; }
  if (!response.ok) {
    const error = new Error('DATABASE_ERROR');
    error.status = response.status >= 400 && response.status < 500 ? 400 : 502;
    error.details = data;
    throw error;
  }
  return data;
}

async function rpc(api, name, values) {
  return db(api, 'rpc/' + name, {
    method: 'POST',
    body: JSON.stringify(values)
  });
}

function sign(api, value) {
  return crypto.createHmac('sha256', api.secret).update(value).digest('base64url');
}

function makeCookie(api, user) {
  const payload = Buffer.from(JSON.stringify({
    id: user.id,
    name: user.name,
    role: user.role,
    member_number: user.member_number || null,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })).toString('base64url');
  return COOKIE + '=' + payload + '.' + sign(api, payload) +
    '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + SESSION_SECONDS;
}

function readSession(api, req) {
  const parts = String((req.headers && req.headers.cookie) || '').split(';');
  const item = parts.find(part => part.trim().startsWith(COOKIE + '='));
  if (!item) return null;
  const token = item.trim().slice(COOKIE.length + 1).split('.');
  if (token.length !== 2) return null;

  const expected = Buffer.from(sign(api, token[0]));
  const actual = Buffer.from(token[1]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;

  try {
    const session = JSON.parse(Buffer.from(token[0], 'base64url').toString('utf8'));
    if (!session.id || !session.name || !session.role || session.exp <= Date.now() / 1000) return null;
    if (!['MANAGER', 'SUPERVISOR', 'MEMBER'].includes(session.role)) return null;
    return session;
  } catch (_) {
    return null;
  }
}

function requireRole(session, roles) {
  if (!session) {
    const error = new Error('AUTH_REQUIRED');
    error.status = 401;
    throw error;
  }
  if (!roles.includes(session.role)) {
    const error = new Error('FORBIDDEN');
    error.status = 403;
    throw error;
  }
}

function validUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function mapMember(member) {
  return {
    id: member.id,
    member_number: Number(member.member_number),
    name: member.name,
    role: member.role,
    status: member.status,
    weekly_salary: Number(member.weekly_salary_nova || 0),
    balance: Number(member.balance_nova || 0),
    supervisor_appointed_by: member.supervisor_appointed_by || null,
    supervisor_appointed_at: member.supervisor_appointed_at || null,
    created_at: member.created_at,
    updated_at: member.updated_at
  };
}

function mapPublicMember(member) {
  return {
    id: member.id,
    member_number: Number(member.member_number),
    name: member.name,
    role: member.role,
    status: member.status
  };
}

function mapProduct(product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description || '',
    price: Number(product.price_nova || 0),
    rarity: product.rarity || 'عادي',
    validity_days: Number(product.validity_days || 30),
    offer_start: product.offer_start,
    offer_end: product.offer_end,
    image_url: product.image_path || '',
    is_nova_special: Boolean(product.is_nova_special),
    is_active: Boolean(product.is_active),
    sort_order: Number(product.sort_order || 0),
    updated_by: product.updated_by || '',
    updated_at: product.updated_at,
    created_at: product.created_at
  };
}

function mapPurchase(purchase) {
  return {
    id: purchase.id,
    member_id: purchase.member_id,
    product_id: purchase.product_id,
    product_name: purchase.product_name,
    price: Number(purchase.price_nova || 0),
    purchased_at: purchase.purchased_at,
    expires_at: purchase.expires_at,
    whatsapp_confirmed: Boolean(purchase.whatsapp_confirmed),
    whatsapp_confirmed_by: purchase.whatsapp_confirmed_by || null,
    whatsapp_confirmed_at: purchase.whatsapp_confirmed_at || null
  };
}

function mapTransaction(transaction, memberNames) {
  return {
    id: transaction.id,
    member_id: transaction.member_id,
    member_name: memberNames.get(transaction.member_id) || 'عضو',
    type: transaction.transaction_type,
    amount: Number(transaction.amount_nova || 0),
    balance_before: Number(transaction.balance_before_nova || 0),
    balance_after: Number(transaction.balance_after_nova || 0),
    reason: transaction.reason,
    executed_by: transaction.executed_by,
    created_at: transaction.created_at
  };
}

function mapSalaryPayout(payout) {
  return {
    id: payout.id,
    period_key: payout.period_key,
    total_amount: Number(payout.total_amount_nova || 0),
    member_count: Number(payout.member_count || 0),
    executed_by: payout.executed_by,
    created_at: payout.created_at
  };
}

function mapSupervisorLog(log) {
  return {
    id: log.id,
    member_id: log.member_id,
    member_name: log.member_name_snapshot,
    action: log.action,
    executed_by: log.executed_by,
    created_at: log.created_at
  };
}

async function refreshSession(api, session) {
  if (!session) return null;

  if (session.role === 'MANAGER') {
    const rows = await db(api,
      'admin_accounts?select=id,display_name,status&id=eq.' + encodeURIComponent(session.id) +
      '&status=eq.ACTIVE&limit=1'
    );
    if (!rows.length) return null;
    return { id: rows[0].id, name: rows[0].display_name, role: 'MANAGER' };
  }

  const rows = await db(api,
    'members?select=id,name,role,status,member_number&id=eq.' + encodeURIComponent(session.id) +
    '&status=eq.ACTIVE&limit=1'
  );
  if (!rows.length) return null;
  return {
    id: rows[0].id,
    name: rows[0].name,
    role: rows[0].role,
    member_number: Number(rows[0].member_number)
  };
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
}

function errorMessage(error) {
  if (error.message === 'BACKEND_NOT_CONFIGURED') return 'إعدادات Supabase أو جلسات الدخول غير مكتملة في Vercel.';
  if (error.message === 'AUTH_REQUIRED') return 'انتهت جلسة الدخول. سجّل الدخول من جديد.';
  if (error.message === 'FORBIDDEN') return 'ليست لديك صلاحية لتنفيذ هذه العملية.';

  const detail = JSON.stringify(error.details || {});
  const messages = {
    MEMBER_CODE_ALREADY_EXISTS: 'كود العضوية مستخدم مسبقاً.',
    INVALID_MEMBER_NAME: 'اسم العضو غير صحيح.',
    INVALID_MEMBER_CODE: 'كود العضوية يجب أن يكون بين 4 و80 حرفاً.',
    INVALID_MEMBER_AMOUNT: 'الراتب أو الرصيد غير صحيح.',
    INSUFFICIENT_NOVA: 'رصيد NOVA غير كافٍ.',
    MEMBER_NOT_ACTIVE: 'حساب العضو غير نشط.',
    MEMBER_NOT_FOUND: 'لم يتم العثور على العضو.',
    PRODUCT_NOT_AVAILABLE: 'هذا العرض غير متاح.',
    OFFER_NOT_ACTIVE: 'هذا العرض خارج فترة الصلاحية.',
    INVALID_OPERATION: 'نوع العملية غير صحيح.',
    INVALID_AMOUNT: 'المبلغ غير صحيح.',
    REASON_REQUIRED: 'يجب إدخال سبب للتعديل.',
    SALARY_CANNOT_BE_NEGATIVE: 'لا يمكن جعل الراتب الأسبوعي سالباً.',
    ALREADY_SUPERVISOR: 'العضو مشرف بالفعل.',
    NOT_A_SUPERVISOR: 'العضو ليس مشرفاً حالياً.',
    INVALID_MEMBER_STATUS: 'حالة العضو غير صحيحة.',
    PURCHASE_NOT_FOUND_OR_ALREADY_CONFIRMED: 'المشتريات غير موجودة أو تم تأكيدها مسبقاً.',
    SALARY_PERIOD_ALREADY_PAID: 'تم صرف رواتب هذه الفترة مسبقاً.',
    NO_ELIGIBLE_MEMBERS: 'لا يوجد أعضاء نشطون لديهم راتب مستحق.'
  };
  for (const key of Object.keys(messages)) {
    if (detail.includes(key)) return messages[key];
  }
  return 'تعذر تنفيذ العملية. تحقق من اتصال قاعدة البيانات ثم أعد المحاولة.';
}

async function bootstrap(api, session) {
  const productsPromise = db(api,
    'products?select=*&is_active=eq.true&order=sort_order.asc,created_at.desc'
  );
  let members = [];
  let purchases = [];
  let transactions = [];
  let payouts = [];
  let supervisorLogs = [];
  let products;

  if (session && session.role === 'MANAGER') {
    const values = await Promise.all([
      db(api, 'members?select=' + MEMBER_COLUMNS + '&order=member_number.asc'),
      db(api, 'purchases?select=*&order=purchased_at.desc'),
      db(api, 'transaction_logs?select=*&order=created_at.desc'),
      db(api, 'salary_payouts?select=*&order=created_at.desc'),
      db(api, 'supervisor_logs?select=*&order=created_at.desc'),
      productsPromise
    ]);
    members = values[0].map(mapMember);
    purchases = values[1];
    transactions = values[2];
    payouts = values[3];
    supervisorLogs = values[4];
    products = values[5];
  } else if (session && session.role === 'SUPERVISOR') {
    const values = await Promise.all([
      db(api, 'members?select=id,member_number,name,role,status,created_at,updated_at&order=member_number.asc'),
      db(api, 'purchases?select=*&order=purchased_at.desc'),
      productsPromise
    ]);
    members = values[0].map(mapPublicMember);
    purchases = values[1];
    products = values[2];
  } else if (session && session.role === 'MEMBER') {
    const id = encodeURIComponent(session.id);
    const values = await Promise.all([
      db(api, 'members?select=' + MEMBER_COLUMNS + '&id=eq.' + id + '&limit=1'),
      db(api, 'purchases?select=*&member_id=eq.' + id + '&order=purchased_at.desc'),
      db(api, 'transaction_logs?select=*&member_id=eq.' + id + '&order=created_at.desc'),
      productsPromise
    ]);
    members = values[0].map(mapMember);
    purchases = values[1];
    transactions = values[2];
    products = values[3];
  } else {
    products = await productsPromise;
  }

  const memberNames = new Map(members.map(member => [member.id, member.name]));
  return {
    user: session ? {
      id: session.id,
      name: session.name,
      role: session.role,
      member_number: session.member_number || null
    } : null,
    members,
    products: products.map(mapProduct),
    purchases: purchases.map(mapPurchase),
    transaction_logs: transactions.map(transaction => mapTransaction(transaction, memberNames)),
    salary_payouts: payouts.map(mapSalaryPayout),
    supervisor_logs: supervisorLogs.map(mapSupervisorLog)
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  try {
    const api = config();
    const action = String((req.query && req.query.action) || '');
    let session = readSession(api, req);

    if (req.method === 'GET' && action === 'bootstrap') {
      session = await refreshSession(api, session);
      if (!session && req.headers && String(req.headers.cookie || '').includes(COOKIE + '=')) {
        clearSessionCookie(res);
      }
      return send(res, 200, await bootstrap(api, session));
    }

    if (req.method !== 'POST') return send(res, 405, { message: 'طريقة الطلب غير مدعومة.' });

    const origin = req.headers && req.headers.origin;
    const host = req.headers && req.headers.host;
    if (origin && host) {
      let originHost = '';
      try { originHost = new URL(origin).host; } catch (_) {}
      if (originHost && originHost !== host) return send(res, 403, { message: 'تم رفض الطلب.' });
    }

    const body = bodyOf(req);

    if (action === 'login') {
      const name = String(body.name || '').trim();
      const code = String(body.code || '').trim();
      if (!name || !code) return send(res, 400, { message: 'أدخل بيانات الدخول.' });

      let user;
      if (body.mode === 'manager') {
        const result = await rpc(api, 'authenticate_wano_admin', {
          p_username: name,
          p_password: code
        });
        if (!result || !result.ok || !result.admin) {
          return send(res, 401, { message: 'اسم المدير أو كلمة المرور غير صحيحة.' });
        }
        user = { id: result.admin.id, name: result.admin.display_name, role: 'MANAGER' };
      } else {
        const result = await rpc(api, 'authenticate_wano_member', {
          p_name: name,
          p_member_code: code
        });
        if (!result || !result.ok || !result.member) {
          return send(res, 401, {
            message: result && result.reason === 'ACCOUNT_INACTIVE'
              ? 'هذا الحساب موقوف حالياً.'
              : 'الاسم أو كود العضوية غير صحيح.'
          });
        }
        user = {
          id: result.member.id,
          name: result.member.name,
          role: result.member.role,
          member_number: result.member.member_number
        };
      }

      res.setHeader('Set-Cookie', makeCookie(api, user));
      return send(res, 200, { ok: true, user });
    }

    if (action === 'logout') {
      clearSessionCookie(res);
      return send(res, 200, { ok: true });
    }

    session = await refreshSession(api, session);
    if (!session && req.headers && String(req.headers.cookie || '').includes(COOKIE + '=')) {
      clearSessionCookie(res);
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
      const product = body.product || {};
      const start = new Date(product.offer_start);
      const end = new Date(product.offer_end);
      const image = String(product.image_url || '');
      if (!String(product.name || '').trim() || !Number.isFinite(Number(product.price)) ||
          Number(product.price) < 0 || !Number.isInteger(Number(product.validity_days)) ||
          Number(product.validity_days) < 1 || !Number.isFinite(start.getTime()) ||
          !Number.isFinite(end.getTime()) || end <= start || (product.id && !validUuid(product.id))) {
        return send(res, 400, { message: 'تحقق من اسم البنر والسعر والمدة والتواريخ.' });
      }
      if (image.length > 1800000) {
        return send(res, 413, { message: 'حجم صورة البنر كبير. اختر صورة أصغر.' });
      }

      const row = {
        name: String(product.name).trim().slice(0, 140),
        description: String(product.description || '').slice(0, 2000),
        price_nova: Number(product.price),
        rarity: String(product.rarity || 'عادي').slice(0, 40),
        validity_days: Number(product.validity_days),
        offer_start: start.toISOString(),
        offer_end: end.toISOString(),
        image_path: image,
        is_nova_special: Boolean(product.is_nova_special),
        is_active: true,
        updated_by: session.name
      };

      let saved;
      if (product.id) {
        saved = await db(api, 'products?id=eq.' + encodeURIComponent(product.id), {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(row)
        });
      } else {
        saved = await db(api, 'products', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(row)
        });
      }
      if (!saved || !saved.length) return send(res, 404, { message: 'لم يتم العثور على البنر.' });
      return send(res, 200, { ok: true, product: mapProduct(saved[0]) });
    }

    if (action === 'delete-product') {
      requireRole(session, ['MANAGER']);
      if (!validUuid(body.id)) return send(res, 400, { message: 'معرّف البنر غير صحيح.' });
      const result = await db(api, 'products?id=eq.' + encodeURIComponent(body.id), {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ is_active: false, updated_by: session.name })
      });
      if (!result || !result.length) return send(res, 404, { message: 'البنر غير موجود.' });
      return send(res, 200, { ok: true });
    }

    if (action === 'purchase') {
      requireRole(session, ['MEMBER', 'SUPERVISOR']);
      if (!validUuid(body.product_id)) return send(res, 400, { message: 'معرّف العرض غير صحيح.' });
      const result = await rpc(api, 'purchase_product', {
        p_member_id: session.id,
        p_product_id: String(body.product_id)
      });
      return send(res, 200, { ok: true, result });
    }

    if (action === 'adjust-balance' || action === 'adjust-salary') {
      requireRole(session, ['MANAGER']);
      const memberId = String(body.member_id || '');
      const operation = String(body.operation || '').toUpperCase();
      const amount = Number(body.amount);
      const reason = String(body.reason || '').trim();
      if (!validUuid(memberId) || !['CREDIT', 'DEBIT'].includes(operation) ||
          !Number.isFinite(amount) || amount <= 0 || reason.length < 3) {
        return send(res, 400, { message: 'تحقق من العضو والعملية والمبلغ وسبب التعديل.' });
      }
      const functionName = action === 'adjust-balance'
        ? 'adjust_member_balance'
        : 'adjust_member_weekly_salary';
      const result = await rpc(api, functionName, {
        p_member_id: memberId,
        p_operation: operation,
        p_amount_nova: amount,
        p_reason: reason,
        p_executed_by: session.name
      });
      return send(res, 200, { ok: true, result });
    }

    if (action === 'set-supervisor') {
      requireRole(session, ['MANAGER']);
      if (!validUuid(body.member_id) || typeof body.is_supervisor !== 'boolean') {
        return send(res, 400, { message: 'بيانات تعيين المشرف غير صحيحة.' });
      }
      const result = await rpc(api, 'set_member_supervisor', {
        p_member_id: String(body.member_id),
        p_is_supervisor: body.is_supervisor,
        p_executed_by_admin_id: session.id,
        p_executed_by: session.name
      });
      return send(res, 200, { ok: true, result });
    }

    if (action === 'set-member-status') {
      requireRole(session, ['MANAGER']);
      const status = String(body.status || '').toUpperCase();
      if (!validUuid(body.member_id) || !['ACTIVE', 'INACTIVE'].includes(status)) {
        return send(res, 400, { message: 'بيانات حالة العضو غير صحيحة.' });
      }
      const result = await rpc(api, 'set_member_status', {
        p_member_id: String(body.member_id),
        p_status: status
      });
      return send(res, 200, { ok: true, result });
    }

    if (action === 'confirm-whatsapp') {
      requireRole(session, ['MANAGER', 'SUPERVISOR']);
      if (!validUuid(body.purchase_id)) return send(res, 400, { message: 'معرّف الشراء غير صحيح.' });
      const result = await rpc(api, 'confirm_purchase_whatsapp', {
        p_purchase_id: String(body.purchase_id),
        p_confirmed_by: session.name
      });
      return send(res, 200, { ok: true, result });
    }

    if (action === 'disburse-salaries') {
      requireRole(session, ['MANAGER']);
      const periodKey = String(body.period_key || '').trim();
      if (periodKey.length < 4 || periodKey.length > 40) {
        return send(res, 400, { message: 'مفتاح فترة صرف الراتب غير صحيح.' });
      }
      const result = await rpc(api, 'disburse_weekly_salaries', {
        p_period_key: periodKey,
        p_executed_by: session.name
      });
      return send(res, 200, { ok: true, result });
    }

    return send(res, 404, { message: 'العملية المطلوبة غير معروفة.' });
  } catch (error) {
    return send(res, error.status || 500, {
      error: 'STORE_API_ERROR',
      message: errorMessage(error)
    });
  }
};
