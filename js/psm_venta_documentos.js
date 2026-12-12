(function () {
  'use strict';
  if (!window.PSM) return;

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);

  const SUBTIPOS = PSM.DOC_SUBTIPOS;
  const MIGRATORIOS = Object.keys(SUBTIPOS).slice(0, 7);
  const categoriaDe = (subtipo) => (!subtipo ? 'sin_clasificar' : MIGRATORIOS.includes(subtipo) ? 'estado_migratorio' : 'otro');

  let lista = [];          // [{ archivo, audio, error, nombre, subtipo, persona }]
  let subiendo = 0;
  const panel = () => document.querySelector('[data-panel="documentos"]');
  const panelVisible = () => panel() && !panel().hidden;
  const puede = () => PSM.puede('psm_subir_documentos') && !!PSM.archivos;

  // ------------------------------------------------------------------ Personas (titular + dependientes del formulario)
  function personas() {
    const titular = [$('vNombres')?.value.trim(), $('vApellidos')?.value.trim()].filter(Boolean).join(' ') || 'Titular';
    const deps = [...document.querySelectorAll('[data-clave]')].filter((t) => t.querySelector('[data-dep="nombres"]'))
      .map((t, i) => {
        const n = [t.querySelector('[data-dep="nombres"]').value.trim(), t.querySelector('[data-dep="apellidos"]').value.trim()].filter(Boolean).join(' ');
        const par = t.querySelector('[data-dep="parentesco"]').value;
        return { clave: t.dataset.clave, texto: `${n || `Dependiente ${i + 1}`}${par ? ` (${par.toLowerCase()})` : ''}` };
      });
    return { titular, deps };
  }

  function opcionesSubtipo(valor, audio) {
    if (audio) return `<option value="audio" selected>${esc(SUBTIPOS.audio)}</option>`;
    const grupo = (titulo, claves) => `<optgroup label="${esc(titulo)}">${claves.map((k) =>
      `<option value="${esc(k)}" ${k === valor ? 'selected' : ''}>${esc(SUBTIPOS[k])}</option>`).join('')}</optgroup>`;
    const otros = Object.keys(SUBTIPOS).filter((k) => !MIGRATORIOS.includes(k) && k !== 'audio');
    return `<option value="" ${!valor ? 'selected' : ''}>Sin clasificar</option>${grupo('Estado migratorio', MIGRATORIOS)}${grupo('Otros', otros)}`;
  }
  function opcionesPersona(valor) {
    const { titular, deps } = personas();
    return `<option value="">${esc(titular)} (titular)</option>` +
      deps.map((d) => `<option value="${esc(d.clave)}" ${d.clave === valor ? 'selected' : ''}>${esc(d.texto)}</option>`).join('');
  }

  // ------------------------------------------------------------------ Lista
  function recibir(archivos) {
    if (!puede()) return;
    [...archivos].filter(Boolean).forEach((archivo) => {
      let audio = false, error = null;
      try { ({ audio } = PSM.archivos.validar(archivo)); } catch (e) { error = e.message; }
      lista.push({ archivo, audio, error, nombre: archivo.name.replace(/\.[^.]+$/, ''), subtipo: audio ? 'audio' : '', persona: '' });
    });
    pintar();
  }

  function pintar() {
    // Un dependiente eliminado del formulario deja de ser opción
    const claves = new Set(personas().deps.map((d) => d.clave));
    lista.forEach((p) => { if (p.persona && !claves.has(p.persona)) p.persona = ''; });

    $('vDocsLista').innerHTML = lista.map((p, i) => `
      <div class="psm-subir-fila ${p.error ? 'con-error' : ''}" data-i="${i}">
        <div class="psm-subir-archivo">
          <span class="material-symbols-rounded">${p.error ? 'error' : p.audio ? 'graphic_eq' : 'description'}</span>
          <span class="psm-subir-nombre">${esc(p.archivo.name)}</span>
          <span class="psm-subir-peso">${esc(PSM.archivos.tamanioLegible(p.archivo.size))}</span>
          <button type="button" class="psm-btn psm-btn-icono psm-btn-chico" data-quitar title="Quitar" aria-label="Quitar"><span class="material-symbols-rounded">close</span></button>
        </div>
        ${p.error ? `<p class="psm-subir-error">${esc(p.error)}</p>` : `
        <div class="psm-rejilla psm-rejilla-3">
          <div class="psm-campo"><label for="vDocN${i}">Nombre</label>
            <input type="text" id="vDocN${i}" class="psm-input" data-sub="nombre" maxlength="120" value="${esc(p.nombre)}"><span class="psm-error"></span></div>
          <div class="psm-campo"><label for="vDocT${i}">Tipo</label>
            <select id="vDocT${i}" class="psm-select" data-sub="subtipo" ${p.audio ? 'disabled' : ''}>${opcionesSubtipo(p.subtipo, p.audio)}</select></div>
          <div class="psm-campo"><label for="vDocP${i}">Persona</label>
            <select id="vDocP${i}" class="psm-select" data-sub="persona">${opcionesPersona(p.persona)}</select></div>
        </div>`}
      </div>`).join('');
    pintarEstado();
  }

  function pintarEstado() {
    const n = lista.filter((p) => !p.error).length;
    const span = document.querySelector('[data-tab-estado="documentos"]');
    if (span) { span.className = 'psm-tab-estado' + (n ? ' completo' : ''); span.textContent = n ? String(n) : ''; }
  }

  // Nombre vacío en un archivo válido: se marca y se devuelve true
  function validar(mostrar = true) {
    let falta = false;
    document.querySelectorAll('#vDocsLista .psm-subir-fila').forEach((fila) => {
      const p = lista[Number(fila.dataset.i)];
      if (p.error) return;
      const vacio = !p.nombre.trim();
      if (vacio) falta = true;
      const c = fila.querySelector('[data-sub="nombre"]').closest('.psm-campo');
      if (mostrar) { c.classList.toggle('invalido', vacio); c.querySelector('.psm-error').textContent = vacio ? 'Obligatorio' : ''; }
    });
    return falta;
  }

  // ------------------------------------------------------------------ Subida después de registrar la venta
  // clavesDeps: claves de las tarjetas de dependientes en el orden enviado a psm_registrar_venta
  async function subirTras(r, dependientesEnviados, clavesDeps, contenedor) {
    const trabajos = lista.filter((p) => !p.error);
    if (!trabajos.length || !r?.poliza_id) return { ok: 0, fallos: 0 };

    // Id real de cada dependiente: se cruza por nombre y apellidos
    const idPorClave = {};
    if (trabajos.some((p) => p.persona)) {
      const { data } = await PSM.sb().from('psm_dependientes').select('id, nombres, apellidos').eq('poliza_id', r.poliza_id);
      const norm = (s) => String(s || '').trim().toLowerCase();
      const usados = new Set();
      clavesDeps.forEach((clave, i) => {
        const d = dependientesEnviados[i];
        const fila = (data || []).find((x) => !usados.has(x.id) && norm(x.nombres) === norm(d?.nombres) && norm(x.apellidos) === norm(d?.apellidos));
        if (fila) { usados.add(fila.id); idPorClave[clave] = fila.id; }
      });
    }

    let ok = 0, fallos = 0;
    subiendo += trabajos.length;
    await Promise.all(trabajos.map(async (p) => {
      const fila = PSM.archivos.filaCarga(p.archivo);
      contenedor.appendChild(fila.el);
      const subtipo = p.audio ? 'audio' : (p.subtipo || null);
      try {
        await PSM.archivos.subir(p.archivo, {
          poliza_id: r.poliza_id, nombre: p.nombre.trim(), subtipo,
          categoria: p.audio ? 'otro' : categoriaDe(subtipo),
          dependiente_id: (p.persona && idPorClave[p.persona]) || null
        }, { alProgreso: fila.progreso });
        fila.lista();
        ok++;
      } catch (e) {
        fila.fallo(e.message);
        fallos++;
      } finally {
        subiendo--;
      }
    }));
    lista = [];
    return { ok, fallos };
  }

  // ------------------------------------------------------------------ Inicio
  function iniciar() {
    const tab = document.querySelector('#vPestanas [data-tab="documentos"]');
    if (!tab || !panel()) return;
    if (!puede()) { tab.hidden = true; panel().remove(); return; }
    tab.hidden = false;
    $('vArchivo').accept = PSM.archivos.ACEPTA;

    $('vArchivo').addEventListener('change', (ev) => { recibir(ev.target.files); ev.target.value = ''; });
    const zona = $('vSoltar');
    zona.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('vArchivo').click(); } });
    ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('encima'); }));
    ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, () => zona.classList.remove('encima')));
    zona.addEventListener('drop', (ev) => { ev.preventDefault(); recibir(ev.dataTransfer?.files || []); });
    window.addEventListener('dragover', (ev) => { if (panelVisible()) ev.preventDefault(); });
    window.addEventListener('drop', (ev) => { if (panelVisible()) ev.preventDefault(); });

    document.addEventListener('paste', (ev) => {
      if (!panelVisible()) return;
      if (ev.target.closest?.('input, textarea, [contenteditable]')) return;
      const archivos = [...(ev.clipboardData?.files || [])].map((f, i) => (f.name && f.name !== 'image.png'
        ? f : new File([f], `captura_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${i ? '_' + i : ''}.png`, { type: f.type || 'image/png' })));
      if (archivos.length) { ev.preventDefault(); recibir(archivos); }
    });

    const cont = $('vDocsLista');
    cont.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-quitar]');
      if (!b) return;
      lista.splice(Number(b.closest('[data-i]').dataset.i), 1);
      pintar();
    });
    const leer = (ev) => {
      const el = ev.target.closest('[data-sub]');
      if (!el) return;
      const p = lista[Number(el.closest('[data-i]').dataset.i)];
      p[el.dataset.sub] = el.value;
      if (el.dataset.sub === 'nombre' && el.value.trim()) {
        const c = el.closest('.psm-campo'); c.classList.remove('invalido'); c.querySelector('.psm-error').textContent = '';
      }
    };
    cont.addEventListener('input', leer);
    cont.addEventListener('change', leer);

    // Al abrir la pestaña se refrescan los nombres de titular y dependientes
    tab.addEventListener('click', () => { if (lista.length) pintar(); });

    window.addEventListener('beforeunload', (ev) => { if (subiendo > 0) { ev.preventDefault(); ev.returnValue = ''; } });
  }

  PSM.ventaDocs = {
    iniciar, subirTras, validar,
    cantidad: () => lista.filter((p) => !p.error).length,
    subiendo: () => subiendo > 0
  };
})();
