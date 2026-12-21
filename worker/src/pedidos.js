// Clientes y pedidos (copia en D1 de los pagos completados en Stripe).
//
// Los pedidos entran de dos formas:
//   1. Cuando el cliente vuelve a /gracias/ tras pagar (guardarSesion).
//   2. Con «Actualizar desde Stripe» en el panel (sincronizar), que recoge cualquier pago que faltara.
// Stripe sigue siendo la fuente oficial de los cobros; aquí se guarda una copia para consultarla.

export const ESQUEMA_PEDIDOS = [
  `CREATE TABLE IF NOT EXISTS clientes (email TEXT PRIMARY KEY, nombre TEXT, telefono TEXT, pais TEXT, ciudad TEXT, codigo_postal TEXT, direccion TEXT, notas TEXT, creado TEXT NOT NULL, actualizado TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pedidos (id TEXT PRIMARY KEY, fecha TEXT NOT NULL, cliente_email TEXT, subtotal REAL, descuento REAL NOT NULL DEFAULT 0, impuestos REAL NOT NULL DEFAULT 0, total REAL NOT NULL, moneda TEXT NOT NULL, estado TEXT NOT NULL, forma_pago TEXT, cupon TEXT, codigo_promocional TEXT, pais TEXT, prueba INTEGER NOT NULL DEFAULT 0, numero_factura TEXT, factura_stripe TEXT, factura_url TEXT, pago_id TEXT, notas TEXT, creado TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS pedidos_fecha ON pedidos (fecha)`,
  `CREATE INDEX IF NOT EXISTS pedidos_cliente ON pedidos (cliente_email)`,
  `CREATE TABLE IF NOT EXISTS pedido_lineas (pedido_id TEXT NOT NULL, posicion INTEGER NOT NULL, articulo_id TEXT, nombre TEXT NOT NULL, cantidad INTEGER NOT NULL, precio_unitario REAL NOT NULL, total REAL NOT NULL, descuento REAL NOT NULL DEFAULT 0, PRIMARY KEY (pedido_id, posicion))`,
];

const cent = (n) => Math.round(Number(n || 0)) / 100;

const MARCAS = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover', diners: 'Diners', jcb: 'JCB', unionpay: 'UnionPay', cartes_bancaires: 'Cartes Bancaires' };
const METODOS = { card: 'Tarjeta', paypal: 'PayPal', klarna: 'Klarna', sepa_debit: 'Domiciliación SEPA', sofort: 'Sofort', giropay: 'Giropay', eps: 'EPS', ideal: 'iDEAL', bancontact: 'Bancontact', link: 'Link', revolut_pay: 'Revolut Pay', amazon_pay: 'Amazon Pay', customer_balance: 'Transferencia bancaria' };
const CARTERAS = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', link: 'Link', samsung_pay: 'Samsung Pay' };

// "Tarjeta Visa ····4242", "PayPal", "Apple Pay (Visa ····4242)"…
export function formaDePago(pi) {
  const d = pi && typeof pi === 'object' ? pi.latest_charge?.payment_method_details : null;
  if (!d) return pi ? 'Desconocida' : 'Sin pago (importe 0)';
  if (d.type === 'card' && d.card) {
    const tarjeta = `${MARCAS[d.card.brand] || d.card.brand || ''} ····${d.card.last4 || ''}`.trim();
    const cartera = d.card.wallet?.type;
    return cartera ? `${CARTERAS[cartera] || cartera} (${tarjeta})` : `Tarjeta ${tarjeta}`;
  }
  return METODOS[d.type] || d.type;
}

// Datos del descuento aplicado (cupón o código promocional / bono).
async function descuentos(env, stripe, sesion) {
  const lista = sesion.total_details?.breakdown?.discounts || [];
  const cupones = [], codigos = [];
  for (const x of lista) {
    const d = x.discount || {};
    const c = d.coupon || d.source?.coupon;
    if (c) cupones.push(c.name || (c.percent_off ? `${c.percent_off} %` : c.amount_off ? `${cent(c.amount_off)} €` : c.id));
    const pc = d.promotion_code;
    if (pc) {
      if (typeof pc === 'object') codigos.push(pc.code);
      else if (stripe) {
        try { codigos.push((await stripe(env, 'GET', `promotion_codes/${pc}`)).code); } catch { codigos.push(pc); }
      } else codigos.push(pc);
    }
  }
  return { cupon: cupones.join(', ') || null, codigo: codigos.join(', ') || null };
}

// Completa una sesión con lo que no viene en la lista (forma de pago, descuentos).
export const EXPANDIR = ['line_items', 'invoice', 'payment_intent.latest_charge', 'total_details.breakdown'];

// Guarda (o actualiza) un pedido a partir de una sesión de Stripe Checkout pagada.
// "sesion" debe traer line_items expandido; "factura" es opcional (objeto invoice de Stripe).
export async function guardarSesion(env, sesion, stripe = null) {
  if (!sesion || sesion.payment_status !== 'paid') return false;
  const desc = await descuentos(env, stripe, sesion);
  const ahora = new Date().toISOString();
  const cd = sesion.customer_details || {};
  const dir = cd.address || {};
  const email = String(cd.email || '').trim().toLowerCase() || null;
  const factura = sesion.invoice && typeof sesion.invoice === 'object' ? sesion.invoice : null;
  const ids = String(sesion.metadata?.articulos || '').split(',').filter(Boolean);
  const lineas = sesion.line_items?.data || [];
  const stmts = [];

  if (email) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO clientes (email, nombre, telefono, pais, ciudad, codigo_postal, direccion, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET nombre = COALESCE(excluded.nombre, clientes.nombre), telefono = COALESCE(excluded.telefono, clientes.telefono),
         pais = COALESCE(excluded.pais, clientes.pais), ciudad = COALESCE(excluded.ciudad, clientes.ciudad), codigo_postal = COALESCE(excluded.codigo_postal, clientes.codigo_postal),
         direccion = COALESCE(excluded.direccion, clientes.direccion), actualizado = excluded.actualizado`
      ).bind(
        email, cd.name || null, cd.phone || null, dir.country || null, dir.city || null, dir.postal_code || null,
        [dir.line1, dir.line2].filter(Boolean).join(', ') || null, ahora, ahora
      )
    );
  }

  stmts.push(
    env.DB.prepare(
      `INSERT INTO pedidos (id, fecha, cliente_email, subtotal, descuento, impuestos, total, moneda, estado, forma_pago, cupon, codigo_promocional, pais, prueba, numero_factura, factura_stripe, factura_url, pago_id, creado, etapa)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pagado', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET cliente_email = excluded.cliente_email, subtotal = excluded.subtotal, descuento = excluded.descuento, impuestos = excluded.impuestos, total = excluded.total, pais = COALESCE(excluded.pais, pedidos.pais),
       forma_pago = COALESCE(excluded.forma_pago, pedidos.forma_pago), cupon = COALESCE(excluded.cupon, pedidos.cupon), codigo_promocional = COALESCE(excluded.codigo_promocional, pedidos.codigo_promocional),
       numero_factura = COALESCE(pedidos.numero_factura, excluded.numero_factura), factura_stripe = COALESCE(excluded.factura_stripe, pedidos.factura_stripe),
       factura_url = COALESCE(excluded.factura_url, pedidos.factura_url), pago_id = COALESCE(excluded.pago_id, pedidos.pago_id), etapa = COALESCE(excluded.etapa, pedidos.etapa)`
    ).bind(
      sesion.id,
      new Date((sesion.created || Date.now() / 1000) * 1000).toISOString(),
      email,
      cent(sesion.amount_subtotal ?? sesion.amount_total),
      cent(sesion.total_details?.amount_discount),
      cent(sesion.total_details?.amount_tax),
      cent(sesion.amount_total),
      String(sesion.currency || 'eur').toUpperCase(),
      formaDePago(sesion.payment_intent),
      desc.cupon,
      desc.codigo,
      dir.country || null,
      sesion.livemode ? 0 : 1,
      factura?.number || null,
      factura?.number || null,
      factura?.hosted_invoice_url || null,
      typeof sesion.payment_intent === 'string' ? sesion.payment_intent : sesion.payment_intent?.id || null,
      ahora,
      (sesion.custom_fields || []).find((c) => c.key === 'etapa')?.dropdown?.value || null
    )
  );

  if (lineas.length) {
    stmts.push(env.DB.prepare('DELETE FROM pedido_lineas WHERE pedido_id = ?').bind(sesion.id));
    lineas.forEach((l, i) => {
      const cantidad = l.quantity || 1;
      stmts.push(
        env.DB.prepare('INSERT INTO pedido_lineas (pedido_id, posicion, articulo_id, nombre, cantidad, precio_unitario, descuento, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(
          sesion.id, i, ids[i] || null, l.description || l.price?.product?.name || 'Artículo', cantidad,
          cent(l.price?.unit_amount ?? (l.amount_subtotal || 0) / cantidad), cent(l.amount_discount), cent(l.amount_total)
        )
      );
    });
  }
  await env.DB.batch(stmts);
  return true;
}

// Recorre los pagos completados en Stripe y guarda los que falten.
export async function sincronizar(env, stripe, { completa = false } = {}) {
  let nuevos = 0, revisados = 0, detalles = 0, despues = null;
  const ultimo = completa ? null : await env.DB.prepare('SELECT MAX(fecha) AS f FROM pedidos').first();
  // Margen de 2 días por si algún pago se completó con retraso.
  const desde = ultimo?.f ? Math.floor(new Date(ultimo.f).getTime() / 1000) - 2 * 86400 : null;
  for (let pagina = 0; pagina < 10; pagina++) {
    const q = new URLSearchParams({ limit: '100', status: 'complete' });
    if (desde) q.set('created[gte]', String(desde));
    if (despues) q.set('starting_after', despues);
    const lista = await stripe(env, 'GET', `checkout/sessions?${q}`);
    for (const s of lista.data) {
      revisados++;
      if (s.payment_status !== 'paid') continue;
      const existe = await env.DB.prepare('SELECT forma_pago FROM pedidos WHERE id = ?').bind(s.id).first();
      if (existe?.forma_pago) continue;
      // El plan gratuito de Cloudflare permite ~50 llamadas externas por petición: se procesa por tandas.
      if (detalles >= 35) return { nuevos, revisados, pendientes: true };
      detalles++;
      const exp = new URLSearchParams();
      for (const e of EXPANDIR) exp.append('expand[]', e);
      await guardarSesion(env, await stripe(env, 'GET', `checkout/sessions/${s.id}?${exp}`), stripe);
      if (!existe) nuevos++;
    }
    if (!lista.has_more || !lista.data.length) break;
    despues = lista.data[lista.data.length - 1].id;
  }
  return { nuevos, revisados, pendientes: false };
}

export async function listarPedidos(env) {
  const { results: pedidos } = await env.DB.prepare(
    `SELECT p.*, c.nombre AS cliente_nombre, c.pais AS cliente_pais FROM pedidos p LEFT JOIN clientes c ON c.email = p.cliente_email ORDER BY p.fecha DESC LIMIT 2000`
  ).all();
  const { results: lineas } = await env.DB.prepare(
    `SELECT * FROM pedido_lineas WHERE pedido_id IN (SELECT id FROM pedidos ORDER BY fecha DESC LIMIT 2000) ORDER BY pedido_id, posicion`
  ).all();
  const porPedido = {};
  for (const l of lineas) (porPedido[l.pedido_id] ||= []).push(l);
  return pedidos.map((p) => ({ ...p, lineas: porPedido[p.id] || [] }));
}

export async function listarClientes(env) {
  const { results } = await env.DB.prepare(
    `SELECT c.*, COUNT(p.id) AS pedidos, COALESCE(SUM(p.total), 0) AS gastado, MAX(p.fecha) AS ultimo_pedido, MAX(p.prueba) AS hay_prueba, MIN(p.prueba) AS solo_prueba
     FROM clientes c LEFT JOIN pedidos p ON p.cliente_email = c.email GROUP BY c.email ORDER BY ultimo_pedido DESC`
  ).all();
  return results;
}
