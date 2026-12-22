const crypto = require('crypto');

const TABLE = 'game_rooms';
const allowedGames = new Set(['domino', 'cards', 'chess']);
const clean = (value, max = 60) => String(value || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max);
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function config(res) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    res.status(503).json({ error: 'ROOMS_BACKEND_NOT_CONFIGURED', message: 'إعدادات قاعدة بيانات الغرف غير مكتملة في Vercel.' });
    return null;
  }
  return { url: url.replace(/\/$/, ''), key };
}

async function request(api, path, options = {}) {
  const response = await fetch(`${api.url}/rest/v1/${TABLE}${path}`, {
    ...options,
    headers: {
      apikey: api.key,
      Authorization: `Bearer ${api.key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) {
    const error = new Error(data && data.message ? data.message : `Supabase returned ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const api = config(res);
  if (!api) return;

  try {
    if (req.method === 'GET') {
      const code = clean(req.query && req.query.code, 8).toUpperCase();
      const cutoff = new Date(Date.now() - 3 * 60 * 1000).toISOString();
      const filter = code
        ? `?select=code,game_key,host_name,player_name,status,spectator_count,host_peer_id,updated_at&code=eq.${encodeURIComponent(code)}&updated_at=gte.${encodeURIComponent(cutoff)}&limit=1`
        : `?select=code,game_key,host_name,player_name,status,spectator_count,updated_at&status=in.(waiting,playing)&updated_at=gte.${encodeURIComponent(cutoff)}&order=updated_at.desc&limit=40`;
      const rooms = await request(api, filter);
      return res.status(200).json({ rooms: rooms || [] });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const code = clean(body.code, 8).toUpperCase();
      const gameKey = clean(body.game_key, 12);
      const hostPeerId = clean(body.host_peer_id, 80);
      const hostName = clean(body.host_name, 24) || 'لاعب';
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code) || !allowedGames.has(gameKey) || !/^wano-(domino|cards|chess)-[A-HJ-NP-Z2-9]{6}$/.test(hostPeerId)) {
        return res.status(400).json({ error: 'INVALID_ROOM_DATA' });
      }
      const staleBefore = new Date(Date.now() - 3 * 60 * 1000).toISOString();
      await request(api, `?updated_at=lt.${encodeURIComponent(staleBefore)}`, {
        method: 'DELETE', headers: { Prefer: 'return=minimal' }
      });
      const manageToken = crypto.randomBytes(32).toString('hex');
      await request(api, '', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          code,
          game_key: gameKey,
          host_peer_id: hostPeerId,
          host_name: hostName,
          status: 'waiting',
          spectator_count: 0,
          manage_token_hash: digest(manageToken),
          updated_at: new Date().toISOString()
        })
      });
      return res.status(201).json({ ok: true, manage_token: manageToken });
    }

    if (req.method === 'PATCH') {
      const body = req.body || {};
      const code = clean(body.code, 8).toUpperCase();
      const token = clean(body.manage_token, 100);
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code) || !/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ error: 'INVALID_ROOM_CREDENTIALS' });
      }
      const update = { updated_at: new Date().toISOString() };
      if (['waiting', 'playing'].includes(body.status)) update.status = body.status;
      if (body.player_name !== undefined) update.player_name = clean(body.player_name, 24);
      if (Number.isInteger(body.spectator_count)) update.spectator_count = Math.max(0, Math.min(100, body.spectator_count));
      const result = await request(api,
        `?code=eq.${encodeURIComponent(code)}&manage_token_hash=eq.${digest(token)}&select=code`,
        { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(update) }
      );
      if (!result || result.length === 0) return res.status(403).json({ error: 'ROOM_NOT_FOUND_OR_FORBIDDEN' });
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'DELETE') {
      const body = req.body || {};
      const code = clean(body.code, 8).toUpperCase();
      const token = clean(body.manage_token, 100);
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code) || !/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ error: 'INVALID_ROOM_CREDENTIALS' });
      }
      const result = await request(api,
        `?code=eq.${encodeURIComponent(code)}&manage_token_hash=eq.${digest(token)}&select=code`,
        { method: 'DELETE', headers: { Prefer: 'return=representation' } }
      );
      if (!result || result.length === 0) return res.status(403).json({ error: 'ROOM_NOT_FOUND_OR_FORBIDDEN' });
      return res.status(200).json({ ok: true });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  } catch (error) {
    console.error('WANO room API error:', error.message);
    return res.status(error.status && error.status < 500 ? error.status : 500).json({ error: 'ROOM_API_ERROR', message: 'تعذر تنفيذ عملية الغرفة حالياً.' });
  }
};
