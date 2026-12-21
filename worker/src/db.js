import { ESQUEMA_PEDIDOS } from './pedidos.js';
import { ESQUEMA_STATS, MIGRACIONES_STATS } from './stats.js';
import { ESQUEMA_ENCUESTA, MIGRACIONES_ENCUESTA } from './encuesta.js';

// Base de datos del panel (Cloudflare D1, plan gratuito).
//
// docs:       un registro por producto, paquete, página o ajuste (JSON en "data").
// publicado:  copia completa del contenido en el momento de pulsar «Publicar».
//             La web y los pagos usan SIEMPRE esta copia, nunca los borradores.

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS docs (tipo TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, actualizado TEXT NOT NULL, PRIMARY KEY (tipo, id))`,
  `CREATE TABLE IF NOT EXISTS publicado (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, fecha TEXT NOT NULL, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario TEXT NOT NULL UNIQUE COLLATE NOCASE, clave_hash TEXT NOT NULL, clave_sal TEXT NOT NULL, totp_secreto TEXT NOT NULL, totp_activo INTEGER NOT NULL DEFAULT 0, totp_ultimo INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sesiones (token_hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, paso TEXT NOT NULL, expira INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS recuperacion (usuario_id INTEGER NOT NULL, hash TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS intentos (clave TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS intentos_ts ON intentos (ts)`,
  `CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invitaciones (token_hash TEXT PRIMARY KEY, creado_por INTEGER NOT NULL, expira INTEGER NOT NULL, usada INTEGER NOT NULL DEFAULT 0)`,
];

const MIGRACIONES = [`ALTER TABLE pedidos ADD COLUMN pais TEXT`];

// Ajustes que se aplican al momento (no dependen de «Publicar»), como los impuestos.
const AJUSTES_DEFECTO = { impuestos: { activo: false, precios: 'incluido', idEmpresas: true, codigoFiscal: 'txcd_10000000' } };
let cacheAjustes = {};

export async function leerAjuste(env, clave) {
  const c = cacheAjustes[clave];
  if (c && c.hasta > Date.now()) return c.valor;
  await preparar(env);
  const r = await env.DB.prepare('SELECT valor FROM ajustes WHERE clave = ?').bind(clave).first();
  const valor = { ...(AJUSTES_DEFECTO[clave] || {}), ...(r ? JSON.parse(r.valor) : {}) };
  cacheAjustes[clave] = { valor, hasta: Date.now() + 30000 };
  return valor;
}

export async function guardarAjuste(env, clave, valor) {
  await env.DB.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor')
    .bind(clave, JSON.stringify(valor))
    .run();
  delete cacheAjustes[clave];
}

export const TIPOS = { producto: 'productos', paquete: 'paquetes', pagina: 'paginas', config: 'config' };
export const PAGINAS = ['inicio', 'tienda', 'producto', 'plantilla', 'ayuda', 'legal'];

let listo = null;

// Crea las tablas y, la primera vez, copia el contenido actual de la web.
export function preparar(env) {
  if (!listo) {
    listo = (async () => {
      await env.DB.batch([...ESQUEMA, ...ESQUEMA_PEDIDOS, ...ESQUEMA_STATS, ...ESQUEMA_ENCUESTA].map((s) => env.DB.prepare(s)));
      // Columnas añadidas después de crear las tablas (falla sin problema si ya existen).
      for (const s of [...MIGRACIONES, ...MIGRACIONES_STATS, ...MIGRACIONES_ENCUESTA]) {
        try { await env.DB.prepare(s).run(); } catch { /* ya existe */ }
      }
      const hay = await env.DB.prepare('SELECT COUNT(*) AS n FROM docs').first();
      if (!hay.n) await sembrar(env);
    })().catch((e) => {
      listo = null;
      throw e;
    });
  }
  return listo;
}

async function sembrar(env) {
  const sitio = env.SITIO || 'https://dicakultur.com';
  const res = await fetch(`${sitio}/assets/contenido.json`, { cf: { cacheTtl: 0 } });
  if (!res.ok) throw new Error('No se pudo leer el contenido inicial de la web.');
  const c = await res.json();
  const ahora = new Date().toISOString();
  const filas = [['config', 'general', c.config]];
  for (const [id, d] of Object.entries(c.paginas || {})) filas.push(['pagina', id, d]);
  for (const [id, d] of Object.entries(c.productos || {})) filas.push(['producto', id, d]);
  for (const [id, d] of Object.entries(c.paquetes || {})) filas.push(['paquete', id, d]);
  await env.DB.batch(
    filas.map(([t, id, d]) =>
      env.DB.prepare('INSERT OR IGNORE INTO docs (tipo, id, data, actualizado) VALUES (?, ?, ?, ?)').bind(t, id, JSON.stringify(d), ahora)
    )
  );
  const existe = await env.DB.prepare('SELECT version FROM publicado WHERE id = 1').first();
  if (!existe) await publicar(env, 0);
}

export async function leerTodo(env) {
  const { results } = await env.DB.prepare('SELECT tipo, id, data, actualizado FROM docs').all();
  const out = { config: {}, paginas: {}, productos: {}, paquetes: {} };
  let ultimo = '';
  for (const r of results) {
    const d = JSON.parse(r.data);
    if (r.tipo === 'config') out.config = d;
    else out[TIPOS[r.tipo]][r.id] = d;
    if (r.actualizado > ultimo) ultimo = r.actualizado;
  }
  return { contenido: out, ultimoCambio: ultimo };
}

export async function guardarDoc(env, tipo, id, data) {
  await env.DB.prepare(
    'INSERT INTO docs (tipo, id, data, actualizado) VALUES (?, ?, ?, ?) ON CONFLICT (tipo, id) DO UPDATE SET data = excluded.data, actualizado = excluded.actualizado'
  )
    .bind(tipo, id, JSON.stringify(data), new Date().toISOString())
    .run();
}

export async function borrarDoc(env, tipo, id) {
  const r = await env.DB.prepare('DELETE FROM docs WHERE tipo = ? AND id = ?').bind(tipo, id).run();
  // Marca un cambio para que aparezca «cambios sin publicar».
  await env.DB.prepare("UPDATE docs SET actualizado = ? WHERE tipo = 'config'").bind(new Date().toISOString()).run();
  return (r.meta?.changes || 0) > 0;
}

export async function publicar(env, version) {
  const { contenido } = await leerTodo(env);
  const anterior = await env.DB.prepare('SELECT version FROM publicado WHERE id = 1').first();
  const v = version ?? (anterior ? anterior.version + 1 : 1);
  const fecha = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO publicado (id, version, fecha, data) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET version = excluded.version, fecha = excluded.fecha, data = excluded.data'
  )
    .bind(v, fecha, JSON.stringify(contenido))
    .run();
  cache = null;
  return { version: v, fecha };
}

let cache = null;

// Contenido publicado (con caché de 30 s en memoria del Worker).
export async function leerPublicado(env, fresco = false) {
  if (!fresco && cache && cache.hasta > Date.now()) return cache.valor;
  await preparar(env);
  const r = await env.DB.prepare('SELECT version, fecha, data FROM publicado WHERE id = 1').first();
  const valor = r ? { version: r.version, fecha: r.fecha, ...JSON.parse(r.data) } : null;
  cache = { valor, hasta: Date.now() + 30000 };
  return valor;
}
