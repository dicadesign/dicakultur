// Estadísticas de visitantes, sin cookies y sin guardar datos personales.
//
// La web envía un aviso corto (POST /e) en cada página vista y en algunas acciones
// (añadir a la bolsa, iniciar el pago, usar la plantilla gratis).
// Para contar visitantes únicos se usa una huella diaria: sha256(sal del día + IP + navegador).
// La sal cambia cada día y se borra, así que la huella no se puede revertir ni seguir
// a una persona de un día a otro. La IP nunca se guarda.
//
// SEO: si existe el secreto GSC_CUENTA (clave JSON de una cuenta de servicio de Google
// con acceso de lectura a Search Console), el panel muestra también los datos de Google.

import { leerAjuste, guardarAjuste } from './db.js';

export const ESQUEMA_STATS = [
  `CREATE TABLE IF NOT EXISTS visitas (id INTEGER PRIMARY KEY, dia TEXT NOT NULL, tipo TEXT NOT NULL, ruta TEXT, producto TEXT, origen TEXT, campana TEXT, pais TEXT, dispositivo TEXT, visitante TEXT)`,
  `CREATE INDEX IF NOT EXISTS visitas_dia ON visitas (dia)`,
  `CREATE TABLE IF NOT EXISTS sal_diaria (dia TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
];

const TIPOS = new Set(['vista', 'bolsa', 'pago', 'plantilla']);
const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|curl|wget|python|node-fetch|axios|monitor|uptime/i;
const DIAS_GUARDADOS = 400;

const hoy = () => new Date().toISOString().slice(0, 10);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function salDelDia(env, dia) {
  const fila = await env.DB.prepare('SELECT valor FROM sal_diaria WHERE dia = ?').bind(dia).first();
  if (fila) return fila.valor;
  const valor = hex(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare('INSERT OR IGNORE INTO sal_diaria (dia, valor) VALUES (?, ?)').bind(dia, valor).run();
  const otra = await env.DB.prepare('SELECT valor FROM sal_diaria WHERE dia = ?').bind(dia).first();
  // Las sales de días anteriores se borran: así las huellas viejas ya no se pueden recalcular.
  await env.DB.prepare('DELETE FROM sal_diaria WHERE dia < ?').bind(dia).run();
  return otra?.valor || valor;
}

const BUSCADORES = [
  [/(^|\.)google\./, 'Google'], [/(^|\.)bing\.com$/, 'Bing'], [/duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)yahoo\./, 'Yahoo'], [/ecosia\.org$/, 'Ecosia'], [/instagram\.com$/, 'Instagram'],
  [/(^|\.)facebook\.com$|^fb\.me$/, 'Facebook'], [/pinterest\./, 'Pinterest'], [/youtube\.com$|youtu\.be$/, 'YouTube'],
  [/tiktok\.com$/, 'TikTok'], [/linkedin\.com$|lnkd\.in$/, 'LinkedIn'], [/(^|\.)t\.co$|twitter\.com$|x\.com$/, 'X (Twitter)'],
  [/chatgpt\.com$|openai\.com$/, 'ChatGPT'], [/perplexity\.ai$/, 'Perplexity'], [/whatsapp\.com$|wa\.me$/, 'WhatsApp'],
];

function origenDe(ref, sitio) {
  if (!ref) return 'Directo';
  let host;
  try { host = new URL(ref).hostname.replace(/^www\./, '').toLowerCase(); } catch { return 'Directo'; }
  if (!host || host === sitio) return null; // navegación dentro de la propia web
  for (const [re, nombre] of BUSCADORES) if (re.test(host)) return nombre;
  return host.slice(0, 80);
}

// utm_source=instagram -> "Instagram" (para que se junte con las visitas que llegan desde Instagram).
function nombreFuente(u) {
  if (!u) return null;
  const x = u.toLowerCase().replace(/^www\./, '');
  for (const [re, nombre] of BUSCADORES) if (nombre.toLowerCase() === x || re.test(x) || re.test(x + '.com')) return nombre;
  return u;
}

function dispositivoDe(ua) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'Tableta';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'Móvil';
  return 'Ordenador';
}

const limpiar = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').slice(0, n) : null) || null;

// POST /e  (lo llama la web con navigator.sendBeacon; responde siempre 204)
export async function registrarEvento(request, env, texto) {
  const ua = request.headers.get('User-Agent') || '';
  if (!env.DB || BOTS.test(ua) || !ua) return;
  if (!texto || texto.length > 2000) return;
  let b;
  try { b = JSON.parse(texto); } catch { return; }
  if (!b || !TIPOS.has(b.t)) return;

  const sitio = new URL(env.SITIO || 'https://dicakultur.com').hostname.replace(/^www\./, '');
  let ruta = limpiar(b.r, 200) || '/';
  if (!ruta.startsWith('/')) ruta = '/';
  ruta = ruta.split('?')[0].split('#')[0];
  if (!/\/$|\.[a-z0-9]+$/i.test(ruta)) ruta += '/';

  // El origen solo cuenta al entrar a la web (no en cada clic interno).
  let origen = b.u ? nombreFuente(limpiar(String(b.u), 60)) : origenDe(limpiar(b.ref, 300), sitio);
  if (b.t !== 'vista') origen = null;
  const producto = limpiar(b.p, 80);
  const campana = limpiar(b.c, 60);

  const dia = hoy();
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const sal = await salDelDia(env, dia);
  const visitante = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${sal}|${ip}|${ua}`))).slice(0, 16);

  await env.DB.prepare('INSERT INTO visitas (dia, tipo, ruta, producto, origen, campana, pais, dispositivo, visitante) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(dia, b.t, ruta, producto, origen, campana, request.cf?.country || null, dispositivoDe(ua), visitante).run();

  // De vez en cuando se borran las visitas de hace más de 400 días.
  if (Math.random() < 0.01) {
    const limite = new Date(Date.now() - DIAS_GUARDADOS * 864e5).toISOString().slice(0, 10);
    await env.DB.prepare('DELETE FROM visitas WHERE dia < ?').bind(limite).run();
  }
}

// ---------- informe para el panel ----------

function rango(desde, hasta) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(desde || '') ? desde : new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const h = /^\d{4}-\d{2}-\d{2}$/.test(hasta || '') ? hasta : hoy();
  return d <= h ? [d, h] : [h, d];
}

function periodoAnterior(d, h) {
  const dias = Math.round((Date.parse(h) - Date.parse(d)) / 864e5) + 1;
  const fin = new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
  const ini = new Date(Date.parse(d) - dias * 864e5).toISOString().slice(0, 10);
  return [ini, fin];
}

async function resumen(env, d, h, prueba) {
  const v = await env.DB.prepare(
    `SELECT
       SUM(tipo = 'vista') AS vistas,
       (SELECT COUNT(*) FROM (SELECT DISTINCT dia, visitante FROM visitas WHERE dia BETWEEN ?1 AND ?2 AND tipo = 'vista')) AS visitantes,
       SUM(tipo = 'plantilla') AS plantilla
     FROM visitas WHERE dia BETWEEN ?1 AND ?2`
  ).bind(d, h).first();
  const c = await env.DB.prepare(
    `SELECT COUNT(*) AS compras, COALESCE(SUM(total), 0) AS ingresos FROM pedidos
     WHERE estado = 'pagado' AND substr(fecha, 1, 10) BETWEEN ? AND ? AND (? OR prueba = 0)`
  ).bind(d, h, prueba ? 1 : 0).first();
  const vistas = v?.vistas || 0;
  const visitantes = v?.visitantes || 0;
  const compras = c?.compras || 0;
  const ingresos = Math.round((c?.ingresos || 0) * 100) / 100;
  return {
    vistas, visitantes, plantilla: v?.plantilla || 0, compras, ingresos,
    conversion: visitantes ? Math.round((compras / visitantes) * 10000) / 100 : 0,
    ingresoPorVisitante: visitantes ? Math.round((ingresos / visitantes) * 100) / 100 : 0,
    paginasPorVisita: visitantes ? Math.round((vistas / visitantes) * 10) / 10 : 0,
  };
}

const todas = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;

export async function informe(env, url) {
  const [d, h] = rango(url.searchParams.get('desde'), url.searchParams.get('hasta'));
  const prueba = url.searchParams.get('prueba') === '1';
  const [pd, ph] = periodoAnterior(d, h);
  const filtroPedidos = `estado = 'pagado' AND substr(fecha, 1, 10) BETWEEN ?1 AND ?2 AND (?3 OR prueba = 0)`;

  const [actual, anterior, porDia, comprasDia, paginas, origenes, paises, dispositivos, embudo, prodVistas, prodBolsa, prodCompras, campanas] = await Promise.all([
    resumen(env, d, h, prueba),
    resumen(env, pd, ph, prueba),
    todas(env, `SELECT dia, COUNT(*) AS vistas, COUNT(DISTINCT visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND dia BETWEEN ? AND ? GROUP BY dia ORDER BY dia`, d, h),
    todas(env, `SELECT substr(fecha, 1, 10) AS dia, COUNT(*) AS compras, SUM(total) AS ingresos FROM pedidos WHERE ${filtroPedidos} GROUP BY 1`, d, h, prueba ? 1 : 0),
    todas(env, `SELECT ruta, COUNT(*) AS vistas, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND dia BETWEEN ? AND ? GROUP BY ruta ORDER BY vistas DESC LIMIT 20`, d, h),
    todas(env, `SELECT origen, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND origen IS NOT NULL AND dia BETWEEN ? AND ? GROUP BY origen ORDER BY visitantes DESC LIMIT 15`, d, h),
    todas(env, `SELECT pais, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND dia BETWEEN ? AND ? GROUP BY pais ORDER BY visitantes DESC LIMIT 15`, d, h),
    todas(env, `SELECT dispositivo, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND dia BETWEEN ? AND ? GROUP BY dispositivo ORDER BY visitantes DESC`, d, h),
    todas(env, `SELECT tipo, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE dia BETWEEN ? AND ? GROUP BY tipo`, d, h),
    todas(env, `SELECT producto AS id, COUNT(*) AS vistas FROM visitas WHERE tipo = 'vista' AND producto IS NOT NULL AND dia BETWEEN ? AND ? GROUP BY producto`, d, h),
    todas(env, `SELECT producto AS id, COUNT(*) AS bolsa FROM visitas WHERE tipo = 'bolsa' AND producto IS NOT NULL AND dia BETWEEN ? AND ? GROUP BY producto`, d, h),
    todas(env, `SELECT l.articulo_id AS id, SUM(l.cantidad) AS vendidos, SUM(l.total) AS ingresos FROM pedido_lineas l JOIN pedidos p ON p.id = l.pedido_id WHERE ${filtroPedidos.replace(/fecha|estado|prueba/g, (x) => 'p.' + x)} GROUP BY l.articulo_id`, d, h, prueba ? 1 : 0),
    todas(env, `SELECT campana, COUNT(DISTINCT dia || visitante) AS visitantes FROM visitas WHERE tipo = 'vista' AND campana IS NOT NULL AND dia BETWEEN ? AND ? GROUP BY campana ORDER BY visitantes DESC LIMIT 10`, d, h),
  ]);

  // Serie diaria completa (también los días sin visitas).
  const mapa = Object.fromEntries(porDia.map((x) => [x.dia, x]));
  const mapaC = Object.fromEntries(comprasDia.map((x) => [x.dia, x]));
  const dias = [];
  for (let t = Date.parse(d); t <= Date.parse(h); t += 864e5) {
    const k = new Date(t).toISOString().slice(0, 10);
    dias.push({ dia: k, vistas: mapa[k]?.vistas || 0, visitantes: mapa[k]?.visitantes || 0, compras: mapaC[k]?.compras || 0 });
  }

  const pasos = Object.fromEntries(embudo.map((x) => [x.tipo, x.visitantes]));
  const productos = {};
  for (const x of prodVistas) (productos[x.id] ||= { id: x.id }).vistas = x.vistas;
  for (const x of prodBolsa) (productos[x.id] ||= { id: x.id }).bolsa = x.bolsa;
  for (const x of prodCompras) if (x.id) Object.assign((productos[x.id] ||= { id: x.id }), { vendidos: x.vendidos, ingresos: Math.round(x.ingresos * 100) / 100 });

  return {
    desde: d, hasta: h, anterior: { desde: pd, hasta: ph },
    resumen: actual, resumenAnterior: anterior, dias,
    paginas, origenes, paises, dispositivos, campanas,
    embudo: { visitantes: actual.visitantes, bolsa: pasos.bolsa || 0, pago: pasos.pago || 0, compras: actual.compras },
    productos: Object.values(productos).sort((a, b) => (b.vistas || 0) - (a.vistas || 0)),
  };
}

// ---------- Google Search Console ----------

const b64url = (data) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function tokenGoogle(cuenta) {
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const datos = b64url(JSON.stringify({
    iss: cuenta.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: ahora, exp: ahora + 3600,
  }));
  const pem = String(cuenta.private_key || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const clave = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', clave, new TextEncoder().encode(`${cabecera}.${datos}`));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabecera}.${datos}.${b64url(firma)}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google no aceptó la clave (${j.error_description || j.error || r.status}).`);
  return j.access_token;
}

export async function informeGoogle(env, url) {
  if (!env.GSC_CUENTA) return { configurado: false };
  const [d, h] = rango(url.searchParams.get('desde'), url.searchParams.get('hasta'));
  const sitio = env.GSC_SITIO || 'sc-domain:dicakultur.com';
  const claveCache = `gsc:${d}:${h}`;
  const cache = await leerAjuste(env, claveCache).catch(() => null);
  if (cache?.t && Date.now() - cache.t < 6 * 3600e3 && url.searchParams.get('recargar') !== '1') return cache.datos;

  let cuenta;
  try { cuenta = JSON.parse(env.GSC_CUENTA); } catch { return { configurado: true, error: 'El secreto GSC_CUENTA no es un JSON válido. Pega el contenido completo del archivo .json.' }; }
  try {
    const token = await tokenGoogle(cuenta);
    const base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(sitio)}`;
    const consulta = async (dimensiones, filas = 25) => {
      const r = await fetch(`${base}/searchAnalytics/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: d, endDate: h, dimensions: dimensiones, rowLimit: filas }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 403
        ? `La cuenta de servicio ${cuenta.client_email} todavía no tiene acceso a ${sitio} en Search Console.`
        : `Search Console respondió ${r.status}: ${j.error?.message || ''}`);
      return (j.rows || []).map((x) => ({ claves: x.keys || [], clics: x.clicks, impresiones: x.impressions, ctr: Math.round(x.ctr * 1000) / 10, posicion: Math.round(x.position * 10) / 10 }));
    };
    const [total, porDia, busquedas, paginas, paises, sitemaps] = await Promise.all([
      consulta([], 1),
      consulta(['date'], 500),
      consulta(['query'], 25),
      consulta(['page'], 25),
      consulta(['country'], 15),
      fetch(`${base}/sitemaps`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    const datos = {
      configurado: true, sitio, desde: d, hasta: h,
      total: total[0] || { clics: 0, impresiones: 0, ctr: 0, posicion: 0 },
      dias: porDia.map((x) => ({ dia: x.claves[0], clics: x.clics, impresiones: x.impresiones })),
      busquedas, paginas, paises,
      sitemaps: (sitemaps.sitemap || []).map((s) => ({
        ruta: s.path, ultimaLectura: s.lastDownloaded || null, errores: Number(s.errors || 0), avisos: Number(s.warnings || 0),
        enviadas: (s.contents || []).reduce((n, c) => n + Number(c.submitted || 0), 0),
      })),
    };
    await env.DB.prepare("DELETE FROM ajustes WHERE clave LIKE 'gsc:%'").run().catch(() => {});
    await guardarAjuste(env, claveCache, { t: Date.now(), datos }).catch(() => {});
    return datos;
  } catch (e) {
    return { configurado: true, error: e.message };
  }
}
