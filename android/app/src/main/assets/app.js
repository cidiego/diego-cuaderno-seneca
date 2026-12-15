// Añadidos de la app Android (no están en la extensión de Chrome).
(function () {
  if (window.__snAppExtra) return;
  window.__snAppExtra = true;
  var puente = window.DCSApp;
  var esPrincipal = window === window.top;
  function enviar(o) { try { if (puente) puente.postMessage(JSON.stringify(o)); } catch (e) {} }
  function visible(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function norm(t) { return String(t || '').replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase(); }
  function textoDe(e) {
    var t = (e.innerText || e.value || e.getAttribute('aria-label') || e.title || '').trim().split('\n')[0].trim();
    return t.length > 80 ? '' : t;
  }
  function selectorDe(e) {
    if (e.id && !/\d{3,}/.test(e.id)) return '#' + CSS.escape(e.id);
    var c = [].slice.call(e.classList).filter(function (x) { return !/^(active|show|open|hover|focus|selected|collapsed|sn-)/.test(x); }).slice(0, 3);
    return e.tagName.toLowerCase() + (c.length ? '.' + c.map(function (x) { return CSS.escape(x); }).join('.') : '');
  }
  function poner(el, v) {
    var w = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    var proto = el.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
    el.dispatchEvent(new w.Event('change', { bubbles: true }));
  }

  // 1. La lista de alumnado se abre sin teclado (para buscar, toca la caja de búsqueda)
  var jq = window.$j || window.jQuery;
  if (jq) jq(document).on('select2:open', function () {
    setTimeout(function () {
      var f = document.querySelector('.select2-container--open .select2-search__field');
      if (f && document.activeElement === f) f.blur();
    }, 0);
  });

  // 2. Grabación de accesos directos: cada toque se comunica a la app, que solo lo guarda mientras graba
  document.addEventListener('click', function (ev) {
    var e = ev.target.closest('a,button,[role=menuitem],[role=button],[role=tab],[onclick],li,span,i');
    if (!e || e.closest('.sn-chip,.sn-panel,.sn-bar,.sn-imp')) return;
    if (ev.target.closest('select,option,input,textarea,label')) return;
    enviar({ tipo: 'clic', t: textoDe(e), s: selectorDe(e) });
  }, true);
  // Elección en desplegables (por ejemplo, el grupo del cuaderno)
  function cambioSelect(s) {
    if (!s || s.tagName !== 'SELECT' || s.__snSilencio || s.closest('.sn-panel,.sn-imp')) return;
    var o = s.options[s.selectedIndex];
    enviar({ tipo: 'clic', t: '', s: selectorDe(s), v: s.value, o: o ? o.text.trim() : s.value });
  }
  document.addEventListener('change', function (ev) { cambioSelect(ev.target); }, true);
  if (jq) jq(document).on('change', 'select', function () { cambioSelect(this); });

  // Repetición de un recorrido grabado
  // Todos los documentos accesibles: la página y sus marcos (iframes) de Séneca
  function documentos() {
    var lista = [];
    (function rec(w) {
      try { if (w.document) lista.push(w.document); } catch (e) { return; }
      for (var k = 0; k < w.frames.length; k++) rec(w.frames[k]);
    })(window);
    return lista;
  }
  function todos(sel) {
    var r = [];
    documentos().forEach(function (d) { try { r = r.concat([].slice.call(d.querySelectorAll(sel))); } catch (e) {} });
    return r;
  }
  var SEL_TOQUE = 'a,button,[role=menuitem],[role=button],[role=tab],[role=option],[onclick],li,span,i,div[tabindex]';

  window.__snRuta = function (pasos, base) {
    var i = 0, saliendo = false;
    window.addEventListener('beforeunload', function () { saliendo = true; });
    window.addEventListener('pagehide', function () { saliendo = true; });
    function buscarSelect(p, relajado) {
      var tiene = function (s) { return (relajado ? true : s.classList.contains('select2-hidden-accessible') ? !!(s.nextElementSibling && s.nextElementSibling.classList.contains('select2') && visible(s.nextElementSibling)) : visible(s)) && [].slice.call(s.options).some(function (o) { return o.value === p.v || norm(o.text) === norm(p.o); }); };
      var sel = todos('select');
      var porSel = []; try { porSel = todos(p.s).filter(function (s) { return s.tagName === 'SELECT' && tiene(s); }); } catch (e) {}
      return porSel[0] || sel.filter(tiene)[0] || null;
    }
    function elegir(s, p) {
      var o = [].slice.call(s.options).filter(function (x) { return norm(x.text) === norm(p.o); })[0] ||
              [].slice.call(s.options).filter(function (x) { return x.value === p.v; })[0];
      if (o && s.value !== o.value) { s.__snSilencio = true; poner(s, o.value); s.__snSilencio = false; }
    }
    // Tras tocar un icono, el elemento que contiene ese icono (p. ej. la categoría «Alumnado»)
    // no puede ser el paso siguiente aunque tenga el mismo texto (el submenú «Alumnado»).
    function excluidoPor(prev) {
      if (!prev || prev.t || prev.v !== undefined || !prev.s) return function () { return false; };
      return function (e) {
        var clic = e.closest('a,button,[role=menuitem],[role=button]') || e;
        try { return !!clic.querySelector(prev.s) || clic.matches(prev.s); } catch (x) { return false; }
      };
    }
    function buscar(p, prev, relajado) {
      if (p.v !== undefined) return buscarSelect(p, relajado);
      var cand, fuera = excluidoPor(prev);
      if (p.t) {
        var t = norm(p.t);
        cand = todos(SEL_TOQUE).filter(function (e) { return visible(e) && !fuera(e) && norm(textoDe(e)) === t; });
        if (!cand.length) cand = todos(SEL_TOQUE).filter(function (e) { return visible(e) && !fuera(e) && norm(e.textContent || '') === t; });
        if (cand.length) {
          var interior = cand.filter(function (e) { return !cand.some(function (o) { return o !== e && e.contains(o); }); });
          // Entre los que tienen el mismo texto, el que coincide con lo grabado (p. ej. a.nav-link del menú)
          var igual = function (e) { try { return e.matches(p.s) || !!e.closest(p.s); } catch (x) { return false; } };
          return interior.filter(igual)[0] || cand.filter(igual)[0] || interior[0] || cand[0];
        }
        return null;
      }
      cand = todos(p.s).filter(visible);
      return cand[0] || null;
    }
    function tocar(e) {
      var w = e.ownerDocument.defaultView || window;
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (n) {
        try { e.dispatchEvent(new w.MouseEvent(n, { bubbles: true, cancelable: true, view: w })); } catch (x) {}
      });
      e.click();
    }
    function visiblesParaDiagnostico() {
      var vistos = {};
      todos(SEL_TOQUE).forEach(function (e) { var t = norm(textoDe(e)); if (t && visible(e)) vistos[t] = 1; });
      return Object.keys(vistos).slice(0, 80);
    }
    function selectsParaDiagnostico() {
      return todos('select').slice(0, 20).map(function (s) {
        var o = s.options[s.selectedIndex];
        return (s.id || s.name || '?') + ' | opciones:' + s.options.length + ' | elegida:' + (o ? o.text.trim().slice(0, 30) : '') +
          ' | visible:' + visible(s) + (s.nextElementSibling && s.nextElementSibling.classList.contains('select2') ? ' | select2:' + visible(s.nextElementSibling) : '');
      });
    }
    var anterior = null, reintentado = false;
    function paso() {
      if (saliendo) return;
      if (i >= pasos.length) { enviar({ tipo: 'ruta', ok: true, i: base + i }); return; }
      var p = pasos[i], inicio = Date.now();
      // Un toque se salta si lo que viene después ya está a la vista (menú ya abierto, ya estamos en la pantalla…)
      if (p.v === undefined && pasos[i + 1] && buscar(pasos[i + 1], p)) {
        enviar({ tipo: 'paso', i: base + i }); i++; return paso();
      }
      (function intento() {
        if (saliendo) return;
        var e = buscar(p, pasos[i - 1], Date.now() - inicio > 4000);
        if (e) {
          enviar({ tipo: 'paso', i: base + i });
          i++;
          if (p.v !== undefined) { elegir(e, p); anterior = null; } else { tocar(e); anterior = e; }
          reintentado = false;
          setTimeout(paso, 800);
        } else if (Date.now() - inicio < 12000) {
          // Si el toque anterior cerró lo que estaba abierto, se repite una vez
          if (!reintentado && anterior && Date.now() - inicio > 2500 && anterior.isConnected && visible(anterior)) {
            reintentado = true; tocar(anterior);
          }
          setTimeout(intento, 300);
        } else enviar({ tipo: 'ruta', ok: false, i: base + i, visibles: visiblesParaDiagnostico(), marcos: documentos().length, url: location.href, selects: selectsParaDiagnostico() });
      })();
    }
    paso();
    return 'ok';
  };

  // 3. Perfil (alumnado / profesorado): se recuerda la última elección.
  //    Séneca dibuja el desplegable tarde (y de nuevo tras entrar), así que se vigila la página.
  function aplicarPerfil() {
    [].slice.call(document.querySelectorAll('select')).forEach(function (s) {
      if (s.__snPerfil || s.options.length > 6) return;
      var tx = [].slice.call(s.options).map(function (o) { return o.text; }).join(' ');
      if (!/alumn/i.test(tx) || !/profes/i.test(tx)) return;
      s.__snPerfil = true;
      var guardar = function () {
        try {
          var o = s.options[s.selectedIndex];
          if (o) localStorage.setItem('snPerfil', JSON.stringify({ v: s.value, t: norm(o.text) }));
        } catch (e) {}
      };
      try {
        var g = JSON.parse(localStorage.getItem('snPerfil') || 'null');
        if (g) {
          var o = [].slice.call(s.options).filter(function (x) { return x.value === g.v && norm(x.text) === g.t; })[0] ||
                  [].slice.call(s.options).filter(function (x) { return norm(x.text) === g.t; })[0];
          if (o && s.value !== o.value) { s.__snSilencio = true; poner(s, o.value); s.__snSilencio = false; }
        }
      } catch (e) {}
      s.addEventListener('change', guardar);
    });
  }
  aplicarPerfil();
  try { new MutationObserver(aplicarPerfil).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}

  // 4. Inicio de sesión guardado.
  //    El formulario aparece cuando Séneca lo dibuja (no al cargar el script), así que se detecta al vuelo.
  var esEntrar = function (b) { return /entrar|acceder|iniciar|login/i.test(textoDe(b) + ' ' + (b.value || '')); };
  var RE_CLAVE = /clave|contrase|passw|pwd/i;
  function esClave(i) {
    return i.type === 'password' ||
      ((i.type === 'text' || !i.type) && RE_CLAVE.test([i.id, i.name, i.placeholder, i.autocomplete, i.getAttribute('aria-label')].join(' ')));
  }
  function campoPass() { return [].slice.call(document.querySelectorAll('input')).filter(function (i) { return esClave(i) && visible(i); })[0]; }
  // Para el diagnóstico del menú «Más»: lista los campos de la página sin incluir ningún valor
  window.__snDiagLogin = function () {
    var campos = [];
    documentos().forEach(function (d, n) {
      [].slice.call(d.querySelectorAll('input,button')).slice(0, 40).forEach(function (i) {
        campos.push({ marco: n, tag: i.tagName.toLowerCase(), tipo: i.type, id: i.id, nombre: i.name, ph: i.placeholder,
          ac: i.autocomplete, txt: (i.innerText || i.value || '').slice(0, 20), visible: visible(i), conValor: i.tagName === 'INPUT' && !!i.value });
      });
    });
    return JSON.stringify({ url: location.href, marcos: documentos().length, campos: campos, claveDetectada: !!campoPass() });
  };
  function campoUsuario(pass) {
    var zona = pass.form || document;
    return [].slice.call(zona.querySelectorAll('input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=number]'))
      .filter(visible)[0];
  }
  function capturar() {
    var pass = campoPass(); if (!pass) return;
    var u = campoUsuario(pass);
    if (u && u.value && pass.value && Date.now() - (capturar.t || 0) > 3000) { capturar.t = Date.now(); enviar({ tipo: 'credenciales', u: u.value, p: pass.value }); }
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('button,input[type=submit],input[type=button],a,[role=button]');
    if (b && campoPass() && (esEntrar(b) || (!/olvid|recuper|registr|ayuda|cancel|volver|clave|pasen|certificado/i.test(textoDe(b) + ' ' + (b.value || '')) && /^(button|input)$/i.test(b.tagName)))) capturar();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.type === 'password') capturar();
  }, true);
  document.addEventListener('submit', function () { if (campoPass()) capturar(); }, true);
  // El autorrelleno del teléfono a veces no avisa a la página: se mira también al salir del formulario
  window.addEventListener('pagehide', function () { if (campoPass()) capturar(); }, true);
  document.addEventListener('visibilitychange', function () { if (document.hidden && campoPass()) capturar(); }, true);
  function detectarLogin() {
    var pass = campoPass();
    if (!pass || pass.__snLogin) return;
    pass.__snLogin = true;
    enviar({ tipo: 'pideLogin' });
  }
  if (puente) puente.addEventListener('message', function (ev) {
    var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
    if (d.tipo !== 'login') return;
    var pass = campoPass(); if (!pass) return;
    var u = campoUsuario(pass); if (!u) return;
    poner(u, d.u);
    poner(pass, d.p);
    enviar({ tipo: 'autologin' });
    // Entrada automática una sola vez por sesión de la app (si falla, no insiste)
    var marca = false; try { marca = sessionStorage.getItem('snAutoLogin'); } catch (e) {}
    if (!d.auto || marca) return;
    try { sessionStorage.setItem('snAutoLogin', '1'); } catch (e) {}
    setTimeout(function () {
      var b = [].slice.call(document.querySelectorAll('button,input[type=submit],input[type=button],a,[role=button]'))
        .filter(function (x) { return visible(x) && esEntrar(x); })[0] ||
        [].slice.call(document.querySelectorAll('button[type=submit],input[type=submit]')).filter(visible)[0];
      if (b) b.click();
      else if (pass.form) { if (pass.form.requestSubmit) pass.form.requestSubmit(); else pass.form.submit(); }
    }, 500);
  });
  detectarLogin();
  try { new MutationObserver(function () { detectarLogin(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] }); } catch (e) {}
  // Por si el formulario se muestra sin cambiar el DOM (menú desplegable de acceso)
  (function () { var n = 0, h = setInterval(function () { detectarLogin(); if (++n > 90) clearInterval(h); }, 1000); })();

  // 5. Botones X de cerrar pestañas más grandes
  function agrandarX() {
    [].slice.call(document.querySelectorAll('button,a,span,i,[role=button]')).forEach(function (e) {
      if (e.classList.contains('sn-x')) return;
      var t = (e.textContent || '').trim();
      var cls = typeof e.className === 'string' ? e.className : (e.getAttribute('class') || '');
      var esX = /^(×|x|X|✕|✖)$/.test(t) ||
        /(^|[\s_-])(close|cerrar|btn-close|fa-times|fa-xmark|fa-close|fa-window-close)([\s_-]|$)/i.test(cls) ||
        /cerrar/i.test((e.title || '') + ' ' + (e.getAttribute('aria-label') || ''));
      if (!esX || !visible(e) || e.getBoundingClientRect().width > 44) return;
      if (!e.closest('li,[role=tab],[role=tablist],.nav,.nav-item,.nav-tabs,[class*=pestan],[class*=Pestan],[class*=tabs],[class*=-tab],[class*=tab-]')) return;
      e.classList.add('sn-x');
    });
  }
  var espera;
  agrandarX();
  new MutationObserver(function () { clearTimeout(espera); espera = setTimeout(agrandarX, 300); })
    .observe(document.body || document.documentElement, { childList: true, subtree: true });

  // El panel de opciones se cierra al tocar fuera de él
  document.addEventListener('click', function (ev) {
    var p = document.querySelector('.sn-panel');
    if (p && !p.contains(ev.target)) p.remove();
  }, true);

  if (esPrincipal) enviar({ tipo: 'listo' });
})();
