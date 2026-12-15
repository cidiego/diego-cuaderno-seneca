// Añadidos de la app Android (no están en la extensión de Chrome).
(function () {
  if (window.__snAppExtra) return;
  window.__snAppExtra = true;
  var puente = window.DCSApp;
  var esPrincipal = window === window.top;
  function enviar(o) { try { if (puente) puente.postMessage(JSON.stringify(o)); } catch (e) {} }
  function visible(e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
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
    var proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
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
    if (!s || s.tagName !== 'SELECT' || s.closest('.sn-panel,.sn-imp')) return;
    var o = s.options[s.selectedIndex];
    enviar({ tipo: 'clic', t: '', s: selectorDe(s), v: s.value, o: o ? o.text.trim() : s.value });
  }
  document.addEventListener('change', function (ev) { cambioSelect(ev.target); }, true);
  if (jq) jq(document).on('change', 'select', function () { cambioSelect(this); });

  // Repetición de un recorrido grabado
  window.__snRuta = function (pasos, base) {
    var i = 0;
    function buscarSelect(p) {
      var todos = [].slice.call(document.querySelectorAll('select'));
      var tiene = function (s) { return [].slice.call(s.options).some(function (o) { return o.value === p.v || o.text.trim() === p.o; }); };
      var porSel = []; try { porSel = [].slice.call(document.querySelectorAll(p.s)).filter(function (s) { return s.tagName === 'SELECT' && tiene(s); }); } catch (e) {}
      return porSel[0] || todos.filter(tiene)[0] || null;
    }
    function elegir(s, p) {
      var o = [].slice.call(s.options).filter(function (x) { return x.text.trim() === p.o; })[0] ||
              [].slice.call(s.options).filter(function (x) { return x.value === p.v; })[0];
      if (o && s.value !== o.value) poner(s, o.value);
    }
    function buscar(p) {
      var cand;
      if (p.v !== undefined) return buscarSelect(p);
      if (p.t) {
        cand = [].slice.call(document.querySelectorAll('a,button,[role=menuitem],[role=button],[role=tab],[onclick],li,span,i'))
          .filter(function (e) { return visible(e) && textoDe(e) === p.t; });
        if (cand.length) {
          // El elemento más interior (sin otro candidato dentro)
          var interior = cand.filter(function (e) { return !cand.some(function (o) { return o !== e && e.contains(o); }); });
          return interior[0] || cand[0];
        }
        return null;
      }
      try { cand = [].slice.call(document.querySelectorAll(p.s)).filter(visible); } catch (err) { cand = []; }
      return cand[0] || null;
    }
    function paso() {
      if (i >= pasos.length) { enviar({ tipo: 'ruta', ok: true, i: base + i }); return; }
      var p = pasos[i], inicio = Date.now();
      (function intento() {
        var e = buscar(p);
        if (e) {
          enviar({ tipo: 'paso', i: base + i });
          i++;
          if (p.v !== undefined) elegir(e, p); else e.click();
          setTimeout(paso, 600);
        } else if (Date.now() - inicio < 5000) setTimeout(intento, 250);
        else enviar({ tipo: 'ruta', ok: false, i: base + i });
      })();
    }
    paso();
    return 'ok';
  };

  // 3. Perfil (alumnado / profesorado): se recuerda la última elección
  [].slice.call(document.querySelectorAll('select')).forEach(function (s) {
    if (s.options.length > 5) return;
    var tx = [].slice.call(s.options).map(function (o) { return o.text; }).join(' ');
    if (!/alumn/i.test(tx) || !/profes/i.test(tx)) return;
    s.addEventListener('change', function () { try { localStorage.setItem('snPerfil', s.value); } catch (e) {} });
    try {
      var g = localStorage.getItem('snPerfil');
      if (g !== null && s.value !== g && [].slice.call(s.options).some(function (o) { return o.value === g; })) poner(s, g);
    } catch (e) {}
  });

  // 4. Inicio de sesión guardado
  var pass = [].slice.call(document.querySelectorAll('input[type=password]')).filter(visible)[0];
  if (pass) {
    var zona = pass.form || document;
    var usuario = function () {
      return [].slice.call(zona.querySelectorAll('input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=number]'))
        .filter(visible)[0];
    };
    var esEntrar = function (b) { return /entrar|acceder|iniciar|login/i.test(textoDe(b) + ' ' + (b.value || '')); };
    var capturar = function () {
      var u = usuario();
      if (u && u.value && pass.value) enviar({ tipo: 'credenciales', u: u.value, p: pass.value });
    };
    if (pass.form) pass.form.addEventListener('submit', capturar, true);
    pass.addEventListener('keydown', function (e) { if (e.key === 'Enter') capturar(); }, true);
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest('button,input[type=submit],input[type=button],a,[role=button]');
      if (b && esEntrar(b)) capturar();
    }, true);
    if (puente) puente.addEventListener('message', function (ev) {
      var d; try { d = JSON.parse(ev.data); } catch (e) { return; }
      if (d.tipo !== 'login') return;
      var u = usuario();
      if (!u) return;
      poner(u, d.u);
      poner(pass, d.p);
      // Entrada automática una sola vez por sesión de la app (si falla, no insiste)
      var marca = false; try { marca = sessionStorage.getItem('snAutoLogin'); } catch (e) {}
      if (!d.auto || marca) return;
      try { sessionStorage.setItem('snAutoLogin', '1'); } catch (e) {}
      setTimeout(function () {
        var b = [].slice.call(document.querySelectorAll('button,input[type=submit],input[type=button],a,[role=button]'))
          .filter(function (x) { return visible(x) && esEntrar(x); })[0];
        if (b) b.click();
        else if (pass.form) { if (pass.form.requestSubmit) pass.form.requestSubmit(); else pass.form.submit(); }
      }, 500);
    });
    enviar({ tipo: 'pideLogin' });
  }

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

  if (esPrincipal) enviar({ tipo: 'listo' });
})();
