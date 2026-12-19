// Trae el contenido PUBLICADO desde el panel admin y lo escribe en data/ antes de generar la web.
// Uso: node scripts/importar.mjs
//
// - Si data/config.json no tiene "contenidoApi", no hace nada (se usa lo que hay en el repositorio).
// - Si el panel no responde, termina con error para que NO se publique una web incompleta.
// - Las fotos subidas en el panel (/media/...) se descargan a assets/uploads/.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const config = JSON.parse(readFileSync('data/config.json', 'utf8'));
const API = (process.env.CONTENIDO_API || config.contenidoApi || '').replace(/\/+$/, '');
if (!API) {
  console.log('Sin "contenidoApi": se usa el contenido del repositorio.');
  process.exit(0);
}

async function traer(url, tipo = 'json') {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'dicakultur-build' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return tipo === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (intento === 3) throw new Error(`No se pudo leer ${url}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 2000 * intento));
    }
  }
}

const c = await traer(`${API}/api/exportar`);
if (!c || typeof c !== 'object' || !c.productos || !c.paginas || !c.config) throw new Error('El panel devolvió un contenido incompleto.');
for (const p of ['inicio', 'tienda', 'producto', 'plantilla', 'ayuda', 'legal'])
  if (!c.paginas[p]) throw new Error(`Falta la página «${p}» en el panel.`);

// Descarga las fotos del panel y cambia sus direcciones.
mkdirSync('assets/uploads', { recursive: true });
const media = new Set();
const recorrer = (v) => {
  if (typeof v === 'string') {
    const m = v.match(/^\/media\/([a-z0-9]{8,40}\.(?:webp|jpg|png|gif|pdf))$/);
    if (m) { media.add(m[1]); return `/assets/uploads/${m[1]}`; }
    return v;
  }
  if (Array.isArray(v)) return v.map(recorrer);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, recorrer(x)]));
  return v;
};
const limpio = recorrer({ config: c.config, paginas: c.paginas, productos: c.productos, paquetes: c.paquetes });
for (const nombre of media) {
  const destino = join('assets/uploads', nombre);
  if (!existsSync(destino)) writeFileSync(destino, await traer(`${API}/media/${nombre}`, 'buffer'));
}

const escribir = (f, d) => writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
// Los datos técnicos de conexión siempre salen del repositorio.
escribir('data/config.json', { ...limpio.config, checkoutApi: config.checkoutApi, contenidoApi: config.contenidoApi });
for (const [id, d] of Object.entries(limpio.paginas)) escribir(`data/contenido/${id}.json`, d);
for (const dir of ['productos', 'paquetes']) {
  rmSync(`data/${dir}`, { recursive: true, force: true });
  mkdirSync(`data/${dir}`, { recursive: true });
}
for (const [id, d] of Object.entries(limpio.productos)) if (/^[a-z0-9-]+$/.test(id)) escribir(`data/productos/${id}.json`, d);
for (const [id, d] of Object.entries(limpio.paquetes)) if (/^[a-z0-9-]+$/.test(id)) escribir(`data/paquetes/${id}.json`, d);
escribir('data/publicacion.json', { version: c.version ?? 0, fecha: c.fecha ?? null });
console.log(`Contenido del panel importado (versión ${c.version}, ${Object.keys(limpio.productos).length} productos, ${media.size} archivos).`);
