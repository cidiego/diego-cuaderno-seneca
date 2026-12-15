/* Diego Cuaderno Seneca — se ejecuta en el contexto de la página (world: MAIN) */
(() => {
  'use strict';
  if (window.__snNotas) return;
  window.__snNotas = true;

  const CFG_KEY = 'snNotasCfg';
  const RE_TRAMO = /\((\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\)/;
  const cfg = Object.assign(
    { copiar: true, autoAbrir: true, retardo: 1000, ocultarCols: true, avisoSesion: true, saltarHechos: true, medias: true, botones: true, cuartos: true, visionGlobal: true, nombres: true, tramoAuto: true },
    leerCfg());
  const sesion = new Map();   // id alumno-actividad -> notas guardadas en esta sesión
  let st = null;              // estado del diálogo abierto
  let imp = null;             // importación en curso
  const COLOR_F = ['#e0a7b0', '#e8c8cd', '#e8c8cd', '#f1e1e2', '#f1e1e2', '#def6d6', '#def6d6', '#cce3e9', '#bfd6dc', '#7aafb7', '#37b8cc'];
  const COLOR_T = ['#000', '#000', '#000', '#000', '#000', '#000', '#000', '#000', '#000', '#fff', '#fff'];

  function leerCfg() { try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch (e) { return {}; } }
  function guardarCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }
  const jq = () => window.jQuery || window.$j;
  const llamar = (fn, ...a) => { try { if (typeof window[fn] === 'function') window[fn](...a); } catch (e) {} };
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- observador general ---------- */
  let pendiente = false;
  new MutationObserver(() => {
    if (pendiente) return;
    pendiente = true;
    setTimeout(() => { pendiente = false; revisar(); }, 150);
  }).observe(document.documentElement, { childList: true, subtree: true });
  aplicarOcultar();
  revisar();
  iniciarSesion();

  function revisar() {
    marcarColumnas();
    pintarMedias();
    ajustarVG();
    ajustarNombres();
    tramoAuto();
    crearChip();
    buscarDialogo();
  }

  function buscarDialogo() {
    const sels = document.querySelectorAll('select#selecbuscadoralumnado');
    const sel = sels[sels.length - 1];
    if (!sel || sel.dataset.sn) return;
    const modal = sel.closest('.modal') || sel.closest('#cuerpo_ventana_informacion_sistema');
    if (!modal) return;
    sel.dataset.sn = '1';
    preparar(sel, modal);
  }

  /* ---------- columnas Seguimiento y Comentario ---------- */
  function aplicarOcultar() {
    document.documentElement.classList.toggle('sn-ocultar-cols', !!cfg.ocultarCols);
    document.documentElement.classList.toggle('sn-botones', !!cfg.botones);
    document.documentElement.classList.toggle('sn-cuartos', !!cfg.cuartos);
  }

  function marcarColumnas() {
    const celdas = document.querySelectorAll('[id^="POSITIVOS_"], [id^="NEGATIVOS_"], [id^="T_COMENTARIO_"]');
    if (!celdas.length) return;
    const tablas = new Set();
    celdas.forEach(el => {
      const td = el.closest('td, th');
      if (td && !td.classList.contains('sn-col-oculta')) td.classList.add('sn-col-oculta');
      const t = el.closest('table'); if (t) tablas.add(t);
    });
    tablas.forEach(t => {
      t.querySelectorAll('thead th, thead td').forEach(c => {
        if (c.classList.contains('sn-col-oculta')) return;
        const txt = c.textContent.trim();
        if (txt === 'Seguimiento' || txt === 'Comentario' || (txt === '' && c.querySelector('i.fa-smile, i.fa-frown'))) {
          c.classList.add('sn-col-oculta');
        }
      });
    });
  }

  /* ---------- fila de medias al final del cuaderno ---------- */

  function pintarMedias() {
    const boton = document.querySelector('button[data-modalalumnotarea]');
    const tabla = boton && boton.closest('table');
    const viejo = document.querySelector('tfoot.sn-medias');
    if (!cfg.medias || !tabla || !tabla.tBodies.length) { if (viejo) viejo.remove(); return; }
    if (viejo && viejo.parentNode !== tabla) viejo.remove();
    const filas = [...tabla.tBodies[0].rows].filter(r => r.cells.length > 1);
    if (!filas.length) return;
    const nCols = filas[0].cells.length;
    const cols = [];
    for (let c = 0; c < nCols; c++) {
      let suma = 0, n = 0, alumnos = 0, parcial = false, esNota = false;
      filas.forEach(r => {
        const td = r.cells[c];
        if (!td || !td.querySelector('[data-modalalumnotarea]')) return;
        esNota = true;
        let tiene = false;
        td.querySelectorAll('.calification-badges .badge').forEach(b => {
          const t = b.textContent.trim();
          if (/^\d{1,2}([.,]\d+)?$/.test(t)) { suma += Number(t.replace(',', '.')); n++; tiene = true; }
          else if (t.includes('+')) parcial = true;   // "... (+2)": hay criterios que Séneca no muestra en la tabla
        });
        if (tiene) alumnos++;
      });
      cols.push({ esNota, n, alumnos, parcial, media: n ? suma / n : null, oculta: filas[0].cells[c].classList.contains('sn-col-oculta') });
    }
    const firma = cols.map(c => [c.esNota, c.n, c.alumnos, c.parcial, c.media, c.oculta].join(':')).join('|');
    let tf = tabla.querySelector('tfoot.sn-medias');
    if (tf && tf.dataset.firma === firma) return;
    if (!tf) { tf = document.createElement('tfoot'); tf.className = 'sn-medias'; tabla.appendChild(tf); }
    tf.dataset.firma = firma;
    let etiqueta = false;
    tf.innerHTML = '<tr>' + cols.map(c => {
      const cls = c.oculta ? ' class="sn-col-oculta"' : '';
      if (!c.esNota) {
        if (!etiqueta && !c.oculta) { etiqueta = true; return '<td' + cls + '><b>Media</b></td>'; }
        return '<td' + cls + '></td>';
      }
      if (c.media === null) return '<td' + cls + ' title="Sin notas todavía">–</td>';
      const k = Math.max(0, Math.min(10, Math.floor(c.media)));
      const txt = (c.parcial ? '≈ ' : '') + c.media.toFixed(2).replace('.', ',');
      const tit = 'Media de ' + c.n + ' notas de ' + c.alumnos + ' alumnos/as' +
        (c.parcial ? '. Aproximada: Séneca solo muestra en la tabla las 3 primeras notas de cada alumno/a' : '');
      return '<td' + cls + ' title="' + tit + '"><span class="sn-media" style="background:' + COLOR_F[k] + ';color:' + COLOR_T[k] + '">' +
        txt + '</span><small>' + c.alumnos + ' al.</small></td>';
    }).join('') + '</tr>';
  }

  /* ---------- Visión Global por Área / Materia ---------- */
  // Repite las columnas Foto y Alumno/a como últimas columnas y reduce un 40 % la anchura de los nombres.
  function tablaVG() {
    const n = x => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    for (const t of document.querySelectorAll('table')) {
      const f = t.tHead && t.tHead.rows[0];
      if (f && f.cells.length >= 3 && n(f.cells[0].textContent) === 'foto' && n(f.cells[1].textContent) === 'alumno a') return t;
    }
    return null;
  }
  function filasVG(t) { return [...t.rows].filter(r => r.cells.length >= 4); }

  function sincronizadaVG(t) {
    return filasVG(t).every(r => {
      const c = r.cells, k = c.length;
      return c[k - 1].classList.contains('sn-esp') && c[k - 2].classList.contains('sn-esp') &&
        !c[k - 3].classList.contains('sn-esp') && c[1].classList.contains('sn-nombre');
    });
  }

  function limpiarVG(t) {
    t.querySelectorAll('.sn-esp').forEach(c => c.remove());
    t.querySelectorAll('.sn-nombre').forEach(c => c.classList.remove('sn-nombre'));
    t.classList.remove('sn-vg');
    t.style.removeProperty('--sn-w-nombre');
  }

  function reconstruirVG(t) {
    limpiarVG(t);
    const w = t.tHead.rows[0].cells[1].getBoundingClientRect().width;   // anchura natural de la columna de nombres
    if (!w) return;                                                      // tabla todavía oculta: se reintenta luego
    t.style.setProperty('--sn-w-nombre', Math.round(w * 0.35) + 'px');   // 100 % − 65 %
    filasVG(t).forEach(r => {
      r.cells[1].classList.add('sn-nombre');
      [r.cells[0], r.cells[1]].map(x => {
        const k = x.cloneNode(true);
        k.removeAttribute('id');
        k.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
        [...k.classList].filter(c => /^snc-col-/.test(c)).forEach(c => k.classList.remove(c));
        k.classList.add('sn-esp');
        return k;
      }).forEach(k => r.appendChild(k));
    });
    t.classList.add('sn-vg');
  }

  function ajustarVG() {
    const t = tablaVG();
    if (!t) return;
    if (!cfg.visionGlobal) { if (t.querySelector('.sn-esp') || t.classList.contains('sn-vg')) limpiarVG(t); return; }
    if (!sincronizadaVG(t)) reconstruirVG(t);   // también cuando Séneca cambia el número de columnas o recarga las filas
  }


  /* ---------- Cuaderno de clase: columna «Alumno/a» (foto + nombre) más estrecha ---------- */
  function ajustarNombres() {
    document.querySelectorAll('th,td').forEach(h => {
      if (h.classList.contains('sn-nomcol')) return;
      const tx = (h.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase();
      if (tx !== 'alumno/a') return;
      const t = h.closest('table');
      if (!t || t === tablaVG() || !t.tBodies.length) return;
      if (!cfg.nombres) return;
      const w = h.getBoundingClientRect().width;
      if (!w) return;
      t.style.setProperty('--sn-w-nom', Math.max(150, Math.round(w * 0.4)) + 'px');
      t.classList.add('sn-nom');
      h.classList.add('sn-nomcol');
    });
    document.querySelectorAll('table.sn-nom').forEach(t => {
      if (!cfg.nombres) {
        t.classList.remove('sn-nom'); t.style.removeProperty('--sn-w-nom');
        t.querySelectorAll('.sn-nomcol').forEach(c => c.classList.remove('sn-nomcol'));
        return;
      }
      [...t.tBodies].forEach(b => [...b.rows].forEach(r => { if (r.cells[0] && !r.cells[0].classList.contains('sn-nomcol')) r.cells[0].classList.add('sn-nomcol'); }));
    });
  }

  /* ---------- Faltas de asistencia: tramo automático según la hora ---------- */
  function selectTramo() {
    for (const s of document.querySelectorAll('select')) {
      let n = 0;
      for (const o of s.options) if (RE_TRAMO.test(o.text)) n++;
      if (n >= 1) return s;
    }
    return null;
  }
  function hoyTexto() {
    const d = new Date(), z = x => String(x).padStart(2, '0');
    return z(d.getDate()) + '/' + z(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function tramoAuto() {
    if (!cfg.tramoAuto) return;
    const s = selectTramo(); if (!s) return;
    // Solo para el día de hoy: si hay un campo de fecha con otra fecha, no se toca nada
    const fechas = [...document.querySelectorAll('input')].filter(i => /^\d{2}\/\d{2}\/\d{4}$/.test(i.value));
    if (fechas.length && !fechas.some(i => i.value === hoyTexto())) return;
    const ahora = new Date(), min = ahora.getHours() * 60 + ahora.getMinutes();
    const tramos = [...s.options].map(o => {
      const m = o.text.match(RE_TRAMO); if (!m) return null;
      return { o, ini: +m[1] * 60 + +m[2], fin: +m[3] * 60 + +m[4] };
    }).filter(Boolean).sort((a, b) => a.ini - b.ini);
    if (!tramos.length) return;
    // El tramo en curso; si no hay (recreo, antes de empezar), el siguiente; tras el último, el último
    const elegido = tramos.find(t => min >= t.ini && min < t.fin) || tramos.find(t => t.ini > min) || tramos[tramos.length - 1];
    // Se aplica una sola vez por día y tramo: si luego eliges otro a mano, se respeta
    const clave = 'snTramo:' + hoyTexto() + ':' + elegido.o.text;
    try { if (sessionStorage.getItem(clave)) return; sessionStorage.setItem(clave, '1'); } catch (e) {}
    if (s.value === elegido.o.value) return;
    s.value = elegido.o.value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /* ---------- botón D y panel de opciones ---------- */
  function crearChip() {
    if (document.querySelector('.sn-chip')) return;
    if (!document.querySelector('button[data-modalalumnotarea], select#selecbuscadoralumnado') && !tablaVG() && !selectTramo()) return;
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'sn-chip'; chip.title = 'Diego Cuaderno Seneca · opciones';
    chip.innerHTML = 'D<small></small>';
    document.body.appendChild(chip);
    chip.addEventListener('click', () => {
      const p = document.querySelector('.sn-panel');
      if (p) { p.remove(); return; }
      abrirPanel();
    });
  }

  window.__snPanel = function () {
    const p = document.querySelector('.sn-panel');
    if (p) { p.remove(); return 'cerrado'; }
    abrirPanel(); return 'abierto';
  };

  function abrirPanel() {
    const p = document.createElement('div');
    p.className = 'sn-panel';
    const ops = [
      ['ocultarCols', 'Ocultar columnas Seguimiento y Comentario'],
      ['copiar', 'Copiar la 1ª nota a todos los criterios'],
      ['autoAbrir', 'Abrir la lista de alumnado al terminar la nota'],
      ['botones', 'Botones de nota (1-10 y medios) y solo el código del criterio'],
      ['cuartos', 'Añadir botones de cuartos (,25 y ,75)'],
      ['visionGlobal', 'Visión Global: repetir Foto y Alumno/a al final y estrechar los nombres'],
      ['nombres', 'Cuaderno de clase: columna de alumnado más estrecha (foto pequeña)'],
      ['tramoAuto', 'Pasar lista: elegir solo el tramo según la hora'],
      ['medias', 'Mostrar la media de cada columna al final del cuaderno'],
      ['avisoSesion', 'Avisar cuando la sesión esté a punto de caducar']
    ];
    p.innerHTML = '<h5>Diego Cuaderno Seneca</h5>' +
      ops.map(o => '<label><input type="checkbox" data-k="' + o[0] + '"' + (cfg[o[0]] ? ' checked' : '') + '> ' + o[1] + '</label>').join('');
    document.body.appendChild(p);
    p.addEventListener('change', ev => {
      const k = ev.target.dataset && ev.target.dataset.k;
      if (!k) return;
      cfg[k] = ev.target.checked; guardarCfg();
      aplicarOcultar();
      pintarMedias();
      ajustarVG();
      ajustarNombres();
      if (st && st.bar) {
        const c = st.bar.querySelector('.sn-copiar'), a = st.bar.querySelector('.sn-auto');
        if (c) c.checked = cfg.copiar; if (a) a.checked = cfg.autoAbrir;
      }
    });
  }

  /* ---------- preparación del diálogo de calificación ---------- */
  function preparar(sel, modal) {
    const inputs = [...modal.querySelectorAll('input.notaCriterioModal')];
    st = {
      sel, modal, inputs,
      iniciales: inputs.map(i => i.value),
      sucio: false, timer: null,
      id: String((modal.querySelector('#X_NOTACTEVA') || {}).value || sel.value)
    };
    const s = st;

    const bar = document.createElement('div');
    bar.className = 'sn-bar';
    bar.innerHTML =
      '<span class="sn-prog"></span>' +
      '<label><input type="checkbox" class="sn-copiar"> Copiar la 1ª nota a todos los criterios</label>' +
      '<label><input type="checkbox" class="sn-auto"> Abrir la lista al terminar</label>' +
      '<button type="button" class="sn-undo" title="Vuelve a las notas que tenía este alumno al abrirlo">Deshacer</button>' +
      '<button type="button" class="sn-imp-btn">Importar notas…</button>' +
      '<button type="button" class="sn-main sn-open">Elegir alumno/a (Intro)</button>' +
      '<span class="sn-hint">Escribe la nota en el primer criterio y pulsa Intro. Al elegir otro alumno/a se guardan las notas del actual.</span>';
    const tb = modal.querySelector('.modalToolbar');
    if (tb && tb.parentNode) tb.parentNode.insertBefore(bar, tb.nextSibling);
    const chkCopiar = bar.querySelector('.sn-copiar'), chkAuto = bar.querySelector('.sn-auto');
    chkCopiar.checked = cfg.copiar; chkAuto.checked = cfg.autoAbrir;
    chkCopiar.addEventListener('change', () => { cfg.copiar = chkCopiar.checked; guardarCfg(); });
    chkAuto.addEventListener('change', () => { cfg.autoAbrir = chkAuto.checked; guardarCfg(); });
    bar.querySelector('.sn-open').addEventListener('click', () => abrirLista(s));
    bar.querySelector('.sn-imp-btn').addEventListener('click', () => abrirImportador());
    bar.querySelector('.sn-undo').addEventListener('click', () => {
      s.inputs.forEach((inp, k) => ponerNota(inp, s.iniciales[k]));
      s.sucio = false; clearTimeout(s.timer);
      marcarNums(s);
      enfocar(s);
    });
    s.bar = bar;
    crearNums(s);
    pintarProgreso(s);

    inputs.forEach((inp, idx) => {
      inp.addEventListener('input', () => {
        s.sucio = true;
        llamar('asignaValorRubrica', inp.closest('.contenedorRubricas'));
        if (idx === 0 && cfg.copiar) {
          s.inputs.slice(1).forEach(o => { if (!o.disabled && !o.readOnly) ponerNota(o, inp.value); });
        }
        marcarNums(s);
        clearTimeout(s.timer);
        if (cfg.autoAbrir && idx === 0) {
          s.timer = setTimeout(() => { if (st === s && completas(s)) abrirLista(s); }, cfg.retardo);
        }
      });
      inp.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') {
          ev.preventDefault(); ev.stopPropagation();
          clearTimeout(s.timer);
          abrirLista(s);
        }
      });
    });
    modal.addEventListener('click', ev => {
      if (ev.target.closest && ev.target.closest('.itemRespuesta, .fa-eraser, [onclick*="limpiarCampo"]')) { s.sucio = true; setTimeout(() => marcarNums(s), 0); }
    });

    const $ = jq();
    if ($) {
      $(sel).on('select2:select', () => registrarGuardado(s));
      $(sel).on('select2:open', () => decorarLista(s));
    }
    modal.addEventListener('click', ev => {
      const b = ev.target.closest && ev.target.closest('button[onclick*="validarCampoNotaModal"], .btnAlumnoSiguiente, .btnAlumnoAnterior');
      if (b) registrarGuardado(s);
    }, true);

    modal.addEventListener('click', ev => {
      const b = ev.target.closest && ev.target.closest('.close, [data-dismiss="modal"]');
      if (!b || !s.sucio || s.salirOk) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      avisarSalida(s, b);
    }, true);

    if (imp && imp.activo) { importarPaso(s); return; }
    enfocar(s);
  }

  /* ---------- botones 1-9 por criterio ---------- */
  function codigoCriterio(texto, idx) {
    const t = (texto || '').trim();
    const m = t.match(/^([A-Za-zÀ-ÿ]{1,8}(?:\s?\.?\s?\d+)(?:\.\d+)*)/);   // p. ej. "ING.4.1.1"
    if (m) return m[1].replace(/\s+/g, '');
    const p = t.split(/\s+/)[0] || '';
    return p && p.length <= 14 ? p.replace(/[.:]+$/, '') : 'Criterio ' + (idx + 1);
  }

  function crearNums(s) {
    s.inputs.forEach((inp, idx) => {
      const cont = inp.closest('.contenedorRubricas') || inp.closest('td') || inp.parentNode;
      const label = cont.querySelector('label');
      const fila = document.createElement('div');
      fila.className = 'sn-nums';
      const cod = document.createElement('span');
      cod.className = 'sn-cod';
      cod.textContent = codigoCriterio(label && label.textContent, idx);
      if (label) { cod.title = label.textContent.trim(); label.classList.add('sn-crit-label'); }
      fila.appendChild(cod);
      const rejilla = document.createElement('div');
      rejilla.className = 'sn-rejilla';
      const boton = (v, clase) => {
        const b = document.createElement('button');
        const k = Math.floor(v);
        b.type = 'button'; b.dataset.n = String(v);
        b.textContent = String(v).replace('.', ',');
        b.className = clase;
        b.style.gridColumn = String(k);
        b.style.background = COLOR_F[k]; b.style.color = COLOR_T[k];
        b.disabled = inp.disabled || inp.readOnly;
        rejilla.appendChild(b);
      };
      for (let n = 1; n <= 10; n++) boton(n, 'sn-entero');              // 1 … 10
      for (let n = 1; n <= 9; n++) boton(n + 0.25, 'sn-dec sn-cuarto sn-r25');  // 1,25 … 9,25 (opcional)
      for (let n = 1; n <= 9; n++) boton(n + 0.5, 'sn-dec sn-medio');           // 1,5 … 9,5
      for (let n = 1; n <= 9; n++) boton(n + 0.75, 'sn-dec sn-cuarto sn-r75');  // 1,75 … 9,75 (opcional)
      fila.appendChild(rejilla);
      fila.addEventListener('click', ev => {
        const b = ev.target.closest && ev.target.closest('button[data-n]');
        if (!b || b.disabled) return;
        ev.preventDefault(); ev.stopPropagation();
        ponerNota(inp, b.dataset.n);
        s.sucio = true;
        if (idx === 0 && cfg.copiar) {
          s.inputs.slice(1).forEach(o => { if (!o.disabled && !o.readOnly) ponerNota(o, b.dataset.n); });
        }
        marcarNums(s);
        clearTimeout(s.timer);
        const ultimo = idx === s.inputs.length - 1;
        if (cfg.autoAbrir && completas(s) && ((idx === 0 && cfg.copiar) || ultimo)) abrirLista(s);
      });
      const wr = cont.querySelector('.wrapperRespuestas');
      if (label && label.parentNode && label.parentNode.contains(inp)) label.parentNode.insertBefore(fila, label.nextSibling); // misma línea que la casilla de nota
      else if (wr && wr.parentNode) wr.parentNode.insertBefore(fila, wr.nextSibling);
      else cont.appendChild(fila);
      inp.snNums = fila;
    });
    marcarNums(s);
  }

  function marcarNums(s) {
    s.inputs.forEach(inp => {
      if (!inp.snNums) return;
      const v = inp.value === '' ? NaN : Number(inp.value);
      inp.snNums.querySelectorAll('button').forEach(b => b.classList.toggle('sn-on', Number(b.dataset.n) === v));
    });
  }

  function enfocar(s) {
    setTimeout(() => {
      const p = s.inputs.find(i => !i.disabled && !i.readOnly);
      if (p && document.contains(p)) { p.focus(); try { p.select(); } catch (e) {} }
    }, 350);
  }

  function ponerNota(inp, v) {
    if (v === '' || v == null) { llamar('limpiarCampo', inp); inp.value = ''; }
    else { inp.value = v; llamar('colorearCampo', inp); }
    llamar('asignaValorRubrica', inp.closest('.contenedorRubricas'));
  }

  function notaValida(v, min) {
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(String(v))) return false;
    const n = Number(v);
    return n >= min && n <= 10;
  }
  const minDe = inp => (inp.min === '' || isNaN(Number(inp.min)) ? 0 : Number(inp.min));
  const valida = inp => inp.value !== '' && notaValida(inp.value, minDe(inp));
  const completas = s => s.inputs.length > 0 && s.inputs.filter(i => !i.disabled).every(valida);

  function registrarGuardado(s) {
    if (s.inputs.some(i => i.value !== '' && !valida(i))) return; // Séneca no guardará notas fuera de rango
    sesion.set(String(s.id), s.inputs.map(i => i.value));
    s.sucio = false;
    clearTimeout(s.timer);
  }

  /* ---------- lista de alumnado ---------- */
  function abrirLista(s) {
    const $ = jq();
    if (!$ || !document.contains(s.sel)) return;
    if (!$(s.sel).data('select2')) { setTimeout(() => abrirLista(s), 200); return; }
    $(s.sel).select2('open');
  }

  function estado(id) {
    id = String(id);
    if (sesion.has(id)) {
      const v = sesion.get(id).filter(x => x !== '');
      return { hecho: v.length > 0, notas: v };
    }
    const b = document.querySelector('button[data-modalalumnotarea="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    const td = b && b.closest('td');
    const notas = td ? [...td.querySelectorAll('.calification-badges .badge')].map(x => x.textContent.trim()).filter(Boolean) : [];
    return { hecho: notas.length > 0, notas };
  }

  function pintarProgreso(s) {
    const ops = [...s.sel.options];
    const hechos = ops.filter(o => estado(o.value).hecho).length;
    const el = s.bar && s.bar.querySelector('.sn-prog');
    if (el) el.textContent = 'Calificados: ' + hechos + ' de ' + ops.length + (hechos < ops.length ? ' · faltan ' + (ops.length - hechos) : ' · ¡todos!');
  }

  function decorarLista(s) {
    const marcar = () => {
      const dd = document.querySelector('.select2-container--open .select2-dropdown');
      if (dd) dd.classList.add('sn-dd');
      const ul = document.getElementById('select2-selecbuscadoralumnado-results');
      if (!ul) return null;
      ul.querySelectorAll('li.select2-results__option[id]').forEach(li => {
        if (li.dataset.sn) return;
        li.dataset.sn = '1';
        const id = li.id.split('-').pop();
        const e = estado(id);
        li.classList.add(e.hecho ? 'sn-done' : 'sn-pend');
        const tag = document.createElement('span');
        tag.className = 'sn-tag';
        tag.textContent = e.hecho ? '✓ ' + e.notas.slice(0, 6).join(' · ') : 'pendiente';
        li.appendChild(tag);
      });
      return ul;
    };
    setTimeout(() => {
      const ul = marcar();
      if (!ul || ul.snObs) return;
      ul.snObs = new MutationObserver(marcar);
      ul.snObs.observe(ul, { childList: true });
    }, 0);
  }

  /* ---------- aviso de cambios sin guardar ---------- */
  function avisarSalida(s, boton) {
    if (s.modal.querySelector('.sn-warn')) return;
    const w = document.createElement('div');
    w.className = 'sn-warn';
    w.innerHTML = 'Has cambiado notas de este alumno/a y aún no se han guardado. Para guardarlas pulsa «Guardar y continuar» o elige otro alumno/a.<br>' +
      '<button type="button" class="sn-seguir">Seguir editando</button>' +
      '<button type="button" class="sn-salir">Salir sin guardar</button>';
    s.bar.parentNode.insertBefore(w, s.bar.nextSibling);
    w.querySelector('.sn-seguir').addEventListener('click', ev => { ev.stopPropagation(); w.remove(); enfocar(s); });
    w.querySelector('.sn-salir').addEventListener('click', ev => { ev.stopPropagation(); s.salirOk = true; w.remove(); boton.click(); });
    w.scrollIntoView({ block: 'nearest' });
  }

  /* ================= IMPORTADOR DE NOTAS ================= */
  const norm = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  // "Apellidos, Nombre 7,5"  ·  "Nombre Apellidos<TAB>6<TAB>7<TAB>5"  ·  "3 8" (nº de orden en la lista)
  function leerLinea(linea) {
    const toks = linea.replace(/[\t;|]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    const notas = [];
    while (toks.length > 1) {
      const t = toks[toks.length - 1].replace(/,$/, '');
      if (/^\d{1,2}([.,]\d{1,2})?$/.test(t)) { notas.unshift(t.replace(',', '.')); toks.pop(); } else break;
    }
    return { nombre: toks.join(' ').replace(/[,:]+$/, ''), notas };
  }

  function buscarAlumno(nombre, alumnos) {
    if (/^\d{1,2}$/.test(nombre.trim())) {
      const a = alumnos[Number(nombre) - 1];
      return a ? { id: a.id } : {};
    }
    const tk = norm(nombre).split(' ').filter(Boolean);
    if (!tk.length) return {};
    const cand = alumnos.filter(a => tk.every(t => a.tk.includes(t)));
    if (cand.length === 1) return { id: cand[0].id };
    if (cand.length > 1) {
      const exact = cand.filter(a => a.tk.length === tk.length);
      if (exact.length === 1) return { id: exact[0].id };
      return { duda: 'varios coinciden' };
    }
    let mejor = null, punt = 0, empate = false;
    alumnos.forEach(a => {
      const p = tk.filter(t => a.tk.includes(t)).length;
      if (p > punt) { punt = p; mejor = a; empate = false; } else if (p === punt && p > 0) empate = true;
    });
    if (mejor && punt >= 2 && !empate) return { duda: '¿' + mejor.nombre + '?', sugerido: mejor.id };
    return { duda: 'no encontrado' };
  }

  function abrirImportador() {
    if (document.querySelector('.sn-imp')) return;
    if (!st || !document.contains(st.sel)) return;
    const titulo = ((st.modal.querySelector('.modal-title') || {}).childNodes || [{}])[0].textContent || 'actividad';
    const p = document.createElement('div');
    p.className = 'sn-imp';
    p.innerHTML =
      '<h5>Importar notas · ' + esc(titulo.trim()) + '</h5>' +
      '<div>Pega una línea por alumno/a: <b>nombre y nota</b>. Con una sola nota se pone en todos los criterios; con varias, una por criterio en el orden de la ficha.</div>' +
      '<textarea placeholder="García Fernández, Elena 7,5&#10;Daniel Couto Ortiz&#9;6&#10;Gallego Pato, Abel 5 6 4"></textarea>' +
      '<label><input type="checkbox" class="sn-imp-saltar"' + (cfg.saltarHechos ? ' checked' : '') + '> No tocar a quien ya tiene nota en esta actividad</label>' +
      '<div class="sn-imp-botones"><button type="button" class="sn-main sn-imp-analizar">Analizar</button>' +
      '<button type="button" class="sn-imp-volcar" disabled>Volcar en Séneca</button>' +
      '<button type="button" class="sn-imp-parar" style="display:none">Detener</button>' +
      '<button type="button" class="sn-imp-cerrar">Cerrar</button><span class="sn-imp-msg"></span></div>' +
      '<div class="sn-imp-res"></div>';
    document.body.appendChild(p);
    const q = c => p.querySelector(c);
    let filas = [];

    q('.sn-imp-saltar').addEventListener('change', ev => { cfg.saltarHechos = ev.target.checked; guardarCfg(); if (filas.length) analizar(); });
    q('.sn-imp-cerrar').addEventListener('click', () => { if (imp && imp.activo) return; p.remove(); });
    q('.sn-imp-analizar').addEventListener('click', analizar);
    q('.sn-imp-volcar').addEventListener('click', () => volcar());
    q('.sn-imp-parar').addEventListener('click', () => { if (imp) finImport('Detenido. Lo ya volcado queda guardado.'); });

    function alumnosActuales() {
      return [...st.sel.options].map(o => ({ id: String(o.value), nombre: o.textContent.trim(), tk: norm(o.textContent).split(' ') }));
    }

    function analizar() {
      const alumnos = alumnosActuales();
      const nCrit = st.inputs.filter(i => !i.disabled).length;
      const min = st.inputs.length ? minDe(st.inputs[0]) : 0;
      filas = q('textarea').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
        const f = leerLinea(l);
        Object.assign(f, buscarAlumno(f.nombre, alumnos));
        if (!f.notas.length) f.error = 'sin nota';
        else if (f.notas.length !== 1 && f.notas.length !== nCrit) f.error = f.notas.length + ' notas, pero hay ' + nCrit + ' criterios';
        else if (!f.notas.every(n => notaValida(n, min))) f.error = 'nota fuera de rango (' + min + '-10)';
        return f;
      });
      pintar(alumnos);
    }

    function pintar(alumnos) {
      const usados = new Set();
      let n = 0;
      const html = filas.map((f, k) => {
        let est = '', cls = 'sn-no';
        if (f.error) est = f.error;
        else if (!f.id) est = f.duda || 'elige alumno/a';
        else if (usados.has(f.id)) est = 'repetido';
        else if (cfg.saltarHechos && estado(f.id).hecho) { est = 'ya tiene nota: se salta'; cls = 'sn-skip'; }
        else { est = 'se importará'; cls = 'sn-ok'; n++; usados.add(f.id); f.ok = true; }
        if (cls !== 'sn-ok') f.ok = false;
        const opts = '<option value="">— no importar —</option>' + alumnos.map(a =>
          '<option value="' + esc(a.id) + '"' + (a.id === f.id ? ' selected' : '') + '>' + esc(a.nombre) + '</option>').join('');
        return '<tr class="' + cls + '"><td>' + esc(f.nombre) + '</td><td><select data-k="' + k + '">' + opts + '</select></td><td>' +
          esc(f.notas.join(' · ')) + '</td><td>' + esc(est) + '</td></tr>';
      }).join('');
      q('.sn-imp-res').innerHTML = filas.length
        ? '<table><thead><tr><th>Línea</th><th>Alumno/a en Séneca</th><th>Notas</th><th>Estado</th></tr></thead><tbody>' + html + '</tbody></table>'
        : '';
      q('.sn-imp-res').querySelectorAll('select').forEach(sl => sl.addEventListener('change', () => {
        const f = filas[Number(sl.dataset.k)];
        f.id = sl.value || undefined; f.duda = undefined;
        pintar(alumnos);
      }));
      const b = q('.sn-imp-volcar');
      b.disabled = n === 0;
      b.textContent = n ? 'Volcar ' + n + ' en Séneca' : 'Volcar en Séneca';
      q('.sn-imp-msg').textContent = '';
    }

    function volcar() {
      const cola = filas.filter(f => f.ok).map(f => ({ id: f.id, notas: f.notas, nombre: f.nombre }));
      if (!cola.length || !st || !document.contains(st.sel)) return;
      if (st.sucio) { q('.sn-imp-msg').textContent = 'Guarda o deshaz antes los cambios del alumno abierto.'; return; }
      imp = { cola, i: 0, activo: true, espera: null, fin: false, panel: p, guardados: 0 };
      q('.sn-imp-volcar').disabled = true; q('.sn-imp-analizar').disabled = true;
      q('.sn-imp-parar').style.display = '';
      importarPaso(st);
    }
  }

  function impMsg(t) { if (imp && imp.panel) { const m = imp.panel.querySelector('.sn-imp-msg'); if (m) m.textContent = t; } }

  function finImport(texto) {
    if (!imp) return;
    clearTimeout(imp.tOut);
    const p = imp.panel;
    imp.activo = false;
    if (p && document.contains(p)) {
      p.querySelector('.sn-imp-msg').textContent = texto;
      p.querySelector('.sn-imp-parar').style.display = 'none';
      p.querySelector('.sn-imp-analizar').disabled = false;
    }
    imp = null;
    if (st) pintarProgreso(st);
  }

  // Se llama cada vez que hay un diálogo listo durante una importación
  function importarPaso(s) {
    const $ = jq();
    if (!imp || !imp.activo || !$) return;
    clearTimeout(imp.tOut);
    // esperar a que Séneca termine de inicializar el diálogo (select2 + su manejador de cambio de alumno)
    if (!$(s.sel).data('select2')) { imp.tOut = setTimeout(() => { if (st === s) importarPaso(s); }, 150); return; }

    if (imp.espera !== null && s.id !== imp.espera) {
      finImport('Detenido: Séneca abrió un alumno distinto del esperado. Revisa las últimas notas.');
      return;
    }
    if (imp.fin) {
      const ult = imp.cola[imp.cola.length - 1];
      const esperado = s.inputs.filter(i => !i.disabled).map((_, k) => Number(ult.notas.length === 1 ? ult.notas[0] : ult.notas[k]));
      const real = s.inputs.filter(i => !i.disabled).map(i => Number(i.value));
      const okFinal = esperado.length === real.length && esperado.every((v, k) => v === real[k]);
      finImport(okFinal
        ? 'Hecho: ' + imp.guardados + ' alumnos volcados. Al salir verás las notas en el cuaderno.'
        : 'Terminado, pero la última nota no aparece guardada: revisa el cuaderno antes de seguir.');
      return;
    }

    const item = imp.cola[imp.i];
    setTimeout(() => {
      if (!imp || !imp.activo || st !== s) return;
      if (s.id !== item.id) {              // ir al primer alumno de la cola
        impMsg('Abriendo ' + item.nombre + '…');
        irA(s, item.id);
        return;
      }
      const act = s.inputs.filter(i => !i.disabled && !i.readOnly);
      act.forEach((inp, k) => ponerNota(inp, item.notas.length === 1 ? item.notas[0] : item.notas[k]));
      if (!act.length || !act.every(valida)) { finImport('Detenido en ' + item.nombre + ': la nota no es válida para esta ficha. Lo anterior queda guardado.'); return; }
      imp.i++; imp.guardados++;
      impMsg('Volcando ' + imp.guardados + ' de ' + imp.cola.length + '…');
      const sig = imp.cola[imp.i];
      if (!sig) imp.fin = true;
      irA(s, sig ? sig.id : item.id);      // al cambiar de alumno Séneca guarda el actual
    }, 200);
  }

  function irA(s, id) {
    imp.espera = String(id);
    imp.tOut = setTimeout(() => finImport('Detenido: Séneca no respondió. Comprueba la sesión y las últimas notas.'), 20000);
    jq()(s.sel).trigger({ type: 'select2:select', params: { data: { id: String(id) } } });
  }

  /* ================= AVISO DE SESIÓN ================= */
  function iniciarSesion() {
    if (typeof window.inicializaTiempoSesion !== 'function') return;
    const DUR = 2000000, AVISO = 5 * 60 * 1000;   // misma duración que usa Séneca para su propio aviso
    let inicio = performance.timeOrigin || Date.now();
    const orig = window.inicializaTiempoSesion;
    window.inicializaTiempoSesion = function () { inicio = Date.now(); quitar(); return orig.apply(this, arguments); };
    const quitar = () => { const b = document.querySelector('.sn-sesion'); if (b) b.remove(); };
    setInterval(() => {
      const queda = DUR - (Date.now() - inicio);
      const chip = document.querySelector('.sn-chip small');
      if (chip) chip.textContent = queda <= 10 * 60 * 1000 && queda > 0 ? 'sesión: ' + Math.ceil(queda / 60000) + ' min' : '';
      if (!cfg.avisoSesion || queda > AVISO) { quitar(); return; }
      let b = document.querySelector('.sn-sesion');
      if (!b) {
        b = document.createElement('div');
        b.className = 'sn-sesion';
        b.innerHTML = '<span></span><button type="button">Mantener sesión</button>';
        document.body.appendChild(b);
        b.querySelector('button').addEventListener('click', () => {
          try { window.Navegacion.mantenerSesion(); } catch (e) {}
        });
      }
      const seg = Math.max(0, Math.floor(queda / 1000));
      b.querySelector('span').textContent = queda > 0
        ? 'La sesión de Séneca caduca en ' + Math.floor(seg / 60) + ':' + String(seg % 60).padStart(2, '0') + '. Guarda lo que tengas abierto.'
        : 'La sesión de Séneca puede haber caducado. Lo que no esté guardado se perderá.';
    }, 1000);
  }
})();
