/* dica kultur · interacciones del sitio (sin dependencias) */
(function () {
  'use strict';
  var CONFIG = window.DK_CONFIG || {};
  var KEY = 'dk-bolsa';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var eur = function (n) { return n == null ? '[PRECIO]' : (Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')) + ' €'; };

  // ---------- estadísticas anónimas (sin cookies; ver worker/src/stats.js) ----------
  // Los dispositivos de la dueña se excluyen abriendo la web con ?medir=no (y se vuelven a contar con ?medir=si).
  var NO_MEDIR = 'dk-no-medir';
  (function () {
    var q = new URLSearchParams(location.search), v = q.get('medir');
    if (v !== 'no' && v !== 'si') return;
    try { if (v === 'no') localStorage.setItem(NO_MEDIR, '1'); else localStorage.removeItem(NO_MEDIR); } catch (e) {}
    q.delete('medir');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    var aviso = document.createElement('div');
    aviso.setAttribute('role', 'status');
    aviso.textContent = v === 'no' ? '✓ Este dispositivo ya no se cuenta en las estadísticas.' : '✓ Este dispositivo vuelve a contarse en las estadísticas.';
    aviso.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:70;background:#16283b;color:#fcfbf6;padding:14px 22px;border-radius:14px;font:600 15px Montserrat,Arial,sans-serif;box-shadow:0 10px 30px #0005;max-width:calc(100% - 32px);text-align:center';
    document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(aviso); });
    if (document.body) document.body.appendChild(aviso);
    setTimeout(function () { aviso.remove(); }, 6000);
  })();
  function noMedir() { try { return localStorage.getItem(NO_MEDIR) === '1'; } catch (e) { return false; } }
  function track(tipo, extra) {
    if (!CONFIG.checkoutApi || !navigator.sendBeacon || noMedir()) return;
    try {
      var d = { t: tipo, r: location.pathname };
      for (var k in extra) if (extra[k]) d[k] = extra[k];
      navigator.sendBeacon(CONFIG.checkoutApi.replace(/\/$/, '') + '/e', JSON.stringify(d));
    } catch (e) {}
  }
  (function () {
    var q = new URLSearchParams(location.search);
    var m = location.pathname.match(/^\/producto\/([^\/]+)/);
    var ref = '';
    try { ref = document.referrer && new URL(document.referrer).host !== location.host ? document.referrer : (document.referrer ? location.origin : ''); } catch (e) {}
    track('vista', { ref: ref, u: q.get('utm_source'), c: q.get('utm_campaign'), p: m && m[1], l: navigator.language, w: window.screen && screen.width });
    // Latido cada minuto mientras la página está a la vista (para el Live-View; máx. 30 minutos).
    var latidos = 0;
    var latido = setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      if (++latidos > 30) { clearInterval(latido); return; }
      track('activo');
    }, 60000);
    // Tiempo que la página estuvo visible (se envía al salir).
    var visible = 0, desde = document.visibilityState === 'visible' ? Date.now() : 0, enviado = false;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { desde = Date.now(); return; }
      if (desde) { visible += Date.now() - desde; desde = 0; }
      if (!enviado && visible >= 1000) { enviado = true; track('tiempo', { s: Math.round(visible / 1000) }); }
    });
    // Clics hacia fuera de la web (Instagram, WhatsApp, correo…).
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var href = a.getAttribute('href') || '', d = '';
      if (/^mailto:/i.test(href)) d = 'Correo electrónico';
      else if (/^tel:/i.test(href)) d = 'Teléfono';
      else { try { var u = new URL(a.href); if (/^https?:$/.test(u.protocol) && u.host !== location.host && !/stripe\.com$|workers\.dev$/.test(u.hostname) && !/youtube\.com\/(watch|shorts\/)|youtu\.be\//.test(u.href)) d = u.hostname.replace(/^www\./, ''); } catch (err) {} }
      if (d) track('fuera', { d: d });
    });
  })();

  // ---------- bolsa ----------
  var catalog = {};
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save(bag) { try { localStorage.setItem(KEY, JSON.stringify(bag)); } catch (e) {} render(); }
  function count(bag) { return Object.keys(bag).reduce(function (s, k) { return s + bag[k]; }, 0); }
  function add(id, qty) { var bag = load(); bag[id] = Math.min((bag[id] || 0) + (qty || 1), 99); save(bag); }
  function remove(id) { var bag = load(); delete bag[id]; save(bag); }

  function render() {
    var bag = load();
    var n = count(bag);
    $$('[data-bag-count]').forEach(function (el) { el.textContent = n; });
    $$('[data-bag-open]').forEach(function (el) { el.setAttribute('aria-label', 'Bolsa de compra: ' + n + (n === 1 ? ' artículo' : ' artículos')); });
    var list = $('[data-bag-items]');
    if (!list) return;
    list.innerHTML = '';
    var total = 0, unknown = false;
    Object.keys(bag).forEach(function (id) {
      var item = catalog[id] || { name: id, price: null, url: '#' };
      if (item.price == null) unknown = true; else total += item.price * bag[id];
      var row = document.createElement('div');
      row.className = 'pk-bag-item';
      var info = document.createElement('div');
      var a = document.createElement('a'); a.href = item.url; a.className = 'pk-u'; a.textContent = item.name;
      var meta = document.createElement('div'); meta.style.cssText = 'font-size:14px;color:#5d7087';
      meta.textContent = bag[id] + ' × ' + eur(item.price);
      info.appendChild(a); info.appendChild(meta);
      var rm = document.createElement('button'); rm.type = 'button'; rm.textContent = 'Quitar';
      rm.setAttribute('aria-label', 'Quitar ' + item.name);
      rm.addEventListener('click', function () { remove(id); });
      row.appendChild(info); row.appendChild(rm);
      list.appendChild(row);
    });
    $('[data-bag-empty]').hidden = n > 0;
    $('[data-bag-summary]').hidden = n === 0;
    $('[data-bag-total]').textContent = unknown ? 'Por confirmar' : eur(total);
    var co = $('[data-checkout]');
    co.hidden = n === 0;
    co.disabled = !CONFIG.checkoutApi || unknown;
    $('[data-checkout-note]').textContent = !CONFIG.checkoutApi
      ? 'Tienda en modo demostración: los pagos todavía no están activos.'
      : unknown ? 'Algún artículo de tu bolsa todavía no tiene precio.' : '🔒 Pago seguro con Stripe. Aceptamos:';
  }

  function checkout(btn) {
    var bag = load();
    var items = Object.keys(bag).map(function (id) { return { id: id, qty: bag[id] }; });
    var note = $('[data-checkout-note]');
    btn.disabled = true; btn.textContent = 'Abriendo el pago…';
    track('pago');
    fetch(CONFIG.checkoutApi.replace(/\/$/, '') + '/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.url) { window.location.href = d.url; return; }
      throw new Error(d && d.error);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = 'Finalizar compra';
      note.textContent = (e && e.message) || 'No pudimos iniciar el pago. Inténtalo de nuevo.';
    });
  }

  var lastFocus = null;
  function openBag() {
    var d = $('[data-bag]'); if (!d) return;
    lastFocus = document.activeElement; d.hidden = false; render();
    $('[data-bag-close]').focus();
  }
  function closeBag() {
    var d = $('[data-bag]'); if (!d || d.hidden) return;
    d.hidden = true; if (lastFocus) lastFocus.focus();
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-add],[data-bag-open],[data-bag-close],[data-checkout],[data-print]') : null;
    if (!t) { if (e.target.matches && e.target.matches('[data-bag]')) closeBag(); return; }
    if (t.hasAttribute('data-add')) {
      var qty = 1;
      if (t.hasAttribute('data-add-qty')) { var q = $('[data-qty]'); qty = q ? parseInt(q.textContent, 10) || 1 : 1; }
      add(t.getAttribute('data-add'), qty);
      track('bolsa', { p: t.getAttribute('data-add') });
      var msg = $('[data-added]');
      if (t.hasAttribute('data-added-msg') && msg) msg.hidden = false;
      else if (!t.dataset.busy) {
        var old = t.innerHTML; t.dataset.busy = '1';
        t.innerHTML = t.classList.contains('pk-cart-add') ? '<span aria-hidden="true" style="font-size:18px;font-weight:850">✓</span>' : '✓ Añadido';
        setTimeout(function () { t.innerHTML = old; delete t.dataset.busy; }, 1200);
      }
    } else if (t.hasAttribute('data-bag-open')) openBag();
    else if (t.hasAttribute('data-bag-close')) closeBag();
    else if (t.hasAttribute('data-checkout') && CONFIG.checkoutApi) checkout(t);
    else if (t.hasAttribute('data-print')) { track('plantilla'); window.print(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeBag(); });
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[download]');
    if (a && /^\/plantilla/.test(location.pathname)) track('plantilla');
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) render(); });

  // ---------- encabezado fijo y menú hamburguesa ----------
  var hd = $('.pk-header'), mt = $('[data-menu-toggle]');
  if (hd) {
    var onScroll = function () { hd.classList.toggle('is-scrolled', hd.getBoundingClientRect().top <= 0 && window.scrollY > 10); };
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }
  var setMenu = function (open) {
    if (!hd || !mt) return;
    hd.classList.toggle('menu-open', open);
    mt.setAttribute('aria-expanded', String(open));
    mt.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
  };
  if (mt) {
    mt.addEventListener('click', function () { setMenu(!hd.classList.contains('menu-open')); });
    $$('#pk-menu a').forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
    window.matchMedia('(min-width: 901px)').addEventListener('change', function (m) { if (m.matches) setMenu(false); });
  }

  // ---------- buscador del encabezado ----------
  var st = $('[data-search-toggle]'), sb = $('#pk-searchbar');
  if (st && sb) st.addEventListener('click', function () {
    sb.hidden = !sb.hidden;
    st.setAttribute('aria-expanded', String(!sb.hidden));
    if (!sb.hidden) $('#pk-search').focus();
  });

  // ---------- recomendador (inicio) ----------
  var recsEl = $('#pk-recs');
  if (recsEl) {
    var recs = JSON.parse(recsEl.textContent);
    $$('[data-goal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var r = recs.filter(function (x) { return x.id === btn.getAttribute('data-goal'); })[0];
        $$('[data-goal]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
        $('[data-rec="name"]').textContent = r.name;
        $('[data-rec="desc"]').textContent = r.desc;
        $('[data-rec="reason"]').textContent = r.reason;
        $('[data-rec="price"]').textContent = r.price;
        $('[data-rec="url"]').href = r.url;
        $('[data-rec="add"]').setAttribute('data-add', r.slug); $('[data-rec="add"]').setAttribute('aria-label', 'Añadir ' + r.name + ' a la bolsa');
      });
    });
  }

  // ---------- tienda: búsqueda y filtros ----------
  var grid = $('[data-shop-grid]');
  if (grid) {
    var params = new URLSearchParams(location.search);
    var state = { q: params.get('q') || '', cat: params.get('cat') || 'Todos' };
    var input = $('[data-shop-query]');
    input.value = state.q;
    var norm = function (s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
    var apply = function () {
      var q = norm(state.q.trim()), n = 0;
      $$('[data-product]', grid).forEach(function (card) {
        var text = norm(card.dataset.name + ' ' + card.dataset.cat + ' ' + card.dataset.desc);
        var ok = (state.cat === 'Todos' || card.dataset.cat === state.cat) && (!q || text.indexOf(q) !== -1);
        card.hidden = !ok; if (ok) n++;
      });
      $$('[data-cat-filter]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.catFilter === state.cat)); });
      $('[data-shop-count]').textContent = n === 1 ? '1 recurso' : n + ' recursos';
      grid.hidden = n === 0;
      $('[data-shop-empty]').hidden = n !== 0;
      var u = new URL(location.href);
      if (state.q) u.searchParams.set('q', state.q); else u.searchParams.delete('q');
      if (state.cat !== 'Todos') u.searchParams.set('cat', state.cat); else u.searchParams.delete('cat');
      history.replaceState(null, '', u);
    };
    // Búsquedas en la tienda (se registran cuando la persona deja de escribir).
    var ultimaBusqueda = '', temporizador = null;
    var medirBusqueda = function () {
      var q = state.q.trim();
      if (q.length < 2 || q.toLowerCase() === ultimaBusqueda) return;
      ultimaBusqueda = q.toLowerCase();
      track('busqueda', { q: q, n: $$('[data-product]', grid).filter(function (c) { return !c.hidden; }).length });
    };
    input.addEventListener('input', function () { state.q = input.value; apply(); clearTimeout(temporizador); temporizador = setTimeout(medirBusqueda, 1500); });
    $$('[data-cat-filter]').forEach(function (b) { b.addEventListener('click', function () { state.cat = b.dataset.catFilter; apply(); }); });
    $('[data-shop-reset]').addEventListener('click', function () { state = { q: '', cat: 'Todos' }; input.value = ''; apply(); });
    apply();
    if (state.q) medirBusqueda();
  }

  // ---------- producto: cantidad ----------
  var qtyEl = $('[data-qty]');
  if (qtyEl) {
    var setQ = function (d) { qtyEl.textContent = Math.max(1, Math.min(10, (parseInt(qtyEl.textContent, 10) || 1) + d)); };
    $('[data-qty-inc]').addEventListener('click', function () { setQ(1); });
    $('[data-qty-dec]').addEventListener('click', function () { setQ(-1); });
  }

  // ---------- newsletter ----------
  var nf = $('[data-newsletter]');
  if (nf) nf.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('[data-newsletter-error]');
    if (!CONFIG.newsletterAction) {
      err.textContent = 'El newsletter estará disponible muy pronto. ¡Gracias por tu interés!';
      err.hidden = false; return;
    }
    fetch(CONFIG.newsletterAction, { method: 'POST', body: new FormData(nf), mode: 'no-cors' })
      .then(function () { nf.hidden = true; $('[data-newsletter-done]').hidden = false; })
      .catch(function () { err.textContent = 'No pudimos enviar el formulario. Inténtalo de nuevo.'; err.hidden = false; });
  });

  // ---------- página de gracias ----------
  var gr = $('[data-gracias]');
  if (gr) {
    var sid = new URLSearchParams(location.search).get('session_id');
    var show = function (sel) { $$('[data-gracias] > [data-estado]').forEach(function (el) { el.hidden = el.getAttribute('data-estado') !== sel; }); };
    if (!sid || !CONFIG.checkoutApi) show('error');
    else fetch(CONFIG.checkoutApi.replace(/\/$/, '') + '/pedido?session_id=' + encodeURIComponent(sid))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.pagado) { show('pendiente'); return; }
        try { localStorage.removeItem(KEY); } catch (e) {} render();
        if (d.email) $('[data-gracias-email]').textContent = d.email;
        var ul = $('[data-gracias-lista]');
        d.productos.forEach(function (p) {
          p.descargas.forEach(function (f) {
            var li = document.createElement('li'); li.className = 'pk-bag-item';
            var n = document.createElement('strong'); n.textContent = f.nombre; li.appendChild(n);
            if (f.url) { var a = document.createElement('a'); a.href = f.url; a.className = 'pk-btn pk-small'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Descargar ↓'; li.appendChild(a); }
            else { var s = document.createElement('span'); s.style.cssText = 'font-size:14px;color:#5d7087'; s.textContent = 'Te lo enviaremos por correo'; li.appendChild(s); }
            ul.appendChild(li);
          });
        });
        show('ok');
      })
      .catch(function () { show('error'); });
  }

  // ---------- tienda: pago cancelado ----------
  if (new URLSearchParams(location.search).get('pago') === 'cancelado') setTimeout(openBag, 300);

  fetch('/assets/catalog.json').then(function (r) { return r.json(); }).then(function (c) { catalog = c; render(); }).catch(render);
  render();

  // ---------- ventana de vídeo: los enlaces de YouTube se abren dentro de la página ----------
  (function () {
    function idDe(href) {
      try {
        var u = new URL(href, location.href);
        if (!/(^|\.)youtube\.com$|^youtu\.be$/.test(u.hostname)) return null;
        var m = u.hostname === 'youtu.be' ? u.pathname.match(/^\/([\w-]{11})/) : (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/) || [null, u.searchParams.get('v')]);
        var id = m && m[1];
        return id && /^[\w-]{11}$/.test(id) ? { id: id, vertical: /\/shorts\//.test(u.pathname) } : null;
      } catch (e) { return null; }
    }
    var capa, ultimoFoco;
    function cerrar() {
      if (!capa || capa.hidden) return;
      capa.hidden = true;
      capa.querySelector('.pk-video-marco').replaceChildren();
      document.body.style.overflow = '';
      if (ultimoFoco) ultimoFoco.focus();
    }
    function abrir(v, titulo, href) {
      if (!capa) {
        capa = document.createElement('div');
        capa.className = 'pk-video';
        capa.hidden = true;
        capa.setAttribute('role', 'dialog');
        capa.setAttribute('aria-modal', 'true');
        capa.innerHTML = '<div class="pk-video-caja"><button type="button" class="pk-video-cerrar" aria-label="Cerrar video">✕</button><div class="pk-video-marco"></div><div class="pk-video-pie"><span data-video-titulo></span><a target="_blank" rel="noopener" data-video-yt>Ver en YouTube ↗</a></div></div>';
        document.body.appendChild(capa);
        capa.addEventListener('click', function (e) { if (e.target === capa) cerrar(); });
        capa.querySelector('.pk-video-cerrar').addEventListener('click', cerrar);
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrar(); });
      }
      ultimoFoco = document.activeElement;
      capa.querySelector('.pk-video-caja').classList.toggle('vertical', v.vertical);
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + v.id + '?autoplay=1&rel=0&modestbranding=1&playsinline=1';
      f.title = titulo || 'Video de YouTube';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      capa.querySelector('.pk-video-marco').replaceChildren(f);
      capa.querySelector('[data-video-titulo]').textContent = titulo || '';
      capa.querySelector('[data-video-yt]').href = href;
      capa.hidden = false;
      document.body.style.overflow = 'hidden';
      capa.querySelector('.pk-video-cerrar').focus();
    }
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var v = idDe(a.href);
      if (!v) return;
      e.preventDefault();
      var caja = a.closest('article');
      var h = caja && caja.querySelector('h3');
      abrir(v, (h && h.textContent.trim()) || a.textContent.trim(), a.href);
    });
  })();

  // ---------- encuesta anónima «Ayúdanos a conocerte» (una sola vez por visitante) ----------
  (function () {
    var P = CONFIG.encuesta, KEY_E = 'dk-encuesta', KEY_V = 'dk-paginas';
    if (!P || !CONFIG.checkoutApi || !window.fetch) return;
    var forzar = /[?&]encuesta=1/.test(location.search);
    var hecho = false;
    try { hecho = !!localStorage.getItem(KEY_E); } catch (e) { return; }
    if (!forzar && (hecho || noMedir() || /^\/(gracias|legal)\//.test(location.pathname))) return;
    var vistas = 0;
    try { vistas = (parseInt(sessionStorage.getItem(KEY_V), 10) || 0) + 1; sessionStorage.setItem(KEY_V, vistas); } catch (e) {}
    var claves = Object.keys(P), paso = 0, respuestas = {}, caja, enviado = false;
    function guardar(estado) { try { localStorage.setItem(KEY_E, estado); } catch (e) {} }
    function enviar() {
      if (enviado || !Object.keys(respuestas).length) return;
      enviado = true;
      try {
        fetch(CONFIG.checkoutApi.replace(/\/$/, '') + '/encuesta', { method: 'POST', body: JSON.stringify(respuestas), keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
      } catch (e) {}
    }
    function cerrar() { guardar(Object.keys(respuestas).length ? 'respondida' : 'cerrada'); enviar(); if (caja) caja.remove(); }
    function el(tag, cls, txt) { var x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; }
    function pintar() {
      var cuerpo = caja.querySelector('.pk-enc-cuerpo');
      cuerpo.replaceChildren();
      if (paso >= claves.length) {
        guardar('respondida'); enviar();
        cuerpo.appendChild(el('p', 'pk-enc-gracias', '¡Gracias! ✳ Con tus respuestas preparamos contenido más útil para ti.'));
        setTimeout(function () { if (caja) caja.remove(); }, 3500);
        return;
      }
      var k = claves[paso], q = P[k];
      cuerpo.appendChild(el('p', 'pk-enc-paso', (paso + 1) + ' de ' + claves.length));
      cuerpo.appendChild(el('h3', 'pk-enc-pregunta', q.pregunta));
      var ops = el('div', 'pk-enc-opciones');
      Object.keys(q.opciones).forEach(function (v) {
        var b = el('button', 'pk-enc-op', q.opciones[v]);
        b.type = 'button';
        b.addEventListener('click', function () { respuestas[k] = v; paso++; pintar(); });
        ops.appendChild(b);
      });
      cuerpo.appendChild(ops);
      var saltar = el('button', 'pk-enc-saltar', paso === claves.length - 1 ? 'Prefiero no responder' : 'Saltar esta pregunta');
      saltar.type = 'button';
      saltar.addEventListener('click', function () { paso++; pintar(); });
      cuerpo.appendChild(saltar);
    }
    function mostrar() {
      if (caja || document.querySelector('.pk-bag:not([hidden]), .pk-video:not([hidden])')) return;
      caja = el('section', 'pk-enc');
      caja.setAttribute('aria-label', 'Encuesta anónima');
      var cab = el('div', 'pk-enc-cab');
      cab.appendChild(el('strong', '', 'Ayúdanos a conocerte ✳'));
      var x = el('button', 'pk-enc-cerrar', '✕');
      x.type = 'button'; x.setAttribute('aria-label', 'Cerrar encuesta');
      x.addEventListener('click', cerrar);
      cab.appendChild(x);
      caja.appendChild(cab);
      caja.appendChild(el('p', 'pk-enc-intro', '4 preguntas rápidas y anónimas. Todas son opcionales.'));
      caja.appendChild(el('div', 'pk-enc-cuerpo'));
      document.body.appendChild(caja);
      pintar();
    }
    if (forzar || vistas >= 2) setTimeout(mostrar, forzar ? 300 : 4000);
    else setTimeout(mostrar, 40000);
    window.addEventListener('pagehide', enviar);
  })();

  // ---------- portada: último vídeo de YouTube (siempre el más reciente del canal) ----------
  (function () {
    var caja = $('[data-yt-ultimo]');
    if (!caja || !CONFIG.checkoutApi || !window.fetch) return;
    fetch(CONFIG.checkoutApi.replace(/\/$/, '') + '/youtube')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var v = d && d.video;
        if (!v || !/^https:\/\/www\.youtube\.com\//.test(v.enlace) || !/^https:\/\/i\.ytimg\.com\//.test(v.imagen)) return;
        $$('[data-yt-enlace]', caja).forEach(function (a) { a.href = v.enlace; });
        var img = $('[data-yt-imagen]', caja);
        if (img && img.getAttribute('src') !== v.imagen) img.src = v.imagen;
        var t = $('[data-yt-titulo]', caja);
        if (t) t.textContent = v.titulo;
      })
      .catch(function () {});
  })();
})();

// ---------- galería de producto ----------
(function () {
  var main = document.querySelector('[data-main-img]');
  if (!main) return;
  document.querySelectorAll('[data-thumb]').forEach(function (b) {
    b.addEventListener('click', function () {
      main.src = b.getAttribute('data-thumb');
    });
  });
})();
