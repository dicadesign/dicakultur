// Encuesta anónima de la web («Ayúdanos a conocerte») y pregunta opcional al pagar.
// No se guarda nada personal: solo las respuestas, el país y el tipo de aparato.
import PREGUNTAS from './encuesta-preguntas.json';
import { huellaDelDia } from './stats.js';

export { PREGUNTAS };

export const ESQUEMA_ENCUESTA = [
  `CREATE TABLE IF NOT EXISTS encuestas (id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, ts INTEGER NOT NULL, huella TEXT, etapa TEXT, edad TEXT, genero TEXT, interes TEXT, pais TEXT, dispositivo TEXT)`,
  `CREATE INDEX IF NOT EXISTS encuestas_fecha ON encuestas (fecha)`,
];
export const MIGRACIONES_ENCUESTA = [`ALTER TABLE pedidos ADD COLUMN etapa TEXT`];

const valido = (clave, v) => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(PREGUNTAS[clave].opciones, v) ? v : null);

export async function guardarEncuesta(request, env, cuerpo) {
  let b;
  try { b = JSON.parse(cuerpo); } catch { return; }
  const r = {};
  for (const k of Object.keys(PREGUNTAS)) r[k] = valido(k, b?.[k]);
  if (!Object.values(r).some(Boolean)) return;
  const huella = await huellaDelDia(request, env);
  // Una respuesta por visitante y día (evita que alguien llene la encuesta muchas veces).
  const ya = await env.DB.prepare('SELECT 1 FROM encuestas WHERE huella = ? AND fecha = ?').bind(huella, new Date().toISOString().slice(0, 10)).first();
  if (ya) return;
  const ua = request.headers.get('User-Agent') || '';
  const dispositivo = /iPad|Tablet/i.test(ua) ? 'tableta' : /Mobi|Android|iPhone/i.test(ua) ? 'movil' : 'ordenador';
  await env.DB.prepare('INSERT INTO encuestas (fecha, ts, huella, etapa, edad, genero, interes, pais, dispositivo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(new Date().toISOString().slice(0, 10), Math.floor(Date.now() / 1000), huella, r.etapa, r.edad, r.genero, r.interes, request.cf?.country || null, dispositivo)
    .run();
}

// Resultados para el panel.
export async function informePublico(env, url) {
  const dias = Math.max(1, Math.min(3650, parseInt(url.searchParams.get('dias'), 10) || 365));
  const desde = new Date(Date.now() - (dias - 1) * 864e5).toISOString().slice(0, 10);
  const total = (await env.DB.prepare('SELECT COUNT(*) AS n FROM encuestas WHERE fecha >= ?').bind(desde).first()).n;
  const preguntas = {};
  for (const k of Object.keys(PREGUNTAS)) {
    const filas = (await env.DB.prepare(`SELECT ${k} AS v, COUNT(*) AS n FROM encuestas WHERE fecha >= ? AND ${k} IS NOT NULL GROUP BY ${k} ORDER BY n DESC`).bind(desde).all()).results;
    preguntas[k] = { pregunta: PREGUNTAS[k].pregunta, respuestas: filas.map((f) => ({ etiqueta: PREGUNTAS[k].opciones[f.v] || f.v, n: f.n })) };
  }
  const paises = (await env.DB.prepare('SELECT pais AS v, COUNT(*) AS n FROM encuestas WHERE fecha >= ? AND pais IS NOT NULL GROUP BY pais ORDER BY n DESC LIMIT 10').bind(desde).all()).results;
  // Etapa de quienes compran (pregunta opcional en la página de pago).
  const compradores = (await env.DB.prepare("SELECT etapa AS v, COUNT(*) AS n, SUM(total) AS ingresos FROM pedidos WHERE substr(fecha, 1, 10) >= ? AND estado = 'pagado' AND prueba = 0 AND etapa IS NOT NULL GROUP BY etapa ORDER BY n DESC").bind(desde).all()).results
    .map((f) => ({ etiqueta: PREGUNTAS.etapa.opciones[f.v] || f.v, n: f.n, ingresos: f.ingresos || 0 }));
  const conEtapa = compradores.reduce((s, f) => s + f.n, 0);
  return { dias, total, preguntas, paises, compradores, conEtapa };
}
