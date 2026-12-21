// dica kultur · servidor (Cloudflare Worker, plan gratuito)
//
// Tienda:
//   POST /checkout            { items: [{ id, qty }] } -> { url }  (sesión de Stripe Checkout)
//   GET  /pedido?session_id    -> { pagado, email, productos: [{ nombre, descargas: [{ nombre, url }] }] }
// Panel admin (en /admin):
//   /api/...                  inicio de sesión con 2FA, contenido, fotos y publicación
//   POST /encuesta             respuestas anónimas de la encuesta de la web
//   GET /youtube               último vídeo del canal de YouTube (portada)
//   GET /api/exportar          contenido publicado (lo usa la web al generarse)
//   GET /media/<archivo>       fotos subidas desde el panel
//   POST /e                   estadísticas anónimas de visitas (sin cookies; ver stats.js)
//
// Los precios salen SIEMPRE del contenido publicado (nunca del navegador).
// Variables en Cloudflare (Settings → Variables and Secrets):
//   STRIPE_SECRET_KEY    (secreto)  sk_test_... o sk_live_...
//   DESCARGAS            (secreto)  JSON { "planner-semanal": "https://enlace-de-descarga", ... }
//   ADMIN_CLAVE_INICIAL  (secreto)  clave de un solo uso para crear la cuenta del panel
//   GITHUB_TOKEN         (secreto)  token de GitHub para que «Publicar» actualice la web al momento
//   SITIO                (texto)    https://dicakultur.com
//   TERMINOS             (texto)    "si" para exigir aceptar las condiciones en Stripe
//   IMPUESTOS            (texto)    "stripe" = Stripe Tax calcula el IVA según el país del comprador (requiere activarlo en Stripe)
//   GSC_CUENTA           (secreto)  clave JSON de la cuenta de servicio de Google (Search Console, solo lectura)
//   GSC_SITIO            (texto)    propiedad de Search Console, por defecto sc-domain:dicakultur.com
//   IVA_PRECIOS          (texto)    "incluido" (los precios ya llevan el IVA) o "anadido" (el IVA se suma al pagar)

import { preparar, leerPublicado, leerAjuste } from './db.js';
import { api } from './admin.js';
import { stripe } from './stripe.js';
import { guardarSesion, EXPANDIR } from './pedidos.js';
import { registrarEvento } from './stats.js';
import { ultimoVideo } from './youtube.js';
import { guardarEncuesta, PREGUNTAS } from './encuesta.js';

function cors(env, extra = {}) {
  return {
    'Access-Control-Allow-Origin': env.SITIO || 'https://dicakultur.com',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
    ...extra,
  };
}

const json = (env, body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors(env, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) });

async function catalogo(env) {
  // Sin base de datos (todavía) se usa el catálogo publicado en la web.
  const c = env.DB
    ? await leerPublicado(env)
    : await fetch(`${env.SITIO || 'https://dicakultur.com'}/assets/contenido.json`).then((r) => (r.ok ? r.json() : null));
  const productos = c?.productos || {};
  const paquetes = c?.paquetes || {};
  const articulo = (id) => {
    const p = Object.prototype.hasOwnProperty.call(productos, id) ? productos[id] : null;
    if (p && p.activo !== false) return { id, nombre: p.nombre, precio: p.precio, descripcion: p.descripcion || '', incluye: [id] };
    const pk = Object.prototype.hasOwnProperty.call(paquetes, id) ? paquetes[id] : null;
    if (pk && pk.activo !== false) {
      const inc = (pk.incluye || []).filter((s) => productos[s]);
      return { id, nombre: pk.nombre, precio: pk.precio, descripcion: inc.map((s) => productos[s].nombre).join(' + '), incluye: inc };
    }
    return null;
  };
  return { productos, articulo };
}

async function crearCheckout(request, env) {
  let entrada;
  try { entrada = await request.json(); } catch { return json(env, { error: 'Solicitud no válida.' }, 400); }
  const items = Array.isArray(entrada?.items) ? entrada.items : [];
  if (!items.length || items.length > 20) return json(env, { error: 'La bolsa está vacía.' }, 400);

  const { articulo } = await catalogo(env);
  const sitio = env.SITIO || 'https://dicakultur.com';
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  p.set('locale', 'es');
  p.set('success_url', `${sitio}/gracias/?session_id={CHECKOUT_SESSION_ID}`);
  p.set('cancel_url', `${sitio}/tienda/?pago=cancelado`);
  p.set('invoice_creation[enabled]', 'true');
  p.set('billing_address_collection', 'auto');
  p.set('allow_promotion_codes', 'true');
  p.set(
    'custom_text[submit][message]',
    'Al pagar, aceptas que la entrega del contenido digital comience de inmediato y reconoces que así pierdes tu derecho de desistimiento.'
  );
  if (env.TERMINOS === 'si') p.set('consent_collection[terms_of_service]', 'required');
  // Ajustes del apartado «Impuestos» del panel (la variable IMPUESTOS=stripe sirve de respaldo).
  const imp = env.DB ? await leerAjuste(env, 'impuestos').catch(() => ({})) : {};
  const conImpuestos = imp.activo === true || env.IMPUESTOS === 'stripe';
  if (conImpuestos) {
    // Stripe Tax detecta el país del comprador (dirección de facturación) y aplica su IVA.
    p.set('automatic_tax[enabled]', 'true');
    p.set('billing_address_collection', 'required');
    // Empresas con número de IVA de la UE: inversión del sujeto pasivo.
    if (imp.idEmpresas !== false) p.set('tax_id_collection[enabled]', 'true');
  }

  const ids = [];
  items.forEach((it, i) => {
    const a = articulo(String(it?.id || ''));
    const qty = Math.max(1, Math.min(10, parseInt(it?.qty, 10) || 1));
    if (!a || typeof a.precio !== 'number' || !(a.precio > 0)) throw Object.assign(new Error(`El artículo «${a ? a.nombre : it?.id}» todavía no está a la venta.`), { status: 400 });
    p.set(`line_items[${i}][quantity]`, String(qty));
    p.set(`line_items[${i}][price_data][currency]`, 'eur');
    p.set(`line_items[${i}][price_data][unit_amount]`, String(Math.round(a.precio * 100)));
    p.set(`line_items[${i}][price_data][product_data][name]`, a.nombre);
    p.set(`line_items[${i}][price_data][product_data][description]`, `${a.descripcion || a.nombre} · Producto digital`);
    if (conImpuestos) {
      // Servicios prestados por vía electrónica (productos digitales descargables).
      p.set(`line_items[${i}][price_data][product_data][tax_code]`, imp.codigoFiscal || 'txcd_10000000');
      p.set(`line_items[${i}][price_data][tax_behavior]`, (imp.precios || env.IVA_PRECIOS) === 'anadido' ? 'exclusive' : 'inclusive');
    }
    ids.push(a.id);
  });
  p.set('metadata[articulos]', ids.join(',').slice(0, 490));
  // Pregunta opcional en la página de pago (para conocer al público; ver encuesta.js).
  p.set('custom_fields[0][key]', 'etapa');
  p.set('custom_fields[0][type]', 'dropdown');
  p.set('custom_fields[0][optional]', 'true');
  p.set('custom_fields[0][label][type]', 'custom');
  p.set('custom_fields[0][label][custom]', PREGUNTAS.etapa.pregunta + ' (opcional)');
  Object.entries(PREGUNTAS.etapa.opciones).forEach(([valor, texto], j) => {
    p.set(`custom_fields[0][dropdown][options][${j}][value]`, valor);
    p.set(`custom_fields[0][dropdown][options][${j}][label]`, texto);
  });

  const sesion = await stripe(env, 'POST', 'checkout/sessions', p);
  return json(env, { url: sesion.url });
}

async function verPedido(request, env) {
  const id = new URL(request.url).searchParams.get('session_id') || '';
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return json(env, { error: 'Pedido no válido.' }, 400);
  const s = await stripe(env, 'GET', `checkout/sessions/${id}?${EXPANDIR.map((e) => 'expand[]=' + e).join('&')}`);
  if (s.payment_status !== 'paid') return json(env, { pagado: false });
  // Copia del pedido para el panel (si falla, el cliente igualmente recibe sus descargas).
  if (env.DB) {
    try {
      await preparar(env);
      await guardarSesion(env, s, stripe);
    } catch (e) {
      console.error('No se pudo guardar el pedido', e);
    }
  }

  const { productos, articulo } = await catalogo(env);
  let descargas = {};
  try { descargas = JSON.parse(env.DESCARGAS || '{}'); } catch { descargas = {}; }
  const lista = (s.metadata?.articulos || '').split(',').filter(Boolean);
  const productosPedido = lista.map((aid) => {
    const a = articulo(aid);
    return {
      nombre: a ? a.nombre : aid,
      descargas: (a ? a.incluye : []).map((slug) => ({ nombre: productos[slug]?.nombre || slug, url: descargas[slug] || null })),
    };
  });
  return json(env, { pagado: true, email: s.customer_details?.email || '', productos: productosPedido });
}

async function verMedia(env, nombre) {
  if (!env.MEDIA || !/^[a-z0-9]{8,40}\.(webp|jpg|png|gif|pdf)$/.test(nombre)) return new Response('No encontrado', { status: 404 });
  const { value, metadata } = await env.MEDIA.getWithMetadata(nombre, { type: 'arrayBuffer' });
  if (!value) return new Response('No encontrado', { status: 404 });
  return new Response(value, {
    headers: {
      'Content-Type': metadata?.tipo || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname === '/admin') return Response.redirect(`${url.origin}/admin/`, 301);
      if (pathname.startsWith('/api/')) {
        if (!env.DB) return json(env, { error: 'La base de datos todavía no está conectada.' }, 503);
        await preparar(env);
        return await api(request, env, url);
      }
      if (pathname.startsWith('/media/')) return await verMedia(env, pathname.slice(7));
      if (pathname === '/e' && request.method === 'POST') {
        // Se responde al momento; el registro se termina en segundo plano.
        const largo = Number(request.headers.get('Content-Length') || 0);
        const texto = largo <= 2000 ? await request.text().catch(() => '') : '';
        if (env.DB && texto) ctx.waitUntil(preparar(env).then(() => registrarEvento(request, env, texto)).catch((e) => console.error('estadisticas', e)));
        return new Response(null, { status: 204, headers: cors(env, { 'Cache-Control': 'no-store' }) });
      }

      if (pathname === '/encuesta' && request.method === 'POST') {
        const largo = Number(request.headers.get('Content-Length') || 0);
        const texto = largo <= 1000 ? await request.text().catch(() => '') : '';
        if (env.DB && texto) ctx.waitUntil(preparar(env).then(() => guardarEncuesta(request, env, texto)).catch((e) => console.error('encuesta', e)));
        return new Response(null, { status: 204, headers: cors(env, { 'Cache-Control': 'no-store' }) });
      }
      if (pathname === '/youtube' && request.method === 'GET') {
        if (!env.DB) return json(env, { video: null });
        await preparar(env);
        return await ultimoVideo(request, env, ctx, { 'Access-Control-Allow-Origin': '*' });
      }

      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
      if (pathname === '/checkout' || pathname === '/pedido') {
        if (!env.STRIPE_SECRET_KEY) return json(env, { error: 'Pagos no configurados todavía.' }, 503);
        if (request.method === 'POST' && pathname === '/checkout') return await crearCheckout(request, env);
        if (request.method === 'GET' && pathname === '/pedido') return await verPedido(request, env);
      }
      if (pathname === '/') return json(env, { ok: true });
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return json(env, { error: 'No encontrado.' }, 404);
    } catch (e) {
      if (e.status === 400) return json(env, { error: e.message }, 400);
      console.error(e);
      return json(env, { error: pathname === '/checkout' ? 'No pudimos iniciar el pago. Inténtalo de nuevo.' : 'Error del servidor. Inténtalo de nuevo.' }, 500);
    }
  },
};
