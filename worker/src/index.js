// dica kultur · servidor de pago (Cloudflare Worker)
//
// POST /checkout          { items: [{ id, qty }] } -> { url }  (sesión de Stripe Checkout)
// GET  /pedido?session_id  -> { pagado, email, productos: [{ nombre, descargas: [{ nombre, url }] }] }
//
// Los precios salen SIEMPRE de data/productos.json (nunca del navegador).
// Variables en Cloudflare (Settings → Variables and Secrets):
//   STRIPE_SECRET_KEY  (secreto)  sk_test_... o sk_live_...
//   DESCARGAS          (secreto)  JSON { "planner-semanal": "https://enlace-de-descarga", ... }
//   SITIO              (texto)    https://dicakultur.com
//   TERMINOS           (texto)    "si" para exigir aceptar las condiciones en Stripe (requiere URL de condiciones en Stripe)

import data from '../../data/productos.json';

const productos = Object.fromEntries(data.productos.map((p) => [p.slug, p]));
const paquetes = Object.fromEntries(data.paquetes.map((p) => [p.id, p]));

function articulo(id) {
  if (productos[id]) {
    const p = productos[id];
    return { id, nombre: p.nombre, precio: p.precio, descripcion: p.descripcion, incluye: [id] };
  }
  if (paquetes[id]) {
    const pk = paquetes[id];
    return { id, nombre: pk.nombre, precio: pk.precio, descripcion: pk.incluye.map((s) => productos[s].nombre).join(' + '), incluye: pk.incluye };
  }
  return null;
}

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
  new Response(JSON.stringify(body), { status, headers: cors(env, { 'Content-Type': 'application/json; charset=utf-8' }) });

async function stripe(env, method, path, params) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params ? params.toString() : undefined,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message || `Stripe ${res.status}`);
  return body;
}

async function crearCheckout(request, env) {
  let entrada;
  try { entrada = await request.json(); } catch { return json(env, { error: 'Solicitud no válida.' }, 400); }
  const items = Array.isArray(entrada?.items) ? entrada.items : [];
  if (!items.length || items.length > 20) return json(env, { error: 'La bolsa está vacía.' }, 400);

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

  const ids = [];
  items.forEach((it, i) => {
    const a = articulo(String(it?.id || ''));
    const qty = Math.max(1, Math.min(10, parseInt(it?.qty, 10) || 1));
    if (!a || typeof a.precio !== 'number') throw Object.assign(new Error(`El artículo «${a ? a.nombre : it?.id}» todavía no está a la venta.`), { status: 400 });
    p.set(`line_items[${i}][quantity]`, String(qty));
    p.set(`line_items[${i}][price_data][currency]`, 'eur');
    p.set(`line_items[${i}][price_data][unit_amount]`, String(Math.round(a.precio * 100)));
    p.set(`line_items[${i}][price_data][product_data][name]`, a.nombre);
    p.set(`line_items[${i}][price_data][product_data][description]`, `${a.descripcion} · Producto digital`);
    ids.push(a.id);
  });
  p.set('metadata[articulos]', ids.join(',').slice(0, 490));

  const sesion = await stripe(env, 'POST', 'checkout/sessions', p);
  return json(env, { url: sesion.url });
}

async function verPedido(request, env) {
  const id = new URL(request.url).searchParams.get('session_id') || '';
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return json(env, { error: 'Pedido no válido.' }, 400);
  const s = await stripe(env, 'GET', `checkout/sessions/${id}`);
  if (s.payment_status !== 'paid') return json(env, { pagado: false });

  let descargas = {};
  try { descargas = JSON.parse(env.DESCARGAS || '{}'); } catch { descargas = {}; }
  const lista = (s.metadata?.articulos || '').split(',').filter(Boolean);
  const productosPedido = lista.map((aid) => {
    const a = articulo(aid);
    return {
      nombre: a ? a.nombre : aid,
      descargas: (a ? a.incluye : []).map((slug) => ({ nombre: productos[slug].nombre, url: descargas[slug] || null })),
    };
  });
  return json(env, { pagado: true, email: s.customer_details?.email || '', productos: productosPedido });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (!env.STRIPE_SECRET_KEY) return json(env, { error: 'Pagos no configurados todavía.' }, 503);
    try {
      if (request.method === 'POST' && pathname === '/checkout') return await crearCheckout(request, env);
      if (request.method === 'GET' && pathname === '/pedido') return await verPedido(request, env);
      if (pathname === '/') return json(env, { ok: true });
      return json(env, { error: 'No encontrado.' }, 404);
    } catch (e) {
      return json(env, { error: e.status === 400 ? e.message : 'No pudimos iniciar el pago. Inténtalo de nuevo.' }, e.status || 500);
    }
  },
};
