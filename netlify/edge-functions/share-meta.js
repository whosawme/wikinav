// Link previews for shared trails: inject the trail's title and path into the
// page's <title> / Open Graph tags, for /t/<id> short links and ?z= long links.
// Any failure falls back to the normal page.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const inflate = async (b64) => {
  const bin = Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(await new Response(stream).arrayBuffer());
};

export const describe = (compact) => {
  const [name, rows] = compact;
  const visited = rows.filter((r) => !r[2]);
  const title = name || rows[0]?.[0] || 'Shared trail';
  // the lineage of the shared active page, or the first few pages
  const active = rows[compact[2]] ? compact[2] : 0;
  const path = [];
  for (let i = active, guard = 0; i >= 0 && rows[i] && guard < 50; i = rows[i][1], guard++) path.unshift(rows[i][0]);
  const forks = rows.filter((_, i) => rows.filter((r) => r[1] === i).length > 1).length;
  const open = rows.length - visited.length;
  const shown = path.length > 1 ? path : visited.slice(0, 6).map((r) => r[0]);
  const stats = [`${visited.length} page${visited.length === 1 ? '' : 's'}`, forks ? `${forks} fork${forks === 1 ? '' : 's'}` : '', open ? `${open} open` : ''].filter(Boolean).join(' · ');
  return {
    title: `${title} — a WikiNav trail`,
    description: `${stats}. ${shown.slice(0, 8).join(' → ')}${shown.length > 8 ? ' → …' : ''}`,
  };
};

export const rewrite = (html, { title, description }) => {
  const t = esc(title), d = esc(description);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${t}" />`)
    .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${d}" />`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${d}" />`)
    .replace(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${t}" />`)
    .replace(/<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${d}" />`);
};

export default async (request, context) => {
  const url = new URL(request.url);
  let compact = null;
  try {
    const m = url.pathname.match(/^\/t\/([a-z0-9]{6,16})\/?$/);
    if (m) {
      const r = await fetch(new URL(`/api/share/${m[1]}`, url));
      if (r.ok) compact = await r.json();
    } else if (url.searchParams.get('z')) {
      compact = JSON.parse(await inflate(url.searchParams.get('z')));
    }
  } catch { compact = null; }

  const res = await context.next();
  if (!compact || !Array.isArray(compact[1])) return res;
  try {
    const html = await res.text();
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.set('cache-control', 'public, max-age=0, must-revalidate');
    return new Response(rewrite(html, describe(compact)), { status: res.status === 404 ? 200 : res.status, headers });
  } catch {
    return context.next();
  }
};

export const config = { path: ['/', '/t/*'] };
