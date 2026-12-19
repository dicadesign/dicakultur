// Inicio de sesión del panel admin: usuario + contraseña + 2FA (TOTP) y códigos de recuperación.
//
// - Contraseñas: PBKDF2-SHA256 (100 000 iteraciones, sal aleatoria). Nunca se guardan en claro.
// - 2FA: códigos de 6 cifras cada 30 s (RFC 6238), compatibles con Google/Microsoft Authenticator.
// - Sesiones: cookie __Host-dk (HttpOnly, Secure, SameSite=Strict). En la base de datos solo se guarda su hash.
// - Bloqueo: 5 intentos fallidos por usuario o 20 por IP en 15 minutos.

const enc = new TextEncoder();
const ITER = 100000;
const SESION_HORAS = 12;
const PASO_MIN = 10; // minutos para completar el segundo paso (2FA)
const VENTANA_MIN = 15;

// ---------- utilidades ----------

export const aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function sha256(texto) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(texto)));
}

// Comparación en tiempo constante de dos textos (vía sus hashes).
export async function iguales(a, b) {
  const [x, y] = await Promise.all([sha256(String(a)), sha256(String(b))]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

export async function hashClave(clave, salHex) {
  const sal = salHex || hex(aleatorio(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(sal), iterations: ITER },
    key,
    256
  );
  return { sal, hash: hex(bits) };
}

export function claveValida(clave) {
  if (typeof clave !== 'string' || clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (clave.length > 200) return 'La contraseña es demasiado larga.';
  return null;
}

// ---------- TOTP ----------

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(bytes) {
  let bits = 0, valor = 0, out = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}

function desdeBase32(s) {
  const limpio = s.replace(/=+$/, '').toUpperCase();
  let bits = 0, valor = 0;
  const out = [];
  for (const c of limpio) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export async function codigoTotp(secreto, paso) {
  const key = await crypto.subtle.importKey('raw', desdeBase32(secreto), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new Uint8Array(8);
  let n = paso;
  for (let i = 7; i >= 0; i--) {
    msg[i] = n & 255;
    n = Math.floor(n / 256);
  }
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[19] & 15;
  const num = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(num % 1000000).padStart(6, '0');
}

// Devuelve el paso de tiempo aceptado (para impedir reutilizar el mismo código) o null.
export async function verificarTotp(secreto, codigo, ultimoPaso = 0) {
  const c = String(codigo || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const ahora = Math.floor(Date.now() / 30000);
  for (const d of [0, -1, 1]) {
    const paso = ahora + d;
    if (paso <= ultimoPaso) continue;
    if (await iguales(await codigoTotp(secreto, paso), c)) return paso;
  }
  return null;
}

export const nuevoSecretoTotp = () => base32(aleatorio(20));

export function nuevosCodigosRecuperacion() {
  const alf = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => {
    const b = aleatorio(10);
    const s = [...b].map((x) => alf[x % alf.length]).join('');
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

const normalizarRecuperacion = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export async function hashRecuperacion(codigos) {
  return Promise.all(codigos.map((c) => sha256('rec:' + normalizarRecuperacion(c))));
}

// ---------- sesiones ----------

export function leerCookie(request) {
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)__Host-dk=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export function cookieSesion(token, maxAge) {
  return `__Host-dk=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

export async function crearSesion(env, usuarioId, paso) {
  const token = b64url(aleatorio(32));
  const minutos = paso === 'ok' ? SESION_HORAS * 60 : PASO_MIN;
  const expira = Date.now() + minutos * 60000;
  await env.DB.prepare('INSERT INTO sesiones (token_hash, usuario_id, paso, expira) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), usuarioId, paso, expira)
    .run();
  await env.DB.prepare('DELETE FROM sesiones WHERE expira < ?').bind(Date.now()).run();
  return { token, cookie: cookieSesion(token, minutos * 60) };
}

export async function leerSesion(env, request) {
  const token = leerCookie(request);
  if (!token) return null;
  const hash = await sha256(token);
  const s = await env.DB.prepare(
    'SELECT s.token_hash, s.paso, s.expira, u.id AS usuario_id, u.usuario, u.totp_secreto, u.totp_activo, u.totp_ultimo FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token_hash = ?'
  )
    .bind(hash)
    .first();
  if (!s || s.expira < Date.now()) return null;
  return s;
}

export async function cerrarSesion(env, request) {
  const token = leerCookie(request);
  if (token) await env.DB.prepare('DELETE FROM sesiones WHERE token_hash = ?').bind(await sha256(token)).run();
}

// ---------- intentos fallidos ----------

export async function bloqueado(env, ip, usuario) {
  const desde = Date.now() - VENTANA_MIN * 60000;
  const r = await env.DB.prepare(
    "SELECT SUM(CASE WHEN clave = ? THEN 1 ELSE 0 END) AS porIp, SUM(CASE WHEN clave = ? THEN 1 ELSE 0 END) AS porUsuario FROM intentos WHERE ts > ?"
  )
    .bind('ip:' + ip, 'u:' + String(usuario || '').toLowerCase(), desde)
    .first();
  return (r?.porIp || 0) >= 20 || (r?.porUsuario || 0) >= 5;
}

export async function registrarFallo(env, ip, usuario) {
  const ahora = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO intentos (clave, ts) VALUES (?, ?)').bind('ip:' + ip, ahora),
    env.DB.prepare('INSERT INTO intentos (clave, ts) VALUES (?, ?)').bind('u:' + String(usuario || '').toLowerCase(), ahora),
    env.DB.prepare('DELETE FROM intentos WHERE ts < ?').bind(ahora - VENTANA_MIN * 60000),
  ]);
}

export async function limpiarFallos(env, usuario) {
  await env.DB.prepare('DELETE FROM intentos WHERE clave = ?').bind('u:' + String(usuario || '').toLowerCase()).run();
}

// Comprueba un código 2FA o, si no lo es, un código de recuperación (que se gasta).
export async function verificarSegundoFactor(env, u, codigo) {
  const paso = await verificarTotp(u.totp_secreto, codigo, u.totp_ultimo || 0);
  if (paso) {
    await env.DB.prepare('UPDATE usuarios SET totp_ultimo = ? WHERE id = ?').bind(paso, u.usuario_id ?? u.id).run();
    return true;
  }
  const norm = normalizarRecuperacion(codigo);
  if (norm.length !== 10) return false;
  const h = await sha256('rec:' + norm);
  const r = await env.DB.prepare('DELETE FROM recuperacion WHERE usuario_id = ? AND hash = ?').bind(u.usuario_id ?? u.id, h).run();
  return (r.meta?.changes || 0) > 0;
}
