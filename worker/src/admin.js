import { informe, informeGoogle, informeLive } from './stats.js';
import { informePublico } from './encuesta.js';
// API del panel admin (todo bajo /api/).
import {
  aleatorio, iguales, sha256, hashClave, claveValida, nuevoSecretoTotp, verificarTotp, nuevosCodigosRecuperacion, hashRecuperacion,
  crearSesion, leerSesion, cerrarSesion, bloqueado, registrarFallo, limpiarFallos, verificarSegundoFactor, cookieSesion,
} from './auth.js';
import { stripe } from './stripe.js';
import { sincronizar, listarPedidos, listarClientes } from './pedidos.js';
import { leerAjuste, guardarAjuste } from './db.js';
import { TIPOS, PAGINAS, leerTodo, guardarDoc, borrarDoc, publicar, leerPublicado } from './db.js';

const MAX_DOC = 300 * 1024;
const MAX_MEDIA = 8 * 1024 * 1024;
const TIPOS_MEDIA = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'application/pdf': 'pdf' };

class Fallo extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

function resp(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

const publico = (body) => resp(body, 200, { 'Access-Control-Allow-Origin': '*' });

async function leerJson(request) {
  const texto = await request.text();
  if (texto.length > MAX_DOC) throw new Fallo(413, 'El contenido es demasiado grande.');
  try {
    return JSON.parse(texto || '{}');
  } catch {
    throw new Fallo(400, 'Solicitud no válida.');
  }
}

const ip = (request) => request.headers.get('CF-Connecting-IP') || 'desconocida';

function otpauth(usuario, secreto) {
  const etiqueta = encodeURIComponent(`dica kultur:${usuario}`);
  return `otpauth://totp/${etiqueta}?secret=${secreto}&issuer=${encodeURIComponent('dica kultur')}&algorithm=SHA1&digits=6&period=30`;
}

async function contarUsuariosActivos(env) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE totp_activo = 1').first();
  return r.n;
}

async function nuevosCodigos(env, usuarioId) {
  const codigos = nuevosCodigosRecuperacion();
  const hashes = await hashRecuperacion(codigos);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM recuperacion WHERE usuario_id = ?').bind(usuarioId),
    ...hashes.map((h) => env.DB.prepare('INSERT INTO recuperacion (usuario_id, hash) VALUES (?, ?)').bind(usuarioId, h)),
  ]);
  return codigos;
}

// Crea el usuario (todavía sin 2FA) y la sesión para activar el 2FA.
async function crearUsuarioPendiente(env, usuarioRaw, clave) {
  const usuario = String(usuarioRaw || '').trim();
  if (!/^[A-Za-z0-9._@-]{3,60}$/.test(usuario)) throw new Fallo(400, 'El usuario debe tener entre 3 y 60 caracteres (letras, números, punto, guion o @).');
  const err = claveValida(clave);
  if (err) throw new Fallo(400, err);
  const existe = await env.DB.prepare('SELECT totp_activo FROM usuarios WHERE usuario = ?').bind(usuario).first();
  if (existe?.totp_activo) throw new Fallo(409, 'Ese usuario ya existe. Elige otro.');
  if (existe) await env.DB.prepare('DELETE FROM usuarios WHERE usuario = ? AND totp_activo = 0').bind(usuario).run();
  const { sal, hash } = await hashClave(clave);
  const secreto = nuevoSecretoTotp();
  const r = await env.DB.prepare(
    'INSERT INTO usuarios (usuario, clave_hash, clave_sal, totp_secreto, totp_activo, creado) VALUES (?, ?, ?, ?, 0, ?)'
  )
    .bind(usuario, hash, sal, secreto, new Date().toISOString())
    .run();
  const s = await crearSesion(env, r.meta.last_row_id, 'alta');
  return resp({ secreto, otpauth: otpauth(usuario, secreto) }, 200, { 'Set-Cookie': s.cookie });
}

const INVITACION_DIAS = 7;

// ---------- validación del contenido ----------

const esObjeto = (v) => v && typeof v === 'object' && !Array.isArray(v);
const texto = (v, max = 5000) => typeof v === 'string' && v.length <= max;

function validar(tipo, id, d) {
  if (!esObjeto(d)) throw new Fallo(400, 'Datos no válidos.');
  if (tipo === 'producto' || tipo === 'paquete') {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 60) throw new Fallo(400, 'La dirección (slug) solo puede tener letras minúsculas, números y guiones.');
    if (!texto(d.nombre, 120) || !d.nombre.trim()) throw new Fallo(400, 'Falta el nombre.');
    if (d.precio !== null && d.precio !== undefined && !(typeof d.precio === 'number' && d.precio >= 0 && d.precio <= 10000)) throw new Fallo(400, 'El precio no es válido.');
    if (typeof d.activo !== 'boolean') d.activo = true;
    if (!Array.isArray(d.incluye)) d.incluye = [];
  }
  if (tipo === 'paquete' && !d.incluye.every((s) => typeof s === 'string')) throw new Fallo(400, 'Los productos del paquete no son válidos.');
  if (tipo === 'pagina' && !PAGINAS.includes(id)) throw new Fallo(400, 'Página desconocida.');
  if (tipo === 'config' && id !== 'general') throw new Fallo(400, 'Ajuste desconocido.');
  return d;
}

// ---------- publicación ----------

async function dispararPublicacion(env) {
  if (!env.GITHUB_TOKEN) return { ok: false, motivo: 'sin-token' };
  const repo = env.GITHUB_REPO || 'dicadesign/dicakultur';
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/deploy.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'dicakultur-admin',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (r.ok) return { ok: true };
  const detalle = (await r.text()).slice(0, 300);
  console.error('GitHub', r.status, detalle);
  return { ok: false, motivo: `GitHub ${r.status}`, detalle };
}

async function versionWeb(env) {
  try {
    const r = await fetch(`${env.SITIO || 'https://dicakultur.com'}/assets/version.json?t=${Date.now()}`, { cf: { cacheTtl: 0 } });
    if (!r.ok) return null;
    return (await r.json()).version ?? null;
  } catch {
    return null;
  }
}

// ---------- rutas ----------

export async function api(request, env, url) {
  try {
    return await rutas(request, env, url);
  } catch (e) {
    if (e instanceof Fallo) return resp({ error: e.message }, e.status);
    throw e;
  }
}

async function rutas(request, env, url) {
  const ruta = url.pathname.slice(4); // sin "/api"
  const m = request.method;

  // Rutas públicas que usa la web al generarse.
  if (m === 'GET' && ruta === '/exportar') return publico(await leerPublicado(env, true));
  if (m === 'GET' && ruta === '/version') {
    const p = await leerPublicado(env, true);
    return publico({ version: p?.version ?? null, fecha: p?.fecha ?? null });
  }

  // Protección CSRF: solo peticiones del propio panel.
  if (m !== 'GET') {
    const origen = request.headers.get('Origin');
    if (request.headers.get('X-DK-Admin') !== '1' || (origen && origen !== url.origin)) throw new Fallo(403, 'Solicitud no permitida.');
  }

  const sesion = await leerSesion(env, request);

  if (m === 'GET' && ruta === '/estado') {
    return resp({
      configurado: (await contarUsuariosActivos(env)) > 0,
      claveInicial: Boolean(env.ADMIN_CLAVE_INICIAL),
      paso: sesion?.paso || null,
      usuario: sesion?.paso === 'ok' ? sesion.usuario : null,
      publicacionAutomatica: Boolean(env.GITHUB_TOKEN),
      sitio: env.SITIO || 'https://dicakultur.com',
    });
  }

  // --- primera configuración: crear la cuenta con la clave inicial ---
  if (m === 'POST' && ruta === '/configurar') {
    if ((await contarUsuariosActivos(env)) > 0) throw new Fallo(409, 'La cuenta ya existe. Inicia sesión.');
    if (!env.ADMIN_CLAVE_INICIAL) throw new Fallo(400, 'Falta el secreto ADMIN_CLAVE_INICIAL en Cloudflare.');
    const b = await leerJson(request);
    if (await bloqueado(env, ip(request), 'configurar')) throw new Fallo(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await iguales(b.claveInicial || '', env.ADMIN_CLAVE_INICIAL))) {
      await registrarFallo(env, ip(request), 'configurar');
      throw new Fallo(401, 'La clave inicial no es correcta.');
    }
    await env.DB.prepare('DELETE FROM usuarios WHERE totp_activo = 0').run();
    return crearUsuarioPendiente(env, b.usuario, b.clave);
  }

  // --- aceptar una invitación (enlace de un solo uso) ---
  if (ruta === '/invitacion') {
    const b = m === 'POST' ? await leerJson(request) : { token: url.searchParams.get('token') };
    const token = String(b.token || '');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) throw new Fallo(400, 'La invitación no es válida.');
    if (await bloqueado(env, ip(request), 'invitacion')) throw new Fallo(429, 'Demasiados intentos. Espera 15 minutos.');
    const th = await sha256('inv:' + token);
    const inv = await env.DB.prepare('SELECT * FROM invitaciones WHERE token_hash = ?').bind(th).first();
    if (!inv || inv.usada || inv.expira < Date.now()) {
      await registrarFallo(env, ip(request), 'invitacion');
      throw new Fallo(410, 'Esta invitación ya se usó o ha caducado. Pide una nueva.');
    }
    if (m === 'GET') return resp({ valida: true });
    if (m === 'POST') {
      const res = await crearUsuarioPendiente(env, b.usuario, b.clave);
      await env.DB.prepare('UPDATE invitaciones SET usada = 1 WHERE token_hash = ?').bind(th).run();
      return res;
    }
  }

  if (m === 'POST' && ruta === '/configurar/2fa') {
    if (!sesion || sesion.paso !== 'alta') throw new Fallo(401, 'La configuración caducó. Empieza de nuevo.');
    const b = await leerJson(request);
    const paso = await verificarTotp(sesion.totp_secreto, b.codigo, 0);
    if (!paso) throw new Fallo(400, 'El código no es correcto. Revisa que la hora de tu móvil sea la correcta.');
    await env.DB.prepare('UPDATE usuarios SET totp_activo = 1, totp_ultimo = ? WHERE id = ?').bind(paso, sesion.usuario_id).run();
    const codigos = await nuevosCodigos(env, sesion.usuario_id);
    await cerrarSesion(env, request);
    const s = await crearSesion(env, sesion.usuario_id, 'ok');
    return resp({ codigos }, 200, { 'Set-Cookie': s.cookie });
  }

  // --- inicio de sesión en dos pasos ---
  if (m === 'POST' && ruta === '/entrar') {
    const b = await leerJson(request);
    const usuario = String(b.usuario || '').trim();
    if (await bloqueado(env, ip(request), usuario)) throw new Fallo(429, 'Demasiados intentos fallidos. Espera 15 minutos y vuelve a probar.');
    const u = await env.DB.prepare('SELECT * FROM usuarios WHERE usuario = ? AND totp_activo = 1').bind(usuario).first();
    const { hash } = await hashClave(String(b.clave || ''), u ? u.clave_sal : 'x'.repeat(32));
    if (!u || !(await iguales(hash, u.clave_hash))) {
      await registrarFallo(env, ip(request), usuario);
      throw new Fallo(401, 'Usuario o contraseña incorrectos.');
    }
    const s = await crearSesion(env, u.id, '2fa');
    return resp({ paso: '2fa' }, 200, { 'Set-Cookie': s.cookie });
  }

  if (m === 'POST' && ruta === '/entrar/2fa') {
    if (!sesion || sesion.paso !== '2fa') throw new Fallo(401, 'El inicio de sesión caducó. Vuelve a escribir tu contraseña.');
    if (await bloqueado(env, ip(request), sesion.usuario)) throw new Fallo(429, 'Demasiados intentos fallidos. Espera 15 minutos y vuelve a probar.');
    const b = await leerJson(request);
    if (!(await verificarSegundoFactor(env, sesion, b.codigo))) {
      await registrarFallo(env, ip(request), sesion.usuario);
      throw new Fallo(401, 'El código no es correcto.');
    }
    await limpiarFallos(env, sesion.usuario);
    await cerrarSesion(env, request);
    const s = await crearSesion(env, sesion.usuario_id, 'ok');
    return resp({ ok: true, usuario: sesion.usuario }, 200, { 'Set-Cookie': s.cookie });
  }

  if (m === 'POST' && ruta === '/salir') {
    await cerrarSesion(env, request);
    return resp({ ok: true }, 200, { 'Set-Cookie': cookieSesion('x', 0) });
  }

  // ---------- a partir de aquí hace falta sesión completa ----------
  if (!sesion || sesion.paso !== 'ok') throw new Fallo(401, 'Tu sesión ha caducado. Vuelve a entrar.');

  if (m === 'POST' && ruta === '/cuenta/clave') {
    const b = await leerJson(request);
    const u = await env.DB.prepare('SELECT * FROM usuarios WHERE id = ?').bind(sesion.usuario_id).first();
    const { hash } = await hashClave(String(b.actual || ''), u.clave_sal);
    if (!(await iguales(hash, u.clave_hash))) throw new Fallo(401, 'La contraseña actual no es correcta.');
    if (!(await verificarSegundoFactor(env, sesion, b.codigo))) throw new Fallo(401, 'El código 2FA no es correcto.');
    const err = claveValida(b.nueva);
    if (err) throw new Fallo(400, err);
    const nuevo = await hashClave(b.nueva);
    await env.DB.batch([
      env.DB.prepare('UPDATE usuarios SET clave_hash = ?, clave_sal = ? WHERE id = ?').bind(nuevo.hash, nuevo.sal, u.id),
      env.DB.prepare("DELETE FROM sesiones WHERE usuario_id = ?").bind(u.id),
    ]);
    const s = await crearSesion(env, u.id, 'ok');
    return resp({ ok: true }, 200, { 'Set-Cookie': s.cookie });
  }

  if (m === 'POST' && ruta === '/cuenta/recuperacion') {
    const b = await leerJson(request);
    if (!(await verificarSegundoFactor(env, sesion, b.codigo))) throw new Fallo(401, 'El código 2FA no es correcto.');
    return resp({ codigos: await nuevosCodigos(env, sesion.usuario_id) });
  }

  if (m === 'GET' && ruta === '/usuarios') {
    const { results } = await env.DB.prepare('SELECT id, usuario, creado FROM usuarios WHERE totp_activo = 1 ORDER BY id').all();
    const pend = await env.DB.prepare('SELECT COUNT(*) AS n FROM invitaciones WHERE usada = 0 AND expira > ?').bind(Date.now()).first();
    return resp({ usuarios: results.map((u) => ({ ...u, yo: u.id === sesion.usuario_id })), invitacionesPendientes: pend.n });
  }

  if (m === 'POST' && ruta === '/invitaciones') {
    const b = await leerJson(request);
    if (!(await verificarSegundoFactor(env, sesion, b.codigo))) throw new Fallo(401, 'El código 2FA no es correcto.');
    const token = [...aleatorio(24)].map((x) => x.toString(16).padStart(2, '0')).join('');
    const expira = Date.now() + INVITACION_DIAS * 86400000;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM invitaciones WHERE expira < ? OR usada = 1').bind(Date.now()),
      env.DB.prepare('INSERT INTO invitaciones (token_hash, creado_por, expira) VALUES (?, ?, ?)').bind(await sha256('inv:' + token), sesion.usuario_id, expira),
    ]);
    return resp({ url: `${url.origin}/admin/#/invitacion/${token}`, expira: new Date(expira).toISOString() });
  }

  if (m === 'DELETE' && ruta === '/invitaciones') {
    await env.DB.prepare('DELETE FROM invitaciones WHERE usada = 0').run();
    return resp({ ok: true });
  }

  const quitar = ruta.match(/^\/usuarios\/(\d+)$/);
  if (quitar && m === 'DELETE') {
    const id = Number(quitar[1]);
    if (id === sesion.usuario_id) throw new Fallo(400, 'No puedes quitar tu propio acceso.');
    const b = await leerJson(request);
    if (!(await verificarSegundoFactor(env, sesion, b.codigo))) throw new Fallo(401, 'El código 2FA no es correcto.');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sesiones WHERE usuario_id = ?').bind(id),
      env.DB.prepare('DELETE FROM recuperacion WHERE usuario_id = ?').bind(id),
      env.DB.prepare('DELETE FROM usuarios WHERE id = ?').bind(id),
    ]);
    return resp({ ok: true });
  }

  // ---------- estadísticas ----------
  if (m === 'GET' && ruta === '/estadisticas') return resp(await informe(env, url));
  if (m === 'GET' && ruta === '/publico') return resp(await informePublico(env, url));
  if (m === 'GET' && ruta === '/estadisticas/live') return resp(await informeLive(env, url));
  if (m === 'GET' && ruta === '/estadisticas/google') return resp(await informeGoogle(env, url));

  // ---------- impuestos ----------
  if (m === 'GET' && ruta === '/impuestos') {
    const ajustes = await leerAjuste(env, 'impuestos');
    let estado = null;
    if (env.STRIPE_SECRET_KEY) {
      try {
        const s = await stripe(env, 'GET', 'tax/settings');
        const r = await stripe(env, 'GET', 'tax/registrations?status=active&limit=100');
        estado = {
          estado: s.status,
          faltan: s.status_details?.pending?.missing_fields || [],
          origen: s.head_office?.address?.country || null,
          registros: r.data.map((x) => ({ pais: x.country, tipo: x.country_options?.[x.country.toLowerCase()]?.type || null, desde: x.active_from })),
          prueba: env.STRIPE_SECRET_KEY.startsWith('sk_test_'),
        };
      } catch (e) {
        estado = { error: e.message };
      }
    }
    return resp({ ajustes, stripe: estado });
  }
  if (m === 'PUT' && ruta === '/impuestos') {
    const b = await leerJson(request);
    const nuevo = {
      activo: b.activo === true,
      precios: b.precios === 'anadido' ? 'anadido' : 'incluido',
      idEmpresas: b.idEmpresas !== false,
      codigoFiscal: /^txcd_\d{8}$/.test(b.codigoFiscal || '') ? b.codigoFiscal : 'txcd_10000000',
    };
    if (nuevo.activo) {
      // Sin la configuración de Stripe Tax el pago fallaría: se comprueba antes de activarlo.
      let s;
      try { s = await stripe(env, 'GET', 'tax/settings'); } catch (e) { throw new Fallo(502, 'No se pudo comprobar Stripe: ' + e.message); }
      if (s.status !== 'active') throw new Fallo(400, 'Primero termina de configurar Stripe Tax (dirección de tu empresa y registros fiscales). Si no, los pagos fallarían.');
    }
    await guardarAjuste(env, 'impuestos', nuevo);
    return resp({ ok: true, ajustes: nuevo });
  }

  // ---------- clientes y pedidos ----------
  if (m === 'GET' && ruta === '/pedidos') return resp({ pedidos: await listarPedidos(env) });
  if (m === 'GET' && ruta === '/clientes') return resp({ clientes: await listarClientes(env) });
  if (m === 'POST' && ruta === '/pedidos/sincronizar') {
    if (!env.STRIPE_SECRET_KEY) throw new Fallo(400, 'Stripe todavía no está configurado.');
    const b = await leerJson(request);
    try {
      return resp(await sincronizar(env, stripe, { completa: Boolean(b.completa) }));
    } catch (e) {
      throw new Fallo(502, 'No se pudo leer Stripe: ' + e.message);
    }
  }
  const ped = ruta.match(/^\/pedidos\/(cs_(?:test|live)_[A-Za-z0-9]+)$/);
  if (ped && m === 'PUT') {
    const b = await leerJson(request);
    const nf = b.numero_factura == null ? null : String(b.numero_factura).trim().slice(0, 60) || null;
    const notas = b.notas == null ? null : String(b.notas).slice(0, 2000);
    const r = await env.DB.prepare('UPDATE pedidos SET numero_factura = ?, notas = ? WHERE id = ?').bind(nf, notas, ped[1]).run();
    if (!r.meta?.changes) throw new Fallo(404, 'Pedido no encontrado.');
    return resp({ ok: true });
  }
  if (m === 'PUT' && ruta === '/cliente') {
    const b = await leerJson(request);
    const email = String(b.email || '').toLowerCase();
    const r = await env.DB.prepare('UPDATE clientes SET notas = ?, actualizado = ? WHERE email = ?').bind(String(b.notas || '').slice(0, 2000), new Date().toISOString(), email).run();
    if (!r.meta?.changes) throw new Fallo(404, 'Cliente no encontrado.');
    return resp({ ok: true });
  }

  if (m === 'GET' && ruta === '/contenido') {
    const [{ contenido, ultimoCambio }, pub] = await Promise.all([leerTodo(env), leerPublicado(env, true)]);
    return resp({
      contenido,
      publicado: { version: pub?.version ?? 0, fecha: pub?.fecha ?? null },
      sinPublicar: Boolean(pub && ultimoCambio > pub.fecha),
    });
  }

  const doc = ruta.match(/^\/doc\/(producto|paquete|pagina|config)\/([A-Za-z0-9-]{1,60})$/);
  if (doc) {
    const [, tipo, id] = doc;
    if (m === 'PUT') {
      const b = await leerJson(request);
      const datos = validar(tipo, id, b.data);
      if (b.nuevo) {
        const existe = await env.DB.prepare('SELECT 1 FROM docs WHERE tipo = ? AND id = ?').bind(tipo, id).first();
        if (existe) throw new Fallo(409, 'Ya existe otro con esa dirección (slug). Elige otra.');
      }
      await guardarDoc(env, tipo, id, datos);
      return resp({ ok: true });
    }
    if (m === 'DELETE') {
      if (!(tipo in { producto: 1, paquete: 1 })) throw new Fallo(400, 'Esto no se puede borrar.');
      if (!(await borrarDoc(env, tipo, id))) throw new Fallo(404, 'No encontrado.');
      return resp({ ok: true });
    }
  }

  if (m === 'POST' && ruta === '/media') {
    if (!env.MEDIA) throw new Fallo(503, 'El almacén de fotos todavía no está conectado.');
    const tipo = (request.headers.get('Content-Type') || '').split(';')[0].trim();
    const ext = TIPOS_MEDIA[tipo];
    if (!ext) throw new Fallo(415, 'Formato no admitido. Usa JPG, PNG, WebP, GIF o PDF.');
    const largo = Number(request.headers.get('Content-Length') || 0);
    if (largo > MAX_MEDIA) throw new Fallo(413, 'El archivo pesa demasiado (máximo 8 MB).');
    const datos = await request.arrayBuffer();
    if (datos.byteLength > MAX_MEDIA) throw new Fallo(413, 'El archivo pesa demasiado (máximo 8 MB).');
    const nombre = [...aleatorio(10)].map((b) => b.toString(16).padStart(2, '0')).join('') + '.' + ext;
    await env.MEDIA.put(nombre, datos, { metadata: { tipo } });
    return resp({ url: `/media/${nombre}` });
  }

  if (m === 'POST' && ruta === '/publicar') {
    const r = await publicar(env);
    const g = await dispararPublicacion(env);
    return resp({ ...r, automatico: g.ok, motivo: g.motivo || null, detalle: g.detalle || null });
  }

  if (m === 'GET' && ruta === '/publicacion') {
    const pub = await leerPublicado(env, true);
    return resp({ version: pub?.version ?? 0, fecha: pub?.fecha ?? null, web: await versionWeb(env) });
  }

  throw new Fallo(404, 'No encontrado.');
}
