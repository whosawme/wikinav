// Short share links: POST a compact trail, get a content-addressed id; GET it back.
// Stored in Netlify Blobs. Ids are derived from the content, so the same trail
// always gets the same link and stored entries never change.
import { getStore } from '@netlify/blobs';

const ID = /^[a-z0-9]{6,16}$/;
const MAX_BYTES = 200_000;

const idFor = async (text) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let n = 0n;
  for (const b of digest.slice(0, 7)) n = (n << 8n) | BigInt(b);
  return n.toString(36).padStart(8, '0').slice(0, 10);
};

const valid = (data) =>
  Array.isArray(data) && typeof data[0] === 'string' && Array.isArray(data[1]) && data[1].length > 0 && data[1].length < 5000 &&
  data[1].every((r) => Array.isArray(r) && typeof r[0] === 'string' && r[0].length < 300 && Number.isInteger(r[1]));

export default async (req) => {
  const store = getStore('trails');
  if (req.method === 'POST') {
    const body = await req.text();
    if (body.length > MAX_BYTES) return new Response('Trail too large', { status: 413 });
    let data;
    try { data = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400 }); }
    if (!valid(data)) return new Response('Not a trail', { status: 400 });
    const text = JSON.stringify(data);
    const id = await idFor(text);
    await store.set(id, text);
    return Response.json({ id });
  }
  if (req.method === 'GET') {
    const id = new URL(req.url).pathname.split('/').filter(Boolean).pop();
    if (!ID.test(id || '')) return new Response('Not found', { status: 404 });
    const text = await store.get(id);
    if (text == null) return new Response('Not found', { status: 404 });
    return new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  return new Response('Method not allowed', { status: 405 });
};

export const config = { path: ['/api/share', '/api/share/:id'] };
