// Genera el sitio estático de dica kultur en la carpeta _site/.
// Uso: node build.mjs   (sin dependencias)
//
// El contenido sale de data/ (lo rellena scripts/importar.mjs desde el panel admin
// antes de cada publicación; si el panel no responde, se usa lo que hay en el repositorio).
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = '_site';
const SITE_URL = 'https://dicakultur.com';

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const readDir = (dir, idKey) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ [idKey]: f.replace(/\.json$/, ''), ...readJson(join(dir, f)) }))
    .sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999) || a.nombre.localeCompare(b.nombre));

const config = readJson('data/config.json');
const ENCUESTA = readJson('worker/src/encuesta-preguntas.json'); // misma lista que guarda el panel
// Último vídeo de YouTube para la portada (la web lo actualiza sola al abrirse; esto es solo el contenido inicial).
let ultimoYouTube = null;
if (config.contenidoApi && !process.env.SIN_RED) {
  try {
    const r = await fetch(config.contenidoApi.replace(/\/+$/, '') + '/youtube', { signal: AbortSignal.timeout(8000) });
    if (r.ok) ultimoYouTube = (await r.json()).video || null;
  } catch {}
}
const C = Object.fromEntries(readdirSync('data/contenido').filter((f) => f.endsWith('.json')).map((f) => [f.replace(/\.json$/, ''), readJson(join('data/contenido', f))]));
const todosProductos = readDir('data/productos', 'slug');
const todosPaquetes = readDir('data/paquetes', 'id');
const productos = todosProductos.filter((p) => p.activo !== false);
const bySlug = Object.fromEntries(productos.map((p) => [p.slug, p]));
const paquetes = todosPaquetes.filter((pk) => pk.activo !== false && pk.incluye.every((s) => bySlug[s]));
const legal = C.legal.paginas;

// ---------- utilidades ----------

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Texto con formato sencillo: **negrita**, *cursiva*, [enlace](url) y saltos de línea.
const fmt = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a class="pk-u" href="${u}"${/^https?:/.test(u) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`)
    .replace(/\n/g, '<br>');
// Markdown sencillo para textos largos: ## títulos, listas con "- " y párrafos.
const md = (s) =>
  String(s ?? '')
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => {
      if (/^###? /.test(b)) return `<h2>${fmt(b.replace(/^###? /, ''))}</h2>`;
      if (/^- /m.test(b) && b.split('\n').every((l) => l.startsWith('- '))) return `<ul>${b.split('\n').map((l) => `<li>${fmt(l.slice(2))}</li>`).join('')}</ul>`;
      return `<p>${fmt(b.replace(/ {2,}\n/g, '\n'))}</p>`;
    })
    .join('\n');
const eur = (n) => (n == null || n === '' ? '[PRECIO]' : `${Number.isInteger(+n) ? +n : (+n).toFixed(2).replace('.', ',')} €`);
const productUrl = (p) => `/producto/${p.slug}/`;
const ext = (u) => (/^https?:/.test(u || '') ? ' target="_blank" rel="noopener"' : '');
const CART_PLUS = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="20" r="1.5"></circle><circle cx="17.5" cy="20" r="1.5"></circle><path d="M2.5 3.5h2.6l2.3 11a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L20.5 7.5H6.2"></path></svg><span aria-hidden="true" class="pk-plus">+</span>';
const cartBtn = (id, label, extra = '') =>
  `<button type="button" class="pk-btn pk-cart-add${extra}" data-add="${id}" aria-label="Añadir ${esc(label)} a la bolsa" title="Añadir a la bolsa">${CART_PLUS}</button>`;

const F_DISPLAY = "Poppins, 'Helvetica Neue', Arial, sans-serif";
const eyebrow = (text, color = '#356a9d') =>
  `<span style="font-size: 12px; letter-spacing: 3px; text-transform: uppercase; font-weight: 750; color: ${color}">${esc(text)}</span>`;
// Iconos de formas de pago para la bolsa (insignias sencillas en SVG).
const insignia = (contenido) => `<svg width="58" height="38" viewBox="0 0 58 38" aria-hidden="true" style="display: block; border-radius: 6px; box-shadow: 0 0 0 1px #d6dde5; background: #fff">${contenido}</svg>`;
const PAGO_ICONOS = [
  // PayPal
  insignia('<text x="29" y="24" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="700" font-style="italic"><tspan fill="#003087">Pay</tspan><tspan fill="#009cde">Pal</tspan></text>'),
  // Visa
  insignia('<text x="29" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="900" font-style="italic" fill="#1a1f71" letter-spacing=".5">VISA</text>'),
  // Mastercard
  insignia('<circle cx="23" cy="19" r="10" fill="#eb001b"/><circle cx="35" cy="19" r="10" fill="#f79e1b"/><path d="M29 11a10 10 0 0 1 0 16a10 10 0 0 1 0-16z" fill="#ff5f00"/>'),
  // Apple Pay
  insignia('<path d="M17.6 14.6c-.6.7-1.5 1.2-2.4 1.1-.1-.9.3-1.9.9-2.5.6-.7 1.6-1.2 2.4-1.2.1 1-.3 1.9-.9 2.6zm.9 1.3c-1.3-.1-2.5.8-3.1.8-.7 0-1.6-.7-2.7-.7-1.4 0-2.7.8-3.4 2.1-1.5 2.5-.4 6.2 1 8.3.7 1 1.5 2.1 2.6 2 1-.1 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.6 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.2-.8-2.2-3.3 0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.6z" fill="#000"/><text x="38" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="600" fill="#000">Pay</text>'),
  // Google Pay
  insignia('<text x="20" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="700"><tspan fill="#4285f4">G</tspan></text><text x="37" y="25" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="600" fill="#5f6368">Pay</text>'),
].join('');

const kicker = (text) =>
  `<span style="font-size: 12px; font-weight: 800; letter-spacing: 1.3px; text-transform: uppercase; color: #356a9d">${esc(text)}</span>`;
const COLORES = { azul: ['#e8eff5', '#cad7e4'], lima: ['#f4fac8', '#dfe8a8'], amarillo: ['#fff0aa', '#f0d96a'], celeste: ['#daeafb', '#b9d3ef'] };

// ---------- piezas comunes ----------

function head({ title, description, path, image = C.inicio.portada.imagen }) {
  const full = title ? `${title} · dica kultur` : `dica kultur · ${config.lema}`;
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE_URL}${path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="dica kultur">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE_URL}${path}">
<meta property="og:image" content="${/^https?:/.test(image) ? image : SITE_URL + image}">
<meta property="og:locale" content="es_ES">
<meta name="theme-color" content="#16283b">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/poppins-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/montserrat-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/styles.css">
<script>window.DK_CONFIG=${JSON.stringify({ tiendaDemo: config.tiendaDemo, checkoutApi: config.checkoutApi, newsletterAction: config.newsletterAction, encuesta: ENCUESTA }).replace(/</g, '\\u003c')};</script>
<script src="/assets/app.js" defer></script>
</head>
<body>
<div class="pk">
<a class="skip" href="#contenido">Saltar al contenido</a>
`;
}

function header(current) {
  const link = (href, label, key) =>
    `<a href="${href}"${current === key ? ' aria-current="page" style="font-weight: 750"' : ''}>${label}</a>`;
  return `<div style="background: #ffcd05; color: #142538; text-align: center; padding: 6px 16px; font-size: 12px; letter-spacing: 1px; font-weight: 800">${esc(config.anuncio)}</div>

<header class="pk-header" style="background: #fcfbf6; border-bottom: 1px solid #d5dbe0; padding: 13px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap">
<a href="/" class="pk-logo" aria-label="dica kultur, inicio">dica <i>kultur</i><b>✳</b></a>
<nav id="pk-menu" class="pk-links" aria-label="Principal" style="display: flex; flex-wrap: wrap; gap: 8px 24px; font-size: 15px">
${link('/', 'Inicio', 'inicio')}
${link('/tienda/', 'Tienda', 'tienda')}
<a href="/#aprende">Aprende</a>
<a href="/#historia">María Andrea</a>
<a href="/#gratis">Gratis</a>
<a href="/#contacto">Contacto</a>
</nav>
<div class="pk-icons" style="display: flex; align-items: center; gap: 8px">
<button type="button" class="pk-pill pk-burger" data-menu-toggle aria-expanded="false" aria-controls="pk-menu" aria-label="Abrir menú" style="width: 46px; padding: 0"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path class="pk-burger-open" d="M4 7h16M4 12h16M4 17h16"></path><path class="pk-burger-close" d="M6 6l12 12M18 6L6 18"></path></svg></button>
<button type="button" class="pk-pill" data-search-toggle aria-expanded="false" aria-controls="pk-searchbar" aria-label="Buscar" style="width: 46px; padding: 0">
<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
</button>
<button type="button" class="pk-pill" data-bag-open aria-label="Bolsa de compra: 0 artículos" style="position: relative; width: 46px; padding: 0"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="20" r="1.5"></circle><circle cx="17.5" cy="20" r="1.5"></circle><path d="M2.5 3.5h2.6l2.3 11a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L20.5 7.5H6.2"></path></svg><span data-bag-count aria-hidden="true" style="position: absolute; top: -6px; right: -8px; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; background: #ffcd05; color: #16283b; font-size: 12px; line-height: 22px; font-weight: 800; text-align: center">0</span></button>
</div>
</div>
<form id="pk-searchbar" action="/tienda/" method="get" role="search" hidden style="max-width: 1220px; margin: 13px auto 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px">
<label for="pk-search" style="font-weight: 750; font-size: 14px">Buscar en dica kultur</label>
<input id="pk-search" name="q" type="search" placeholder="Recursos, artículos, videos…" style="flex: 1 1 280px; padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #142538">
<div style="display: flex; flex-wrap: wrap; gap: 8px; font-size: 14px; color: #5d7087"><span>Populares:</span>${(config.busquedasPopulares || [])
    .map((t) => `<a href="/tienda/?q=${encodeURIComponent(t.toLowerCase())}" class="pk-u" style="color: #142538">${esc(t)}</a>`)
    .join('')}</div>
</form>
</header>
`;
}

function footer() {
  const col = (label, links, id = '') =>
    `<nav${id ? ` id="${id}"` : ''} aria-label="${label}" style="display: flex; flex-direction: column; gap: 6px; font-size: 15px"><strong style="color: #ffcd05; font-size: 12px; letter-spacing: 2px; text-transform: uppercase">${label}</strong>${links
      .map(([h, t]) => `<a href="${h}">${esc(t)}</a>`)
      .join('')}</nav>`;
  const contact = config.email ? `mailto:${config.email}` : '/ayuda/#escribenos';
  return `<footer id="footer" class="pk-foot" style="padding: 50px clamp(20px, 3vw, 40px) 30px; background: var(--fondo-8); color: #ffffff">
<div style="max-width: 1220px; margin: 0 auto; display: flex; flex-direction: column; gap: 30px">
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr)); gap: 30px">
<div>
<div class="pk-logo">dica <i>kultur</i><b>✳</b></div>
<p style="margin: 12px 0 0; color: #cad9e8">${esc(config.lema)}</p>
</div>
${col('Tienda', [['/tienda/', 'Todos los recursos'], ['/tienda/#paquetes', 'Paquetes'], ['/#gratis', 'Plantilla gratis']])}
${col('Aprende', [['/#aprende', 'Artículos y videos'], ['/#finder', 'Encuentra tu camino'], ['/#historia', 'Sobre mí']])}
${col('Ayuda', [[contact, 'Contacto'], ['/ayuda/#entrega', 'Entrega digital'], ['/ayuda/#preguntas', 'Preguntas frecuentes']], 'contacto')}
${col('Legal', legal.map((l) => [`/legal/${l.slug}/`, l.tituloCorto || l.titulo]))}
</div>
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 30px; border-top: 1px solid #2a4a78; padding-top: 16px; font-size: 13px; color: #cad9e8">
<span>© ${new Date().getFullYear()} dica kultur</span>
${config.tiendaDemo ? '<span>Tienda en modo demostración: precios de ejemplo, sin pagos reales.</span>' : ''}
</div>
</div>
</footer>
`;
}

function bagDrawer() {
  return `<div class="pk-bag" data-bag hidden>
<div class="pk-bag-panel" role="dialog" aria-modal="true" aria-labelledby="pk-bag-title">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 12px">
<h2 id="pk-bag-title" style="margin: 0; font: 700 30px/1.1 ${F_DISPLAY}">Tu bolsa ✳</h2>
<button type="button" class="pk-pill pk-small" data-bag-close aria-label="Cerrar bolsa">✕</button>
</div>
<div data-bag-items></div>
<p data-bag-empty style="margin: 0; color: #5d7087">Tu bolsa está vacía. <a href="/tienda/" class="pk-u" style="color: #142538">Explora la tienda</a>.</p>
<div data-bag-summary style="display: flex; justify-content: space-between; align-items: center; font-size: 20px; font-weight: 850; border-top: 1px solid #dbe1e6; padding-top: 14px"><span>Total</span><span data-bag-total>0 €</span></div>
<button type="button" class="pk-btn" data-checkout style="min-height: 54px">Finalizar compra</button>
<p data-checkout-note style="margin: 0; font-size: 13px; color: #405a78"></p>
<div data-pay-icons aria-label="Formas de pago: PayPal, Visa, Mastercard, Apple Pay y Google Pay" role="img" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">${PAGO_ICONOS}</div>
</div>
</div>
`;
}

const end = () => `${footer()}${bagDrawer()}</div>
</body>
</html>
`;

function productTile(p, { heading = 'h3', showView = true, compact = false } = {}) {
  return `<article class="pk-tile" data-product data-name="${esc(p.nombre)}" data-cat="${esc(p.categoria)}" data-desc="${esc(p.descripcion)}">
<a href="${productUrl(p)}" tabindex="-1" aria-hidden="true" style="display: block"><img src="${esc(p.imagen)}" alt="" loading="lazy" width="336" height="252" style="display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover"></a>
<div style="padding: 21px; flex: 1; display: flex; flex-direction: column">
${kicker(`${p.categoria} · Digital`)}
<${heading} class="pk-name" style="margin: 5px 0; font: 600 28px/1.2 ${F_DISPLAY}"><a href="${productUrl(p)}">${esc(p.nombre)}</a></${heading}>
<p style="margin: 0; color: #5d7087">${esc(p.descripcion)}</p>
<div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: auto; padding-top: 15px"><span style="font-size: 23px; font-weight: 850">${eur(p.precio)}</span><div style="display: flex; gap: 6px">${
    showView && !compact ? `<a href="${productUrl(p)}" class="pk-pill pk-small">Ver</a>` : ''
  }${cartBtn(p.slug, p.nombre, ' pk-small')}</div></div>
</div>
</article>`;
}

const packSum = (pk) => pk.incluye.reduce((s, id) => s + (+bySlug[id].precio || 0), 0);
const grid = (min, gap, inner) => `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(${min}px, 100%), 1fr)); gap: ${gap}px">\n${inner}\n</div>`;

// ---------- páginas ----------

function pageInicio() {
  const I = C.inicio;
  const destacados = I.seleccion.destacados.map((s) => bySlug[s]).filter(Boolean);
  const recs = I.recomendador.opciones
    .filter((r) => bySlug[r.producto])
    .map((r, i) => {
      const p = bySlug[r.producto];
      return { id: `r${i}`, label: r.etiqueta, name: p.nombre, desc: p.descripcion, price: eur(p.precio), reason: r.razon, slug: p.slug, url: productUrl(p) };
    });
  const r0 = recs[0];
  const marquee = `${I.cinta.texto} ${I.cinta.texto}`;
  const article = (a) => {
    const rel = a.recurso && bySlug[a.recurso];
    const titulo = a.enlace ? `<a href="${esc(a.enlace)}"${ext(a.enlace)} class="pk-name">${esc(a.titulo)}</a>` : esc(a.titulo);
    return `<article class="pk-tile">
${a.enlace ? `<a href="${esc(a.enlace)}"${ext(a.enlace)} tabindex="-1" aria-hidden="true" style="display: block">` : ''}<img src="${esc(a.imagen)}" alt="${esc(a.imagenAlt)}" loading="lazy" style="display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover">${a.enlace ? '</a>' : ''}
<div style="padding: 21px; display: flex; flex-direction: column; gap: 6px">
${kicker(a.tipo)}
<h3 style="margin: 0; font: 600 26px/1.2 ${F_DISPLAY}">${titulo}</h3>
${rel ? `<div style="margin-top: 10px; background: #e8eff5; border-radius: 12px; padding: 10px 14px; font-size: 14px">Recurso relacionado: <a href="${productUrl(rel)}" class="pk-u">${esc(rel.nombre)} · ${eur(rel.precio)}</a></div>` : ''}
</div>
</article>`;
  };
  // Casilla 1 de «Aprende»: siempre el último vídeo del canal (assets/app.js la actualiza al abrir la página).
  const videoYouTube = () => {
    const canal = config.redes.YouTube || 'https://www.youtube.com/@dica.kultur';
    const v = ultimoYouTube;
    const enlace = v ? v.enlace : canal;
    const imagen = v ? v.imagen : '/assets/img/mentalidad-alemana.webp';
    const titulo = v ? v.titulo : 'Nuestro último video en YouTube';
    return `<article class="pk-tile" data-yt-ultimo>
<a href="${esc(enlace)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true" data-yt-enlace style="display: block; position: relative">
<img src="${esc(imagen)}" alt="" data-yt-imagen loading="lazy" style="display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover">
<span style="position: absolute; inset: 0; display: grid; place-items: center"><span style="width: 64px; height: 64px; border-radius: 50%; background: rgba(10, 20, 29, .72); display: grid; place-items: center"><svg width="26" height="26" viewBox="0 0 24 24" fill="#ffcd05" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></span></span>
</a>
<div style="padding: 21px; display: flex; flex-direction: column; gap: 6px">
${kicker('Último video')}
<h3 style="margin: 0; font: 600 26px/1.2 ${F_DISPLAY}"><a href="${esc(enlace)}" target="_blank" rel="noopener" class="pk-name" data-yt-enlace data-yt-titulo>${esc(titulo)}</a></h3>
</div>
</article>`;
  };
  const social = Object.entries(config.redes)
    .map(([name, url]) => `<a href="${esc(url || '#comunidad')}" class="pk-pill pk-small"${url ? ' target="_blank" rel="noopener"' : ''}>${name}</a>`)
    .join('\n');
  const P = I.portada;
  return (
    head({ title: '', description: I.seo.descripcion, path: '/' }) +
    header('inicio') +
    `<main id="contenido">
<section style="background: var(--fondo-1); color: #fcfbf6; overflow: hidden">
<div style="max-width: 1220px; margin: 0 auto; min-height: 590px; padding: 75px clamp(20px, 3vw, 25px); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 45px; align-items: center">
<div>
${eyebrow(P.etiqueta, '#86adce')}
<h1 style="font: 700 clamp(56px, 6.1vw, 94px)/1.01 ${F_DISPLAY}; letter-spacing: -3px; margin: 17px 0 25px">${esc(P.titulo1)}<br><em style="color: #ffcd05">${esc(P.titulo2)}</em><br>${esc(P.titulo3)}</h1>
<p style="max-width: 530px; font-size: 19px; color: #d9e3f0; margin: 0">${fmt(P.intro)}</p>
<div style="display: flex; gap: 12px; flex-wrap: wrap; margin-top: 28px">
<a href="#finder" class="pk-btn">${esc(P.boton1)}</a>
<a href="/tienda/" class="pk-pill pk-light">${esc(P.boton2)}</a>
</div>
</div>
<div style="position: relative; min-height: 470px; border-radius: 200px 200px 22px 22px; background: var(--fondo-3); overflow: hidden">
<img src="${esc(P.imagen)}" alt="${esc(P.imagenAlt)}" fetchpriority="high" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 25%">
<div aria-hidden="true" style="position: absolute; right: 18px; top: 22px; background: #ffcd05; color: #16283b; border-radius: 50%; width: 81px; height: 81px; display: grid; place-items: center; transform: rotate(12deg); font-size: 45px">✳</div>
</div>
</div>
</section>

<section aria-labelledby="pk-goals" style="padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto">
${eyebrow(I.objetivos.etiqueta)}
<h2 id="pk-goals" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 26px">${fmt(I.objetivos.titulo)}</h2>
${grid(
  230,
  13,
  I.objetivos.tarjetas
    .map((t) => {
      const [bg, bd] = COLORES[t.color] || COLORES.azul;
      return `<a href="${esc(t.enlace || '/tienda/')}" class="pk-goal" style="display: flex; flex-direction: column; justify-content: flex-start; gap: 34px; border-radius: 18px; padding: 25px; min-height: 190px; background: ${bg}; border: 1px solid ${bd}">
<span aria-hidden="true" style="font-size: 26px">${esc(t.icono)}</span>
<span><strong style="display: block; font: 600 30px/1.15 ${F_DISPLAY}">${esc(t.titulo)} ↗</strong><span style="font-size: 15px; color: #405a78">${esc(t.texto)}</span></span>
</a>`;
    })
    .join('\n')
)}
</div>
</section>

${
  r0
    ? `<section id="finder" class="pk-finder" aria-labelledby="pk-finder" style="padding: 0 clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto; background: var(--fondo-6); border-radius: 26px; padding: clamp(28px, 4vw, 48px); color: #ffffff; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 32px 48px; align-items: center">
<div>
${eyebrow(I.recomendador.etiqueta, '#86adce')}
<h2 id="pk-finder" style="font: 700 clamp(34px, 3.6vw, 52px)/1.1 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 14px">${fmt(I.recomendador.titulo)}</h2>
<p style="margin: 0 0 20px; color: #d9e3f0">${fmt(I.recomendador.intro)}</p>
<div role="group" aria-label="Elige tu prioridad" style="display: flex; flex-wrap: wrap; gap: 10px">
${recs.map((r, i) => `<button type="button" class="pk-pill pk-chip" data-goal="${r.id}" aria-pressed="${i === 0}">${esc(r.label)}</button>`).join('\n')}
</div>
<p style="margin: 20px 0 0; font-size: 14px; color: #d9e3f0">${esc(I.recomendador.textoGratis)} <a href="#gratis" class="pk-u" style="color: #ffffff">${esc(I.recomendador.enlaceGratis)}</a></p>
</div>
<div aria-live="polite" style="background: #fcfbf6; color: #16283b; border-radius: 18px; padding: 28px; display: flex; flex-direction: column; gap: 12px">
${kicker('Tu recomendación')}
<div data-rec="name" style="font: 600 36px/1.1 ${F_DISPLAY}; letter-spacing: -0.5px">${esc(r0.name)}</div>
<p data-rec="desc" style="margin: 0; font-size: 17px">${esc(r0.desc)}</p>
<p style="margin: 0; background: #f4fac8; border-radius: 12px; padding: 12px 16px; font-size: 15px"><strong>Por qué:</strong> <span data-rec="reason">${esc(r0.reason)}</span></p>
<div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 6px">
<span data-rec="price" style="font-size: 26px; font-weight: 850">${r0.price}</span>
<div style="display: flex; flex-wrap: wrap; gap: 8px"><a data-rec="url" href="${r0.url}" class="pk-pill">Ver detalles</a><button type="button" class="pk-btn pk-cart-add" data-rec="add" data-add="${r0.slug}" aria-label="Añadir ${esc(r0.name)} a la bolsa" title="Añadir a la bolsa">${CART_PLUS}</button></div>
</div>
</div>
</div>
<script type="application/json" id="pk-recs">${JSON.stringify(recs).replace(/</g, '\\u003c')}</script>
</section>`
    : ''
}

<section aria-labelledby="pk-products" style="padding: 75px clamp(20px, 3vw, 40px); background: #ffffff; border-top: 1px solid #dbe1e6">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 20px; margin-bottom: 26px">
<div>
${eyebrow(I.seleccion.etiqueta)}
<h2 id="pk-products" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 0">${fmt(I.seleccion.titulo)}</h2>
</div>
<a href="/tienda/" class="pk-pill">Ver todos ↗</a>
</div>
${grid(300, 22, destacados.map((p) => productTile(p)).join('\n'))}
${
  paquetes.length
    ? `
<div style="margin-top: 45px; background: #f4fac8; border-radius: 26px; padding: clamp(28px, 4vw, 45px)">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px 24px; margin-bottom: 24px">
<div>
${eyebrow(I.paquetes.etiqueta, '#4f5d14')}
<h3 style="font: 700 clamp(30px, 3vw, 42px)/1.15 ${F_DISPLAY}; letter-spacing: -0.5px; margin: 8px 0 6px">${fmt(I.paquetes.titulo)}</h3>
<p style="margin: 0; color: #3e4f66">${fmt(I.paquetes.intro)}</p>
</div>
<a href="/tienda/#paquetes" class="pk-pill">Ver paquetes ↗</a>
</div>
${grid(
  280,
  13,
  paquetes
    .map(
      (pk) => `<div style="background: #ffffff; border-radius: 18px; padding: 22px; display: flex; flex-direction: column; gap: 10px">
<div style="font: 600 24px/1.2 ${F_DISPLAY}">${esc(pk.nombre)}</div>
<div style="font-size: 15px; color: #5d7087">${pk.incluye.map((s) => esc(bySlug[s].nombre)).join(' + ')}</div>
<div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; border-top: 1px solid #dbe1e6; padding-top: 12px; margin-top: auto"><span><s style="color: #5d7087">${eur(packSum(pk))}</s> <strong>${eur(pk.precio)}</strong></span><a href="/tienda/#${pk.id}" class="pk-btn pk-small">Ver paquete</a></div>
</div>`
    )
    .join('\n')
)}
</div>`
    : ''
}
</div>
</section>

<div aria-hidden="true" style="background: var(--fondo-7); overflow: hidden; padding: 18px 0">
<div class="pk-marquee" style="display: flex; width: max-content; white-space: nowrap; font: italic 700 34px/1.2 ${F_DISPLAY}; color: #ffcd05">
<span style="padding-right: 40px">${esc(marquee)}</span>
<span style="padding-right: 40px">${esc(marquee)}</span>
</div>
</div>

<section id="gratis" aria-labelledby="pk-free" style="padding: 75px clamp(20px, 3vw, 40px); background: #daeafb">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(440px, 100%), 1fr)); gap: 45px; align-items: center">
<div>
${eyebrow(I.gratis.etiqueta, '#2c5a88')}
<h2 id="pk-free" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 14px">${fmt(I.gratis.titulo)}</h2>
<p style="margin: 0; max-width: 520px; font-size: 18px">${fmt(I.gratis.texto)}</p>
<div style="display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px">
<a href="/plantilla/" class="pk-btn">${esc(I.gratis.boton)}</a>
<a href="#finder" class="pk-pill">¿Qué sigue después? ✳</a>
</div>
</div>
${templatePreview()}
</div>
</section>

<section id="aprende" aria-labelledby="pk-learn" style="padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 20px; margin-bottom: 26px">
<div>
${eyebrow(I.aprende.etiqueta)}
<h2 id="pk-learn" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 0">${fmt(I.aprende.titulo)}</h2>
</div>
${(() => {
  const u = I.aprende.botonEnlace || config.redes.YouTube;
  return `<a href="${esc(u || '#aprende')}" class="pk-pill"${ext(u)}>${esc(I.aprende.botonTexto)}</a>`;
})()}
</div>
${grid(300, 22, [videoYouTube(), ...I.aprende.articulos.slice(0, 2).map(article)].join('\n'))}
</div>
</section>

<section id="historia" aria-labelledby="pk-story" style="background: var(--fondo-2); color: #fcfbf6">
<div style="max-width: 1220px; margin: 0 auto; padding: 75px clamp(20px, 3vw, 40px); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 40px; align-items: center">
<img src="${esc(I.historia.imagen)}" alt="${esc(I.historia.imagenAlt)}" loading="lazy" style="display: block; width: 100%; border-radius: 22px; aspect-ratio: 1 / 1; max-height: 490px; object-fit: cover">
<div>
${eyebrow(I.historia.etiqueta, '#86adce')}
<h2 id="pk-story" style="font: 700 clamp(36px, 4vw, 58px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 16px">${fmt(I.historia.titulo)}</h2>
<p style="margin: 0 0 20px; color: #cad9e8; font-size: 17px">${fmt(I.historia.texto)}</p>
<div style="background: #f4fac8; color: #16283b; padding: 22px 26px; border-radius: 18px; margin-bottom: 26px; font: italic 500 20px/1.45 Montserrat, 'Helvetica Neue', Arial, sans-serif">${fmt(I.historia.cita)}</div>
<a href="${esc(I.historia.botonEnlace || '#historia')}" class="pk-btn"${ext(I.historia.botonEnlace)}>${esc(I.historia.boton)}</a>
</div>
</div>
</section>

<section id="comunidad" aria-labelledby="pk-news" style="padding: 75px clamp(20px, 3vw, 40px); background: #e8eff5; border-top: 1px solid #cad7e4">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 32px 45px; align-items: center">
<div>
${eyebrow(I.comunidad.etiqueta)}
<h2 id="pk-news" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 18px">${fmt(I.comunidad.titulo)}</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 17px">
${I.comunidad.puntos
  .map(
    (t, i) =>
      `<li style="display: flex; gap: 14px; align-items: center"><span style="width: 34px; height: 34px; border-radius: 50%; background: var(--fondo-3); color: #ffcd05; display: grid; place-items: center; font-weight: 850; flex: none">${i + 1}</span>${fmt(t)}</li>`
  )
  .join('\n')}
</ul>
<div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px">
${social}
</div>
</div>
<div style="background: #ffffff; border: 1px solid #cad7e4; border-radius: 22px; padding: 30px">
<form data-newsletter style="display: flex; flex-direction: column; gap: 14px"${config.newsletterAction ? ` action="${esc(config.newsletterAction)}" method="post"` : ''}>
<div style="font: 600 30px/1.15 ${F_DISPLAY}">${esc(I.comunidad.newsletterTitulo)}</div>
<label for="pk-email" style="font-weight: 750; font-size: 14px">Tu correo electrónico</label>
<input id="pk-email" name="email" type="email" required autocomplete="email" placeholder="nombre@correo.com" style="padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #142538">
<label style="display: flex; gap: 10px; align-items: flex-start; font-size: 14px; color: #5d7087; cursor: pointer">
<input type="checkbox" required style="width: 20px; height: 20px; margin: 2px 0 0; flex: none; accent-color: #16283b">
<span>${fmt(I.comunidad.consentimiento).replace(/class="pk-u"/g, 'class="pk-u" style="color: #142538"')}</span>
</label>
<button type="submit" class="pk-btn" style="align-self: flex-start">${esc(I.comunidad.boton)}</button>
<p data-newsletter-error role="alert" hidden style="margin: 0; color: #c0392b; font-size: 14px"></p>
</form>
<div data-newsletter-done role="status" hidden><div style="font: 600 30px/1.15 ${F_DISPLAY}; margin-bottom: 8px">${esc(I.comunidad.graciasTitulo)}</div><p style="margin: 0">${fmt(I.comunidad.graciasTexto)}</p></div>
</div>
</div>
</section>
</main>

` +
    end()
  );
}

function templatePreview(printable = false) {
  const T = C.plantilla;
  return `<div ${printable ? 'class="pk-sheet"' : `role="img" aria-label="Vista previa de la plantilla ${esc(T.titulo)}"`} style="background: #ffffff; border-radius: 22px; padding: 30px; color: #16283b; ${printable ? '' : 'transform: rotate(-1.5deg); '}box-shadow: 0 18px 40px #16283b22; display: flex; flex-direction: column; gap: 14px">
<div style="font-size: 26px; font-weight: 850; letter-spacing: -1px; line-height: 1">dica <i style="font: italic 700 28px Poppins, 'Helvetica Neue', Arial, sans-serif">kultur</i><b style="color: #d9aa00">✳</b></div>
<div style="font: 600 26px/1.2 ${F_DISPLAY}">${esc(T.titulo)}</div>
<div style="font-size: 14px; display: flex; gap: 8px; align-items: flex-end">Semana del <span style="flex: 1; border-bottom: 1px solid #86adce; height: 18px"></span></div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px">
<strong style="font-size: 14px">${esc(T.seccion1)}</strong>
${[1, 2, 3].map((n) => `<div style="display: flex; gap: 8px; align-items: flex-end; font-size: 14px">${n}. <span style="flex: 1; border-bottom: 1px solid #cad7e4; height: 16px"></span></div>`).join('\n')}
</div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px"><strong style="font-size: 14px">${esc(T.seccion2)}</strong><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>${printable ? '<span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>' : ''}</div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px"><strong style="font-size: 14px">${esc(T.seccion3)}</strong><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>${printable ? '<span style="border-bottom: 1px solid #cad7e4; height: 16px"></span><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>' : ''}</div>
</div>`;
}

function pagePlantilla() {
  const T = C.plantilla;
  return (
    head({ title: `Plantilla gratis: ${T.titulo}`, description: C.inicio.gratis.texto, path: '/plantilla/' }) +
    header('') +
    `<style>@media print{.pk>*:not(main),.pk main>section>div>:not(.pk-sheet){display:none!important}.pk main section{padding:0!important;background:#fff!important}.pk-sheet{box-shadow:none!important}@page{margin:14mm}}</style>
<main id="contenido">
<section style="padding: 45px clamp(20px, 3vw, 40px) 75px; background: #daeafb">
<div style="max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px">
<nav aria-label="Ruta" style="font-size: 14px; color: #405a78; display: flex; gap: 8px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><span aria-current="page">Plantilla gratis</span></nav>
<div>
${eyebrow(T.etiqueta, '#2c5a88')}
<h1 style="font: 700 clamp(36px, 4vw, 56px)/1.1 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 12px">${esc(T.titulo)}</h1>
<p style="margin: 0 0 18px; font-size: 18px">${fmt(T.texto)}</p>
<div style="display: flex; flex-wrap: wrap; gap: 12px">
<button type="button" class="pk-btn" data-print>${esc(T.boton)}</button>
${T.pdf ? `<a href="${esc(T.pdf)}" class="pk-pill" download target="_blank" rel="noopener">Descargar PDF ↓</a>` : ''}
</div>
</div>
${templatePreview(true)}
</div>
</section>
</main>
` +
    end()
  );
}

function pageTienda() {
  const T = C.tienda;
  const cats = ['Todos', ...new Set(productos.map((p) => p.categoria).filter(Boolean))];
  return (
    head({ title: T.titulo, description: T.seo.descripcion, path: '/tienda/' }) +
    header('tienda') +
    `<main id="contenido" class="pk-shop">
<section style="background: var(--fondo-4); color: #ffffff; padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto">
<nav aria-label="Ruta" style="font-size: 14px; color: #cad9e8; display: flex; gap: 8px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><span aria-current="page">${esc(T.titulo)}</span></nav>
<h1 style="font: 700 clamp(48px, 6vw, 80px)/1.05 ${F_DISPLAY}; letter-spacing: -2px; margin: 14px 0 12px">${esc(T.titulo)} <span style="color: #ffcd05">✳</span></h1>
<p style="max-width: 700px; margin: 0; font-size: 19px; color: #d9e3f0">${fmt(T.intro)}</p>
</div>
</section>

<section id="buscar" aria-label="Recursos" style="padding: 45px clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; margin-bottom: 14px">
<div style="flex: 1 1 280px; display: flex; flex-direction: column; gap: 6px">
<label for="pk-q" style="font-weight: 750; font-size: 14px">${esc(T.buscarEtiqueta)}</label>
<input id="pk-q" type="search" data-shop-query placeholder="${esc(T.buscarEjemplo)}" style="padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #142538">
</div>
<div role="group" aria-label="Filtrar por tema" style="display: flex; flex-wrap: wrap; gap: 8px">
${cats.map((c, i) => `<button type="button" class="pk-pill pk-chip" data-cat-filter="${esc(c)}" aria-pressed="${i === 0}">${esc(c)}</button>`).join('\n')}
</div>
</div>
<p aria-live="polite" data-shop-count style="margin: 0 0 26px; font-size: 14px; color: #5d7087">${productos.length} recursos</p>
<div data-shop-grid style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${productos.map((p) => productTile(p, { heading: 'h2' })).join('\n')}
</div>
<div data-shop-empty hidden style="background: #edf3f7; border: 1px solid #d6e0ea; border-radius: 18px; padding: 30px; display: flex; flex-direction: column; align-items: flex-start; gap: 12px">
<div style="font: 600 28px/1.2 ${F_DISPLAY}">${esc(T.sinResultadosTitulo)}</div>
<p style="margin: 0; color: #5d7087">${fmt(T.sinResultadosTexto)}</p>
<button type="button" class="pk-btn" data-shop-reset>Ver todos los recursos</button>
</div>
</div>
</section>
${
  paquetes.length
    ? `
<section id="paquetes" aria-labelledby="pk-packs" style="padding: 75px clamp(20px, 3vw, 40px); background: #f4fac8">
<div style="max-width: 1220px; margin: 0 auto">
${eyebrow(T.paquetesEtiqueta, '#4f5d14')}
<h2 id="pk-packs" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 10px">${fmt(T.paquetesTitulo)}</h2>
<p style="margin: 0 0 26px; color: #3e4f66; font-size: 18px">${fmt(T.paquetesIntro)}</p>
${grid(
  300,
  22,
  paquetes
    .map(
      (pk) => `<div id="${pk.id}" style="background: #ffffff; border-radius: 18px; padding: 26px; display: flex; flex-direction: column; gap: 14px">
<h3 style="margin: 0; font: 600 28px/1.2 ${F_DISPLAY}">${esc(pk.nombre)}</h3>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 15px">
${pk.incluye.map((s) => `<li style="display: flex; justify-content: space-between; gap: 8px"><a href="${productUrl(bySlug[s])}" class="pk-name"><span>${esc(bySlug[s].nombre)}</span></a><span style="color: #5d7087">${eur(bySlug[s].precio)}</span></li>`).join('\n')}
</ul>
<div style="background: #fff0aa; border-radius: 12px; padding: 12px 16px; margin-top: auto"><span style="font-size: 14px; color: #5c4a00">Por separado <s>${eur(packSum(pk))}</s></span><div style="font-size: 23px; font-weight: 850">${pk.precio == null || pk.precio === '' ? '[PRECIO DEL PAQUETE]' : eur(pk.precio)}</div></div>
${cartBtn(pk.id, pk.nombre).replace('class="pk-btn', 'style="align-self: flex-start" class="pk-btn')}
</div>`
    )
    .join('\n')
)}
<p style="margin: 26px 0 0; font-size: 15px; color: #3e4f66">${fmt(T.notaFinal).replace(/class="pk-u"/g, 'class="pk-u" style="color: #142538"')}</p>
</div>
</section>`
    : ''
}
</main>

` +
    end()
  );
}

const faqHtml = (list) =>
  list
    .map(
      (f, i) =>
        `<details style="border-top: 1px solid #d5dbe0${i === list.length - 1 ? '; border-bottom: 1px solid #d5dbe0' : ''}"><summary>${esc(f.pregunta)}</summary><p style="margin: 0 0 18px; color: #5d7087">${fmt(f.respuesta)}</p></details>`
    )
    .join('\n');

function pageProducto(p) {
  const PR = C.producto;
  const related = (p.relacionados || []).map((s) => bySlug[s]).filter(Boolean);
  const galeria = (p.galeria || []).filter(Boolean);
  const thumbs = [
    ['Vista interior 1', '#e8eff5', '#405a78'],
    ['Vista interior 2', '#f4fac8', '#4f5d14'],
    ['Vista interior 3', '#daeafb', '#2c5a88'],
  ];
  const lista = (p.incluye || []).filter(Boolean);
  return (
    head({ title: p.nombre, description: `${p.descripcion} ${p.paraQuien || ''}`.trim(), path: productUrl(p), image: p.imagen }) +
    header('tienda') +
    `<main id="contenido">
<section style="padding: 30px clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto">
<nav aria-label="Ruta" style="font-size: 14px; color: #5d7087; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 30px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><a href="/tienda/" class="pk-u" style="font-weight: 500">Tienda</a><span aria-hidden="true">/</span><span aria-current="page">${esc(p.nombre)}</span></nav>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 45px; align-items: start">
<div style="display: flex; flex-direction: column; gap: 13px">
<div style="position: relative">
<img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" data-main-img style="display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 22px">
<div aria-hidden="true" style="position: absolute; right: -10px; top: -14px; background: #ffcd05; color: #16283b; border-radius: 50%; width: 72px; height: 72px; display: grid; place-items: center; transform: rotate(12deg); font-size: 38px">✳</div>
</div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 13px">
${
  galeria.length
    ? galeria
        .slice(0, 6)
        .map((g, i) => `<button type="button" data-thumb="${esc(g)}" aria-label="Ver imagen ${i + 1}" style="padding: 0; border: 0; background: none; cursor: zoom-in"><img src="${esc(g)}" alt="" loading="lazy" style="display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 14px"></button>`)
        .join('\n')
    : thumbs.map(([t, bg, c]) => `<div style="width: 100%; aspect-ratio: 4 / 3; border-radius: 14px; background: ${bg}; color: ${c}; display: flex; align-items: center; justify-content: center; font-size: 13px; text-align: center">${t}</div>`).join('\n')
}
</div>
</div>
<div style="background: #e8eff5; border: 1px solid #cad7e4; border-radius: 26px; padding: clamp(26px, 3vw, 36px); display: flex; flex-direction: column; gap: 14px">
${kicker(`${p.categoria} · Digital`)}
<h1 style="margin: 0; font: 700 clamp(40px, 4vw, 54px)/1.05 ${F_DISPLAY}; letter-spacing: -2px">${esc(p.nombre)}</h1>
<p style="margin: 0; font-size: 19px">${fmt(p.descripcion)}</p>
<div style="font-size: 32px; font-weight: 850">${eur(p.precio)}</div>
<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 14px">
<div role="group" aria-label="Cantidad" style="display: flex; align-items: center; gap: 6px; background: #fcfbf6; border-radius: 100px; padding: 4px">
<button type="button" class="pk-step" aria-label="Reducir cantidad" data-qty-dec>−</button>
<span aria-live="polite" data-qty style="min-width: 36px; text-align: center; font-weight: 850; font-size: 18px">1</span>
<button type="button" class="pk-step" aria-label="Aumentar cantidad" data-qty-inc>+</button>
</div>
<button type="button" class="pk-btn pk-cart-add pk-cart-big" style="flex: 1 1 200px; min-height: 54px" data-add="${p.slug}" data-add-qty data-added-msg aria-label="Añadir ${esc(p.nombre)} a mi bolsa" title="Añadir a mi bolsa">${CART_PLUS}</button>
</div>
<p role="status" data-added hidden style="margin: 0; background: #ffcd05; color: #16283b; padding: 10px 16px; border-radius: 14px; font-weight: 750">Añadido a tu bolsa ✓ <a href="/tienda/" class="pk-u">Seguir explorando</a></p>
<dl style="margin: 6px 0 0; display: grid; grid-template-columns: max-content 1fr; gap: 8px 24px; background: #fcfbf6; border-radius: 16px; padding: 16px 18px; font-size: 15px">
<dt style="color: #5d7087">Formato</dt><dd style="margin: 0">${esc(p.formato || '[PDF / plantilla digital]')}</dd>
<dt style="color: #5d7087">Entrega</dt><dd style="margin: 0">${esc(p.entrega || '[Cómo y cuándo se recibe]')}</dd>
<dt style="color: #5d7087">Idioma</dt><dd style="margin: 0">${esc(p.idioma || 'Español')}</dd>
</dl>
${config.tiendaDemo ? '<p style="margin: 0; font-size: 13px; color: #405a78">Demostración: no se realizan pagos ni pedidos reales.</p>' : ''}
</div>
</div>
</div>
</section>

<section aria-label="Detalles del recurso" style="background: var(--fondo-5); color: #fcfbf6; padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 40px">
<div>
${eyebrow(PR.incluyeEtiqueta, '#86adce')}
<h2 style="font: 700 clamp(32px, 3.4vw, 46px)/1.15 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 20px">${fmt(p.incluyeTitulo)}</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 14px">
${lista.map((t, i) => `<li style="display: flex; gap: 16px; align-items: center"><span style="width: 44px; height: 44px; border-radius: 50%; background: #ffcd05; color: #16283b; display: grid; place-items: center; font-weight: 850; flex: none">${i + 1}</span>${fmt(t)}</li>`).join('\n')}
</ul>
</div>
<div style="background: #f4fac8; color: #16283b; border-radius: 22px; padding: 30px; align-self: center">
${eyebrow(PR.paraQuienEtiqueta, '#4f5d14')}
<p style="margin: 10px 0 18px; font: italic 500 22px/1.45 Montserrat, 'Helvetica Neue', Arial, sans-serif">${fmt(p.paraQuien)}</p>
<a href="/plantilla/" class="pk-pill">${esc(PR.botonGratis)}</a>
</div>
</div>
</section>

<section aria-labelledby="pk-faq" style="padding: 75px clamp(20px, 3vw, 40px)">
<div class="pk-faq" style="max-width: 820px; margin: 0 auto">
${eyebrow(PR.faqEtiqueta)}
<h2 id="pk-faq" style="font: 700 clamp(36px, 4vw, 56px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 20px">${fmt(PR.faqTitulo)}</h2>
${faqHtml(PR.faq)}
</div>
</section>
${
  related.length
    ? `
<section aria-labelledby="pk-related" style="padding: 75px clamp(20px, 3vw, 40px); background: #daeafb">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 20px; margin-bottom: 26px">
<h2 id="pk-related" style="font: 700 clamp(34px, 3.6vw, 52px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 0">${fmt(PR.relacionadosTitulo)}</h2>
<a href="/tienda/" class="pk-pill">Ver todos ↗</a>
</div>
${grid(300, 22, related.map((r) => productTile(r, { compact: true })).join('\n'))}
</div>
</section>`
    : ''
}
</main>

` +
    end()
  );
}

function simplePage({ path, title, eyebrowText, body, description }) {
  return (
    head({ title, description, path }) +
    header('') +
    `<main id="contenido">
<section style="background: var(--fondo-6); color: #ffffff; padding: 60px clamp(20px, 3vw, 40px)">
<div style="max-width: 820px; margin: 0 auto">
${eyebrow(eyebrowText, '#86adce')}
<h1 style="font: 700 clamp(40px, 5vw, 64px)/1.05 ${F_DISPLAY}; letter-spacing: -2px; margin: 12px 0 0">${esc(title)}</h1>
</div>
</section>
<section style="padding: 45px clamp(20px, 3vw, 40px) 75px">
<div class="pk-prose pk-faq" style="max-width: 820px; margin: 0 auto">
${body}
</div>
</section>
</main>
` +
    end()
  );
}

function pageAyuda() {
  const A = C.ayuda;
  return simplePage({
    path: '/ayuda/',
    title: A.titulo,
    eyebrowText: A.etiqueta,
    description: A.descripcion,
    body: `<h2 id="entrega">Entrega digital</h2>${md(A.entrega)}
<h2 id="preguntas">Preguntas frecuentes</h2>
${faqHtml(C.producto.faq)}
<h2 id="escribenos">Contacto</h2><p>${config.email ? `Escríbenos a <a class="pk-u" href="mailto:${esc(config.email)}">${esc(config.email)}</a>.` : '[Correo de contacto]'}</p>`,
  });
}

function pageGracias() {
  const mail = config.email ? ` a <a class="pk-u" href="mailto:${esc(config.email)}">${esc(config.email)}</a>` : '';
  return (
    head({ title: 'Gracias por tu compra', description: 'Descarga tus recursos de dica kultur.', path: '/gracias/' }).replace('<meta name="description"', '<meta name="robots" content="noindex">\n<meta name="description"') +
    header('') +
    `<main id="contenido">
<section style="background: var(--fondo-7); color: #ffffff; padding: 60px clamp(20px, 3vw, 40px)">
<div style="max-width: 820px; margin: 0 auto">
${eyebrow('Tu pedido', '#86adce')}
<h1 style="font: 700 clamp(40px, 5vw, 64px)/1.05 ${F_DISPLAY}; letter-spacing: -2px; margin: 12px 0 0">¡Gracias! <span style="color: #ffcd05">✳</span></h1>
</div>
</section>
<section style="padding: 45px clamp(20px, 3vw, 40px) 75px">
<div data-gracias style="max-width: 820px; margin: 0 auto">
<div data-estado="cargando"><p style="font-size: 18px">Estamos confirmando tu pago…</p></div>
<div data-estado="ok" hidden>
<p style="font-size: 18px; margin-top: 0">Tu pago se completó. Enviamos el recibo a <strong data-gracias-email>tu correo</strong>.</p>
<h2 style="font: 700 28px/1.2 ${F_DISPLAY}; margin: 30px 0 10px">Tus descargas</h2>
<ul data-gracias-lista style="list-style: none; margin: 0; padding: 0"></ul>
<p style="color: #5d7087; font-size: 14px; margin-top: 20px">Guarda tus archivos ahora. Si tienes cualquier problema, escríbenos${mail}.</p>
</div>
<div data-estado="pendiente" hidden><p style="font-size: 18px">Tu pago todavía se está procesando. Recibirás un correo cuando se confirme.</p></div>
<div data-estado="error" hidden><p style="font-size: 18px">No pudimos mostrar tu pedido. Si ya pagaste, revisa tu correo o escríbenos${mail}.</p></div>
<div style="display: flex; gap: 12px; flex-wrap: wrap; margin-top: 30px"><a href="/tienda/" class="pk-pill">Volver a la tienda</a></div>
</div>
</section>
</main>
` +
    end()
  );
}

function page404() {
  return simplePage({
    path: '/404.html',
    title: 'Página no encontrada',
    eyebrowText: 'Error 404',
    description: 'Esta página no existe.',
    body: `<p style="font-size: 18px">La página que buscas no existe o cambió de lugar.</p><div style="display: flex; gap: 12px; flex-wrap: wrap"><a href="/" class="pk-btn">Volver al inicio</a><a href="/tienda/" class="pk-pill">Ir a la tienda</a></div>`,
  });
}

// ---------- escribir ----------

function write(path, html) {
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT);
cpSync('assets', join(OUT, 'assets'), { recursive: true });
cpSync('static', OUT, { recursive: true });

// catálogo para la bolsa (productos + paquetes)
const catalog = {};
for (const p of productos) catalog[p.slug] = { name: p.nombre, price: p.precio === '' ? null : p.precio, url: productUrl(p) };
for (const pk of paquetes) catalog[pk.id] = { name: pk.nombre, price: pk.precio === '' ? null : pk.precio, url: `/tienda/#${pk.id}` };
writeFileSync(join(OUT, 'assets/catalog.json'), JSON.stringify(catalog));

// versión publicada desde el panel (el panel la consulta para saber cuándo está lista la web)
const publicacion = existsSync('data/publicacion.json') ? readJson('data/publicacion.json') : { version: null };
writeFileSync(join(OUT, 'assets/version.json'), JSON.stringify(publicacion));

// copia completa del contenido (sirve para cargar la base de datos del panel la primera vez)
const strip = (o, k) => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
writeFileSync(
  join(OUT, 'assets/contenido.json'),
  JSON.stringify({
    config,
    paginas: C,
    productos: Object.fromEntries(todosProductos.map((p) => [p.slug, strip(p, 'slug')])),
    paquetes: Object.fromEntries(todosPaquetes.map((p) => [p.id, strip(p, 'id')])),
  })
);

write('index.html', pageInicio());
write('tienda/index.html', pageTienda());
write('plantilla/index.html', pagePlantilla());
write('ayuda/index.html', pageAyuda());
write('404.html', page404());
write('gracias/index.html', pageGracias());
for (const p of productos) write(`producto/${p.slug}/index.html`, pageProducto(p));
for (const l of legal) write(`legal/${l.slug}/index.html`, simplePage({ path: `/legal/${l.slug}/`, title: l.titulo, eyebrowText: 'Legal', description: l.descripcion, body: md(l.texto) }));

const urls = ['/', '/tienda/', '/plantilla/', '/ayuda/', ...productos.map(productUrl), ...legal.map((l) => `/legal/${l.slug}/`)];
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE_URL}${u}</loc></url>`).join('\n')}\n</urlset>\n`
);
console.log(`Sitio generado en ${OUT}/ (${urls.length + 1} páginas)`);
