// Visitor link heat. POST /api/hops records one followed link; GET /api/hops?from=Title
// returns how often each link on that page was followed. POST { s, visit: true } records
// that a visit started, with Netlify's approximate geolocation (country/region/city and
// coordinates rounded to ~10 km). The IP address itself is never stored. Backed by Supabase through
// its REST API with the service role key, which never reaches the browser.
// Without SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, it reports { enabled: false }
// and the app hides the heatmap.

const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const enabled = !!(URL_ && KEY);

const rpc = (fn, args) =>
  fetch(`${URL_.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys go in apikey only.
    headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { authorization: `Bearer ${KEY}` } : {}), 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });

const okTitle = (t) => typeof t === 'string' && t.trim().length > 0 && t.length <= 300;
const SESSION = /^[a-z0-9]{8,40}$/;

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

export default async (req, context) => {
  if (req.method === 'GET') {
    const from = new URL(req.url).searchParams.get('from');
    if (!from) return Response.json({ enabled }, { headers: { 'cache-control': 'public, max-age=300' } });
    if (!enabled) return Response.json({ enabled, heat: {} });
    if (!okTitle(from)) return new Response('Bad title', { status: 400 });
    const res = await rpc('page_heat', { p_from: from });
    if (!res.ok) return new Response('Upstream error', { status: 502 });
    const rows = await res.json();
    const heat = {};
    for (const r of rows) heat[r.to_key] = Number(r.n);
    return Response.json({ enabled, heat }, { headers: { 'cache-control': 'public, max-age=60' } });
  }
  if (req.method === 'POST') {
    if (!enabled) return new Response(null, { status: 204 });
    let b;
    try { b = await req.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
    if (b && b.visit === true && SESSION.test(b.s || '')) {
      const g = context?.geo || {};
      const res = await rpc('record_visit', {
        p_session: b.s, p_country: g.country?.code || null, p_region: g.subdivision?.name || null, p_city: g.city || null,
        p_lat: num(g.latitude), p_lon: num(g.longitude),
      });
      return new Response(null, { status: res.ok ? 204 : 502 });
    }
    if (!b || !SESSION.test(b.s || '') || !okTitle(b.from) || !okTitle(b.to)) return new Response('Bad hop', { status: 400 });
    const res = await rpc('record_hop', { p_session: b.s, p_from: b.from, p_to: b.to });
    return new Response(null, { status: res.ok ? 204 : 502 });
  }
  return new Response('Method not allowed', { status: 405 });
};

export const config = { path: '/api/hops' };
