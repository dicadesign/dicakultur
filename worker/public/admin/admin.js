// Panel admin de dica kultur (sin dependencias, salvo qrcode.js para el código QR del 2FA).
'use strict';

// ======================= utilidades =======================

const S = {
  estado: null,     // /api/estado
  contenido: null,  // { config, paginas, productos, paquetes }
  publicado: null,  // { version, fecha }
  sinPublicar: false,
  publicando: false,
  sucio: false,     // hay cambios sin guardar en el formulario abierto
  plantillas: {},
};

const $app = document.getElementById('app');

function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const clonar = (v) => JSON.parse(JSON.stringify(v));

let temporizadorAviso;
function aviso(msg, mal = false) {
  const el = document.getElementById('aviso');
  el.textContent = msg;
  el.className = 'visible' + (mal ? ' mal' : '');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => (el.className = ''), mal ? 6000 : 3000);
}

function modal(titulo, texto, botones) {
  return new Promise((resolver) => {
    const fondo = h('div', { class: 'fondo-modal', role: 'dialog', 'aria-modal': 'true' });
    const cerrar = (v) => {
      fondo.remove();
      document.removeEventListener('keydown', esc);
      resolver(v);
    };
    const esc = (e) => e.key === 'Escape' && cerrar(null);
    document.addEventListener('keydown', esc);
    fondo.append(
      h('div', { class: 'modal' },
        h('h2', {}, titulo),
        typeof texto === 'string' ? h('p', {}, texto) : texto,
        h('div', { class: 'fila-botones', style: 'justify-content: flex-end; margin-top: 16px' },
          botones.map((b) => h('button', { type: 'button', class: 'btn ' + (b.clase || ''), onclick: () => cerrar(b.valor) }, b.texto)))
      )
    );
    fondo.addEventListener('click', (e) => e.target === fondo && cerrar(null));
    document.body.append(fondo);
    fondo.querySelector('.modal .fila-botones button:last-child').focus();
  });
}

async function api(ruta, { metodo = 'GET', datos, cuerpo, tipo } = {}) {
  const opciones = { method: metodo, headers: { 'X-DK-Admin': '1' }, credentials: 'same-origin' };
  if (datos !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(datos);
  } else if (cuerpo) {
    opciones.headers['Content-Type'] = tipo;
    opciones.body = cuerpo;
  }
  let res;
  try {
    res = await fetch('/api' + ruta, opciones);
  } catch {
    throw new Error('Sin conexión. Revisa tu internet e inténtalo de nuevo.');
  }
  let body = {};
  try { body = await res.json(); } catch { /* vacío */ }
  if (res.status === 401 && S.estado?.usuario && !ruta.startsWith('/entrar') && !ruta.startsWith('/cuenta')) {
    S.estado.usuario = null;
    S.sucio = false;
    aviso('Tu sesión ha caducado. Vuelve a entrar.', true);
    pantallaEntrar();
    throw new Error('Sesión caducada.');
  }
  if (!res.ok) throw new Error(body.error || 'Algo salió mal. Inténtalo de nuevo.');
  return body;
}

// Botón que se desactiva mientras trabaja y muestra el error si falla.
function accion(boton, fn, errorEl) {
  return async (e) => {
    e?.preventDefault();
    if (errorEl) errorEl.textContent = '';
    const texto = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Un momento…';
    try {
      await fn();
    } catch (err) {
      if (errorEl) errorEl.textContent = err.message;
      else aviso(err.message, true);
    } finally {
      boton.disabled = false;
      boton.textContent = texto;
    }
  };
}

const urlImagen = (u) => (!u ? '' : /^(https?:|data:|blob:)/.test(u) || u.startsWith('/media/') ? u : (S.estado?.sitio || '') + u);
const eur = (n) => (typeof n === 'number' ? n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' }) : 'Sin precio');
const slugDe = (s) =>
  String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function fecha(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
}

// Reduce las fotos antes de subirlas (máx. 1800 px, WebP) para que carguen rápido.
async function prepararArchivo(archivo) {
  if (archivo.type === 'application/pdf') return { cuerpo: archivo, tipo: archivo.type };
  if (!/^image\/(jpeg|png|webp)$/.test(archivo.type)) {
    if (archivo.type === 'image/gif') return { cuerpo: archivo, tipo: archivo.type };
    throw new Error('Formato no admitido. Usa JPG, PNG, WebP o GIF.');
  }
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, 1800 / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
  const blob = await new Promise((r) => lienzo.toBlob(r, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') return { cuerpo: archivo, tipo: archivo.type };
  return { cuerpo: blob, tipo: 'image/webp' };
}

function elegirArchivo(acepta) {
  return new Promise((resolver) => {
    const input = h('input', { type: 'file', accept: acepta, class: 'oculto' });
    input.addEventListener('change', () => {
      resolver(input.files[0] || null);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}

async function subir(acepta = 'image/jpeg,image/png,image/webp,image/gif') {
  const archivo = await elegirArchivo(acepta);
  if (!archivo) return null;
  if (archivo.size > 25 * 1024 * 1024) throw new Error('El archivo pesa demasiado (máximo 25 MB).');
  aviso('Subiendo…');
  const { cuerpo, tipo } = await prepararArchivo(archivo);
  const r = await api('/media', { metodo: 'POST', cuerpo, tipo });
  aviso('Archivo subido ✓');
  return r.url;
}

// ======================= textos del panel =======================

const ETIQUETAS = {
  seo: 'Buscadores (Google)', descripcion: 'Descripción', portada: 'Portada', etiqueta: 'Antetítulo', titulo: 'Título',
  titulo1: 'Título (línea 1)', titulo2: 'Título (línea 2)', titulo3: 'Título (línea 3)', intro: 'Texto de introducción',
  boton: 'Texto del botón', boton1: 'Botón principal', boton2: 'Botón secundario', botonTexto: 'Texto del botón',
  botonEnlace: 'Enlace del botón', imagen: 'Imagen', imagenAlt: 'Descripción de la imagen (accesibilidad)',
  objetivos: '«¿Qué quieres mejorar hoy?»', tarjetas: 'Tarjetas', icono: 'Icono', texto: 'Texto', color: 'Color',
  enlace: 'Enlace', recomendador: 'Recomendador «¿Qué recurso va contigo?»', textoGratis: 'Texto «empezar gratis»',
  enlaceGratis: 'Enlace «empezar gratis»', opciones: 'Opciones', producto: 'Producto', razon: 'Por qué se recomienda',
  seleccion: 'Selección destacada', destacados: 'Productos destacados', paquetes: 'Paquetes', cinta: 'Cinta animada',
  gratis: 'Plantilla gratis', aprende: 'Aprende gratis (artículos y videos)', articulos: 'Artículos y videos',
  tipo: 'Tipo (Video, Artículo…)', recurso: 'Producto relacionado', historia: 'Mi historia', cita: 'Cita destacada',
  comunidad: 'Comunidad / newsletter', puntos: 'Puntos', newsletterTitulo: 'Título del newsletter',
  consentimiento: 'Texto de consentimiento', graciasTitulo: 'Título tras suscribirse', graciasTexto: 'Texto tras suscribirse',
  buscarEtiqueta: 'Etiqueta del buscador', buscarEjemplo: 'Ejemplo en el buscador', sinResultadosTitulo: 'Sin resultados: título',
  sinResultadosTexto: 'Sin resultados: texto', paquetesEtiqueta: 'Paquetes: antetítulo', paquetesTitulo: 'Paquetes: título',
  paquetesIntro: 'Paquetes: introducción', notaFinal: 'Nota final', incluyeEtiqueta: 'Etiqueta «Qué incluye»',
  paraQuienEtiqueta: 'Etiqueta «Para quién es»', botonGratis: 'Botón «plantilla gratis»', faqEtiqueta: 'Preguntas: antetítulo',
  faqTitulo: 'Preguntas: título', faq: 'Preguntas frecuentes', pregunta: 'Pregunta', respuesta: 'Respuesta',
  relacionadosTitulo: 'Título «También te puede interesar»', pdf: 'Archivo PDF (opcional)', seccion1: 'Apartado 1',
  seccion2: 'Apartado 2', seccion3: 'Apartado 3', entrega: 'Entrega digital', paginas: 'Páginas legales', slug: 'Dirección (slug)',
  tituloCorto: 'Título corto (pie de página)', anuncio: 'Anuncio superior', lema: 'Lema', tiendaDemo: 'Modo demostración (precios de ejemplo, sin pagos reales)',
  email: 'Correo de contacto', newsletterAction: 'Dirección del formulario del newsletter (proveedor)', redes: 'Redes sociales',
  busquedasPopulares: 'Búsquedas populares (buscador)',
};
const OCULTOS = new Set(['checkoutApi', 'contenidoApi']);
const LARGOS = new Set(['texto', 'intro', 'descripcion', 'razon', 'cita', 'respuesta', 'consentimiento', 'graciasTexto', 'paraQuien', 'notaFinal', 'sinResultadosTexto', 'entrega']);
const COLORES = { azul: 'Azul', lima: 'Lima', amarillo: 'Amarillo', celeste: 'Celeste' };
const PAGINAS = { inicio: 'Inicio', tienda: 'Tienda', producto: 'Página de producto', plantilla: 'Plantilla gratis', ayuda: 'Ayuda', legal: 'Páginas legales' };
const PLANTILLAS = {
  tarjetas: { icono: '✳', titulo: '', texto: '', color: 'azul', enlace: '' },
  opciones: { etiqueta: '', producto: '', razon: '' },
  articulos: { tipo: 'Artículo', titulo: '', imagen: '', imagenAlt: '', enlace: '', recurso: '' },
  faq: { pregunta: '', respuesta: '' },
  paginas: { slug: '', titulo: '', tituloCorto: '', descripcion: '', texto: '' },
};

const etiqueta = (k) => ETIQUETAS[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

function vacioComo(modelo) {
  if (Array.isArray(modelo)) return [];
  if (modelo && typeof modelo === 'object') return Object.fromEntries(Object.entries(modelo).map(([k, v]) => [k, vacioComo(v)]));
  if (typeof modelo === 'number') return 0;
  if (typeof modelo === 'boolean') return false;
  return '';
}

function recogerPlantillas(v, clave) {
  if (Array.isArray(v)) {
    const obj = v.find((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (obj && clave && !S.plantillas[clave]) S.plantillas[clave] = vacioComo(obj);
    v.forEach((x) => recogerPlantillas(x));
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) recogerPlantillas(x, k);
  }
}

// ======================= acceso =======================

function pantallaAcceso(titulo, texto, ...cuerpo) {
  $app.replaceChildren(
    h('main', { class: 'acceso' },
      h('div', { class: 'tarjeta-acceso' },
        h('div', { class: 'logo' }, 'dica ', h('i', {}, 'kultur'), h('b', {}, '✳')),
        h('h1', {}, titulo),
        texto ? h('p', {}, texto) : null,
        ...cuerpo))
  );
  const primero = $app.querySelector('input');
  if (primero) primero.focus();
}

function svg(d) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '20');
  s.setAttribute('height', '20');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  for (const x of d) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', x);
    s.append(p);
  }
  return s;
}
const OJO_ABIERTO = () => svg(['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']);
const OJO_CERRADO = () => svg(['M3 3l18 18', 'M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1', 'M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.7-1.3', 'M9.9 9.9a3 3 0 0 0 4.2 4.2']);

function campo(etq, input, ayuda) {
  const id = 'c' + Math.random().toString(36).slice(2, 9);
  input.id = id;
  let control = input;
  if (input.type === 'password') {
    const ojo = h('button', { type: 'button', class: 'ojo', 'aria-label': 'Mostrar contraseña', title: 'Mostrar contraseña' }, OJO_ABIERTO());
    ojo.addEventListener('click', () => {
      const ver = input.type === 'password';
      input.type = ver ? 'text' : 'password';
      ojo.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
      ojo.title = ojo.getAttribute('aria-label');
      ojo.replaceChildren(ver ? OJO_CERRADO() : OJO_ABIERTO());
      input.focus();
    });
    control = h('div', { class: 'con-ojo' }, input, ojo);
  }
  return h('div', { class: 'campo' }, h('label', { for: id }, etq), control, ayuda ? h('small', {}, ayuda) : null);
}

function pantallaInvitacion(token) {
  const usuario = h('input', { type: 'text', autocomplete: 'username', required: true });
  const clave = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '12' });
  const repetir = h('input', { type: 'password', autocomplete: 'new-password', required: true });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { type: 'submit', class: 'btn btn-primario', style: 'width: 100%' }, 'Siguiente: activar 2FA');
  const form = h('form', {}, error,
    campo('Tu usuario', usuario, 'Por ejemplo, tu nombre o tu correo.'),
    campo('Contraseña', clave, 'Mínimo 12 caracteres. Mejor una frase que puedas recordar.'),
    campo('Repite la contraseña', repetir),
    boton);
  form.addEventListener('submit', accion(boton, async () => {
    if (clave.value !== repetir.value) throw new Error('Las contraseñas no coinciden.');
    const r = await api('/invitacion', { metodo: 'POST', datos: { token, usuario: usuario.value, clave: clave.value } });
    history.replaceState(null, '', '/admin/');
    pantallaActivar2fa(r);
  }, error));
  pantallaAcceso('Te han invitado al panel de dica kultur', 'Crea tu acceso: elige un usuario y una contraseña. Después activarás la verificación en dos pasos con tu móvil.', form);
}

async function abrirInvitacion(token) {
  try {
    await api('/invitacion?token=' + encodeURIComponent(token));
    pantallaInvitacion(token);
  } catch (e) {
    pantallaAcceso('Invitación no válida', e.message,
      h('a', { class: 'btn btn-primario', href: '/admin/', style: 'width: 100%' }, 'Ir al inicio de sesión'));
  }
}

function pantallaEntrar() {
  const usuario = h('input', { type: 'text', autocomplete: 'username', required: true });
  const clave = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { type: 'submit', class: 'btn btn-primario', style: 'width: 100%' }, 'Continuar');
  const form = h('form', {}, error, campo('Usuario', usuario), campo('Contraseña', clave), boton);
  form.addEventListener('submit', accion(boton, async () => {
    await api('/entrar', { metodo: 'POST', datos: { usuario: usuario.value, clave: clave.value } });
    pantallaCodigo();
  }, error));
  pantallaAcceso('Entrar al panel', 'Gestiona los textos, las fotos y los productos de dicakultur.com.', form);
}

function pantallaCodigo() {
  const codigo = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '11', required: true, style: 'font-size: 22px; letter-spacing: 4px; text-align: center' });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { type: 'submit', class: 'btn btn-primario', style: 'width: 100%' }, 'Entrar');
  const form = h('form', {}, error,
    campo('Código de verificación', codigo, '¿Perdiste el móvil? Escribe uno de tus códigos de recuperación (por ejemplo, abcde-12345).'),
    boton,
    h('p', { style: 'margin: 14px 0 0; text-align: center' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); pantallaEntrar(); } }, '← Volver')));
  form.addEventListener('submit', accion(boton, async () => {
    await api('/entrar/2fa', { metodo: 'POST', datos: { codigo: codigo.value } });
    await iniciar();
  }, error));
  pantallaAcceso('Verificación en dos pasos', 'Abre tu app de autenticación y escribe el código de 6 cifras de «dica kultur».', form);
}

function pantallaConfigurar() {
  if (!S.estado.claveInicial) {
    pantallaAcceso('Falta un paso en Cloudflare',
      'Para crear tu cuenta, añade en Cloudflare (Worker «dicakultur» → Settings → Variables and Secrets) un secreto llamado ADMIN_CLAVE_INICIAL con una clave que elijas. Después, recarga esta página.');
    return;
  }
  const inicial = h('input', { type: 'password', autocomplete: 'off', required: true });
  const usuario = h('input', { type: 'text', autocomplete: 'username', required: true });
  const clave = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '12' });
  const repetir = h('input', { type: 'password', autocomplete: 'new-password', required: true });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { type: 'submit', class: 'btn btn-primario', style: 'width: 100%' }, 'Siguiente: activar 2FA');
  const form = h('form', {}, error,
    campo('Clave inicial', inicial, 'La que guardaste en Cloudflare como ADMIN_CLAVE_INICIAL.'),
    campo('Tu usuario', usuario, 'Por ejemplo, tu nombre o tu correo.'),
    campo('Contraseña nueva', clave, 'Mínimo 12 caracteres. Mejor una frase que puedas recordar.'),
    campo('Repite la contraseña', repetir),
    boton);
  form.addEventListener('submit', accion(boton, async () => {
    if (clave.value !== repetir.value) throw new Error('Las contraseñas no coinciden.');
    const r = await api('/configurar', { metodo: 'POST', datos: { claveInicial: inicial.value, usuario: usuario.value, clave: clave.value } });
    pantallaActivar2fa(r);
  }, error));
  pantallaAcceso('Crea tu cuenta', 'Solo se hace una vez. Después entrarás con tu usuario, tu contraseña y un código de tu móvil.', form);
}

function imagenQr(texto) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  return h('img', { src: qr.createDataURL(6, 2), alt: 'Código QR para tu app de autenticación' });
}

function pantallaActivar2fa({ secreto, otpauth }) {
  const codigo = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', required: true, style: 'font-size: 22px; letter-spacing: 4px; text-align: center' });
  const error = h('p', { class: 'error', role: 'alert' });
  const boton = h('button', { type: 'submit', class: 'btn btn-primario', style: 'width: 100%' }, 'Activar');
  const form = h('form', {}, error, campo('Código de 6 cifras', codigo), boton);
  form.addEventListener('submit', accion(boton, async () => {
    const r = await api('/configurar/2fa', { metodo: 'POST', datos: { codigo: codigo.value } });
    pantallaCodigosRecuperacion(r.codigos, () => iniciar());
  }, error));
  pantallaAcceso('Activa la verificación en dos pasos',
    '1. Abre Google Authenticator o Microsoft Authenticator en tu móvil. 2. Pulsa «+» y escanea este código. 3. Escribe el código de 6 cifras que aparece.',
    h('div', { class: 'qr' }, imagenQr(otpauth)),
    h('details', { style: 'margin-bottom: 16px' }, h('summary', {}, '¿No puedes escanear? Escribe esta clave'), h('p', { class: 'secreto', style: 'margin-top: 8px' }, secreto.match(/.{1,4}/g).join(' '))),
    form);
}

function bloqueCodigos(codigos) {
  const copiar = h('button', { type: 'button', class: 'btn btn-chico' }, 'Copiar');
  copiar.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(codigos.join('\n')); aviso('Códigos copiados'); } catch { aviso('No se pudo copiar. Anótalos a mano.', true); }
  });
  const descargar = h('button', { type: 'button', class: 'btn btn-chico' }, 'Descargar .txt');
  descargar.addEventListener('click', () => {
    const blob = new Blob([`Códigos de recuperación · panel dica kultur\nCada código sirve una sola vez.\n\n${codigos.join('\n')}\n`], { type: 'text/plain' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'dicakultur-codigos-recuperacion.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  return [h('div', { class: 'codigos' }, codigos.map((c) => h('span', {}, c))), h('div', { class: 'fila-botones', style: 'margin-bottom: 16px' }, copiar, descargar)];
}

function pantallaCodigosRecuperacion(codigos, seguir) {
  const ok = h('input', { type: 'checkbox' });
  const boton = h('button', { type: 'button', class: 'btn btn-primario', style: 'width: 100%', disabled: true, onclick: seguir }, 'Ir al panel');
  ok.addEventListener('change', () => (boton.disabled = !ok.checked));
  pantallaAcceso('Guarda tus códigos de recuperación',
    'Si pierdes el móvil, podrás entrar con uno de estos códigos (cada uno sirve una sola vez). Guárdalos en un lugar seguro, por ejemplo en tu gestor de contraseñas.',
    ...bloqueCodigos(codigos),
    h('label', { class: 'check', style: 'margin-bottom: 16px' }, ok, 'Los he guardado en un lugar seguro'),
    boton);
}

// ======================= panel =======================

async function cargarContenido() {
  const r = await api('/contenido');
  S.contenido = r.contenido;
  S.publicado = r.publicado;
  S.sinPublicar = r.sinPublicar;
  S.plantillas = clonar(PLANTILLAS);
  recogerPlantillas(S.contenido.paginas);
}

function marcarSinPublicar() {
  S.sinPublicar = true;
  pintarEstado();
}

function pintarEstado() {
  const el = document.getElementById('estado');
  const boton = document.getElementById('publicar');
  if (!el) return;
  if (S.publicando) {
    el.className = 'estado trabajando';
    el.textContent = 'Publicando en la web…';
  } else if (S.sinPublicar) {
    el.className = 'estado pendiente';
    el.textContent = 'Hay cambios guardados sin publicar';
  } else {
    el.className = 'estado';
    el.textContent = S.publicado?.fecha && S.publicado.version > 0 ? `Todo publicado · ${fecha(S.publicado.fecha)}` : 'Todo publicado';
  }
  boton.disabled = S.publicando || !S.sinPublicar;
}

async function publicarCambios() {
  if (S.sucio) {
    aviso('Primero guarda (o descarta) los cambios del formulario abierto.', true);
    return;
  }
  const ok = await modal('¿Publicar los cambios?', 'La web se actualizará con todo lo que has guardado. Tarda 1 o 2 minutos.', [
    { texto: 'Cancelar', valor: false },
    { texto: 'Publicar', valor: true, clase: 'btn-amarillo' },
  ]);
  if (!ok) return;
  S.publicando = true;
  pintarEstado();
  try {
    const r = await api('/publicar', { metodo: 'POST' });
    S.publicado = { version: r.version, fecha: r.fecha };
    S.sinPublicar = false;
    if (r.automatico) aviso('Publicando… la web se actualiza en 1–2 minutos.');
    else if (r.motivo && r.motivo !== 'sin-token') aviso(`No se pudo avisar a GitHub (${r.motivo}). La web se actualizará en los próximos 15 minutos.`, true);
    else aviso('Guardado. La web se actualizará en los próximos 15 minutos.');
    vigilarPublicacion(r.version, r.automatico ? 5 : 25);
  } catch (e) {
    S.publicando = false;
    aviso(e.message, true);
    pintarEstado();
  }
}

function vigilarPublicacion(version, minutos) {
  const hasta = Date.now() + minutos * 60000;
  const mirar = async () => {
    try {
      const r = await api('/publicacion');
      if (r.web !== null && r.web >= version) {
        S.publicando = false;
        pintarEstado();
        aviso('¡Listo! La web ya muestra los cambios ✓');
        return;
      }
    } catch { /* se reintenta */ }
    if (Date.now() < hasta) setTimeout(mirar, 15000);
    else {
      S.publicando = false;
      pintarEstado();
    }
  };
  setTimeout(mirar, 20000);
}

function enlaceMenu(href, texto, clase = '') {
  const activo = location.hash === href || (href !== '#/' && location.hash.startsWith(href + '/'));
  return h('a', { href, class: (activo ? 'activo ' : '') + clase }, texto);
}

// Grupos del menú lateral plegables. Se abre solo el grupo de la sección actual
// y los que la persona dejó abiertos (se recuerda en este navegador).
function gruposAbiertos() {
  try { return JSON.parse(localStorage.getItem('dk-menu') || '[]'); } catch { return []; }
}
function grupoMenu(id, titulo, enlaces) {
  const activo = enlaces.some((a) => a.classList.contains('activo'));
  const det = h('details', { class: 'grupo-menu', open: activo || gruposAbiertos().includes(id) },
    h('summary', { class: 'grupo' }, titulo), ...enlaces);
  // Solo se recuerda lo que la persona abre o cierra con un clic (el evento
  // toggle también salta al crear un grupo ya abierto).
  let porClic = false;
  det.firstChild.addEventListener('click', () => { porClic = true; });
  det.addEventListener('toggle', () => {
    if (!porClic) return;
    porClic = false;
    const lista = gruposAbiertos().filter((g) => g !== id);
    if (det.open) lista.push(id);
    try { localStorage.setItem('dk-menu', JSON.stringify(lista)); } catch { /* sin almacenamiento */ }
  });
  return det;
}

function pintarPanel(contenido) {
  const panel = h('div', { class: 'panel' });
  const cerrarMenu = () => panel.classList.remove('menu-abierto');
  const lateral = h('nav', { class: 'lateral', 'aria-label': 'Secciones', onclick: (e) => e.target.tagName === 'A' && cerrarMenu() },
    h('div', { class: 'logo' }, 'dica ', h('i', {}, 'kultur'), h('b', {}, '✳'), h('small', {}, 'PANEL')),
    grupoMenu('tienda', 'Tienda', [
      enlaceMenu('#/productos', 'Productos'),
      enlaceMenu('#/paquetes', 'Paquetes')]),
    grupoMenu('analisis', 'Análisis', [
      enlaceMenu('#/live', 'Live-View'),
      enlaceMenu('#/estadisticas', 'Estadísticas'),
      enlaceMenu('#/publico', 'Tu público')]),
    grupoMenu('ventas', 'Ventas', [
      enlaceMenu('#/pedidos', 'Pedidos'),
      enlaceMenu('#/clientes', 'Clientes'),
      enlaceMenu('#/impuestos', 'Impuestos')]),
    grupoMenu('paginas', 'Páginas', Object.entries(PAGINAS).map(([id, t]) => enlaceMenu('#/paginas/' + id, t, 'sub'))),
    grupoMenu('general', 'General', [
      enlaceMenu('#/ajustes', 'Ajustes de la web'),
      enlaceMenu('#/usuarios', 'Usuarios'),
      enlaceMenu('#/cuenta', 'Mi cuenta')]),
    h('div', { class: 'pie' },
      h('div', {}, 'Sesión: ', h('strong', {}, S.estado.usuario)),
      h('button', { type: 'button', onclick: salir }, 'Cerrar sesión')));
  const barra = h('header', { class: 'barra' },
    h('div', { class: 'fila-botones' },
      h('button', { type: 'button', class: 'btn btn-icono menu-movil', 'aria-label': 'Menú', onclick: () => panel.classList.toggle('menu-abierto') }, '☰'),
      h('span', { id: 'estado', class: 'estado' })),
    h('div', { class: 'fila-botones' },
      h('a', { class: 'btn btn-chico', href: S.estado.sitio, target: '_blank', rel: 'noopener' }, 'Ver la web ↗'),
      h('button', { type: 'button', id: 'publicar', class: 'btn btn-amarillo', onclick: publicarCambios }, 'Publicar cambios')));
  panel.append(lateral, h('div', { class: 'principal' }, barra, h('main', { class: 'contenido' }, contenido)));
  $app.replaceChildren(panel);
  pintarEstado();
  window.scrollTo(0, 0);
}

async function salir() {
  try { await api('/salir', { metodo: 'POST' }); } catch { /* da igual */ }
  S.estado.usuario = null;
  S.publicando = false;
  S.sucio = false;
  pantallaEntrar();
}

// ======================= productos =======================

function vistaProductos() {
  const lista = Object.entries(S.contenido.productos).sort(([, a], [, b]) => (a.orden ?? 999) - (b.orden ?? 999) || a.nombre.localeCompare(b.nombre));
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Productos'), h('p', {}, `${lista.length} productos. Los desactivados no se muestran en la tienda.`)),
      h('a', { class: 'btn btn-primario', href: '#/productos/nuevo' }, '+ Nuevo producto')),
    h('div', { class: 'lista' },
      lista.length ? lista.map(([slug, p]) =>
        h('div', { class: 'item' },
          p.imagen ? h('img', { src: urlImagen(p.imagen), alt: '' }) : h('div', { class: 'sin-foto' }, '✳'),
          h('div', {},
            h('strong', {}, p.nombre,
              p.activo === false ? h('span', { class: 'etiqueta-estado off' }, 'Oculto') : null,
              typeof p.precio !== 'number' ? h('span', { class: 'etiqueta-estado aviso' }, 'Sin precio') : null),
            h('span', {}, [p.categoria, eur(p.precio)].filter(Boolean).join(' · '))),
          h('div', { class: 'fila-botones' }, h('a', { class: 'btn btn-chico', href: '#/productos/' + slug }, 'Editar')))) :
        h('p', {}, 'Todavía no hay productos.')),
  ];
}

function inputTexto(obj, clave, props = {}) {
  return h('input', { type: 'text', value: obj[clave] ?? '', ...props, oninput: (e) => { obj[clave] = e.target.value; ensuciar(); } });
}

function areaTexto(obj, clave, props = {}) {
  return h('textarea', { ...props, oninput: (e) => { obj[clave] = e.target.value; ensuciar(); } }, obj[clave] ?? '');
}

function inputPrecio(obj, clave) {
  return h('input', {
    type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: typeof obj[clave] === 'number' ? obj[clave] : '', placeholder: 'Sin precio',
    oninput: (e) => { obj[clave] = e.target.value === '' ? null : Math.round(parseFloat(e.target.value.replace(',', '.')) * 100) / 100; ensuciar(); },
  });
}

function inputNumero(obj, clave) {
  return h('input', { type: 'number', step: '1', value: obj[clave] ?? '', oninput: (e) => { obj[clave] = e.target.value === '' ? 0 : Number(e.target.value); ensuciar(); } });
}

function casilla(obj, clave, texto) {
  return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: obj[clave] !== false, onchange: (e) => { obj[clave] = e.target.checked; ensuciar(); } }), texto);
}

function ensuciar() {
  if (!S.sucio) {
    S.sucio = true;
    const s = document.querySelector('.pie-editor .sucio');
    if (s) s.textContent = 'Cambios sin guardar';
  }
}

function campoImagen(obj, clave, { pdf = false } = {}) {
  const caja = h('div', { class: 'imagen-campo' });
  const pintar = () => {
    const v = obj[clave];
    caja.replaceChildren(
      v ? (pdf ? h('div', { class: 'vacio' }, h('a', { href: urlImagen(v), target: '_blank', rel: 'noopener' }, 'Ver PDF ↗')) : h('img', { src: urlImagen(v), alt: '' }))
        : h('div', { class: 'vacio' }, pdf ? 'Sin PDF' : 'Sin imagen'),
      h('div', { class: 'acciones' },
        h('button', { type: 'button', class: 'btn btn-chico', onclick: async () => {
          try {
            const url = await subir(pdf ? 'application/pdf' : undefined);
            if (url) { obj[clave] = url; ensuciar(); pintar(); }
          } catch (e) { aviso(e.message, true); }
        } }, v ? 'Cambiar' : pdf ? 'Subir PDF' : 'Subir imagen'),
        v ? h('button', { type: 'button', class: 'btn btn-chico btn-peligro', onclick: () => { obj[clave] = ''; ensuciar(); pintar(); } }, 'Quitar') : null));
  };
  pintar();
  return caja;
}

function campoGaleria(obj, clave) {
  if (!Array.isArray(obj[clave])) obj[clave] = [];
  const caja = h('div', {});
  const pintar = () => {
    const arr = obj[clave];
    caja.replaceChildren(
      h('div', { class: 'galeria' },
        arr.map((u, i) => h('figure', {},
          h('img', { src: urlImagen(u), alt: '' }),
          h('div', { class: 'fila-botones' },
            h('button', { type: 'button', class: 'btn btn-icono', title: 'Mover a la izquierda', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; ensuciar(); pintar(); } }, '←'),
            h('button', { type: 'button', class: 'btn btn-icono', title: 'Mover a la derecha', disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; ensuciar(); pintar(); } }, '→'),
            h('button', { type: 'button', class: 'btn btn-icono btn-peligro', title: 'Quitar', onclick: () => { arr.splice(i, 1); ensuciar(); pintar(); } }, '✕'))))),
      h('button', { type: 'button', class: 'btn btn-chico', style: 'margin-top: 10px', onclick: async () => {
        try {
          const url = await subir();
          if (url) { arr.push(url); ensuciar(); pintar(); }
        } catch (e) { aviso(e.message, true); }
      } }, '+ Añadir foto'));
  };
  pintar();
  return caja;
}

function listaTextos(obj, clave) {
  if (!Array.isArray(obj[clave])) obj[clave] = [];
  const caja = h('div', { class: 'lista-textos' });
  const pintar = () => {
    const arr = obj[clave];
    caja.replaceChildren(
      ...arr.map((t, i) => h('div', { class: 'fila' },
        h('input', { type: 'text', value: t, 'aria-label': `Elemento ${i + 1}`, oninput: (e) => { arr[i] = e.target.value; ensuciar(); } }),
        h('button', { type: 'button', class: 'btn btn-icono', title: 'Subir', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; ensuciar(); pintar(); } }, '↑'),
        h('button', { type: 'button', class: 'btn btn-icono btn-peligro', title: 'Quitar', onclick: () => { arr.splice(i, 1); ensuciar(); pintar(); } }, '✕'))),
      h('button', { type: 'button', class: 'btn btn-chico', onclick: () => { arr.push(''); ensuciar(); pintar(); caja.querySelector('.fila:last-of-type input')?.focus(); } }, '+ Añadir'));
  };
  pintar();
  return caja;
}

function nombresProductos(excluir) {
  return Object.entries(S.contenido.productos)
    .filter(([s]) => s !== excluir)
    .sort(([, a], [, b]) => (a.orden ?? 999) - (b.orden ?? 999));
}

function checksProductos(obj, clave, excluir) {
  if (!Array.isArray(obj[clave])) obj[clave] = [];
  return h('div', { class: 'checks' },
    nombresProductos(excluir).map(([slug, p]) =>
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: obj[clave].includes(slug), onchange: (e) => {
          const arr = obj[clave];
          const i = arr.indexOf(slug);
          if (e.target.checked && i < 0) arr.push(slug);
          if (!e.target.checked && i >= 0) arr.splice(i, 1);
          ensuciar();
        } }),
        p.nombre, p.activo === false ? ' (oculto)' : '')));
}

function selectProducto(obj, clave, conVacio) {
  return h('select', { onchange: (e) => { obj[clave] = e.target.value; ensuciar(); } },
    conVacio || !obj[clave] ? h('option', { value: '' }, '— Ninguno —') : null,
    nombresProductos().map(([slug, p]) => h('option', { value: slug, selected: obj[clave] === slug }, p.nombre)));
}

function pieEditor(guardar, extra) {
  const boton = h('button', { type: 'button', class: 'btn btn-primario' }, 'Guardar');
  boton.addEventListener('click', accion(boton, guardar));
  return h('div', { class: 'pie-editor' }, boton, extra, h('span', { class: 'sucio' }));
}

async function guardarDoc(tipo, id, data, nuevo = false) {
  await api(`/doc/${tipo}/${id}`, { metodo: 'PUT', datos: { data, nuevo } });
  S.sucio = false;
  const s = document.querySelector('.pie-editor .sucio');
  if (s) s.textContent = '';
  marcarSinPublicar();
  aviso('Guardado ✓ (recuerda publicar para verlo en la web)');
}

function vistaProducto(slug) {
  const nuevo = slug === 'nuevo';
  const original = nuevo ? null : S.contenido.productos[slug];
  if (!nuevo && !original) return [h('p', {}, 'Este producto no existe.'), h('a', { href: '#/productos' }, '← Volver')];
  const p = nuevo
    ? { nombre: '', activo: true, orden: Object.keys(S.contenido.productos).length + 1, categoria: '', precio: null, descripcion: '', imagen: '', galeria: [], formato: '', entrega: '', idioma: 'Español', incluyeTitulo: '', incluye: [], paraQuien: '', relacionados: [] }
    : clonar(original);
  const datos = { slug: nuevo ? '' : slug };
  let slugTocado = false;
  const inputSlug = h('input', { type: 'text', value: datos.slug, disabled: !nuevo, oninput: (e) => { slugTocado = true; datos.slug = e.target.value; ensuciar(); } });
  const inputNombre = h('input', { type: 'text', value: p.nombre, required: true, oninput: (e) => {
    p.nombre = e.target.value;
    if (nuevo && !slugTocado) { datos.slug = slugDe(p.nombre); inputSlug.value = datos.slug; }
    ensuciar();
  } });
  const categorias = [...new Set(Object.values(S.contenido.productos).map((x) => x.categoria).filter(Boolean))];

  const guardar = async () => {
    if (!p.nombre.trim()) throw new Error('Falta el nombre.');
    const id = nuevo ? slugDe(datos.slug) : slug;
    if (!id) throw new Error('Falta la dirección (slug).');
    p.incluye = (p.incluye || []).filter((t) => t.trim());
    await guardarDoc('producto', id, p, nuevo);
    S.contenido.productos[id] = clonar(p);
    if (nuevo) location.hash = '#/productos/' + id;
  };

  const borrar = async () => {
    const enPaquetes = Object.values(S.contenido.paquetes).filter((pk) => (pk.incluye || []).includes(slug)).map((pk) => pk.nombre);
    const ok = await modal('¿Borrar este producto?',
      `«${p.nombre}» desaparecerá de la tienda al publicar.${enPaquetes.length ? ` También se ocultarán los paquetes que lo incluyen: ${enPaquetes.join(', ')}.` : ''} Si solo quieres esconderlo un tiempo, mejor desmarca «Visible en la tienda».`,
      [{ texto: 'Cancelar', valor: false }, { texto: 'Borrar', valor: true, clase: 'btn-peligro' }]);
    if (!ok) return;
    await api(`/doc/producto/${slug}`, { metodo: 'DELETE' });
    delete S.contenido.productos[slug];
    S.sucio = false;
    marcarSinPublicar();
    aviso('Producto borrado');
    location.hash = '#/productos';
  };

  const listaCategorias = h('datalist', { id: 'categorias' }, categorias.map((c) => h('option', { value: c })));
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('a', { href: '#/productos' }, '← Productos'), h('h1', { style: 'margin-top: 6px' }, nuevo ? 'Nuevo producto' : p.nombre)),
      !nuevo ? h('a', { class: 'btn btn-chico', href: `${S.estado.sitio}/producto/${slug}/`, target: '_blank', rel: 'noopener' }, 'Ver en la web ↗') : null),
    h('div', { class: 'caja' },
      h('h2', {}, 'Lo básico'),
      h('div', { class: 'cuadricula' },
        campo('Nombre', inputNombre),
        campo('Dirección web (slug)', inputSlug, nuevo ? 'Se crea a partir del nombre. Será dicakultur.com/producto/…' : 'No se puede cambiar después de crear el producto.')),
      h('div', { class: 'cuadricula' },
        campo('Precio (€)', inputPrecio(p, 'precio'), 'Vacío = todavía no se puede comprar.'),
        campo('Categoría', inputTexto(p, 'categoria', { list: 'categorias' }), 'Sirve para los filtros de la tienda.'),
        campo('Orden en la tienda', inputNumero(p, 'orden'), 'Los números más bajos salen primero.')),
      listaCategorias,
      h('div', { class: 'campo' }, casilla(p, 'activo', 'Visible en la tienda'))),
    h('div', { class: 'caja' },
      h('h2', {}, 'Fotos'),
      h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Imagen principal'), campoImagen(p, 'imagen')),
      h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Galería (fotos del interior)'), campoGaleria(p, 'galeria'))),
    h('div', { class: 'caja' },
      h('h2', {}, 'Textos de la página del producto'),
      campo('Descripción corta', inputTexto(p, 'descripcion'), 'Aparece debajo del nombre en las tarjetas.'),
      h('div', { class: 'cuadricula' },
        campo('Formato', inputTexto(p, 'formato')),
        campo('Entrega', inputTexto(p, 'entrega')),
        campo('Idioma', inputTexto(p, 'idioma'))),
      campo('Título de «Qué incluye»', inputTexto(p, 'incluyeTitulo')),
      h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Qué incluye (una línea por elemento)'), listaTextos(p, 'incluye')),
      campo('Para quién es', areaTexto(p, 'paraQuien'))),
    h('div', { class: 'caja' },
      h('h2', {}, 'También te puede interesar'),
      checksProductos(p, 'relacionados', slug)),
    pieEditor(guardar, !nuevo ? h('button', { type: 'button', class: 'btn btn-peligro', onclick: () => borrar().catch((e) => aviso(e.message, true)) }, 'Borrar producto') : null),
  ];
}

// ======================= paquetes =======================

function vistaPaquetes() {
  const lista = Object.entries(S.contenido.paquetes).sort(([, a], [, b]) => (a.orden ?? 999) - (b.orden ?? 999));
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Paquetes'), h('p', {}, 'Combinaciones de productos a un precio especial.')),
      h('a', { class: 'btn btn-primario', href: '#/paquetes/nuevo' }, '+ Nuevo paquete')),
    h('div', { class: 'lista' },
      lista.length ? lista.map(([id, pk]) =>
        h('div', { class: 'item' },
          h('div', { class: 'sin-foto' }, '▦'),
          h('div', {},
            h('strong', {}, pk.nombre,
              pk.activo === false ? h('span', { class: 'etiqueta-estado off' }, 'Oculto') : null,
              typeof pk.precio !== 'number' ? h('span', { class: 'etiqueta-estado aviso' }, 'Sin precio') : null),
            h('span', {}, [(pk.incluye || []).map((s) => S.contenido.productos[s]?.nombre || s).join(' + '), eur(pk.precio)].join(' · '))),
          h('div', { class: 'fila-botones' }, h('a', { class: 'btn btn-chico', href: '#/paquetes/' + id }, 'Editar')))) :
        h('p', {}, 'Todavía no hay paquetes.')),
  ];
}

function vistaPaquete(id) {
  const nuevo = id === 'nuevo';
  const original = nuevo ? null : S.contenido.paquetes[id];
  if (!nuevo && !original) return [h('p', {}, 'Este paquete no existe.'), h('a', { href: '#/paquetes' }, '← Volver')];
  const pk = nuevo ? { nombre: '', activo: true, orden: Object.keys(S.contenido.paquetes).length + 1, incluye: [], precio: null } : clonar(original);
  const datos = { id: nuevo ? '' : id };
  let tocado = false;
  const inputId = h('input', { type: 'text', value: datos.id, disabled: !nuevo, oninput: (e) => { tocado = true; datos.id = e.target.value; ensuciar(); } });
  const inputNombre = h('input', { type: 'text', value: pk.nombre, oninput: (e) => {
    pk.nombre = e.target.value;
    if (nuevo && !tocado) { datos.id = slugDe(pk.nombre); inputId.value = datos.id; }
    ensuciar();
  } });
  const suma = () => (pk.incluye || []).reduce((s, x) => s + (+S.contenido.productos[x]?.precio || 0), 0);
  const nota = h('small', {});
  const actualizarNota = () => (nota.textContent = `Por separado costarían ${eur(suma())}. Vacío = todavía no se puede comprar.`);
  actualizarNota();
  const checks = checksProductos(pk, 'incluye');
  checks.addEventListener('change', actualizarNota);

  const guardar = async () => {
    if (!pk.nombre.trim()) throw new Error('Falta el nombre.');
    if ((pk.incluye || []).length < 2) throw new Error('Un paquete necesita al menos dos productos.');
    const clave = nuevo ? slugDe(datos.id) : id;
    if (!clave) throw new Error('Falta la dirección (slug).');
    await guardarDoc('paquete', clave, pk, nuevo);
    S.contenido.paquetes[clave] = clonar(pk);
    if (nuevo) location.hash = '#/paquetes/' + clave;
  };
  const borrar = async () => {
    const ok = await modal('¿Borrar este paquete?', `«${pk.nombre}» desaparecerá de la web al publicar. Los productos no se borran.`,
      [{ texto: 'Cancelar', valor: false }, { texto: 'Borrar', valor: true, clase: 'btn-peligro' }]);
    if (!ok) return;
    await api(`/doc/paquete/${id}`, { metodo: 'DELETE' });
    delete S.contenido.paquetes[id];
    S.sucio = false;
    marcarSinPublicar();
    aviso('Paquete borrado');
    location.hash = '#/paquetes';
  };
  const precio = inputPrecio(pk, 'precio');
  return [
    h('div', { class: 'cabecera' }, h('div', {}, h('a', { href: '#/paquetes' }, '← Paquetes'), h('h1', { style: 'margin-top: 6px' }, nuevo ? 'Nuevo paquete' : pk.nombre))),
    h('div', { class: 'caja' },
      h('div', { class: 'cuadricula' },
        campo('Nombre', inputNombre),
        campo('Identificador', inputId, nuevo ? 'Se crea a partir del nombre.' : 'No se puede cambiar.')),
      h('div', { class: 'cuadricula' },
        h('div', { class: 'campo' }, h('label', {}, 'Precio del paquete (€)'), precio, nota),
        campo('Orden', inputNumero(pk, 'orden'))),
      h('div', { class: 'campo' }, casilla(pk, 'activo', 'Visible en la web'))),
    h('div', { class: 'caja' }, h('h2', {}, 'Productos incluidos'), checks),
    pieEditor(guardar, !nuevo ? h('button', { type: 'button', class: 'btn btn-peligro', onclick: () => borrar().catch((e) => aviso(e.message, true)) }, 'Borrar paquete') : null),
  ];
}

// ======================= editor genérico (páginas y ajustes) =======================

function editorValor(obj, clave, nivel, ctx) {
  const v = obj[clave];
  const etq = etiqueta(clave);
  const unico = () => 'c' + Math.random().toString(36).slice(2, 9);

  if (Array.isArray(v)) {
    if (clave === 'destacados') return h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, etq), checksProductos(obj, clave));
    const plantilla = S.plantillas[clave];
    const deTextos = !plantilla && v.every((x) => typeof x === 'string');
    if (deTextos) return h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, etq), listaTextos(obj, clave));
    return repetibles(obj, clave, nivel, ctx);
  }
  if (v && typeof v === 'object') {
    const hijos = Object.keys(v).filter((k) => !OCULTOS.has(k)).map((k) => editorValor(v, k, nivel + 1, ctx));
    if (nivel === 0) return h('details', { class: 'grupo-campos' }, h('summary', {}, etq), hijos);
    return h('div', { class: 'grupo-campos' }, h('div', { class: 'titulo-grupo' }, etq), hijos);
  }
  if (typeof v === 'boolean') return h('div', { class: 'campo' }, casilla(obj, clave, etq));
  if (typeof v === 'number') return campo(etq, inputNumero(obj, clave));
  if (clave === 'pdf') return h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, etq), campoImagen(obj, clave, { pdf: true }));
  if (clave === 'imagen') return h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, etq), campoImagen(obj, clave));
  if (clave === 'color') {
    return campo(etq, h('select', { onchange: (e) => { obj[clave] = e.target.value; ensuciar(); } },
      Object.entries(COLORES).map(([k, t]) => h('option', { value: k, selected: v === k }, t))));
  }
  if (clave === 'producto') return campo(etq, selectProducto(obj, clave, false));
  if (clave === 'recurso') return campo(etq, selectProducto(obj, clave, true));
  const s = String(v ?? '');
  if (ctx.markdown && clave === 'texto') {
    const id = unico();
    return h('div', { class: 'campo' }, h('label', { for: id }, etq),
      h('div', { class: 'ayuda-formato' }, 'Formato: «## Título» para un apartado, «- » al principio para una lista, **negrita**, *cursiva* y [texto](https://enlace). Deja una línea en blanco entre párrafos.'),
      areaTexto(obj, clave, { id, class: 'largo' }));
  }
  if (LARGOS.has(clave) || s.length > 70 || s.includes('\n')) return campo(etq, areaTexto(obj, clave));
  return campo(etq, inputTexto(obj, clave));
}

function repetibles(obj, clave, nivel, ctx) {
  const arr = obj[clave];
  const caja = h('div', {});
  const titulo = (x, i) => x.titulo || x.etiqueta || x.pregunta || x.nombre || `Elemento ${i + 1}`;
  const pintar = () => {
    caja.replaceChildren(
      ...arr.map((x, i) => h('div', { class: 'repetible' },
        h('div', { class: 'titulo-grupo', style: 'display: flex; justify-content: space-between; gap: 8px; align-items: center; margin-bottom: 12px' },
          h('strong', {}, `${i + 1}. ${titulo(x, i)}`),
          h('div', { class: 'fila-botones', style: 'gap: 4px' },
            h('button', { type: 'button', class: 'btn btn-icono', title: 'Subir', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; ensuciar(); pintar(); } }, '↑'),
            h('button', { type: 'button', class: 'btn btn-icono', title: 'Bajar', disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; ensuciar(); pintar(); } }, '↓'),
            h('button', { type: 'button', class: 'btn btn-icono btn-peligro', title: 'Quitar', onclick: async () => {
              const ok = await modal('¿Quitar este elemento?', `Se quitará «${titulo(x, i)}». Podrás deshacerlo si no guardas.`, [{ texto: 'Cancelar', valor: false }, { texto: 'Quitar', valor: true, clase: 'btn-peligro' }]);
              if (ok) { arr.splice(i, 1); ensuciar(); pintar(); }
            } }, '✕'))),
        Object.keys(x).map((k) => editorValor(x, k, nivel + 2, ctx)))),
      h('button', { type: 'button', class: 'btn btn-chico', style: 'margin-bottom: 14px', onclick: () => {
        arr.push(clonar(S.plantillas[clave] || {}));
        ensuciar();
        pintar();
      } }, '+ Añadir'));
  };
  pintar();
  return h('div', { class: nivel === 0 ? 'grupo-campos' : 'campo' }, h(nivel === 0 ? 'div' : 'span', { class: nivel === 0 ? 'titulo-grupo' : 'etiqueta' }, etiqueta(clave)), caja);
}

function vistaPagina(id) {
  const original = S.contenido.paginas[id];
  if (!original) return [h('p', {}, 'Página desconocida.')];
  const d = clonar(original);
  const ctx = { markdown: id === 'legal' };
  const enlaces = { inicio: '/', tienda: '/tienda/', producto: '/tienda/', plantilla: '/plantilla/', ayuda: '/ayuda/', legal: '/legal/aviso-legal/' };
  const guardar = async () => {
    await guardarDoc('pagina', id, d);
    S.contenido.paginas[id] = clonar(d);
  };
  const campos = Object.keys(d).map((k) => editorValor(d, k, 0, ctx));
  const primero = campos.find((c) => c.tagName === 'DETAILS');
  if (primero) primero.open = true;
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, PAGINAS[id]), h('p', {}, id === 'producto' ? 'Textos comunes a todas las páginas de producto.' : 'Pulsa en cada sección para abrirla.')),
      h('a', { class: 'btn btn-chico', href: S.estado.sitio + enlaces[id], target: '_blank', rel: 'noopener' }, 'Ver en la web ↗')),
    campos,
    pieEditor(guardar),
  ];
}

function vistaAjustes() {
  const d = clonar(S.contenido.config);
  const guardar = async () => {
    await guardarDoc('config', 'general', d);
    S.contenido.config = clonar(d);
  };
  return [
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Ajustes de la web'), h('p', {}, 'Datos que aparecen en todas las páginas.'))),
    h('div', { class: 'caja' }, Object.keys(d).filter((k) => !OCULTOS.has(k)).map((k) => editorValor(d, k, 1, {}))),
    pieEditor(guardar),
  ];
}

// ======================= mi cuenta =======================

function vistaCuenta() {
  const actual = h('input', { type: 'password', autocomplete: 'current-password' });
  const nueva = h('input', { type: 'password', autocomplete: 'new-password', minlength: '12' });
  const repetir = h('input', { type: 'password', autocomplete: 'new-password' });
  const codigo1 = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '11' });
  const error1 = h('p', { class: 'error', role: 'alert' });
  const boton1 = h('button', { type: 'submit', class: 'btn btn-primario' }, 'Cambiar contraseña');
  const form1 = h('form', {}, error1,
    h('div', { class: 'cuadricula' }, campo('Contraseña actual', actual), campo('Código 2FA', codigo1)),
    h('div', { class: 'cuadricula' }, campo('Contraseña nueva', nueva, 'Mínimo 12 caracteres.'), campo('Repite la nueva', repetir)),
    boton1);
  form1.addEventListener('submit', accion(boton1, async () => {
    if (nueva.value !== repetir.value) throw new Error('Las contraseñas nuevas no coinciden.');
    await api('/cuenta/clave', { metodo: 'POST', datos: { actual: actual.value, nueva: nueva.value, codigo: codigo1.value } });
    form1.reset();
    aviso('Contraseña cambiada ✓. Se cerró la sesión en tus otros dispositivos.');
  }, error1));

  const codigo2 = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '11' });
  const error2 = h('p', { class: 'error', role: 'alert' });
  const boton2 = h('button', { type: 'submit', class: 'btn' }, 'Generar códigos nuevos');
  const zona = h('div', {});
  const form2 = h('form', {}, error2, campo('Código 2FA', codigo2), boton2);
  form2.addEventListener('submit', accion(boton2, async () => {
    const r = await api('/cuenta/recuperacion', { metodo: 'POST', datos: { codigo: codigo2.value } });
    form2.reset();
    zona.replaceChildren(h('p', { style: 'font-weight: 600' }, 'Tus códigos nuevos (los anteriores ya no sirven):'), ...bloqueCodigos(r.codigos));
  }, error2));

  return [
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Mi cuenta'), h('p', {}, `Usuario: ${S.estado.usuario}`))),
    h('div', { class: 'caja' }, h('h2', {}, 'Contraseña'), form1),
    h('div', { class: 'caja' }, h('h2', {}, 'Códigos de recuperación'),
      h('p', { style: 'color: var(--suave); margin-top: 0' }, 'Sirven para entrar si pierdes el móvil. Si ya usaste varios o crees que alguien los vio, genera unos nuevos.'),
      form2, zona),
  ];
}

// ======================= ventas: pedidos y clientes =======================

const V = { pedidos: null, clientes: null, sincronizado: false };
const PAISES = (() => { try { return new Intl.DisplayNames(['es'], { type: 'region' }); } catch { return null; } })();
const pais = (c) => (c && PAISES ? PAISES.of(c) : c || '');
const dinero = (n, moneda = 'EUR') => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: moneda || 'EUR' });
const soloFecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

async function cargarVentas(forzar = false) {
  if (forzar || !V.pedidos) {
    const [p, c] = await Promise.all([api('/pedidos'), api('/clientes')]);
    V.pedidos = p.pedidos;
    V.clientes = c.clientes;
  }
}

async function sincronizarStripe({ completa = false, silencioso = false } = {}) {
  let r = { nuevos: 0 };
  for (let tanda = 0; tanda < 30; tanda++) {
    const x = await api('/pedidos/sincronizar', { metodo: 'POST', datos: { completa } });
    r.nuevos += x.nuevos;
    if (!x.pendientes) break;
    if (!silencioso) aviso(`Trayendo pedidos de Stripe… ${r.nuevos}`);
  }
  V.sincronizado = true;
  await cargarVentas(true);
  if (!silencioso) aviso(r.nuevos ? `${r.nuevos} pedido(s) nuevo(s) desde Stripe ✓` : 'Todo al día con Stripe ✓');
  return r;
}

function descargarCsv(pedidos) {
  const num = (n) => String(Number(n || 0).toFixed(2)).replace('.', ',');
  const celda = (v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const filas = [['Fecha', 'Nº factura', 'Cliente', 'Email', 'País', 'Artículo', 'Cantidad', 'Precio unitario', 'Descuento artículo', 'Total artículo', 'Subtotal pedido', 'Descuento pedido', 'Cupón', 'Código / bono', 'Total pedido', 'Forma de pago', 'Moneda', 'Prueba', 'Notas', 'ID pedido']];
  for (const p of pedidos) {
    const lineas = p.lineas.length ? p.lineas : [{ nombre: '', cantidad: '', precio_unitario: '', descuento: '', total: '' }];
    for (const l of lineas) {
      filas.push([soloFecha(p.fecha), p.numero_factura || '', p.cliente_nombre || '', p.cliente_email || '', pais(p.cliente_pais), l.nombre,
        l.cantidad, l.precio_unitario === '' ? '' : num(l.precio_unitario), l.descuento === '' ? '' : num(l.descuento), l.total === '' ? '' : num(l.total),
        num(p.subtotal ?? p.total), num(p.descuento), p.cupon || '', p.codigo_promocional || '', num(p.total), p.forma_pago || '', p.moneda, p.prueba ? 'sí' : 'no', p.notas || '', p.id]);
    }
  }
  const csv = '\ufeff' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `dicakultur-pedidos-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function detallePedido(p, alGuardar) {
  const datos = { numero_factura: p.numero_factura || '', notas: p.notas || '' };
  const boton = h('button', { type: 'button', class: 'btn btn-primario btn-chico' }, 'Guardar');
  boton.addEventListener('click', accion(boton, async () => {
    await api('/pedidos/' + p.id, { metodo: 'PUT', datos });
    p.numero_factura = datos.numero_factura.trim() || null;
    p.notas = datos.notas;
    aviso('Pedido guardado ✓');
    alGuardar?.();
  }));
  const info = (t, v) => (v ? h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, t), h('span', {}, v)) : null);
  return h('div', { class: 'detalle-pedido' },
    h('div', { class: 'cuadricula', style: 'margin-bottom: 6px' },
      info('Forma de pago', p.forma_pago || '—'),
      info('Subtotal', dinero(p.subtotal ?? p.total, p.moneda)),
      info('Descuento', p.descuento ? '− ' + dinero(p.descuento, p.moneda) : 'Sin descuento'),
      info('Cupón', p.cupon),
      info('Código / bono', p.codigo_promocional),
      p.impuestos ? info('Impuestos', dinero(p.impuestos, p.moneda)) : null,
      info('Total pagado', dinero(p.total, p.moneda))),
    h('div', { class: 'cuadricula' },
      campo('Número de factura', h('input', { type: 'text', value: datos.numero_factura, placeholder: 'Por ejemplo, 2026-0001', oninput: (e) => (datos.numero_factura = e.target.value) }),
        p.factura_stripe ? `Stripe generó la factura ${p.factura_stripe}.` : 'Escribe aquí el número cuando emitas la factura.'),
      campo('Notas internas', h('textarea', { oninput: (e) => (datos.notas = e.target.value) }, datos.notas))),
    h('div', { class: 'fila-botones' }, boton,
      p.factura_url ? h('a', { class: 'btn btn-chico', href: p.factura_url, target: '_blank', rel: 'noopener' }, 'Ver factura de Stripe ↗') : null,
      h('a', { class: 'btn btn-chico', href: `https://dashboard.stripe.com/${p.prueba ? 'test/' : ''}payments/${p.pago_id || ''}`, target: '_blank', rel: 'noopener' }, 'Ver pago en Stripe ↗'),
      p.cliente_email ? h('a', { class: 'btn btn-chico', href: '#/clientes/' + encodeURIComponent(p.cliente_email) }, 'Ver cliente') : null),
    h('small', { style: 'color: var(--suave)' }, `ID: ${p.id}`));
}

function tablaPedidos(pedidos, { conCliente = true } = {}) {
  if (!pedidos.length) return h('p', { class: 'vacio-lista' }, 'No hay pedidos que mostrar.');
  const cuerpo = h('tbody', {});
  for (const p of pedidos) {
    const fila = h('tr', { class: 'fila-pedido', tabindex: '0' },
      h('td', {}, soloFecha(p.fecha)),
      h('td', {}, p.numero_factura || h('span', { class: 'gris' }, '—')),
      conCliente ? h('td', {}, h('strong', {}, p.cliente_nombre || '(sin nombre)'), h('br'), h('span', { class: 'gris' }, p.cliente_email || '')) : null,
      h('td', {}, p.lineas.map((l) => h('div', {}, `${l.cantidad} × ${l.nombre} `, h('span', { class: 'gris' }, `(${dinero(l.precio_unitario, p.moneda)})`)))),
      h('td', {}, p.forma_pago || h('span', { class: 'gris' }, '—'), p.codigo_promocional ? h('div', { class: 'gris' }, `Bono: ${p.codigo_promocional}`) : null),
      h('td', { class: 'num' }, h('strong', {}, dinero(p.total, p.moneda)),
        p.descuento ? h('div', { class: 'gris' }, `− ${dinero(p.descuento, p.moneda)}`) : null,
        p.prueba ? h('div', {}, h('span', { class: 'etiqueta-estado aviso' }, 'Prueba')) : null));
    const det = h('tr', { class: 'oculto' }, h('td', { colspan: conCliente ? '6' : '5' }));
    const abrir = () => {
      if (det.classList.toggle('oculto')) return;
      det.firstChild.replaceChildren(detallePedido(p, () => {
        fila.children[1].replaceChildren(p.numero_factura || h('span', { class: 'gris' }, '—'));
      }));
    };
    fila.addEventListener('click', abrir);
    fila.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), abrir()));
    cuerpo.append(fila, det);
  }
  return h('div', { class: 'tabla-scroll' },
    h('table', { class: 'tabla' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Fecha'), h('th', {}, 'Nº factura'), conCliente ? h('th', {}, 'Cliente') : null, h('th', {}, 'Artículos'), h('th', {}, 'Forma de pago'), h('th', { class: 'num' }, 'Total'))),
      cuerpo));
}

function resumenVentas(pedidos) {
  const reales = pedidos.filter((p) => !p.prueba);
  const total = reales.reduce((s, p) => s + p.total, 0);
  const caja = (t, v) => h('div', { class: 'dato' }, h('span', {}, t), h('strong', {}, v));
  return h('div', { class: 'datos' },
    caja('Pedidos', String(reales.length)),
    caja('Ventas', dinero(total)),
    caja('Ticket medio', reales.length ? dinero(total / reales.length) : '—'),
    caja('Descuentos y bonos', dinero(reales.reduce((s, p) => s + (p.descuento || 0), 0))),
    caja('Pedidos de prueba', String(pedidos.length - reales.length)));
}

function vistaPedidos() {
  const cont = h('div', {}, h('p', {}, 'Cargando pedidos…'));
  const filtro = { texto: '', prueba: true };
  const pintar = () => {
    const q = filtro.texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const lista = V.pedidos.filter((p) => (filtro.prueba || !p.prueba) && (!q ||
      [p.cliente_nombre, p.cliente_email, p.numero_factura, p.forma_pago, p.codigo_promocional, p.cupon, ...p.lineas.map((l) => l.nombre)].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(q)));
    cont.replaceChildren(resumenVentas(V.pedidos), tablaPedidos(lista));
  };
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por cliente, artículo o nº de factura…', 'aria-label': 'Buscar pedidos', oninput: (e) => { filtro.texto = e.target.value; pintar(); } });
  const prueba = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { filtro.prueba = e.target.checked; pintar(); } }), 'Mostrar pagos de prueba');
  const sync = h('button', { type: 'button', class: 'btn' }, 'Actualizar desde Stripe');
  sync.addEventListener('click', accion(sync, async () => { await sincronizarStripe({ completa: true }); pintar(); }));
  const excel = h('button', { type: 'button', class: 'btn', onclick: () => V.pedidos && descargarCsv(V.pedidos.filter((p) => filtro.prueba || !p.prueba)) }, 'Exportar a Excel');
  (async () => {
    try {
      await cargarVentas(true);
      pintar();
      if (!V.sincronizado) {
        await sincronizarStripe({ silencioso: true });
        pintar();
      }
    } catch (e) {
      if (V.pedidos) pintar();
      else cont.replaceChildren(h('p', { class: 'error' }, e.message));
      aviso(e.message, true);
    }
  })();
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Pedidos'), h('p', {}, 'Compras pagadas en la tienda. Pulsa en un pedido para ver el detalle o añadir el nº de factura.')),
      h('div', { class: 'fila-botones' }, sync, excel)),
    h('div', { class: 'fila-botones', style: 'margin-bottom: 16px' }, h('div', { style: 'flex: 1; min-width: 240px' }, buscar), prueba),
    cont,
  ];
}

function vistaClientes() {
  const cont = h('div', {}, h('p', {}, 'Cargando clientes…'));
  let texto = '';
  const pintar = () => {
    const q = texto.toLowerCase();
    const lista = V.clientes.filter((c) => !q || [c.nombre, c.email, c.ciudad, pais(c.pais)].join(' ').toLowerCase().includes(q));
    if (!lista.length) return cont.replaceChildren(h('p', { class: 'vacio-lista' }, 'Todavía no hay clientes.'));
    cont.replaceChildren(h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Cliente'), h('th', {}, 'País'), h('th', { class: 'num' }, 'Pedidos'), h('th', { class: 'num' }, 'Total'), h('th', {}, 'Último pedido'))),
      h('tbody', {}, lista.map((c) => {
        const fila = h('tr', { class: 'fila-pedido', tabindex: '0' },
          h('td', {}, h('strong', {}, c.nombre || '(sin nombre)'), c.solo_prueba ? h('span', { class: 'etiqueta-estado aviso' }, 'Prueba') : null, h('br'), h('span', { class: 'gris' }, c.email)),
          h('td', {}, [pais(c.pais), c.ciudad].filter(Boolean).join(' · ')),
          h('td', { class: 'num' }, String(c.pedidos)),
          h('td', { class: 'num' }, dinero(c.gastado)),
          h('td', {}, soloFecha(c.ultimo_pedido)));
        const ir = () => (location.hash = '#/clientes/' + encodeURIComponent(c.email));
        fila.addEventListener('click', ir);
        fila.addEventListener('keydown', (e) => e.key === 'Enter' && ir());
        return fila;
      })))));
  };
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre, email o ciudad…', 'aria-label': 'Buscar clientes', oninput: (e) => { texto = e.target.value; pintar(); } });
  (async () => {
    try {
      await cargarVentas(true);
      pintar();
      if (!V.sincronizado) { await sincronizarStripe({ silencioso: true }); pintar(); }
    } catch (e) {
      if (V.clientes) pintar(); else cont.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  })();
  return [
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Clientes'), h('p', {}, 'Personas que han comprado en la tienda (datos que dejan al pagar en Stripe).'))),
    h('div', { style: 'margin-bottom: 16px' }, buscar),
    cont,
  ];
}

function vistaCliente(email) {
  const cont = h('div', {}, h('p', {}, 'Cargando…'));
  (async () => {
    try {
      await cargarVentas();
      const c = V.clientes.find((x) => x.email === email);
      if (!c) return cont.replaceChildren(h('p', {}, 'Cliente no encontrado.'));
      const pedidos = V.pedidos.filter((p) => p.cliente_email === email);
      const notas = { valor: c.notas || '' };
      const boton = h('button', { type: 'button', class: 'btn btn-primario btn-chico' }, 'Guardar notas');
      boton.addEventListener('click', accion(boton, async () => {
        await api('/cliente', { metodo: 'PUT', datos: { email, notas: notas.valor } });
        c.notas = notas.valor;
        aviso('Notas guardadas ✓');
      }));
      const dato = (t, v) => (v ? h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, t), h('span', {}, v)) : null);
      cont.replaceChildren(
        h('h1', { style: 'margin: 6px 0 18px' }, c.nombre || c.email),
        h('div', { class: 'caja' },
          h('div', { class: 'cuadricula' },
            dato('Email', h('a', { href: 'mailto:' + c.email }, c.email)),
            dato('Teléfono', c.telefono),
            dato('País', pais(c.pais)),
            dato('Ciudad', [c.codigo_postal, c.ciudad].filter(Boolean).join(' ')),
            dato('Dirección', c.direccion),
            dato('Cliente desde', soloFecha(c.creado)),
            dato('Pedidos', String(c.pedidos)),
            dato('Total comprado', dinero(c.gastado))),
          campo('Notas internas', h('textarea', { oninput: (e) => (notas.valor = e.target.value) }, notas.valor)),
          boton),
        h('h2', { style: 'margin: 24px 0 12px' }, 'Pedidos'),
        tablaPedidos(pedidos, { conCliente: false }));
    } catch (e) {
      cont.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  })();
  return [h('a', { href: '#/clientes' }, '← Clientes'), cont];
}

// ======================= impuestos =======================

const TIPOS_REGISTRO = { standard: 'Registro nacional', oss_union: 'OSS Unión (ventas a toda la UE)', oss_non_union: 'OSS no Unión', ioss: 'IOSS', simplified: 'Registro simplificado', small_seller: 'Pequeño vendedor' };

function informeImpuestos(pedidos, { anio, trimestre, prueba }) {
  const filas = {};
  for (const p of pedidos) {
    if (!prueba && p.prueba) continue;
    const f = new Date(p.fecha);
    if (anio && f.getFullYear() !== anio) continue;
    if (trimestre && Math.floor(f.getMonth() / 3) + 1 !== trimestre) continue;
    const pa = p.pais || p.cliente_pais || '—';
    const r = (filas[pa] ||= { pais: pa, pedidos: 0, base: 0, iva: 0, total: 0 });
    r.pedidos++;
    r.iva += p.impuestos || 0;
    r.total += p.total || 0;
    r.base += (p.total || 0) - (p.impuestos || 0);
  }
  return Object.values(filas).sort((a, b) => b.total - a.total);
}

function vistaImpuestos() {
  const estadoCaja = h('div', { class: 'caja' }, h('p', {}, 'Consultando Stripe…'));
  const ajustesCaja = h('div', { class: 'caja' });
  const informeCaja = h('div', { class: 'caja' }, h('h2', {}, 'Informe de IVA por país'), h('p', {}, 'Cargando pedidos…'));

  const pintarEstado = (st) => {
    if (!st) return estadoCaja.replaceChildren(h('h2', {}, 'Estado en Stripe'), h('p', {}, 'Stripe todavía no está conectado.'));
    if (st.error) return estadoCaja.replaceChildren(h('h2', {}, 'Estado en Stripe'), h('p', { class: 'error' }, st.error));
    const base = `https://dashboard.stripe.com/${st.prueba ? 'test/' : ''}`;
    estadoCaja.replaceChildren(
      h('h2', {}, 'Estado en Stripe ', st.estado === 'active' ? h('span', { class: 'etiqueta-estado' }, 'Listo') : h('span', { class: 'etiqueta-estado aviso' }, 'Falta configurar'),
        st.prueba ? h('span', { class: 'etiqueta-estado off' }, 'Modo prueba') : null),
      h('div', { class: 'cuadricula' },
        h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'País de tu empresa'), h('span', {}, st.origen ? pais(st.origen) : 'Sin indicar')),
        h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Dónde cobras IVA'),
          st.registros.length ? h('div', {}, st.registros.map((r) => h('div', {}, `${pais(r.pais)} · ${TIPOS_REGISTRO[r.tipo] || r.tipo || ''}`))) : h('span', {}, 'Ningún registro todavía'))),
      st.estado !== 'active' && st.faltan.length ? h('p', { class: 'gris' }, 'Falta en Stripe: ' + st.faltan.join(', ')) : '',
      h('p', { class: 'gris' }, 'Stripe solo cobra IVA en los países donde tengas un registro. Para vender a consumidores de toda la UE se usa el registro OSS de Alemania. En EE. UU. y Latinoamérica normalmente no hace falta hasta superar ciertos umbrales.'),
      h('div', { class: 'fila-botones' },
        h('a', { class: 'btn btn-chico', href: base + 'settings/tax', target: '_blank', rel: 'noopener' }, 'Configurar Stripe Tax ↗'),
        h('a', { class: 'btn btn-chico', href: base + 'tax/registrations', target: '_blank', rel: 'noopener' }, 'Registros fiscales ↗')));
  };

  const pintarAjustes = (a, st) => {
    const d = { ...a };
    const radio = (valor, texto, ayuda) => h('label', { class: 'check', style: 'align-items: flex-start; font-weight: 500' },
      h('input', { type: 'radio', name: 'precios', checked: d.precios === valor, onchange: () => { d.precios = valor; ensuciar(); } }),
      h('span', {}, h('strong', {}, texto), h('br'), h('span', { class: 'gris' }, ayuda)));
    const guardar = async () => {
      const r = await api('/impuestos', { metodo: 'PUT', datos: d });
      S.sucio = false;
      document.querySelector('.pie-editor .sucio').textContent = '';
      aviso(r.ajustes.activo ? 'Guardado ✓ El IVA se calcula ya en cada pago.' : 'Guardado ✓');
    };
    ajustesCaja.replaceChildren(
      h('h2', {}, 'Ajustes'),
      h('div', { class: 'campo' }, casilla(d, 'activo', 'Calcular el IVA según el país del comprador'),
        h('small', {}, st?.estado === 'active' ? 'Se aplica al momento en la tienda, no hace falta publicar.' : 'Podrás activarlo cuando Stripe Tax esté configurado (ver arriba).')),
      h('div', { class: 'campo' }, h('span', { class: 'etiqueta' }, 'Precios de la tienda'),
        h('div', { class: 'checks' },
          radio('incluido', 'Mis precios ya incluyen el IVA (recomendado)', 'El cliente paga siempre el precio que ve. Tú recibes menos neto en países con IVA más alto.'),
          radio('anadido', 'El IVA se suma al pagar', 'El cliente ve el IVA de su país añadido en la página de pago.'))),
      h('div', { class: 'campo' }, casilla(d, 'idEmpresas', 'Permitir que las empresas indiquen su número de IVA'),
        h('small', {}, 'A empresas de otros países de la UE con número de IVA válido no se les cobra IVA (inversión del sujeto pasivo).')),
      h('details', { style: 'margin-bottom: 14px' }, h('summary', {}, 'Avanzado'),
        campo('Código fiscal de los productos (Stripe)', inputTexto(d, 'codigoFiscal'), 'txcd_10000000 = servicios prestados por vía electrónica (productos digitales). Consulta a tu asesor si tus productos llevan otro tipo.')),
      pieEditor(guardar));
  };

  const pintarInforme = () => {
    const hoy = new Date();
    const f = { anio: hoy.getFullYear(), trimestre: Math.floor(hoy.getMonth() / 3) + 1, prueba: false };
    const anios = [...new Set([hoy.getFullYear(), ...V.pedidos.map((p) => new Date(p.fecha).getFullYear())])].sort((a, b) => b - a);
    const tablaCont = h('div', {});
    const dibujar = () => {
      const filas = informeImpuestos(V.pedidos, f);
      if (!filas.length) return tablaCont.replaceChildren(h('p', { class: 'vacio-lista' }, 'No hay ventas en este periodo.'));
      const sum = filas.reduce((s, r) => ({ pedidos: s.pedidos + r.pedidos, base: s.base + r.base, iva: s.iva + r.iva, total: s.total + r.total }), { pedidos: 0, base: 0, iva: 0, total: 0 });
      tablaCont.replaceChildren(h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, 'País'), h('th', { class: 'num' }, 'Pedidos'), h('th', { class: 'num' }, 'Base imponible'), h('th', { class: 'num' }, 'IVA'), h('th', { class: 'num' }, 'Total'))),
        h('tbody', {},
          filas.map((r) => h('tr', {}, h('td', {}, pais(r.pais) || r.pais), h('td', { class: 'num' }, String(r.pedidos)), h('td', { class: 'num' }, dinero(r.base)), h('td', { class: 'num' }, dinero(r.iva)), h('td', { class: 'num' }, dinero(r.total)))),
          h('tr', {}, h('td', {}, h('strong', {}, 'Total')), h('td', { class: 'num' }, h('strong', {}, String(sum.pedidos))), h('td', { class: 'num' }, h('strong', {}, dinero(sum.base))), h('td', { class: 'num' }, h('strong', {}, dinero(sum.iva))), h('td', { class: 'num' }, h('strong', {}, dinero(sum.total))))))));
    };
    const exportar = () => {
      const num = (n) => Number(n || 0).toFixed(2).replace('.', ',');
      const filas = [['País', 'Código', 'Pedidos', 'Base imponible', 'IVA', 'Total'], ...informeImpuestos(V.pedidos, f).map((r) => [pais(r.pais), r.pais, r.pedidos, num(r.base), num(r.iva), num(r.total)])];
      const csv = '\ufeff' + filas.map((x) => x.join(';')).join('\r\n');
      const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `dicakultur-iva-${f.anio}${f.trimestre ? '-T' + f.trimestre : ''}.csv` });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    };
    informeCaja.replaceChildren(
      h('h2', {}, 'Informe de IVA por país'),
      h('p', { class: 'gris', style: 'margin-top: 0' }, 'Útil para la declaración trimestral OSS. Revísalo siempre con tu asesor fiscal y compáralo con los informes de Stripe Tax.'),
      h('div', { class: 'fila-botones', style: 'margin-bottom: 14px' },
        h('select', { 'aria-label': 'Año', style: 'width: auto', onchange: (e) => { f.anio = Number(e.target.value); dibujar(); } }, anios.map((a) => h('option', { value: a, selected: a === f.anio }, a))),
        h('select', { 'aria-label': 'Periodo', style: 'width: auto', onchange: (e) => { f.trimestre = Number(e.target.value); dibujar(); } },
          h('option', { value: '0' }, 'Año completo'), [1, 2, 3, 4].map((q) => h('option', { value: q, selected: q === f.trimestre }, `Trimestre ${q}`))),
        h('label', { class: 'check', style: 'font-weight: 500' }, h('input', { type: 'checkbox', onchange: (e) => { f.prueba = e.target.checked; dibujar(); } }), 'Incluir pagos de prueba'),
        h('button', { type: 'button', class: 'btn btn-chico', onclick: exportar }, 'Exportar a Excel')),
      tablaCont);
    dibujar();
  };

  (async () => {
    try {
      const r = await api('/impuestos');
      pintarEstado(r.stripe);
      pintarAjustes(r.ajustes, r.stripe);
    } catch (e) {
      estadoCaja.replaceChildren(h('p', { class: 'error' }, e.message));
    }
    try {
      await cargarVentas(true);
      pintarInforme();
    } catch (e) {
      informeCaja.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  })();
  return [
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Impuestos'), h('p', {}, 'IVA según el país de quien compra, calculado por Stripe Tax.'))),
    estadoCaja, ajustesCaja, informeCaja,
  ];
}

// ======================= estadísticas =======================

const numero = (n) => Number(n || 0).toLocaleString('es-ES');
const PERIODOS = [[7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días'], [365, 'Último año']];
const diaCorto = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const diaISO = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function variacion(actual, anterior) {
  if (!anterior) return actual ? h('span', { class: 'var sube' }, 'nuevo') : '';
  const pct = Math.round(((actual - anterior) / anterior) * 100);
  if (!pct) return h('span', { class: 'var' }, '= que antes');
  return h('span', { class: 'var ' + (pct > 0 ? 'sube' : 'baja') }, `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)} %`);
}

function kpi(titulo, valor, ayuda, cambio) {
  return h('div', { class: 'kpi' }, h('span', { class: 'kpi-titulo' }, titulo), h('strong', {}, valor), h('span', { class: 'kpi-pie' }, cambio || '', ayuda ? h('small', {}, ayuda) : ''));
}

// Barras verticales por día (una sola serie). Pasa el ratón para ver el valor exacto.
function graficoDias(filas, campo, nombre) {
  const max = Math.max(1, ...filas.map((f) => f[campo] || 0));
  const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const marcas = filas.length > 1 ? [filas[0], filas[Math.floor(filas.length / 2)], filas[filas.length - 1]] : filas;
  return h('div', { class: 'grafico' },
    h('div', { class: 'grafico-eje' }, h('span', {}, numero(max)), h('span', {}, '0')),
    h('div', { class: 'grafico-barras', role: 'img', 'aria-label': `${nombre} por día` },
      filas.map((f) => h('div', { class: 'barra-dia', title: `${fmt(f.dia)}: ${numero(f[campo])} ${nombre.toLowerCase()}` },
        h('i', { style: `height: ${Math.round(((f[campo] || 0) / max) * 100)}%` })))),
    h('div', { class: 'grafico-fechas' }, marcas.map((f) => h('span', {}, fmt(f.dia)))));
}

// Barras por categoría (horas del día, días de la semana).
function graficoCategorias(filas, etiqueta, nombre, cadaCuantas = 1) {
  const max = Math.max(1, ...filas.map((f) => f.vistas));
  return h('div', { class: 'grafico' },
    h('div', { class: 'grafico-eje' }, h('span', {}, numero(max)), h('span', {}, '0')),
    h('div', { class: 'grafico-barras', role: 'img', 'aria-label': nombre },
      filas.map((f) => h('div', { class: 'barra-dia', title: `${etiqueta(f.clave)}: ${numero(f.vistas)} páginas vistas` },
        h('i', { style: `height: ${Math.round((f.vistas / max) * 100)}%` })))),
    h('div', { class: 'grafico-fechas categorias' }, filas.map((f, i) => h('span', {}, i % cadaCuantas ? '' : etiqueta(f.clave)))));
}

const duracion = (s) => (s == null ? '–' : s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`);
const SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// Tabla con barra proporcional detrás de cada valor.
function listaBarras(titulo, filas, etiqueta, valor, vacio = 'Todavía no hay datos.') {
  const max = Math.max(1, ...filas.map(valor));
  return h('div', { class: 'caja' }, h('h3', {}, titulo),
    filas.length ? h('div', { class: 'barras' }, filas.map((f) => h('div', { class: 'fila-barra' },
      h('span', { class: 'fila-barra-fondo', style: `width: ${Math.round((valor(f) / max) * 100)}%` }),
      h('span', { class: 'fila-barra-texto' }, etiqueta(f)), h('strong', {}, numero(valor(f))))))
      : h('p', { class: 'gris' }, vacio));
}

function nombreRuta(ruta) {
  const prod = ruta.match(/^\/producto\/([^/]+)/);
  if (prod) return 'Producto: ' + (S.contenido?.productos?.[prod[1]]?.nombre || prod[1]);
  const fijas = { '/': 'Inicio', '/tienda/': 'Tienda', '/plantilla/': 'Plantilla gratis', '/ayuda/': 'Ayuda', '/legal/': 'Páginas legales', '/gracias/': 'Gracias por tu compra' };
  return fijas[ruta] || ruta;
}

function vistaEstadisticas() {
  const f = { dias: 30, prueba: false };
  const cont = h('div', {}, h('p', { class: 'cargando' }, 'Cargando estadísticas…'));
  const seo = h('div', {}, h('p', { class: 'cargando' }, 'Consultando Google…'));

  const rangoActual = () => {
    const hasta = new Date();
    return { desde: diaISO(new Date(hasta.getTime() - (f.dias - 1) * 864e5)), hasta: diaISO(hasta) };
  };

  const pintar = (r) => {
    const a = r.resumen, b = r.resumenAnterior;
    const nombreProd = (id) => S.contenido?.productos?.[id]?.nombre || S.contenido?.paquetes?.[id]?.nombre || id;
    const e = r.embudo;
    const paso = (titulo, n, base) => h('div', { class: 'paso' }, h('strong', {}, numero(n)), h('span', {}, titulo),
      h('small', {}, base ? `${String(Math.round((n / base) * 1000) / 10).replace('.', ',')} % de los visitantes` : ''));
    cont.replaceChildren(
      h('div', { class: 'kpis' },
        kpi('Visitantes', numero(a.visitantes), 'únicos por día', variacion(a.visitantes, b.visitantes)),
        kpi('Páginas vistas', numero(a.vistas), `${String(a.paginasPorVisita).replace('.', ',')} por visitante`, variacion(a.vistas, b.vistas)),
        kpi('Compras', numero(a.compras), dinero(a.ingresos), variacion(a.compras, b.compras)),
        kpi('Conversión', `${String(a.conversion).replace('.', ',')} %`, 'compras por cada 100 visitantes', variacion(a.conversion, b.conversion)),
        kpi('Ingresos por visitante', dinero(a.ingresoPorVisitante), '', variacion(a.ingresoPorVisitante, b.ingresoPorVisitante)),
        kpi('Plantilla gratis', numero(a.plantilla), 'impresiones y descargas', variacion(a.plantilla, b.plantilla)),
        kpi('Tiempo por visita', duracion(a.segundosPorVisita), 'media, con la página a la vista'),
        kpi('Rebote', `${String(a.rebote).replace('.', ',')} %`, 'se fueron tras ver 1 página sin hacer nada')),
      h('p', { class: 'gris', style: 'margin: -6px 0 18px' }, `Comparado con el periodo anterior (${diaCorto(r.anterior.desde)} – ${diaCorto(r.anterior.hasta)}).`),
      h('div', { class: 'caja' }, h('h3', {}, 'Visitantes por día'), graficoDias(r.dias, 'visitantes', 'Visitantes')),
      h('div', { class: 'caja' }, h('h3', {}, 'Del visitante a la compra'),
        h('div', { class: 'embudo' },
          paso('visitantes', e.visitantes, 0), paso('añadieron algo a la bolsa', e.bolsa, e.visitantes),
          paso('empezaron a pagar', e.pago, e.visitantes), paso('compraron', e.compras, e.visitantes)),
        h('p', { class: 'gris' }, 'Si mucha gente añade a la bolsa pero pocos pagan, revisa precios, gastos o el proceso de pago.')),
      h('h2', { class: 'titulo-seccion' }, 'De dónde llegan'),
      h('div', { class: 'cuadricula dos' },
        listaBarras('Origen', r.origenes, (x) => x.origen, (x) => x.visitantes),
        listaBarras('Campañas (enlaces con utm_campaign)', r.campanas, (x) => x.campana, (x) => x.visitantes, 'Ninguna todavía. Añade ?utm_source=instagram&utm_campaign=navidad a tus enlaces para medirlas.')),
      h('h2', { class: 'titulo-seccion' }, 'Dónde están'),
      h('div', { class: 'cuadricula dos' },
        listaBarras('Países', r.paises, (x) => pais(x.pais) || 'Desconocido', (x) => x.visitantes),
        listaBarras('Ciudades y regiones (aproximado)', r.lugares, (x) => [x.ciudad, x.region, pais(x.pais)].filter(Boolean).join(' · '), (x) => x.visitantes)),
      h('h2', { class: 'titulo-seccion' }, 'Con qué se conectan'),
      h('div', { class: 'cuadricula dos' },
        listaBarras('Aparato', r.dispositivos, (x) => x.dispositivo, (x) => x.visitantes),
        listaBarras('Sistema operativo', r.sistemas, (x) => x.nombre, (x) => x.visitantes),
        listaBarras('Navegador', r.navegadores, (x) => x.nombre, (x) => x.visitantes),
        listaBarras('Tamaño de pantalla', r.pantallas, (x) => x.nombre, (x) => x.visitantes),
        listaBarras('Idioma del navegador', r.idiomas, (x) => x.nombre, (x) => x.visitantes)),
      h('h2', { class: 'titulo-seccion' }, 'Cuándo visitan (hora de Alemania)'),
      h('div', { class: 'cuadricula dos' },
        h('div', { class: 'caja' }, h('h3', {}, 'Hora del día'), graficoCategorias(r.porHora, (k) => `${k} h`, 'Páginas vistas por hora', 3)),
        h('div', { class: 'caja' }, h('h3', {}, 'Día de la semana'), graficoCategorias(r.porSemana, (k) => SEMANA[k], 'Páginas vistas por día de la semana'))),
      h('h2', { class: 'titulo-seccion' }, 'Qué hacen en la web'),
      h('div', { class: 'caja' }, h('h3', {}, 'Páginas'),
        r.paginas.length ? h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Página'), h('th', { class: 'num' }, 'Vistas'), h('th', { class: 'num', title: 'Veces que fue la primera página de la visita' }, 'Entradas'), h('th', { class: 'num' }, 'Tiempo medio'))),
          h('tbody', {}, r.paginas.map((x) => h('tr', {}, h('td', {}, nombreRuta(x.ruta)), h('td', { class: 'num' }, numero(x.vistas)), h('td', { class: 'num' }, numero(x.entradas)), h('td', { class: 'num' }, duracion(x.segundos)))))))
          : h('p', { class: 'gris' }, 'Todavía no hay datos.'),
        h('p', { class: 'gris' }, '«Entradas» = veces que esa página fue la primera que vieron al llegar.')),
      h('div', { class: 'cuadricula dos' },
        h('div', { class: 'caja' }, h('h3', {}, 'Búsquedas en la tienda'),
          r.busquedas.length ? h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Buscaron'), h('th', { class: 'num' }, 'Veces'), h('th', { class: 'num' }, 'Resultados'))),
            h('tbody', {}, r.busquedas.map((x) => h('tr', {}, h('td', {}, x.texto), h('td', { class: 'num' }, numero(x.veces)),
              h('td', { class: 'num' }, x.resultados ? numero(x.resultados) : h('span', { class: 'error' }, 'ninguno')))))))
            : h('p', { class: 'gris' }, 'Nadie ha buscado nada todavía.'),
          h('p', { class: 'gris' }, 'Las búsquedas sin resultados son ideas de productos o de palabras que faltan en tus textos.')),
        listaBarras('Clics hacia fuera de la web', r.fuera, (x) => x.nombre, (x) => x.visitantes, 'Ninguno todavía.')),
      h('div', { class: 'caja' }, h('h3', {}, 'Productos: vistos, en la bolsa y vendidos'),
        r.productos.length ? h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Producto'), h('th', { class: 'num' }, 'Visitas'), h('th', { class: 'num' }, 'A la bolsa'), h('th', { class: 'num' }, 'Vendidos'), h('th', { class: 'num' }, 'Ingresos'), h('th', { class: 'num' }, 'Conversión'))),
          h('tbody', {}, r.productos.map((x) => h('tr', {},
            h('td', {}, nombreProd(x.id)), h('td', { class: 'num' }, numero(x.vistas)), h('td', { class: 'num' }, numero(x.bolsa)),
            h('td', { class: 'num' }, numero(x.vendidos)), h('td', { class: 'num' }, dinero(x.ingresos)),
            h('td', { class: 'num' }, x.vistas ? `${(Math.round(((x.vendidos || 0) / x.vistas) * 1000) / 10).toString().replace('.', ',')} %` : '–'))))))
          : h('p', { class: 'gris' }, 'Todavía no hay datos.'),
        h('p', { class: 'gris' }, 'Un producto con muchas visitas y pocas ventas suele necesitar mejores fotos, texto o precio.')));
  };

  const pintarSeo = (g) => {
    if (!g.configurado) {
      return seo.replaceChildren(h('div', { class: 'caja' }, h('h3', {}, 'Google Search Console todavía no está conectado'),
        h('p', {}, 'Cuando lo conectes verás aquí cuántas veces sales en Google, los clics, la posición media y qué búsquedas te traen visitas.'),
        h('p', {}, h('a', { href: 'https://github.com/dicadesign/dicakultur/blob/main/ADMIN.md#estadísticas-y-seo', target: '_blank', rel: 'noopener' }, 'Ver los pasos para conectarlo ↗'))));
    }
    if (g.error) return seo.replaceChildren(h('div', { class: 'caja' }, h('h3', {}, 'Google Search Console'), h('p', { class: 'error' }, g.error)));
    const tablaSeo = (titulo, filas, etiqueta) => h('div', { class: 'caja' }, h('h3', {}, titulo),
      filas.length ? h('div', { class: 'tabla-scroll' }, h('table', { class: 'tabla' },
        h('thead', {}, h('tr', {}, h('th', {}, titulo.split(' ')[0]), h('th', { class: 'num' }, 'Clics'), h('th', { class: 'num' }, 'Impresiones'), h('th', { class: 'num' }, 'CTR'), h('th', { class: 'num' }, 'Posición'))),
        h('tbody', {}, filas.map((x) => h('tr', {}, h('td', {}, etiqueta(x.claves[0])), h('td', { class: 'num' }, numero(x.clics)), h('td', { class: 'num' }, numero(x.impresiones)),
          h('td', { class: 'num' }, `${String(x.ctr).replace('.', ',')} %`), h('td', { class: 'num' }, String(x.posicion).replace('.', ',')))))))
        : h('p', { class: 'gris' }, 'Todavía no hay datos (Google tarda unos días en mostrarlos).'));
    const t = g.total;
    const dias = g.dias.length ? g.dias : [];
    seo.replaceChildren(
      h('div', { class: 'kpis' },
        kpi('Impresiones', numero(t.impresiones), 'veces que saliste en Google'),
        kpi('Clics', numero(t.clics), 'visitas desde Google'),
        kpi('CTR', `${String(t.ctr).replace('.', ',')} %`, 'clics por cada 100 impresiones'),
        kpi('Posición media', String(t.posicion).replace('.', ','), '1 = primer resultado')),
      dias.length ? h('div', { class: 'caja' }, h('h3', {}, 'Clics desde Google por día'), graficoDias(dias, 'clics', 'Clics')) : '',
      tablaSeo('Búsquedas que te traen visitas', g.busquedas, (q) => q),
      tablaSeo('Páginas en Google', g.paginas, (u) => nombreRuta(u.replace(/^https?:\/\/[^/]+/, '') || '/')),
      h('div', { class: 'caja' }, h('h3', {}, 'Sitemap e indexación'),
        g.sitemaps.length ? g.sitemaps.map((s) => h('p', {}, h('strong', {}, s.ruta), ` · ${numero(s.enviadas)} páginas enviadas · `,
          s.errores ? h('span', { class: 'error' }, `${s.errores} errores`) : 'sin errores', s.avisos ? ` · ${s.avisos} avisos` : '',
          s.ultimaLectura ? ` · Google lo leyó el ${fecha(s.ultimaLectura)}` : ''))
          : h('p', {}, 'Todavía no has enviado el sitemap. En Search Console → Sitemaps, añade ', h('code', {}, 'https://dicakultur.com/sitemap.xml'), '.')),
      h('p', { class: 'gris' }, 'Los datos de Google llegan con 2–3 días de retraso y se actualizan cada 6 horas.'));
  };

  const cargar = async () => {
    const { desde, hasta } = rangoActual();
    const q = `?desde=${desde}&hasta=${hasta}${f.prueba ? '&prueba=1' : ''}`;
    cont.replaceChildren(h('p', { class: 'cargando' }, 'Cargando estadísticas…'));
    seo.replaceChildren(h('p', { class: 'cargando' }, 'Consultando Google…'));
    if (!S.contenido) await cargarContenido().catch(() => {});
    api('/estadisticas' + q).then(pintar).catch((e) => cont.replaceChildren(h('p', { class: 'error' }, e.message)));
    api('/estadisticas/google' + q).then(pintarSeo).catch((e) => seo.replaceChildren(h('p', { class: 'error' }, e.message)));
  };
  cargar();

  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Estadísticas'), h('p', {}, 'Visitas anónimas, sin cookies: no se guarda la IP ni ningún dato personal.')),
      h('div', { class: 'fila-botones' },
        h('select', { 'aria-label': 'Periodo', style: 'width: auto', onchange: (e) => { f.dias = Number(e.target.value); cargar(); } },
          PERIODOS.map(([n, t]) => h('option', { value: n, selected: n === f.dias }, t))),
        h('label', { class: 'check', style: 'font-weight: 500' }, h('input', { type: 'checkbox', onchange: (e) => { f.prueba = e.target.checked; cargar(); } }), 'Incluir compras de prueba'))),
    cont,
    h('div', { class: 'caja' },
      h('h3', {}, 'No contar mis propias visitas'),
      h('p', {}, 'Abre este enlace una vez en cada ordenador, móvil o navegador que uses. Desde ese momento, tus visitas a la web no se cuentan (tampoco en el Live-View).'),
      h('p', {}, h('a', { href: 'https://dicakultur.com/?medir=no', target: '_blank', rel: 'noopener', class: 'btn' }, 'Excluir este dispositivo ↗')),
      h('p', { style: 'color: var(--suave, #5d7087); font-size: 14px' }, 'Para que vuelva a contarse: dicakultur.com/?medir=si. Si borras los datos del navegador, hay que repetirlo.')),
    h('h2', { class: 'titulo-seccion' }, 'SEO: cómo te encuentra Google'),
    seo,
  ];
}

// ======================= tu público (encuesta) =======================

function vistaPublico() {
  const f = { dias: 365 };
  const cont = h('div', {}, h('p', { class: 'cargando' }, 'Cargando…'));
  const pct = (n, base) => (base ? `${String(Math.round((n / base) * 1000) / 10).replace('.', ',')} %` : '');
  const pintar = (r) => {
    const barras = (k) => {
      const q = r.preguntas[k];
      const base = q.respuestas.reduce((s, x) => s + x.n, 0);
      return listaBarras(q.pregunta, q.respuestas, (x) => `${x.etiqueta} · ${pct(x.n, base)}`, (x) => x.n, 'Todavía no hay respuestas.');
    };
    cont.replaceChildren(
      h('div', { class: 'kpis' },
        kpi('Respuestas a la encuesta', numero(r.total), 'personas que contestaron en la web'),
        kpi('Compradores que dijeron su etapa', numero(r.conEtapa), 'pregunta opcional al pagar (sin compras de prueba)')),
      h('div', { class: 'cuadricula dos' }, barras('etapa'), barras('interes')),
      h('div', { class: 'cuadricula dos' }, barras('edad'), barras('genero')),
      h('h2', { class: 'titulo-seccion' }, 'Quién compra'),
      h('div', { class: 'cuadricula dos' },
        listaBarras('Etapa de los compradores', r.compradores, (x) => `${x.etiqueta} · ${dinero(x.ingresos)}`, (x) => x.n, 'Todavía no hay compras con esta respuesta.'),
        listaBarras('Países de quienes contestaron', r.paises, (x) => pais(x.v) || 'Desconocido', (x) => x.n)),
      h('p', { class: 'gris' }, 'La encuesta aparece una sola vez a cada visitante, a partir de su segunda página o tras 40 segundos en la web. Todas las preguntas son opcionales y anónimas: no se guarda ningún dato personal.'));
  };
  const cargar = () => {
    cont.replaceChildren(h('p', { class: 'cargando' }, 'Cargando…'));
    api('/publico?dias=' + f.dias).then(pintar).catch((e) => cont.replaceChildren(h('p', { class: 'error' }, e.message)));
  };
  cargar();
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Tu público'), h('p', {}, 'Lo que tus visitantes y clientes cuentan de sí mismos, de forma voluntaria y anónima.')),
      h('div', { class: 'fila-botones' },
        h('select', { 'aria-label': 'Periodo', style: 'width: auto', onchange: (e) => { f.dias = Number(e.target.value); cargar(); } },
          PERIODOS.map(([n, t]) => h('option', { value: n, selected: n === f.dias }, t))))),
    cont,
  ];
}

// ======================= live-view =======================

function cargarTierra() {
  if (window.DK_TIERRA) return Promise.resolve();
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = '/admin/tierra.js';
    s.onload = ok;
    s.onerror = () => mal(new Error('No se pudo cargar el mapa.'));
    document.head.append(s);
  });
}

function minigrafico(valores) {
  const max = Math.max(1, ...valores);
  const pts = valores.map((v, i) => `${(i / (valores.length - 1)) * 100},${28 - (v / max) * 26}`).join(' ');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 30');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'mini');
  svg.setAttribute('aria-hidden', 'true');
  const l = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  l.setAttribute('points', pts);
  svg.append(l);
  return svg;
}

// Globo terráqueo de puntos que se puede girar con el ratón o el dedo.
function crearGlobo() {
  const canvas = h('canvas', { class: 'globo-lienzo', 'aria-label': 'Globo con la ubicación aproximada de los visitantes actuales', role: 'img' });
  const tip = h('div', { class: 'globo-tip', hidden: true });
  const caja = h('div', { class: 'globo' }, canvas, tip,
    h('div', { class: 'globo-leyenda' }, h('span', {}, h('i', { class: 'punto-visita' }), 'Visitantes ahora'), h('span', {}, h('i', { class: 'punto-pago' }), 'En el pago')),
    h('div', { class: 'globo-zoom' },
      h('button', { type: 'button', 'aria-label': 'Acercar', onclick: () => { est.zoom = Math.min(3.2, est.zoom * 1.25); } }, '+'),
      h('button', { type: 'button', 'aria-label': 'Alejar', onclick: () => { est.zoom = Math.max(0.8, est.zoom / 1.25); } }, '−')));
  const est = { lon: -10, lat: 25, zoom: 1, puntos: [], arrastre: null, quieto: 0, destino: null };
  const ctx = canvas.getContext('2d');
  const rad = Math.PI / 180;

  const proyectar = (lat, lon, R, cx, cy) => {
    const l = (lon + est.lon) * rad, f = lat * rad, f0 = est.lat * rad;
    const z = Math.sin(f0) * Math.sin(f) + Math.cos(f0) * Math.cos(f) * Math.cos(l);
    return { x: cx + R * Math.cos(f) * Math.sin(l), y: cy - R * (Math.cos(f0) * Math.sin(f) - Math.sin(f0) * Math.cos(f) * Math.cos(l)), z };
  };

  const dibujar = (t) => {
    if (!canvas.isConnected) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, alto = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(alto * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(alto * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, alto);
    // Giro suave hacia un lugar elegido, o giro automático si nadie lo toca.
    if (est.destino) {
      est.lon += (est.destino.lon - est.lon) * 0.08;
      est.lat += (est.destino.lat - est.lat) * 0.08;
      if (Math.abs(est.destino.lon - est.lon) < 0.2 && Math.abs(est.destino.lat - est.lat) < 0.2) est.destino = null;
    } else if (!est.arrastre && Date.now() - est.quieto > 4000) est.lon += 0.06;
    const R = Math.min(w, alto) * 0.43 * est.zoom, cx = w / 2, cy = alto / 2;
    const fondo = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
    fondo.addColorStop(0, '#f2f6fc'); fondo.addColorStop(1, '#d6e2f1');
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = fondo; ctx.fill();
    const T = window.DK_TIERRA || [];
    const tam = Math.max(1.2, R / 190);
    for (let i = 0; i < T.length; i += 2) {
      const p = proyectar(T[i], T[i + 1], R, cx, cy);
      if (p.z <= 0) continue;
      ctx.fillStyle = `rgba(22,40,59,${(0.18 + p.z * 0.62).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, tam, 0, Math.PI * 2); ctx.fill();
    }
    const pulso = (Math.sin((t || 0) / 380) + 1) / 2;
    est.visibles = [];
    for (const m of est.puntos) {
      const p = proyectar(m.lat, m.lon, R, cx, cy);
      if (p.z <= 0.05) continue;
      const color = m.pagando ? '29,122,70' : '255,205,5';
      const r = 5 + Math.min(6, Math.sqrt(m.visitantes + m.pagando) * 2);
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 4 + pulso * 7, 0, Math.PI * 2); ctx.fillStyle = `rgba(${color},${(0.35 - pulso * 0.3).toFixed(2)})`; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fillStyle = `rgb(${color})`; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#16283b'; ctx.stroke();
      est.visibles.push({ x: p.x, y: p.y, r: r + 4, m, z: p.z });
    }
    // Nombre de la ciudad junto a cada punto. Si dos etiquetas se tapan, se juntan («Bonn +1»);
    // al acercar el globo se separan.
    ctx.font = '600 13px Montserrat, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const marcas = est.visibles.map((v) => ({ x: v.x - v.r, y: v.y - v.r, w: v.r * 2, h: v.r * 2 }));
    const choca = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    const etiquetas = [];
    for (const v of [...est.visibles].sort((a, b) => (b.m.visitantes + b.m.pagando) - (a.m.visitantes + a.m.pagando))) {
      if (v.z < 0.25) continue;
      const nombre = v.m.ciudad || pais(v.m.pais) || 'Desconocido';
      const total = v.m.visitantes + v.m.pagando;
      const cerca = etiquetas.find((et) => Math.hypot(et.v.x - v.x, et.v.y - v.y) < 30);
      if (cerca) { cerca.mas += 1; continue; }
      etiquetas.push({ v, nombre, total, mas: 0 });
    }
    const puestas = [];
    for (const et of etiquetas) {
      const { v } = et;
      const texto = `${et.nombre}${et.total > 1 ? ` · ${et.total}` : ''}${et.mas ? ` +${et.mas}` : ''}`;
      const ancho = ctx.measureText(texto).width + 16;
      const opciones = [
        { x: v.x + v.r + 4, y: v.y - 12 }, { x: v.x - v.r - 4 - ancho, y: v.y - 12 },
        { x: v.x - ancho / 2, y: v.y - v.r - 28 }, { x: v.x - ancho / 2, y: v.y + v.r + 4 },
      ].map((o) => ({ ...o, w: ancho, h: 24 }));
      const caja = opciones.find((c) => c.x > 4 && c.x + c.w < w - 4 && !puestas.some((o) => choca(c, o)) && !marcas.some((o) => choca(c, o)));
      if (!caja) continue;
      puestas.push(caja);
      ctx.globalAlpha = Math.min(1, (v.z - 0.25) * 4);
      ctx.fillStyle = 'rgba(22,40,59,0.92)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(caja.x, caja.y, caja.w, caja.h, 12); else ctx.rect(caja.x, caja.y, caja.w, caja.h);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(texto, caja.x + 8, caja.y + 13);
      ctx.globalAlpha = 1;
    }
    requestAnimationFrame(dibujar);
  };

  const mostrarTip = (e) => {
    const b = canvas.getBoundingClientRect();
    const x = e.clientX - b.left, y = e.clientY - b.top;
    const hit = (est.visibles || []).find((v) => Math.hypot(v.x - x, v.y - y) <= v.r + 6);
    tip.hidden = !hit;
    if (hit) {
      const m = hit.m;
      tip.textContent = `${[m.ciudad, m.region, pais(m.pais)].filter(Boolean).join(' · ') || 'Ubicación aproximada'} — ${m.visitantes} ${m.visitantes === 1 ? 'visitante' : 'visitantes'}${m.pagando ? `, ${m.pagando} en el pago` : ''}`;
      tip.style.left = `${Math.min(x + 14, b.width - 270)}px`; tip.style.top = `${y + 10}px`;
    }
    return hit;
  };
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && mostrarTip(e)) return; });
  canvas.addEventListener('pointerdown', (e) => { est.arrastre = { x: e.clientX, y: e.clientY, lon: est.lon, lat: est.lat }; est.destino = null; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    const b = canvas.getBoundingClientRect();
    if (est.arrastre) {
      const k = 0.35 / est.zoom;
      est.lon = est.arrastre.lon + (e.clientX - est.arrastre.x) * k;
      est.lat = Math.max(-80, Math.min(80, est.arrastre.lat + (e.clientY - est.arrastre.y) * k));
      tip.hidden = true;
      return;
    }
    mostrarTip(e);
  });
  const soltar = () => { est.arrastre = null; est.quieto = Date.now(); };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); est.zoom = Math.max(0.8, Math.min(3.2, est.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); est.quieto = Date.now(); }, { passive: false });

  return {
    caja,
    iniciar: () => requestAnimationFrame(dibujar),
    puntos: (lista) => { est.puntos = lista; },
    irA: (lat, lon, acercar = false) => {
      let d = -lon;
      while (d - est.lon > 180) d -= 360;
      while (d - est.lon < -180) d += 360;
      est.destino = { lat: Math.max(-60, Math.min(70, lat)), lon: d };
      if (acercar) est.zoom = Math.max(est.zoom, 2.4);
      est.quieto = Date.now();
    },
  };
}


// Mapa real (tipo Google Maps) con MapLibre y los mapas gratuitos de OpenFreeMap (datos de OpenStreetMap).
// Si el navegador no puede mostrarlo (sin WebGL o sin conexión al servidor de mapas), se usa el globo de puntos.
function cargarMapa() {
  if (window.maplibregl) return Promise.resolve();
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/admin/vendor/maplibre-gl.css';
  document.head.append(css);
  return new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = '/admin/vendor/maplibre-gl-csp.js';
    s.onload = () => { window.maplibregl.setWorkerUrl('/admin/vendor/maplibre-gl-csp-worker.js'); ok(); };
    s.onerror = () => mal(new Error('No se pudo cargar el mapa.'));
    document.head.append(s);
  });
}

function crearMapa() {
  const lienzo = h('div', { class: 'mapa-lienzo' });
  const caja = h('div', { class: 'globo' }, lienzo,
    h('div', { class: 'globo-leyenda' }, h('span', {}, h('i', { class: 'punto-visita' }), 'Visitantes ahora'), h('span', {}, h('i', { class: 'punto-pago' }), 'En el pago')));
  let mapa = null;
  let alternativo = null;
  let pendientes = [];
  const marcadores = new Map();
  const ml = () => window.maplibregl;

  const texto = (m) => {
    const total = m.visitantes + m.pagando;
    const lugar = [m.ciudad, pais(m.pais)].filter(Boolean).join(', ') || 'Ubicación desconocida';
    return `${lugar}${total > 1 ? ` · ${total}` : ''}`;
  };
  const detalle = (m) => `${[m.ciudad, m.region, pais(m.pais)].filter(Boolean).join(' · ') || 'Ubicación aproximada'}: ${m.visitantes} ${m.visitantes === 1 ? 'visitante' : 'visitantes'}${m.pagando ? `, ${m.pagando} en el pago` : ''}`;

  const ponerPuntos = (lista) => {
    if (alternativo) return alternativo.puntos(lista);
    if (!mapa) { pendientes = lista; return; }
    const vistos = new Set();
    for (const m of lista) {
      const clave = `${m.lat},${m.lon}`;
      vistos.add(clave);
      let mk = marcadores.get(clave);
      const clase = `marcador${m.pagando ? ' pagando' : ''}`;
      if (!mk) {
        const el = h('div', { class: clase }, h('span', { class: 'marcador-punto' }), h('span', { class: 'marcador-texto' }));
        mk = new (ml().Marker)({ element: el, anchor: 'left', offset: [-9, 0] }).setLngLat([m.lon, m.lat])
          .setPopup(new (ml().Popup)({ offset: 14, closeButton: false }).setText(detalle(m))).addTo(mapa);
        marcadores.set(clave, mk);
      }
      const el = mk.getElement();
      el.className = clase;
      el.querySelector('.marcador-texto').textContent = texto(m);
      el.title = detalle(m);
      mk.getPopup().setText(detalle(m));
    }
    for (const [clave, mk] of marcadores) if (!vistos.has(clave)) { mk.remove(); marcadores.delete(clave); }
  };

  const usarGlobo = () => {
    if (alternativo) return;
    alternativo = crearGlobo();
    cargarTierra().catch(() => {});
    caja.replaceWith(alternativo.caja);
    alternativo.iniciar();
    alternativo.puntos(pendientes);
  };

  return {
    caja,
    iniciar: async () => {
      try {
        await cargarMapa();
        const prueba = document.createElement('canvas');
        if (!(prueba.getContext('webgl2') || prueba.getContext('webgl'))) throw new Error('sin WebGL');
        mapa = new (ml().Map)({
          container: lienzo,
          style: 'https://tiles.openfreemap.org/styles/liberty',
          center: [8, 45],
          zoom: 1.6,
          attributionControl: { compact: true },
          cooperativeGestures: false,
        });
        mapa.addControl(new (ml().NavigationControl)({ showCompass: false }), 'bottom-right');
        new ResizeObserver(() => mapa && mapa.resize()).observe(lienzo);
        mapa.addControl(new (ml().FullscreenControl)(), 'top-right');
        let cargado = false;
        mapa.on('style.load', () => {
          cargado = true;
          try { mapa.setProjection({ type: 'globe' }); } catch { /* versión sin globo: mapa plano */ }
          // Sin nombres ni iconos del mapa base: solo se ven los lugares de quien está conectado.
          for (const capa of mapa.getStyle().layers) {
            if (capa.type === 'symbol') mapa.setLayoutProperty(capa.id, 'visibility', 'none');
          }
          ponerPuntos(pendientes);
        });
        mapa.on('error', (e) => { if (!cargado) { console.warn('mapa', e?.error); mapa.remove(); mapa = null; usarGlobo(); } });
        setTimeout(() => { if (!cargado && mapa) { mapa.remove(); mapa = null; usarGlobo(); } }, 12000);
      } catch (e) {
        console.warn('mapa', e);
        usarGlobo();
      }
    },
    puntos: (lista) => { pendientes = lista; if (mapa && mapa.isStyleLoaded()) ponerPuntos(lista); else if (alternativo) alternativo.puntos(lista); },
    irA: (lat, lon, acercar = false) => {
      if (alternativo) return alternativo.irA(lat, lon, acercar);
      if (mapa) mapa.flyTo({ center: [lon, lat], zoom: acercar ? Math.max(mapa.getZoom(), 9) : mapa.getZoom(), speed: 1.4 });
    },
  };
}

function vistaLive() {
  const f = { prueba: false };
  const globo = crearMapa();
  const izquierda = h('div', { class: 'live-datos' }, h('p', { class: 'cargando' }, 'Conectando…'));
  const estado = h('span', { class: 'live-estado' }, h('i', {}), 'En directo');
  let primera = true;

  const lugarTexto = (x) => [x.ciudad, x.region, pais(x.pais)].filter(Boolean).join(' · ') || 'Desconocido';
  const tarjeta = (titulo, valor, extra) => h('div', { class: 'kpi' }, h('span', { class: 'kpi-titulo' }, titulo), h('strong', {}, valor), extra || '');

  const pintar = (r) => {
    globo.puntos(r.puntos.map((p) => ({ ...p, visitantes: p.visitantes || 0, pagando: p.pagando || 0 })));
    if (primera && r.puntos.length) { const p = r.puntos[0]; globo.irA(p.lat, p.lon); }
    primera = false;
    const c = r.comportamiento;
    izquierda.replaceChildren(
      h('div', { class: 'kpis dos' },
        tarjeta('Visitantes ahora', numero(r.actuales), h('div', { class: 'kpi-pie' }, minigrafico(r.ultimaHora), h('small', {}, 'última hora'))),
        tarjeta('Ventas de hoy', dinero(r.hoy.ingresos), h('span', { class: 'kpi-pie' }, `${numero(r.hoy.pedidos)} ${r.hoy.pedidos === 1 ? 'pedido' : 'pedidos'}`)),
        tarjeta('Visitantes hoy', numero(r.hoy.visitantes), h('span', { class: 'kpi-pie' }, `${numero(r.hoy.vistas)} páginas vistas`)),
        tarjeta('Conversión hoy', r.hoy.visitantes ? `${String(Math.round((r.hoy.pedidos / r.hoy.visitantes) * 1000) / 10).replace('.', ',')} %` : '–', h('span', { class: 'kpi-pie' }, 'compras por cada 100 visitantes'))),
      h('div', { class: 'caja' }, h('h3', {}, 'Qué están haciendo (últimos 10 minutos)'),
        h('div', { class: 'embudo tres' },
          h('div', { class: 'paso' }, h('strong', {}, numero(c.bolsa)), h('span', {}, 'con algo en la bolsa')),
          h('div', { class: 'paso' }, h('strong', {}, numero(c.pago)), h('span', {}, 'en la página de pago')),
          h('div', { class: 'paso' }, h('strong', {}, numero(c.compras)), h('span', {}, 'compraron')))),
      listaBarras('Páginas que están viendo ahora', r.paginas, (x) => nombreRuta(x.ruta), (x) => x.visitantes, 'Nadie en este momento.'),
      h('div', { class: 'caja' }, h('h3', {}, 'Lugares de hoy'),
        r.lugares.length ? h('div', { class: 'barras' }, r.lugares.map((x) => {
          const max = Math.max(1, ...r.lugares.map((y) => y.visitantes));
          const punto = r.puntos.find((p) => p.ciudad === x.ciudad && p.pais === x.pais);
          return h('button', { type: 'button', class: 'fila-barra boton-lugar', disabled: !punto, title: punto ? 'Ver en el globo' : 'Ahora no está conectado', onclick: () => punto && globo.irA(punto.lat, punto.lon, true) },
            h('span', { class: 'fila-barra-fondo', style: `width: ${Math.round((x.visitantes / max) * 100)}%` }),
            h('span', { class: 'fila-barra-texto' }, lugarTexto(x)), h('strong', {}, numero(x.visitantes)));
        })) : h('p', { class: 'gris' }, 'Todavía no hay visitas hoy.')),
      h('div', { class: 'caja' }, h('h3', {}, 'Ventas de hoy por producto'),
        r.productos.length ? h('div', { class: 'barras' }, r.productos.map((x) => h('div', { class: 'fila-barra' },
          h('span', { class: 'fila-barra-texto' }, `${S.contenido?.productos?.[x.id]?.nombre || x.nombre} × ${x.vendidos}`), h('strong', {}, dinero(x.ingresos)))))
          : h('p', { class: 'gris' }, 'Ninguna venta hoy todavía.')));
    estado.lastChild.textContent = `En directo · ${new Date(r.ahora).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    estado.classList.remove('error');
  };

  const actualizar = async () => {
    if (!izquierda.isConnected && !primera) return false;
    if (document.visibilityState !== 'visible') return true;
    try { pintar(await api('/estadisticas/live' + (f.prueba ? '?prueba=1' : ''))); }
    catch (e) { estado.lastChild.textContent = 'Sin conexión, reintentando…'; estado.classList.add('error'); }
    return true;
  };
  (async () => {
    if (!S.contenido) await cargarContenido().catch(() => {});
    globo.iniciar();
    await actualizar();
    const id = setInterval(async () => { if (!(await actualizar())) clearInterval(id); }, 10000);
  })();

  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Live-View'), h('p', {}, 'Lo que pasa en la web ahora mismo. Se actualiza cada 10 segundos. La ubicación es aproximada (ciudad).')),
      h('div', { class: 'fila-botones' }, estado,
        h('label', { class: 'check', style: 'font-weight: 500' }, h('input', { type: 'checkbox', onchange: (e) => { f.prueba = e.target.checked; actualizar(); } }), 'Incluir compras de prueba'))),
    h('div', { class: 'live' }, izquierda, globo.caja),
  ];
}

// ======================= usuarios =======================

function vistaUsuarios() {
  const lista = h('div', { class: 'lista' }, h('p', {}, 'Cargando…'));
  const nota = h('p', { style: 'color: var(--suave); margin: 0 0 14px' });
  const cargar = async () => {
    try {
      const r = await api('/usuarios');
      nota.textContent = r.invitacionesPendientes ? `Hay ${r.invitacionesPendientes} invitación(es) sin usar.` : '';
      lista.replaceChildren(...r.usuarios.map((u) => h('div', { class: 'item' },
        h('div', { class: 'sin-foto' }, '👤'),
        h('div', {}, h('strong', {}, u.usuario, u.yo ? h('span', { class: 'etiqueta-estado' }, 'Tú') : null), h('span', {}, `Desde ${fecha(u.creado)}`)),
        h('div', { class: 'fila-botones' }, u.yo ? null : h('button', { type: 'button', class: 'btn btn-chico btn-peligro', onclick: () => quitarUsuario(u).catch((e) => aviso(e.message, true)) }, 'Quitar acceso')))));
    } catch (e) {
      lista.replaceChildren(h('p', { class: 'error' }, e.message));
    }
  };
  const pedirCodigo = (titulo, texto, boton, clase) => new Promise((resolver) => {
    const input = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '11' });
    modal(titulo, h('div', {}, h('p', {}, texto), campo('Código 2FA de tu móvil', input)),
      [{ texto: 'Cancelar', valor: false }, { texto: boton, valor: true, clase }]).then((ok) => resolver(ok ? input.value : null));
    setTimeout(() => input.focus(), 50);
  });
  const quitarUsuario = async (u) => {
    const codigo = await pedirCodigo('¿Quitar el acceso?', `«${u.usuario}» ya no podrá entrar al panel. Se cierra su sesión al momento.`, 'Quitar acceso', 'btn-peligro');
    if (codigo === null) return;
    await api('/usuarios/' + u.id, { metodo: 'DELETE', datos: { codigo } });
    aviso('Acceso quitado');
    cargar();
  };
  const zona = h('div', {});
  const invitar = h('button', { type: 'button', class: 'btn btn-primario' }, '+ Invitar a alguien');
  invitar.addEventListener('click', async () => {
    try {
      const codigo = await pedirCodigo('Crear invitación', 'Se creará un enlace de un solo uso, válido 7 días. Quien lo abra podrá crear su propio usuario, contraseña y 2FA, con los mismos permisos que tú.', 'Crear enlace', 'btn-primario');
      if (codigo === null) return;
      const r = await api('/invitaciones', { metodo: 'POST', datos: { codigo } });
      const enlace = h('input', { type: 'text', value: r.url, readonly: true, onclick: (e) => e.target.select() });
      const copiar = h('button', { type: 'button', class: 'btn btn-amarillo' }, 'Copiar enlace');
      copiar.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(r.url); aviso('Enlace copiado ✓'); } catch { enlace.select(); aviso('Selecciona el enlace y cópialo con Ctrl+C', true); }
      });
      zona.replaceChildren(h('div', { class: 'caja', style: 'border-color: var(--amarillo)' },
        h('h3', {}, 'Enlace de invitación'),
        h('p', { style: 'color: var(--suave)' }, `Envíalo por WhatsApp o correo a la persona invitada. Caduca el ${fecha(r.expira)} y solo sirve una vez. No lo compartas en público: quien lo tenga puede crear una cuenta.`),
        h('div', { class: 'campo' }, enlace),
        copiar));
      cargar();
    } catch (e) {
      aviso(e.message, true);
    }
  });
  const anular = h('button', { type: 'button', class: 'btn btn-chico' }, 'Anular invitaciones sin usar');
  anular.addEventListener('click', accion(anular, async () => {
    await api('/invitaciones', { metodo: 'DELETE' });
    zona.replaceChildren();
    aviso('Invitaciones anuladas');
    cargar();
  }));
  cargar();
  return [
    h('div', { class: 'cabecera' },
      h('div', {}, h('h1', {}, 'Usuarios'), h('p', {}, 'Personas que pueden entrar al panel.')),
      invitar),
    zona,
    nota,
    lista,
    h('div', { style: 'margin-top: 16px' }, anular),
  ];
}

// ======================= navegación =======================

let hashAnterior = location.hash;
let ignorarCambio = false;

function rutaActual() {
  const partes = location.hash.replace(/^#\/?/, '').split('/');
  const [seccion, id] = partes;
  switch (seccion) {
    case 'productos': return id ? vistaProducto(decodeURIComponent(id)) : vistaProductos();
    case 'paquetes': return id ? vistaPaquete(decodeURIComponent(id)) : vistaPaquetes();
    case 'paginas': return vistaPagina(id);
    case 'ajustes': return vistaAjustes();
    case 'cuenta': return vistaCuenta();
    case 'usuarios': return vistaUsuarios();
    case 'pedidos': return vistaPedidos();
    case 'impuestos': return vistaImpuestos();
    case 'estadisticas': return vistaEstadisticas();
    case 'live': return vistaLive();
    case 'publico': return vistaPublico();
    case 'clientes': return id ? vistaCliente(decodeURIComponent(id)) : vistaClientes();
    default:
      location.replace('#/productos');
      return vistaProductos();
  }
}

function pintarRuta() {
  S.sucio = false;
  pintarPanel(rutaActual());
}

window.addEventListener('hashchange', async () => {
  if (ignorarCambio) { ignorarCambio = false; return; }
  if (!S.estado?.usuario || !S.contenido) return;
  if (S.sucio) {
    const destino = location.hash;
    ignorarCambio = true;
    location.hash = hashAnterior;
    const salirSin = await modal('Tienes cambios sin guardar', '¿Quieres salir sin guardarlos?', [
      { texto: 'Seguir editando', valor: false },
      { texto: 'Salir sin guardar', valor: true, clase: 'btn-peligro' },
    ]);
    if (!salirSin) return;
    S.sucio = false;
    location.hash = destino;
    return;
  }
  hashAnterior = location.hash;
  pintarRuta();
});

window.addEventListener('beforeunload', (e) => {
  if (S.sucio) { e.preventDefault(); e.returnValue = ''; }
});

async function iniciar() {
  try {
    S.estado = await api('/estado');
  } catch (e) {
    pantallaAcceso('No se pudo cargar el panel', e.message);
    return;
  }
  const inv = location.hash.match(/^#\/invitacion\/([A-Za-z0-9_-]+)$/);
  if (inv && !S.estado.usuario) return abrirInvitacion(inv[1]);
  if (!S.estado.configurado) return pantallaConfigurar();
  if (!S.estado.usuario) return S.estado.paso === '2fa' ? pantallaCodigo() : pantallaEntrar();
  try {
    await cargarContenido();
  } catch (e) {
    pantallaAcceso('No se pudo cargar el contenido', e.message);
    return;
  }
  if (!location.hash || location.hash === '#' || location.hash === '#/') location.replace('#/productos');
  hashAnterior = location.hash;
  pintarRuta();
}

iniciar();
