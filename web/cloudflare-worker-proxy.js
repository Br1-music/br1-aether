/**
 * Aether Web — Optional Zero-Cost Cloudflare Worker CORS & HLS Proxy
 *
 * Deploy free on Cloudflare Workers (https://workers.cloudflare.com/) if your IPTV provider
 * blocks browser CORS headers or serves HTTP streams when Aether Web is opened over HTTPS.
 * Then paste `https://<your-worker>.workers.dev/?url=` into Aether Web → Settings.
 */
export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const reqUrl = new URL(request.url);
    const target = (reqUrl.searchParams.get('url') || '').trim();
    if (!isSafeTarget(target)) {
      return new Response('Invalid or restricted URL', { status: 400, headers: corsHeaders() });
    }

    const upstreamHeaders = new Headers();
    upstreamHeaders.set('User-Agent', reqUrl.searchParams.get('ua') || 'VLC/3.0.20 LibVLC/3.0.20');
    const ref = reqUrl.searchParams.get('ref');
    if (ref) upstreamHeaders.set('Referer', ref);
    const range = request.headers.get('Range');
    if (range) upstreamHeaders.set('Range', range);

    const upstream = await fetch(target, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: upstreamHeaders,
      redirect: 'follow',
    });

    const contentType = upstream.headers.get('Content-Type') || '';
    const finalUrl = upstream.url || target;
    const isHls =
      contentType.toLowerCase().includes('mpegurl') ||
      finalUrl.split('?')[0].toLowerCase().endsWith('.m3u8');

    const outHeaders = new Headers(corsHeaders());
    if (isHls && upstream.ok) {
      const text = await upstream.text();
      const proxyOrigin = `${reqUrl.origin}${reqUrl.pathname}?url=`;
      const rewritten = text.startsWith('#EXTM3U')
        ? rewriteM3u8(text, finalUrl, proxyOrigin)
        : text;
      outHeaders.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return new Response(rewritten, { status: 200, headers: outHeaders });
    }

    for (const h of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges']) {
      const v = upstream.headers.get(h);
      if (v) outHeaders.set(h, v);
    }
    return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
  },
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Cache-Control': 'no-store',
  };
}

function isSafeTarget(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1') return false;
    if (host.startsWith('127.') || host.startsWith('169.254.') || host.startsWith('10.') || host.startsWith('192.168.')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function rewriteM3u8(manifest, baseUrl, proxyPrefix) {
  return manifest
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_, uri) => {
          const abs = new URL(uri, baseUrl).toString();
          return `URI="${proxyPrefix}${encodeURIComponent(abs)}"`;
        });
      }
      const abs = new URL(trimmed, baseUrl).toString();
      return `${proxyPrefix}${encodeURIComponent(abs)}`;
    })
    .join('\n');
}
