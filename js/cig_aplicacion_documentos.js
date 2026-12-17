/* ============================================================================
 * Ruta en el repo: js/cig_aplicacion_documentos.js
 * Ficha de la aplicación Cigna: pestaña "Documentos".
 * Subir (clic, arrastrar o Ctrl + V), clasificar cada archivo antes de subirlo,
 * filtrar por tipo, buscar, ver, descargar, reclasificar, eliminar y escuchar
 * audios. Los archivos van a Cloudflare R2 por medio de PSM.archivos.
 * Necesita js/psm_comun.js, js/cig_comun.js (PSM.modulo = 'cig'), js/psm_archivos.js y js/cig_aplicacion.js (PSM.ficha).
 * ==========================================================================*/
(function () {
  'use strict';
  if (!window.PSM) return;

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);
  const sb = () => PSM.sb();
  let F = null;
  let docs = [];
  let porSubir = [];        // [{ archivo, error, audio }]
  let subiendo = 0;

  const SUBTIPOS = PSM.DOC_SUBTIPOS;
  const MIGRATORIOS = Object.keys(SUBTIPOS).slice(0, 7);
  const categoriaDe = (subtipo) => (!subtipo ? 'sin_clasificar' : MIGRATORIOS.includes(subtipo) ? 'estado_migratorio' : 'otro');
  const COLS = 'id, dependiente_id, nombre, nombre_archivo, tipo_archivo, es_audio, tamanio, duracion_segundos, categoria, subtipo, subido_por, created_at';

  const puedeSubir = () => PSM.puede('cig_subir_documentos');
  const puedeEliminar = () => PSM.puede('cig_eliminar_documentos');

  // ------------------------------------------------------------------ Carga y lista
  async function cargar() {
    const { data, error } = await sb().from('cig_documentos').select(COLS)
      .eq('aplicacion_id', F.id).eq('estado_carga', 'completo').is('eliminado_en', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    docs = data || [];
    F.pintarCuenta('documentos', docs.length);
    llenarFiltroTipo();
    pintar();
  }

  function llenarFiltroTipo() {
    const sel = $('fDocTipo');
    const actual = sel.value;
    const usados = new Set(docs.map((d) => d.subtipo || 'sin_clasificar'));
    const lista = Object.keys(SUBTIPOS).filter((k) => usados.has(k));
    if (usados.has('sin_clasificar')) lista.push('sin_clasificar');
    sel.innerHTML = `<option value="">Todos los tipos</option>` +
      lista.map((k) => `<option value="${esc(k)}">${esc(etiquetaTipo(k))} (${docs.filter((d) => (d.subtipo || 'sin_clasificar') === k).length})</option>`).join('');
    sel.value = lista.includes(actual) ? actual : '';
  }

  const etiquetaTipo = (k) => (k === 'sin_clasificar' ? 'Sin clasificar' : SUBTIPOS[k] || k);

  function persona(depId) {
    if (!depId) return PSM.nombreCompleto(F.cliente);
    const d = F.deps.find((x) => x.id === depId);
    return d ? PSM.nombreCompleto(d) : 'Dependiente eliminado';
  }

  function icono(d) {
    if (d.es_audio) return 'graphic_eq';
    if (d.tipo_archivo === 'application/pdf') return 'picture_as_pdf';
    return 'image';
  }

  const duracion = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

  function pintar() {
    const tipo = $('fDocTipo').value;
    const q = $('fDocBuscar').value.trim().toLowerCase();
    const lista = docs.filter((d) => {
      if (tipo && (d.subtipo || 'sin_clasificar') !== tipo) return false;
      if (q && !`${d.nombre} ${d.nombre_archivo} ${etiquetaTipo(d.subtipo || 'sin_clasificar')} ${persona(d.dependiente_id)}`.toLowerCase().includes(q)) return false;
      return true;
    });
    $('fDocs').innerHTML = lista.map((d) => `
      <article class="psm-doc ${d.es_audio ? 'audio' : ''}" data-doc="${esc(d.id)}">
        <span class="psm-doc-icono ${d.es_audio ? 'audio' : d.tipo_archivo === 'application/pdf' ? 'pdf' : 'imagen'}"><span class="material-symbols-rounded">${icono(d)}</span></span>
        <div class="psm-doc-datos">
          <strong title="${esc(d.nombre_archivo)}">${esc(d.nombre)}</strong>
          <span class="psm-doc-meta">
            <span class="psm-insignia ${d.subtipo ? (MIGRATORIOS.includes(d.subtipo) ? 'plan' : 'suspendida') : 'pendiente'}">${esc(etiquetaTipo(d.subtipo || 'sin_clasificar'))}</span>
            <span>${esc(persona(d.dependiente_id))}</span>
          </span>
          <span class="psm-doc-meta">${esc(PSM.fecha(d.created_at))} · ${esc(PSM.archivos.tamanioLegible(d.tamanio))}${d.es_audio && d.duracion_segundos ? ` · ${duracion(d.duracion_segundos)}` : ''}${F.nombreUsuario(d.subido_por) ? ` · ${esc(F.nombreUsuario(d.subido_por))}` : ''}</span>
          <div class="psm-doc-audio" hidden></div>
        </div>
        <div class="psm-doc-acciones">
          ${d.es_audio ? `<button type="button" class="psm-btn psm-btn-icono" data-doc-accion="escuchar" title="Escuchar" aria-label="Escuchar"><span class="material-symbols-rounded">play_circle</span></button>` : ''}
          <button type="button" class="psm-btn psm-btn-icono" data-doc-accion="ver" title="Ver" aria-label="Ver"><span class="material-symbols-rounded">visibility</span></button>
          <button type="button" class="psm-btn psm-btn-icono" data-doc-accion="descargar" title="Descargar" aria-label="Descargar"><span class="material-symbols-rounded">download</span></button>
          ${puedeSubir() ? `<button type="button" class="psm-btn psm-btn-icono" data-doc-accion="clasificar" title="Clasificar" aria-label="Clasificar"><span class="material-symbols-rounded">sell</span></button>` : ''}
          ${puedeEliminar() ? `<button type="button" class="psm-btn psm-btn-icono psm-btn-peligro" data-doc-accion="eliminar" title="Eliminar" aria-label="Eliminar"><span class="material-symbols-rounded">delete</span></button>` : ''}
        </div>
      </article>`).join('');
    $('fDocsVacio').hidden = lista.length > 0;
    $('fDocsVacio').lastChild.textContent = docs.length ? 'Ningún documento coincide' : 'Sin documentos';
  }

  // ------------------------------------------------------------------ Opciones de los selects
  function opcionesSubtipo(valor, audio) {
    if (audio) return `<option value="audio" selected>${esc(SUBTIPOS.audio)}</option>`;
    const grupo = (titulo, claves) => `<optgroup label="${esc(titulo)}">${claves.map((k) =>
      `<option value="${esc(k)}" ${k === valor ? 'selected' : ''}>${esc(SUBTIPOS[k])}</option>`).join('')}</optgroup>`;
    const otros = Object.keys(SUBTIPOS).filter((k) => !MIGRATORIOS.includes(k) && k !== 'audio');
    return `<option value="" ${!valor ? 'selected' : ''}>Sin clasificar</option>${grupo('Estado migratorio', MIGRATORIOS)}${grupo('Otros', otros)}`;
  }
  function opcionesPersona(valor) {
    return `<option value="">${esc(PSM.nombreCompleto(F.cliente))} (titular)</option>` +
      F.deps.map((d) => `<option value="${esc(d.id)}" ${d.id === valor ? 'selected' : ''}>${esc(PSM.nombreCompleto(d))} (${esc(d.parentesco.toLowerCase())})</option>`).join('');
  }

  // ------------------------------------------------------------------ Subida
  function recibir(lista) {
    if (!puedeSubir()) return;
    const archivos = [...lista].filter(Boolean);
    if (!archivos.length) return;
    porSubir = archivos.map((archivo) => {
      try { const { audio } = PSM.archivos.validar(archivo); return { archivo, audio, error: null }; }
      catch (e) { return { archivo, audio: false, error: e.message }; }
    });
    pintarSubida();
    F.abrirModal('fModalSubir');
  }

  function pintarSubida() {
    $('fSubirLista').innerHTML = porSubir.map((p, i) => `
      <div class="psm-subir-fila ${p.error ? 'con-error' : ''}" data-i="${i}">
        <div class="psm-subir-archivo">
          <span class="material-symbols-rounded">${p.error ? 'error' : p.audio ? 'graphic_eq' : 'description'}</span>
          <span class="psm-subir-nombre">${esc(p.archivo.name)}</span>
          <span class="psm-subir-peso">${esc(PSM.archivos.tamanioLegible(p.archivo.size))}</span>
          <button type="button" class="psm-btn psm-btn-icono psm-btn-chico" data-quitar title="Quitar" aria-label="Quitar"><span class="material-symbols-rounded">close</span></button>
        </div>
        ${p.error ? `<p class="psm-subir-error">${esc(p.error)}</p>` : `
        <div class="psm-rejilla psm-rejilla-3">
          <div class="psm-campo"><label for="fSubN${i}">Nombre</label>
            <input type="text" id="fSubN${i}" class="psm-input" data-sub="nombre" maxlength="120" value="${esc(p.archivo.name.replace(/\.[^.]+$/, ''))}"><span class="psm-error"></span></div>
          <div class="psm-campo"><label for="fSubT${i}">Tipo</label>
            <select id="fSubT${i}" class="psm-select" data-sub="subtipo" ${p.audio ? 'disabled' : ''}>${opcionesSubtipo('', p.audio)}</select></div>
          <div class="psm-campo"><label for="fSubP${i}">Persona</label>
            <select id="fSubP${i}" class="psm-select" data-sub="persona">${opcionesPersona('')}</select></div>
        </div>`}
      </div>`).join('');
    const validos = porSubir.filter((p) => !p.error).length;
    $('fSubirBoton').disabled = !validos;
    $('fSubirBoton').lastChild.textContent = validos > 1 ? `Subir ${validos} archivos` : 'Subir';
    $('fSubirTitulo').textContent = porSubir.length > 1 ? `Subir ${porSubir.length} archivos` : 'Subir documento';
  }

  async function subirTodo(ev) {
    ev.preventDefault();
    const filas = [...$('fSubirLista').querySelectorAll('.psm-subir-fila')];
    const trabajos = [];
    let falta = false;
    filas.forEach((fila) => {
      const p = porSubir[Number(fila.dataset.i)];
      if (p.error) return;
      const nombreEl = fila.querySelector('[data-sub="nombre"]');
      const nombre = nombreEl.value.trim();
      F.errorCampo(nombreEl, nombre ? '' : 'Obligatorio');
      if (!nombre) { falta = true; return; }
      const subtipo = p.audio ? 'audio' : fila.querySelector('[data-sub="subtipo"]').value || null;
      trabajos.push({
        archivo: p.archivo,
        datos: { aplicacion_id: F.id, nombre, subtipo, categoria: p.audio ? 'otro' : categoriaDe(subtipo),
                 dependiente_id: fila.querySelector('[data-sub="persona"]').value || null }
      });
    });
    if (falta || !trabajos.length) return;
    F.cerrarModal('fModalSubir');
    porSubir = [];

    let ok = 0;
    subiendo += trabajos.length;
    await Promise.all(trabajos.map(async ({ archivo, datos }) => {
      const fila = PSM.archivos.filaCarga(archivo);
      $('fCargas').appendChild(fila.el);
      try {
        await PSM.archivos.subir(archivo, datos, { alProgreso: fila.progreso });
        fila.lista();
        ok++;
        setTimeout(() => fila.el.remove(), 2500);
      } catch (e) {
        fila.fallo(e.message);
        const cerrar = document.createElement('button');
        cerrar.type = 'button';
        cerrar.className = 'psm-btn psm-btn-icono psm-btn-chico';
        cerrar.setAttribute('aria-label', 'Quitar');
        cerrar.innerHTML = '<span class="material-symbols-rounded">close</span>';
        cerrar.addEventListener('click', () => fila.el.remove());
        fila.el.querySelector('.psm-carga-fila').appendChild(cerrar);
      } finally {
        subiendo--;
      }
    }));
    if (ok) {
      PSM.aviso(ok === 1 ? 'Documento subido' : `${ok} documentos subidos`);
      await cargar().catch(PSM.error);
    }
  }

  // ------------------------------------------------------------------ Acciones
  async function accion(tipo, id, art) {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    try {
      if (tipo === 'ver') return await PSM.archivos.ver(id);
      if (tipo === 'descargar') return await PSM.archivos.descargar(id);
      if (tipo === 'escuchar') return await escuchar(d, art);
      if (tipo === 'clasificar') return clasificar(d, art);
      if (tipo === 'eliminar') {
        const r = await F.confirmar({ titulo: 'Eliminar documento', texto: d.nombre, boton: 'Eliminar', peligro: true });
        if (!r) return;
        await F.guardando(() => PSM.archivos.eliminar(id));
        PSM.aviso('Documento eliminado');
        await cargar();
      }
    } catch (e) {
      PSM.error(e);
    }
  }

  async function escuchar(d, art) {
    const caja = art.querySelector('.psm-doc-audio');
    if (!caja.hidden) {
      caja.querySelector('audio')?.pause();
      caja.hidden = true;
      caja.innerHTML = '';
      return;
    }
    const url = await PSM.archivos.enlace(d.id, 'ver');
    caja.innerHTML = '<audio controls preload="metadata"></audio>';
    const audio = caja.querySelector('audio');
    audio.src = url;
    caja.hidden = false;
    audio.play().catch(() => { /* el usuario puede darle play */ });
  }

  function clasificar(d, art) {
    if (art.querySelector('.psm-doc-clasificar')) return;
    const datos = art.querySelector('.psm-doc-datos');
    datos.insertAdjacentHTML('beforeend', `
      <div class="psm-doc-clasificar">
        <input type="text" class="psm-input" data-cl="nombre" maxlength="120" value="${esc(d.nombre)}" aria-label="Nombre">
        <select class="psm-select" data-cl="subtipo" aria-label="Tipo" ${d.es_audio ? 'disabled' : ''}>${opcionesSubtipo(d.subtipo, d.es_audio)}</select>
        <select class="psm-select" data-cl="persona" aria-label="Persona">${opcionesPersona(d.dependiente_id)}</select>
        <div class="psm-doc-clasificar-pie">
          <button type="button" class="psm-btn" data-cl-accion="cancelar">Cancelar</button>
          <button type="button" class="psm-btn psm-btn-primario" data-cl-accion="guardar">Guardar</button>
        </div>
      </div>`);
    art.querySelector('[data-cl="nombre"]').focus();
  }

  async function guardarClasificacion(art) {
    const d = docs.find((x) => x.id === art.dataset.doc);
    const nombre = art.querySelector('[data-cl="nombre"]').value.trim();
    if (!nombre) return art.querySelector('[data-cl="nombre"]').focus();
    const subtipo = d.es_audio ? 'audio' : art.querySelector('[data-cl="subtipo"]').value || null;
    const cambios = {
      nombre, subtipo, categoria: d.es_audio ? 'otro' : categoriaDe(subtipo),
      dependiente_id: art.querySelector('[data-cl="persona"]').value || null
    };
    try {
      await F.actualizar('cig_documentos', d.id, cambios);
      PSM.aviso('Documento actualizado');
      await cargar();
    } catch (e) {
      PSM.error(e);
    }
  }

  // ------------------------------------------------------------------ Inicio
  function iniciar(ficha) {
    F = ficha;
    if (!PSM.puede('cig_ver_documentos')) return;
    $('fSoltar').hidden = !puedeSubir();
    $('fArchivo').accept = PSM.archivos.ACEPTA;
    $('fDocRuta').lastElementChild.textContent = `cig/clientes/${F.poliza.numero}/`;
    $('fDocRuta').title = 'Carpeta del cliente en el almacenamiento';

    $('fArchivo').addEventListener('change', (ev) => { recibir(ev.target.files); ev.target.value = ''; });
    const zona = $('fSoltar');
    zona.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); $('fArchivo').click(); } });
    ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('encima'); }));
    ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, () => zona.classList.remove('encima')));
    zona.addEventListener('drop', (ev) => { ev.preventDefault(); recibir(ev.dataTransfer?.files || []); });
    // Evita que soltar un archivo fuera de la zona lo abra en el navegador
    window.addEventListener('dragover', (ev) => { if (!document.querySelector('[data-panel="documentos"]').hidden) ev.preventDefault(); });
    window.addEventListener('drop', (ev) => { if (!document.querySelector('[data-panel="documentos"]').hidden) ev.preventDefault(); });

    // Ctrl + V con la pestaña de documentos abierta
    document.addEventListener('paste', (ev) => {
      if (document.querySelector('[data-panel="documentos"]').hidden || !puedeSubir()) return;
      if (ev.target.closest?.('input, textarea, [contenteditable]')) return;
      const archivos = [...(ev.clipboardData?.files || [])].map((f, i) => (f.name && f.name !== 'image.png'
        ? f : new File([f], `captura_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${i ? '_' + i : ''}.png`, { type: f.type || 'image/png' })));
      if (archivos.length) { ev.preventDefault(); recibir(archivos); }
    });

    $('fSubirLista').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-quitar]');
      if (!b) return;
      porSubir.splice(Number(b.closest('[data-i]').dataset.i), 1);
      if (!porSubir.length) return F.cerrarModal('fModalSubir');
      pintarSubida();
    });
    $('fFormSubir').addEventListener('submit', subirTodo);

    $('fDocTipo').addEventListener('change', pintar);
    $('fDocBuscar').addEventListener('input', PSM.debounce(pintar, 200));
    $('fDocs').addEventListener('click', (ev) => {
      const art = ev.target.closest('[data-doc]');
      if (!art) return;
      const cl = ev.target.closest('[data-cl-accion]');
      if (cl) return cl.dataset.clAccion === 'guardar' ? guardarClasificacion(art) : art.querySelector('.psm-doc-clasificar').remove();
      const b = ev.target.closest('[data-doc-accion]');
      if (b) accion(b.dataset.docAccion, art.dataset.doc, art);
    });

    window.addEventListener('beforeunload', (ev) => { if (subiendo > 0) { ev.preventDefault(); ev.returnValue = ''; } });
  }

  PSM.fichaDocs = { iniciar, cargar };
})();
