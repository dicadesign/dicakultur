// Genera el sitio estático de dica kultur en la carpeta _site/.
// Uso: node build.mjs   (sin dependencias)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = '_site';
const SITE_URL = 'https://dicakultur.com';
const data = JSON.parse(readFileSync('data/productos.json', 'utf8'));
const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const bySlug = Object.fromEntries(data.productos.map((p) => [p.slug, p]));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => (n == null ? '[PRECIO]' : `${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')} €`);
const productUrl = (p) => `/producto/${p.slug}/`;
const CART_PLUS = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="20" r="1.5"></circle><circle cx="17.5" cy="20" r="1.5"></circle><path d="M2.5 3.5h2.6l2.3 11a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L20.5 7.5H6.2"></path></svg><span aria-hidden="true" class="pk-plus">+</span>';
const cartBtn = (id, label, extra = '') =>
  `<button type="button" class="pk-btn pk-cart-add${extra}" data-add="${id}" aria-label="Añadir ${esc(label)} a la bolsa" title="Añadir a la bolsa">${CART_PLUS}</button>`;

const F_DISPLAY = "Poppins, 'Helvetica Neue', Arial, sans-serif";
const eyebrow = (text, color = '#356a9d') =>
  `<span style="font-size: 12px; letter-spacing: 3px; text-transform: uppercase; font-weight: 750; color: ${color}">${text}</span>`;
const kicker = (text) =>
  `<span style="font-size: 12px; font-weight: 800; letter-spacing: 1.3px; text-transform: uppercase; color: #356a9d">${text}</span>`;

// ---------- piezas comunes ----------

function head({ title, description, path, image = '/assets/img/maria-andrea-hero.webp' }) {
  const full = title ? `${title} · dica kultur` : 'dica kultur · Aprende. Mejora. Vive.';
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
<meta property="og:image" content="${SITE_URL}${image}">
<meta property="og:locale" content="es_ES">
<meta name="theme-color" content="#0f2f62">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/poppins-700-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/montserrat-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/styles.css">
<script>window.DK_CONFIG=${JSON.stringify(config)};</script>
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
  return `<div style="background: #ffcd05; color: #10294e; text-align: center; padding: 6px 16px; font-size: 12px; letter-spacing: 1px; font-weight: 800">✳ APRENDE · MEJORA · VIVE ✳</div>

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
<button type="button" class="pk-pill" data-bag-open aria-label="Bolsa de compra: 0 artículos" style="position: relative; width: 46px; padding: 0"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="20" r="1.5"></circle><circle cx="17.5" cy="20" r="1.5"></circle><path d="M2.5 3.5h2.6l2.3 11a1.5 1.5 0 0 0 1.5 1.2h8.3a1.5 1.5 0 0 0 1.5-1.1L20.5 7.5H6.2"></path></svg><span data-bag-count aria-hidden="true" style="position: absolute; top: -6px; right: -8px; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; background: #ffcd05; color: #0f2f62; font-size: 12px; line-height: 22px; font-weight: 800; text-align: center">0</span></button>
</div>
</div>
<form id="pk-searchbar" action="/tienda/" method="get" role="search" hidden style="max-width: 1220px; margin: 13px auto 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px">
<label for="pk-search" style="font-weight: 750; font-size: 14px">Buscar en dica kultur</label>
<input id="pk-search" name="q" type="search" placeholder="Recursos, artículos, videos…" style="flex: 1 1 280px; padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #10294e">
<div style="display: flex; flex-wrap: wrap; gap: 8px; font-size: 14px; color: #5d7087"><span>Populares:</span><a href="/tienda/?q=planner" class="pk-u" style="color: #10294e">Planner</a><a href="/tienda/?q=h%C3%A1bitos" class="pk-u" style="color: #10294e">Hábitos</a><a href="/tienda/?q=finanzas" class="pk-u" style="color: #10294e">Finanzas</a></div>
</form>
</header>
`;
}

function footer() {
  const col = (label, links, id = '') =>
    `<nav${id ? ` id="${id}"` : ''} aria-label="${label}" style="display: flex; flex-direction: column; gap: 6px; font-size: 15px"><strong style="color: #ffcd05; font-size: 12px; letter-spacing: 2px; text-transform: uppercase">${label}</strong>${links
      .map(([h, t]) => `<a href="${h}">${t}</a>`)
      .join('')}</nav>`;
  const contact = config.email ? `mailto:${config.email}` : '/#contacto';
  return `<footer id="footer" class="pk-foot" style="padding: 50px clamp(20px, 3vw, 40px) 30px; background: #09234a; color: #ffffff">
<div style="max-width: 1220px; margin: 0 auto; display: flex; flex-direction: column; gap: 30px">
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr)); gap: 30px">
<div>
<div class="pk-logo">dica <i>kultur</i><b>✳</b></div>
<p style="margin: 12px 0 0; color: #cad9e8">Aprende. Mejora. Vive.</p>
</div>
${col('Tienda', [['/tienda/', 'Todos los recursos'], ['/tienda/#paquetes', 'Paquetes'], ['/#gratis', 'Plantilla gratis']])}
${col('Aprende', [['/#aprende', 'Artículos y videos'], ['/#finder', 'Encuentra tu camino'], ['/#historia', 'Sobre mí']])}
${col('Ayuda', [[contact, 'Contacto'], ['/ayuda/#entrega', 'Entrega digital'], ['/ayuda/#preguntas', 'Preguntas frecuentes']], 'contacto')}
${col('Legal', [['/legal/aviso-legal/', 'Aviso legal'], ['/legal/privacidad/', 'Privacidad'], ['/legal/condiciones/', 'Condiciones de venta'], ['/legal/desistimiento/', 'Derecho de desistimiento']])}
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
<p data-bag-empty style="margin: 0; color: #5d7087">Tu bolsa está vacía. <a href="/tienda/" class="pk-u" style="color: #10294e">Explora la tienda</a>.</p>
<div data-bag-summary style="display: flex; justify-content: space-between; align-items: center; font-size: 20px; font-weight: 850; border-top: 1px solid #dbe1e6; padding-top: 14px"><span>Total</span><span data-bag-total>0 €</span></div>
<button type="button" class="pk-btn" data-checkout style="min-height: 54px">Finalizar compra</button>
<p data-checkout-note style="margin: 0; font-size: 13px; color: #405a78"></p>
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
<a href="${productUrl(p)}" tabindex="-1" aria-hidden="true" style="display: block"><img src="${p.imagen}" alt="" loading="lazy" width="336" height="190" style="display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover"></a>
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

const packSum = (pk) => pk.incluye.reduce((s, id) => s + bySlug[id].precio, 0);

// ---------- páginas ----------

function pageInicio() {
  const destacados = ['planner-semanal', 'habitos-que-funcionan', 'tu-dinero-con-claridad'].map((s) => bySlug[s]);
  const goals = [
    ['◷', 'Mi tiempo', 'Planifica tu semana con intención.', '#e8eff5', '#cad7e4', '/tienda/?cat=Productividad'],
    ['✳', 'Mis hábitos', 'Menos motivación. Más constancia.', '#f4fac8', '#dfe8a8', '/tienda/?cat=Mentalidad'],
    ['€', 'Mi dinero', 'Un sistema sencillo para tomar el control.', '#fff0aa', '#f0d96a', '/tienda/?cat=Finanzas'],
    ['↗', 'Mi visión', 'Ideas prácticas, sin idealizaciones.', '#daeafb', '#b9d3ef', '/tienda/?cat=Alemania'],
  ];
  const recs = data.recomendador.map((r) => {
    const p = bySlug[r.producto];
    return { id: r.id, label: r.etiqueta, name: p.nombre, desc: p.descripcion, price: eur(p.precio), reason: r.razon, slug: p.slug, url: productUrl(p) };
  });
  const r0 = recs[0];
  const marquee = 'aprende ✳ mejora ✳ vive ✳ productividad ✳ hábitos ✳ finanzas ✳ cultura alemana ✳ aprende ✳ mejora ✳ vive ✳ productividad ✳ hábitos ✳ finanzas ✳ cultura alemana ✳';
  const article = (img, alt, type, title, rel, href) => `<article class="pk-tile">
<img src="${img}" alt="${alt}" loading="lazy" style="display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover">
<div style="padding: 21px; display: flex; flex-direction: column; gap: 6px">
${kicker(type)}
<h3 style="margin: 0; font: 600 26px/1.2 ${F_DISPLAY}">${title}</h3>
<div style="margin-top: 10px; background: #e8eff5; border-radius: 12px; padding: 10px 14px; font-size: 14px">Recurso relacionado: <a href="${href}" class="pk-u">${rel}</a></div>
</div>
</article>`;
  const social = Object.entries(config.redes)
    .map(([name, url]) => `<a href="${url || '#comunidad'}" class="pk-pill pk-small"${url ? ' target="_blank" rel="noopener"' : ''}>${name}</a>`)
    .join('\n');
  return (
    head({ title: '', description: 'Ideas útiles para organizar tu tiempo, entender tu dinero y construir una vida con más intención. Estructura alemana. Alma latina.', path: '/' }) +
    header('inicio') +
    `<main id="contenido">
<section style="background: linear-gradient(110deg, #0f2f62, #0b203f); color: #fcfbf6; overflow: hidden">
<div style="max-width: 1220px; margin: 0 auto; min-height: 590px; padding: 75px clamp(20px, 3vw, 25px); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 45px; align-items: center">
<div>
${eyebrow('Estructura alemana. Alma latina.', '#86adce')}
<h1 style="font: 700 clamp(56px, 6.1vw, 94px)/1.01 ${F_DISPLAY}; letter-spacing: -3px; margin: 17px 0 25px">Aprende.<br><em style="color: #ffcd05">Mejora.</em><br>Vive.</h1>
<p style="max-width: 530px; font-size: 19px; color: #d9e3f0; margin: 0">Ideas útiles para organizar tu tiempo, entender tu dinero y construir una vida con más intención. Sin promesas vacías.</p>
<div style="display: flex; gap: 12px; flex-wrap: wrap; margin-top: 28px">
<a href="#finder" class="pk-btn">Encuentra tu camino ✳</a>
<a href="/tienda/" class="pk-pill pk-light">Explorar la tienda ↗</a>
</div>
</div>
<div style="position: relative; min-height: 470px; border-radius: 200px 200px 22px 22px; background: #1a4777; overflow: hidden">
<img src="/assets/img/maria-andrea-hero.webp" alt="María Andrea, creadora de dica kultur" width="900" height="900" fetchpriority="high" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 25%">
<div aria-hidden="true" style="position: absolute; right: 18px; top: 22px; background: #ffcd05; color: #0f2f62; border-radius: 50%; width: 81px; height: 81px; display: grid; place-items: center; transform: rotate(12deg); font-size: 45px">✳</div>
</div>
</div>
</section>

<section aria-labelledby="pk-goals" style="padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto">
${eyebrow('Empieza por lo que necesitas')}
<h2 id="pk-goals" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 26px">¿Qué quieres mejorar hoy?</h2>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); gap: 13px">
${goals
  .map(
    ([icon, t, d, bg, bd, href]) => `<a href="${href}" class="pk-goal" style="display: flex; flex-direction: column; justify-content: flex-start; gap: 34px; border-radius: 18px; padding: 25px; min-height: 190px; background: ${bg}; border: 1px solid ${bd}">
<span aria-hidden="true" style="font-size: 26px">${icon}</span>
<span><strong style="display: block; font: 600 30px/1.15 ${F_DISPLAY}">${t} ↗</strong><span style="font-size: 15px; color: #405a78">${d}</span></span>
</a>`
  )
  .join('\n')}
</div>
</div>
</section>

<section id="finder" class="pk-finder" aria-labelledby="pk-finder" style="padding: 0 clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto; background: #153b72; border-radius: 26px; padding: clamp(28px, 4vw, 48px); color: #ffffff; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 32px 48px; align-items: center">
<div>
${eyebrow('Una experiencia personal', '#86adce')}
<h2 id="pk-finder" style="font: 700 clamp(34px, 3.6vw, 52px)/1.1 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 14px">¿Qué recurso va contigo?</h2>
<p style="margin: 0 0 20px; color: #d9e3f0">Elige tu prioridad. Tu siguiente paso comienza aquí.</p>
<div role="group" aria-label="Elige tu prioridad" style="display: flex; flex-wrap: wrap; gap: 10px">
${recs.map((r, i) => `<button type="button" class="pk-pill pk-chip" data-goal="${r.id}" aria-pressed="${i === 0}">${r.label}</button>`).join('\n')}
</div>
<p style="margin: 20px 0 0; font-size: 14px; color: #d9e3f0">¿Prefieres empezar gratis? <a href="#gratis" class="pk-u" style="color: #ffffff">Descarga la plantilla</a></p>
</div>
<div aria-live="polite" style="background: #fcfbf6; color: #0f2f62; border-radius: 18px; padding: 28px; display: flex; flex-direction: column; gap: 12px">
${kicker('Tu recomendación')}
<div data-rec="name" style="font: 600 36px/1.1 ${F_DISPLAY}; letter-spacing: -0.5px">${r0.name}</div>
<p data-rec="desc" style="margin: 0; font-size: 17px">${r0.desc}</p>
<p style="margin: 0; background: #f4fac8; border-radius: 12px; padding: 12px 16px; font-size: 15px"><strong>Por qué:</strong> <span data-rec="reason">${r0.reason}</span></p>
<div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 6px">
<span data-rec="price" style="font-size: 26px; font-weight: 850">${r0.price}</span>
<div style="display: flex; flex-wrap: wrap; gap: 8px"><a data-rec="url" href="${r0.url}" class="pk-pill">Ver detalles</a><button type="button" class="pk-btn pk-cart-add" data-rec="add" data-add="${r0.slug}" aria-label="Añadir ${esc(r0.name)} a la bolsa" title="Añadir a la bolsa">${CART_PLUS}</button></div>
</div>
</div>
</div>
<script type="application/json" id="pk-recs">${JSON.stringify(recs)}</script>
</section>

<section aria-labelledby="pk-products" style="padding: 75px clamp(20px, 3vw, 40px); background: #ffffff; border-top: 1px solid #dbe1e6">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 20px; margin-bottom: 26px">
<div>
${eyebrow('Selección dica kultur')}
<h2 id="pk-products" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 0">Pequeñas herramientas.<br>Grandes cambios.</h2>
</div>
<a href="/tienda/" class="pk-pill">Ver todos ↗</a>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${destacados.map((p) => productTile(p)).join('\n')}
</div>

<div style="margin-top: 45px; background: #f4fac8; border-radius: 26px; padding: clamp(28px, 4vw, 45px)">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px 24px; margin-bottom: 24px">
<div>
${eyebrow('Paquetes de aprendizaje', '#4f5d14')}
<h3 style="font: 700 clamp(30px, 3vw, 42px)/1.15 ${F_DISPLAY}; letter-spacing: -0.5px; margin: 8px 0 6px">Juntos llegan más lejos.</h3>
<p style="margin: 0; color: #3e4f66">Recursos que se complementan, a mejor precio que por separado.</p>
</div>
<a href="/tienda/#paquetes" class="pk-pill">Ver paquetes ↗</a>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 13px">
${data.paquetes
  .map(
    (pk) => `<div style="background: #ffffff; border-radius: 18px; padding: 22px; display: flex; flex-direction: column; gap: 10px">
<div style="font: 600 24px/1.2 ${F_DISPLAY}">${pk.nombre}</div>
<div style="font-size: 15px; color: #5d7087">${pk.incluye.map((s) => bySlug[s].nombre).join(' + ')}</div>
<div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; border-top: 1px solid #dbe1e6; padding-top: 12px; margin-top: auto"><span><s style="color: #5d7087">${eur(packSum(pk))}</s> <strong>${eur(pk.precio)}</strong></span><a href="/tienda/#paquetes" class="pk-btn pk-small">Ver paquete</a></div>
</div>`
  )
  .join('\n')}
</div>
</div>
</div>
</section>

<div aria-hidden="true" style="background: #0f2f62; overflow: hidden; padding: 18px 0">
<div class="pk-marquee" style="display: flex; width: max-content; white-space: nowrap; font: italic 700 34px/1.2 ${F_DISPLAY}; color: #ffcd05">
<span style="padding-right: 40px">${marquee}</span>
<span style="padding-right: 40px">${marquee}</span>
</div>
</div>

<section id="gratis" aria-labelledby="pk-free" style="padding: 75px clamp(20px, 3vw, 40px); background: #daeafb">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(440px, 100%), 1fr)); gap: 45px; align-items: center">
<div>
${eyebrow('Gratis, para comenzar', '#2c5a88')}
<h2 id="pk-free" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 14px">Un buen primer paso no tiene por qué costar dinero.</h2>
<p style="margin: 0; max-width: 520px; font-size: 18px">La plantilla «Mi semana con intención» te ayuda a elegir tres prioridades, cuidar un hábito y anotar lo que aprendiste. Imprímela o guárdala como PDF.</p>
<div style="display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px">
<a href="/plantilla/" class="pk-btn">Abrir plantilla gratis ↗</a>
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
${eyebrow('Aprende gratis')}
<h2 id="pk-learn" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 0">Ideas para tu día a día</h2>
</div>
<a href="${config.redes.YouTube || '#aprende'}" class="pk-pill"${config.redes.YouTube ? ' target="_blank" rel="noopener"' : ''}>Ver todo el contenido ↗</a>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${article('/assets/img/mentalidad-alemana.webp', 'Video: La mentalidad alemana', 'Video', 'La mentalidad alemana', 'Mentalidad alemana aplicada · 29 €', '/producto/mentalidad-alemana-aplicada/')}
${article('/assets/img/exito-sobre-ruedas.webp', 'Video: Éxito sobre ruedas', 'Video', 'Éxito sobre ruedas', 'Tu plan de crecimiento · 22 €', '/producto/tu-plan-de-crecimiento/')}
${article('/assets/img/puerta-de-brandeburgo.webp', 'Puerta de Brandeburgo de noche', 'Artículo', '[Título del artículo]', '[Recurso] · [precio]', '/tienda/')}
</div>
</div>
</section>

<section id="historia" aria-labelledby="pk-story" style="background: #0f2f62; color: #fcfbf6">
<div style="max-width: 1220px; margin: 0 auto; padding: 75px clamp(20px, 3vw, 40px); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 40px; align-items: center">
<img src="/assets/img/maria-andrea-retrato.webp" alt="Retrato de María Andrea" loading="lazy" width="750" height="750" style="display: block; width: 100%; border-radius: 22px; aspect-ratio: 1 / 1; max-height: 490px; object-fit: cover">
<div>
${eyebrow('Por María Andrea', '#86adce')}
<h2 id="pk-story" style="font: 700 clamp(36px, 4vw, 58px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 16px">No necesitas otro gurú. Necesitas ideas que puedas aplicar.</h2>
<p style="margin: 0 0 20px; color: #cad9e8; font-size: 17px">dica kultur conecta la cultura alemana con el día a día de una comunidad latina curiosa, ambiciosa y práctica.</p>
<div style="background: #f4fac8; color: #0f2f62; padding: 22px 26px; border-radius: 18px; margin-bottom: 26px; font: italic 500 20px/1.45 Montserrat, 'Helvetica Neue', Arial, sans-serif">Hábitos, productividad, finanzas y cultura alemana, con ejemplos cotidianos y herramientas prácticas. Sin fórmulas mágicas.</div>
<a href="#historia" class="pk-btn">Conoce la historia ↗</a>
</div>
</div>
</section>

<section id="comunidad" aria-labelledby="pk-news" style="padding: 75px clamp(20px, 3vw, 40px); background: #e8eff5; border-top: 1px solid #cad7e4">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 32px 45px; align-items: center">
<div>
${eyebrow('Comunidad dica kultur')}
<h2 id="pk-news" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 18px">Sigue aprendiendo con nosotros ✳</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 17px">
${['Ideas prácticas en tu correo, [frecuencia].', 'Plantillas gratuitas antes que nadie.', 'Aviso de nuevos recursos y paquetes.']
  .map(
    (t, i) =>
      `<li style="display: flex; gap: 14px; align-items: center"><span style="width: 34px; height: 34px; border-radius: 50%; background: #0f2f62; color: #ffcd05; display: grid; place-items: center; font-weight: 850; flex: none">${i + 1}</span>${t}</li>`
  )
  .join('\n')}
</ul>
<div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px">
${social}
</div>
</div>
<div style="background: #ffffff; border: 1px solid #cad7e4; border-radius: 22px; padding: 30px">
<form data-newsletter style="display: flex; flex-direction: column; gap: 14px"${config.newsletterAction ? ` action="${esc(config.newsletterAction)}" method="post"` : ''}>
<div style="font: 600 30px/1.15 ${F_DISPLAY}">Newsletter</div>
<label for="pk-email" style="font-weight: 750; font-size: 14px">Tu correo electrónico</label>
<input id="pk-email" name="email" type="email" required autocomplete="email" placeholder="nombre@correo.com" style="padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #10294e">
<label style="display: flex; gap: 10px; align-items: flex-start; font-size: 14px; color: #5d7087; cursor: pointer">
<input type="checkbox" required style="width: 20px; height: 20px; margin: 2px 0 0; flex: none; accent-color: #0f2f62">
<span>Quiero recibir el newsletter de dica kultur. Puedo darme de baja cuando quiera. Más información en la <a href="/legal/privacidad/" class="pk-u" style="color: #10294e">política de privacidad</a>.</span>
</label>
<button type="submit" class="pk-btn" style="align-self: flex-start">Suscribirme ✳</button>
<p data-newsletter-error role="alert" hidden style="margin: 0; color: #c0392b; font-size: 14px"></p>
</form>
<div data-newsletter-done role="status" hidden><div style="font: 600 30px/1.15 ${F_DISPLAY}; margin-bottom: 8px">¡Gracias! ✳</div><p style="margin: 0">Revisa tu correo y confirma tu suscripción.</p></div>
</div>
</div>
</section>
</main>

` +
    end()
  );
}

function templatePreview(printable = false) {
  return `<div ${printable ? 'class="pk-sheet"' : 'role="img" aria-label="Vista previa de la plantilla Mi semana con intención"'} style="background: #ffffff; border-radius: 22px; padding: 30px; color: #0f2f62; ${printable ? '' : 'transform: rotate(-1.5deg); '}box-shadow: 0 18px 40px #0f2f6222; display: flex; flex-direction: column; gap: 14px">
<div style="font-size: 26px; font-weight: 850; letter-spacing: -1px; line-height: 1">dica <i style="font: italic 700 28px Poppins, 'Helvetica Neue', Arial, sans-serif">kultur</i><b style="color: #d9aa00">✳</b></div>
<div style="font: 600 26px/1.2 ${F_DISPLAY}">Mi semana con intención</div>
<div style="font-size: 14px; display: flex; gap: 8px; align-items: flex-end">Semana del <span style="flex: 1; border-bottom: 1px solid #86adce; height: 18px"></span></div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px">
<strong style="font-size: 14px">Mis tres prioridades</strong>
${[1, 2, 3].map((n) => `<div style="display: flex; gap: 8px; align-items: flex-end; font-size: 14px">${n}. <span style="flex: 1; border-bottom: 1px solid #cad7e4; height: 16px"></span></div>`).join('\n')}
</div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px"><strong style="font-size: 14px">Un hábito que quiero cuidar</strong><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>${printable ? '<span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>' : ''}</div>
<div style="border: 1px solid #86adce; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: ${printable ? 28 : 12}px"><strong style="font-size: 14px">¿Qué aprendí esta semana?</strong><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>${printable ? '<span style="border-bottom: 1px solid #cad7e4; height: 16px"></span><span style="border-bottom: 1px solid #cad7e4; height: 16px"></span>' : ''}</div>
</div>`;
}

function pagePlantilla() {
  return (
    head({ title: 'Plantilla gratis: Mi semana con intención', description: 'Plantilla gratuita para elegir tres prioridades, cuidar un hábito y anotar lo que aprendiste. Imprímela o guárdala como PDF.', path: '/plantilla/' }) +
    header('') +
    `<style>@media print{.pk>*:not(main),.pk main>section>div>:not(.pk-sheet){display:none!important}.pk main section{padding:0!important;background:#fff!important}.pk-sheet{box-shadow:none!important}@page{margin:14mm}}</style>
<main id="contenido">
<section style="padding: 45px clamp(20px, 3vw, 40px) 75px; background: #daeafb">
<div style="max-width: 720px; margin: 0 auto; display: flex; flex-direction: column; gap: 24px">
<nav aria-label="Ruta" style="font-size: 14px; color: #405a78; display: flex; gap: 8px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><span aria-current="page">Plantilla gratis</span></nav>
<div>
${eyebrow('Gratis, para comenzar', '#2c5a88')}
<h1 style="font: 700 clamp(36px, 4vw, 56px)/1.1 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 12px">Mi semana con intención</h1>
<p style="margin: 0 0 18px; font-size: 18px">Imprímela o guárdala como PDF (en el diálogo de impresión, elige «Guardar como PDF»).</p>
<button type="button" class="pk-btn" data-print>Imprimir o guardar como PDF ↓</button>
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
  const cats = ['Todos', 'Productividad', 'Mentalidad', 'Finanzas', 'Alemania'];
  return (
    head({ title: 'Tienda', description: 'Pequeñas herramientas digitales para tu tiempo, tus hábitos, tu dinero y tu visión.', path: '/tienda/' }) +
    header('tienda') +
    `<main id="contenido" class="pk-shop">
<section style="background: #0f2f62; color: #ffffff; padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto">
<nav aria-label="Ruta" style="font-size: 14px; color: #cad9e8; display: flex; gap: 8px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><span aria-current="page">Tienda</span></nav>
<h1 style="font: 700 clamp(48px, 6vw, 80px)/1.05 ${F_DISPLAY}; letter-spacing: -2px; margin: 14px 0 12px">Tienda <span style="color: #ffcd05">✳</span></h1>
<p style="max-width: 700px; margin: 0; font-size: 19px; color: #d9e3f0">Pequeñas herramientas digitales para tu tiempo, tus hábitos, tu dinero y tu visión.</p>
</div>
</section>

<section id="buscar" aria-label="Recursos" style="padding: 45px clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; margin-bottom: 14px">
<div style="flex: 1 1 280px; display: flex; flex-direction: column; gap: 6px">
<label for="pk-q" style="font-weight: 750; font-size: 14px">Buscar recursos</label>
<input id="pk-q" type="search" data-shop-query placeholder="Ej.: planner, hábitos, finanzas" style="padding: 13px; border: 1px solid #b8c5d6; border-radius: 12px; background: #ffffff; font: inherit; color: #10294e">
</div>
<div role="group" aria-label="Filtrar por tema" style="display: flex; flex-wrap: wrap; gap: 8px">
${cats.map((c, i) => `<button type="button" class="pk-pill pk-chip" data-cat-filter="${c}" aria-pressed="${i === 0}">${c}</button>`).join('\n')}
</div>
</div>
<p aria-live="polite" data-shop-count style="margin: 0 0 26px; font-size: 14px; color: #5d7087">${data.productos.length} recursos</p>
<div data-shop-grid style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${data.productos.map((p) => productTile(p, { heading: 'h2' })).join('\n')}
</div>
<div data-shop-empty hidden style="background: #edf3f7; border: 1px solid #d6e0ea; border-radius: 18px; padding: 30px; display: flex; flex-direction: column; align-items: flex-start; gap: 12px">
<div style="font: 600 28px/1.2 ${F_DISPLAY}">No encontramos recursos con esa búsqueda.</div>
<p style="margin: 0; color: #5d7087">Prueba con otra palabra o mira todos los temas.</p>
<button type="button" class="pk-btn" data-shop-reset>Ver todos los recursos</button>
</div>
</div>
</section>

<section id="paquetes" aria-labelledby="pk-packs" style="padding: 75px clamp(20px, 3vw, 40px); background: #f4fac8">
<div style="max-width: 1220px; margin: 0 auto">
${eyebrow('Paquetes de aprendizaje', '#4f5d14')}
<h2 id="pk-packs" style="font: 700 clamp(36px, 4vw, 60px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 10px">Juntos llegan más lejos.</h2>
<p style="margin: 0 0 26px; color: #3e4f66; font-size: 18px">Recursos que se complementan, a mejor precio que por separado.</p>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${data.paquetes
  .map(
    (pk) => `<div id="${pk.id}" style="background: #ffffff; border-radius: 18px; padding: 26px; display: flex; flex-direction: column; gap: 14px">
<h3 style="margin: 0; font: 600 28px/1.2 ${F_DISPLAY}">${pk.nombre}</h3>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; font-size: 15px">
${pk.incluye.map((s) => `<li style="display: flex; justify-content: space-between; gap: 8px"><a href="${productUrl(bySlug[s])}" class="pk-name"><span>${bySlug[s].nombre}</span></a><span style="color: #5d7087">${eur(bySlug[s].precio)}</span></li>`).join('\n')}
</ul>
<div style="background: #fff0aa; border-radius: 12px; padding: 12px 16px; margin-top: auto"><span style="font-size: 14px; color: #5c4a00">Por separado <s>${eur(packSum(pk))}</s></span><div style="font-size: 23px; font-weight: 850">${pk.precio == null ? '[PRECIO DEL PAQUETE]' : eur(pk.precio)}</div></div>
${cartBtn(pk.id, pk.nombre).replace('class="pk-btn', 'style="align-self: flex-start" class="pk-btn')}
</div>`
  )
  .join('\n')}
</div>
<p style="margin: 26px 0 0; font-size: 15px; color: #3e4f66">¿Aún no sabes por dónde empezar? <a href="/#finder" class="pk-u" style="color: #10294e">Encuentra tu camino</a> o <a href="/plantilla/" class="pk-u" style="color: #10294e">prueba la plantilla gratuita</a>.</p>
</div>
</section>
</main>

` +
    end()
  );
}

const FAQ = [
  ['¿Cómo recibo el recurso?', '[Explica la entrega digital: enlace de descarga, correo de confirmación…]'],
  ['¿Puedo imprimirlo?', '[Respuesta]'],
  ['¿Qué pasa si no me sirve?', '[Condiciones de desistimiento para contenido digital]'],
  ['¿Necesito algún programa especial?', '[Respuesta]'],
];
const faqHtml = (list) =>
  list
    .map(
      ([q, a], i) =>
        `<details style="border-top: 1px solid #d5dbe0${i === list.length - 1 ? '; border-bottom: 1px solid #d5dbe0' : ''}"><summary>${q}</summary><p style="margin: 0 0 18px; color: #5d7087">${a}</p></details>`
    )
    .join('\n');

function pageProducto(p) {
  const related = p.relacionados.map((s) => bySlug[s]);
  const thumbs = [
    ['Vista interior 1', '#e8eff5', '#405a78'],
    ['Vista interior 2', '#f4fac8', '#4f5d14'],
    ['Vista interior 3', '#daeafb', '#2c5a88'],
  ];
  return (
    head({ title: p.nombre, description: `${p.descripcion} ${p.paraQuien}`, path: productUrl(p), image: p.imagen }) +
    header('tienda') +
    `<main id="contenido">
<section style="padding: 30px clamp(20px, 3vw, 40px) 75px">
<div style="max-width: 1220px; margin: 0 auto">
<nav aria-label="Ruta" style="font-size: 14px; color: #5d7087; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 30px"><a href="/" class="pk-u" style="font-weight: 500">Inicio</a><span aria-hidden="true">/</span><a href="/tienda/" class="pk-u" style="font-weight: 500">Tienda</a><span aria-hidden="true">/</span><span aria-current="page">${p.nombre}</span></nav>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(460px, 100%), 1fr)); gap: 45px; align-items: start">
<div style="display: flex; flex-direction: column; gap: 13px">
<div style="position: relative">
<img src="${p.imagen}" alt="${esc(p.nombre)}" width="336" height="190" style="display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 22px">
<div aria-hidden="true" style="position: absolute; right: -10px; top: -14px; background: #ffcd05; color: #0f2f62; border-radius: 50%; width: 72px; height: 72px; display: grid; place-items: center; transform: rotate(12deg); font-size: 38px">✳</div>
</div>
<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 13px">
${thumbs.map(([t, bg, c]) => `<div style="width: 100%; aspect-ratio: 4 / 3; border-radius: 14px; background: ${bg}; color: ${c}; display: flex; align-items: center; justify-content: center; font-size: 13px; text-align: center">${t}</div>`).join('\n')}
</div>
</div>
<div style="background: #e8eff5; border: 1px solid #cad7e4; border-radius: 26px; padding: clamp(26px, 3vw, 36px); display: flex; flex-direction: column; gap: 14px">
${kicker(`${p.categoria} · Digital`)}
<h1 style="margin: 0; font: 700 clamp(40px, 4vw, 54px)/1.05 ${F_DISPLAY}; letter-spacing: -2px">${p.nombre}</h1>
<p style="margin: 0; font-size: 19px">${p.descripcion}</p>
<div style="font-size: 32px; font-weight: 850">${eur(p.precio)}</div>
<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 14px">
<div role="group" aria-label="Cantidad" style="display: flex; align-items: center; gap: 6px; background: #fcfbf6; border-radius: 100px; padding: 4px">
<button type="button" class="pk-step" aria-label="Reducir cantidad" data-qty-dec>−</button>
<span aria-live="polite" data-qty style="min-width: 36px; text-align: center; font-weight: 850; font-size: 18px">1</span>
<button type="button" class="pk-step" aria-label="Aumentar cantidad" data-qty-inc>+</button>
</div>
<button type="button" class="pk-btn pk-cart-add pk-cart-big" style="flex: 1 1 200px; min-height: 54px" data-add="${p.slug}" data-add-qty data-added-msg aria-label="Añadir ${esc(p.nombre)} a mi bolsa" title="Añadir a mi bolsa">${CART_PLUS}</button>
</div>
<p role="status" data-added hidden style="margin: 0; background: #ffcd05; color: #0f2f62; padding: 10px 16px; border-radius: 14px; font-weight: 750">Añadido a tu bolsa ✓ <a href="/tienda/" class="pk-u">Seguir explorando</a></p>
<dl style="margin: 6px 0 0; display: grid; grid-template-columns: max-content 1fr; gap: 8px 24px; background: #fcfbf6; border-radius: 16px; padding: 16px 18px; font-size: 15px">
<dt style="color: #5d7087">Formato</dt><dd style="margin: 0">${p.formato || '[PDF / plantilla digital]'}</dd>
<dt style="color: #5d7087">Entrega</dt><dd style="margin: 0">${p.entrega || '[Cómo y cuándo se recibe]'}</dd>
<dt style="color: #5d7087">Idioma</dt><dd style="margin: 0">Español</dd>
</dl>
${config.tiendaDemo ? '<p style="margin: 0; font-size: 13px; color: #405a78">Demostración: no se realizan pagos ni pedidos reales.</p>' : ''}
</div>
</div>
</div>
</section>

<section aria-label="Detalles del recurso" style="background: #0f2f62; color: #fcfbf6; padding: 75px clamp(20px, 3vw, 40px)">
<div style="max-width: 1220px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 40px">
<div>
${eyebrow('Qué incluye', '#86adce')}
<h2 style="font: 700 clamp(32px, 3.4vw, 46px)/1.15 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 20px">${p.incluyeTitulo}</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 14px">
${p.incluye.map((t, i) => `<li style="display: flex; gap: 16px; align-items: center"><span style="width: 44px; height: 44px; border-radius: 50%; background: #ffcd05; color: #0f2f62; display: grid; place-items: center; font-weight: 850; flex: none">${i + 1}</span>${t}</li>`).join('\n')}
</ul>
</div>
<div style="background: #f4fac8; color: #0f2f62; border-radius: 22px; padding: 30px; align-self: center">
${eyebrow('Para quién es', '#4f5d14')}
<p style="margin: 10px 0 18px; font: italic 500 22px/1.45 Montserrat, 'Helvetica Neue', Arial, sans-serif">${p.paraQuien}</p>
<a href="/plantilla/" class="pk-pill">Prueba gratis «Mi semana con intención» ↗</a>
</div>
</div>
</section>

<section aria-labelledby="pk-faq" style="padding: 75px clamp(20px, 3vw, 40px)">
<div class="pk-faq" style="max-width: 820px; margin: 0 auto">
${eyebrow('Antes de comprar')}
<h2 id="pk-faq" style="font: 700 clamp(36px, 4vw, 56px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 10px 0 20px">Preguntas frecuentes</h2>
${faqHtml(FAQ)}
</div>
</section>

<section aria-labelledby="pk-related" style="padding: 75px clamp(20px, 3vw, 40px); background: #daeafb">
<div style="max-width: 1220px; margin: 0 auto">
<div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 20px; margin-bottom: 26px">
<h2 id="pk-related" style="font: 700 clamp(34px, 3.6vw, 52px)/1.13 ${F_DISPLAY}; letter-spacing: -1px; margin: 0">También te puede interesar</h2>
<a href="/tienda/" class="pk-pill">Ver todos ↗</a>
</div>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 22px">
${related.map((r) => productTile(r, { compact: true })).join('\n')}
</div>
</div>
</section>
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
<section style="background: #0f2f62; color: #ffffff; padding: 60px clamp(20px, 3vw, 40px)">
<div style="max-width: 820px; margin: 0 auto">
${eyebrow(eyebrowText, '#86adce')}
<h1 style="font: 700 clamp(40px, 5vw, 64px)/1.05 ${F_DISPLAY}; letter-spacing: -2px; margin: 12px 0 0">${title}</h1>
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

const LEGAL = [
  ['aviso-legal', 'Aviso legal', 'Información del titular del sitio (Impressum, obligatorio en Alemania según § 5 DDG).', `<p><strong>[PENDIENTE: completar con los datos reales.]</strong></p>
<h2>Responsable</h2><p>[Nombre completo]<br>[Calle y número]<br>[Código postal y ciudad]<br>[País]</p>
<h2>Contacto</h2><p>Correo: [correo electrónico]<br>Teléfono: [opcional]</p>
<h2>Datos fiscales</h2><p>[Número de IVA (USt-IdNr.) si aplica, o indicación de pequeña empresa (§ 19 UStG)]</p>
<h2>Responsable del contenido</h2><p>[Nombre y dirección]</p>`],
  ['privacidad', 'Política de privacidad', 'Cómo trata dica kultur tus datos personales.', `<p><strong>[PENDIENTE: completar. Recomendación: generar el texto con un generador conforme al RGPD/DSGVO y revisarlo.]</strong></p>
<h2>Responsable del tratamiento</h2><p>[Nombre y dirección, ver aviso legal]</p>
<h2>Alojamiento</h2><p>Este sitio está alojado en GitHub Pages (GitHub Inc.). [Describir los datos de acceso que registra el proveedor.]</p>
<h2>Newsletter</h2><p>[Proveedor del newsletter, base legal (consentimiento), doble confirmación y baja.]</p>
<h2>Bolsa de compra</h2><p>La bolsa de compra se guarda solo en tu navegador (almacenamiento local). No usamos cookies de seguimiento.</p>
<h2>Tus derechos</h2><p>[Acceso, rectificación, supresión, oposición, portabilidad, reclamación ante la autoridad.]</p>`],
  ['condiciones', 'Condiciones de venta', 'Condiciones generales de venta de recursos digitales.', `<p><strong>[PENDIENTE: completar las condiciones de venta (AGB).]</strong></p>
<h2>Ámbito</h2><p>[Texto]</p><h2>Precios y pago</h2><p>[Texto]</p><h2>Entrega digital</h2><p>[Texto]</p>`],
  ['desistimiento', 'Derecho de desistimiento', 'Información sobre el derecho de desistimiento para contenido digital.', `<p><strong>[PENDIENTE: completar con el texto legal (Widerrufsbelehrung) para contenido digital.]</strong></p>
<h2>Derecho de desistimiento</h2><p>[Texto]</p><h2>Extinción anticipada para contenido digital</h2><p>[Texto]</p>`],
];

function pageAyuda() {
  return simplePage({
    path: '/ayuda/',
    title: 'Ayuda',
    eyebrowText: 'Estamos para ayudarte',
    description: 'Entrega digital, preguntas frecuentes y contacto de dica kultur.',
    body: `<h2 id="entrega">Entrega digital</h2><p>[Explica cómo se reciben los recursos: enlace de descarga, correo de confirmación…]</p>
<h2 id="preguntas">Preguntas frecuentes</h2>
${faqHtml(FAQ)}
<h2 id="escribenos">Contacto</h2><p>${config.email ? `Escríbenos a <a class="pk-u" href="mailto:${config.email}">${config.email}</a>.` : '[Correo de contacto]'}</p>`,
  });
}

function pageGracias() {
  return (
    head({ title: 'Gracias por tu compra', description: 'Descarga tus recursos de dica kultur.', path: '/gracias/' }).replace('<meta name="description"', '<meta name="robots" content="noindex">\n<meta name="description"') +
    header('') +
    `<main id="contenido">
<section style="background: #0f2f62; color: #ffffff; padding: 60px clamp(20px, 3vw, 40px)">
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
<p style="color: #5d7087; font-size: 14px; margin-top: 20px">Guarda tus archivos ahora. Si tienes cualquier problema, escríbenos${config.email ? ` a <a class="pk-u" href="mailto:${config.email}">${config.email}</a>` : ''}.</p>
</div>
<div data-estado="pendiente" hidden><p style="font-size: 18px">Tu pago todavía se está procesando. Recibirás un correo cuando se confirme.</p></div>
<div data-estado="error" hidden><p style="font-size: 18px">No pudimos mostrar tu pedido. Si ya pagaste, revisa tu correo o escríbenos${config.email ? ` a <a class="pk-u" href="mailto:${config.email}">${config.email}</a>` : ''}.</p></div>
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
for (const p of data.productos) catalog[p.slug] = { name: p.nombre, price: p.precio, url: productUrl(p) };
for (const pk of data.paquetes) catalog[pk.id] = { name: pk.nombre, price: pk.precio, url: `/tienda/#${pk.id}` };
writeFileSync(join(OUT, 'assets/catalog.json'), JSON.stringify(catalog));

write('index.html', pageInicio());
write('tienda/index.html', pageTienda());
write('plantilla/index.html', pagePlantilla());
write('ayuda/index.html', pageAyuda());
write('404.html', page404());
write('gracias/index.html', pageGracias());
for (const p of data.productos) write(`producto/${p.slug}/index.html`, pageProducto(p));
for (const [slug, title, description, body] of LEGAL)
  write(`legal/${slug}/index.html`, simplePage({ path: `/legal/${slug}/`, title, eyebrowText: 'Legal', description, body }));

const urls = ['/', '/tienda/', '/plantilla/', '/ayuda/', ...data.productos.map(productUrl), ...LEGAL.map(([s]) => `/legal/${s}/`)];
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${SITE_URL}${u}</loc></url>`).join('\n')}\n</urlset>\n`
);
console.log(`Sitio generado en ${OUT}/ (${urls.length + 1} páginas)`);
