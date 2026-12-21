// Último vídeo del canal de YouTube (para la portada).
// Se lee el feed RSS público del canal: no hace falta clave de API ni cuenta.
import { leerPublicado, leerAjuste, guardarAjuste } from './db.js';

const CANAL_DEFECTO = 'https://www.youtube.com/@dica.kultur';
const CACHE_SEGUNDOS = 300; // YouTube actualiza el feed en pocos minutos

const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; dicakultur/1.0)', 'Accept-Language': 'es' };

function decodificar(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
}

// De una dirección del canal (@usuario, /channel/UC…) saca el ID "UC…".
async function idDelCanal(env, enlace) {
  const directo = enlace.match(/\/channel\/(UC[\w-]{22})/);
  if (directo) return directo[1];
  const guardado = await leerAjuste(env, 'youtube:canal');
  if (guardado.enlace === enlace && guardado.id) return guardado.id;
  const r = await fetch(enlace, { headers: UA, redirect: 'follow' });
  if (!r.ok) throw new Error(`YouTube ${r.status}`);
  const html = await r.text();
  const m =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) ||
    html.match(/"externalId":"(UC[\w-]{22})"/) ||
    html.match(/"channelId":"(UC[\w-]{22})"/);
  if (!m) throw new Error('No se encontró el canal');
  await guardarAjuste(env, 'youtube:canal', { enlace, id: m[1] });
  return m[1];
}

async function buscarUltimo(env) {
  const pub = await leerPublicado(env).catch(() => null);
  let enlace = (pub?.config?.redes?.YouTube || CANAL_DEFECTO).trim();
  if (!/^https:\/\/(www\.|m\.)?youtube\.com\//.test(enlace)) enlace = CANAL_DEFECTO;
  enlace = enlace.replace(/\/(videos|featured|shorts|streams)\/?$/, '').replace(/\/$/, '');
  const id = await idDelCanal(env, enlace);
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { headers: UA });
  if (!r.ok) throw new Error(`Feed ${r.status}`);
  const xml = await r.text();
  const entrada = xml.match(/<entry>([\s\S]*?)<\/entry>/);
  if (!entrada) return { canal: enlace, video: null };
  const e = entrada[1];
  const vid = e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
  if (!vid) return { canal: enlace, video: null };
  const titulo = decodificar(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
  const fecha = e.match(/<published>([^<]+)<\/published>/)?.[1] || null;
  const corto = /<link[^>]+href="https:\/\/www\.youtube\.com\/shorts\//.test(e);
  return {
    canal: enlace,
    video: {
      id: vid,
      titulo,
      fecha,
      enlace: corto ? `https://www.youtube.com/shorts/${vid}` : `https://www.youtube.com/watch?v=${vid}`,
      imagen: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    },
  };
}

export async function ultimoVideo(request, env, ctx, cabeceras) {
  const cache = caches.default;
  const clave = new Request(new URL('/youtube', request.url).toString());
  const enCache = await cache.match(clave);
  if (enCache) {
    const r = new Response(enCache.body, enCache);
    for (const [k, v] of Object.entries(cabeceras)) r.headers.set(k, v);
    return r;
  }
  let datos;
  try {
    datos = await buscarUltimo(env);
    await guardarAjuste(env, 'youtube:ultimo', datos); // respaldo por si YouTube falla
  } catch (e) {
    console.error('youtube', e);
    datos = await leerAjuste(env, 'youtube:ultimo').catch(() => ({}));
    if (!datos?.video) datos = { canal: CANAL_DEFECTO, video: null };
  }
  const resp = new Response(JSON.stringify(datos), {
    headers: { ...cabeceras, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${CACHE_SEGUNDOS}` },
  });
  ctx.waitUntil(cache.put(clave, resp.clone()));
  return resp;
}
