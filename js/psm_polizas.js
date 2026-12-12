/* ============================================================================
 * Ruta en el repo: js/psm_polizas.js
 * PSM Maxguard: listado de pólizas (pages/psm_polizas.html).
 * Lee v_psm_polizas_listado (RLS de las tablas base) con paginación en el
 * servidor, filtros F8, tarjetas resumen, exportación a Excel y acciones
 * (cambiar estado, archivar, eliminar) según los permisos.
 * Requiere (antes): psm_comun.js, psm_archivos.js y psm_vista_rapida.js.
 * ==========================================================================*/
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const VISTA = 'v_psm_polizas_listado';
  const COLUMNAS_LISTA = 'id, numero, estado, fecha_inicio, aplicantes, agente_nombre, operador_nombre, plan_codigo, ' +
                         'plan_anio, nombres, apellidos, telefono1, archivado, factores, salud_si, aviso_suspension';
  const COLUMNAS_EXPORTAR = 'numero, nombres, apellidos, telefono1, email, plan_codigo, plan_anio, estado, fecha_inicio, ' +
                            'fecha_fin, fecha_efectividad, fecha_registro, prima_mensual, aplicantes, portal, agente_nombre, ' +
                            'operador_nombre, pagado_hasta, proximo_seguimiento, documentos, salud_si, archivado, factores';
  const ANIO_INICIO_PROGRAMA = 2026;
  const ESTADOS_COBRO = ['activa', 'suspendida', 'recuperada'];

  const KPIS = [
    { estado: '',           etiqueta: 'Total de pólizas', icono: 'description',   color: '' },
    { estado: 'activa',     etiqueta: 'Activas',          icono: 'check_circle',  color: 'verde' },
    { estado: 'pendiente',  etiqueta: 'Pendientes',       icono: 'schedule',      color: 'ambar' },
    { estado: 'suspendida', etiqueta: 'Suspendidas',      icono: 'pause_circle',  color: 'azul' },
    { estado: 'cancelada',  etiqueta: 'Canceladas',       icono: 'cancel',        color: 'rojo' }
  ];

  // Cambios de estado permitidos (mismas reglas que psm_validar_poliza)
  const TRANSICIONES = {
    pendiente:  [['activa', 'Activa'], ['cancelada', 'Cancelada']],
    activa:     [['suspendida', 'Suspendida'], ['cancelada', 'Cancelada']],
    suspendida: [['activa', 'Activa (reactivar)'], ['cancelada', 'Cancelada']],
    cancelada:  [['recuperada', 'Recuperada (solicitar aprobación)']],
    recuperada: [['activa', 'Activa (aprobar recuperación)'], ['cancelada', 'Cancelada (rechazar recuperación)']]
  };

  // ------------------------------------------------------------------ Estado de la página
  const filtros = {
    buscar: '', anios: [], estado: '', plan: '', agente: '', operador: '', portal: '', anioPlan: '',
    inicioDesde: '', inicioHasta: '', registroDesde: '', registroHasta: '',
    pagos: false, seguimiento: false, salud: false, archivadas: false
  };
  let orden = { campo: 'numero', asc: false };
  let pagina = 1;
  let tamanio = Number(localStorage.getItem('psm_listado_tamanio')) || 10;
  let filas = [];
  let total = 0;
  let solicitud = 0;
  let solicitudKpis = 0;

  // ------------------------------------------------------------------ Filtros → consulta
  function limpiarTexto(t) { return String(t).replace(/[,.()*%_\\:"']/g, ' ').trim(); }

  function finDeMes(isoFecha) {
    const [a, m] = isoFecha.split('-').map(Number);
    return PSM.iso(new Date(a, m, 0));
  }

  function aplicarFiltros(q, { sinEstado = false } = {}) {
    // Búsqueda: cada palabra debe aparecer en nombre, apellido, N.º PSM o teléfono
    limpiarTexto(filtros.buscar).split(/\s+/).filter(Boolean).forEach((p) => {
      // En nombres las vocales valen con o sin tilde: "mendez" encuentra "Méndez"
      const n = p.replace(/[aeiouáéíóúü]/gi, '_');
      const opciones = [`nombres.ilike.*${n}*`, `apellidos.ilike.*${n}*`, `numero.ilike.*${p}*`, `telefono1.ilike.*${p}*`];
      const digitos = p.replace(/\D/g, '');
      // Teléfono escrito sin formato: 3055550142 encuentra (305) 555-0142
      if (digitos.length >= 7 && digitos === p) opciones.push(`telefono1.ilike.*${digitos.split('').join('*')}*`);
      q = q.or(opciones.join(','));
    });

    if (filtros.anios.length) {
      q = q.or(filtros.anios.map((a) => `and(fecha_inicio.gte.${a}-01-01,fecha_inicio.lte.${a}-12-31)`).join(','));
    }
    if (!sinEstado && filtros.estado) q = q.eq('estado', filtros.estado);
    if (filtros.plan) q = q.eq('plan_codigo', filtros.plan);
    if (filtros.agente) q = filtros.agente === '__sin' ? q.is('agente_nombre', null) : q.eq('agente_nombre', filtros.agente);
    if (filtros.operador) q = q.eq('operador_id', filtros.operador);
    if (filtros.portal) q = q.eq('portal', filtros.portal);
    if (filtros.anioPlan) q = q.eq('plan_anio', Number(filtros.anioPlan));
    if (filtros.inicioDesde) q = q.gte('fecha_inicio', filtros.inicioDesde);
    if (filtros.inicioHasta) q = q.lte('fecha_inicio', filtros.inicioHasta);
    if (filtros.registroDesde) q = q.gte('fecha_registro', filtros.registroDesde);
    if (filtros.registroHasta) q = q.lte('fecha_registro', filtros.registroHasta);
    if (filtros.pagos) {
      // Algún mes hasta el actual sin pagar (pagado hasta antes del fin de este mes)
      const fin = finDeMes(PSM.hoy());
      q = q.in('estado', ESTADOS_COBRO).lte('fecha_inicio', fin).or(`pagado_hasta.is.null,pagado_hasta.lt.${fin}`);
    }
    if (filtros.seguimiento) q = q.not('proximo_seguimiento', 'is', null);
    if (filtros.salud && PSM.puede('psm_ver_salud')) q = q.gt('salud_si', 0);
    if (!filtros.archivadas) q = q.eq('archivado', false);
    return q;
  }

  function aplicarOrden(q) {
    const asc = orden.asc;
    switch (orden.campo) {
      case 'cliente':      q = q.order('apellidos', { ascending: asc }).order('nombres', { ascending: asc }); break;
      case 'plan':         q = q.order('plan_id', { ascending: asc }); break;
      case 'estado':       q = q.order('estado', { ascending: asc }); break;
      case 'fecha_inicio': q = q.order('fecha_inicio', { ascending: asc }); break;
      default:             q = q.order('numero', { ascending: asc });
    }
    if (orden.campo !== 'numero') q = q.order('numero', { ascending: false });
    return q;
  }

  // ------------------------------------------------------------------ Carga
  async function cargar() {
    const mia = ++solicitud;
    pintarCargando();
    const desde = (pagina - 1) * tamanio;
    let q = PSM.sb().from(VISTA).select(COLUMNAS_LISTA, { count: 'exact' });
    q = aplicarOrden(aplicarFiltros(q)).range(desde, desde + tamanio - 1);
    const { data, error, count } = await q;
    if (mia !== solicitud) return;
    if (error) {
      // Página fuera de rango tras filtrar: se vuelve a la primera
      if (error.code === 'PGRST103' && pagina > 1) { pagina = 1; return cargar(); }
      filas = []; total = 0;
      pintarTabla(PSM.mensajeError(error));
      pintarPaginacion();
      return;
    }
    filas = data || [];
    total = count ?? filas.length;
    if (!filas.length && total > 0 && pagina > 1) { pagina = Math.max(1, Math.ceil(total / tamanio)); return cargar(); }
    pintarTabla();
    pintarPaginacion();
  }

  async function cargarKpis() {
    const mia = ++solicitudKpis;
    const contar = (estado) => {
      let q = aplicarFiltros(PSM.sb().from(VISTA).select('id', { count: 'exact', head: true }), { sinEstado: true });
      if (estado) q = q.eq('estado', estado);
      return q;
    };
    const resultados = await Promise.all(KPIS.map((k) => contar(k.estado)));
    if (mia !== solicitudKpis) return;
    pintarKpis(resultados.map((r) => (r.error ? null : r.count ?? 0)));
  }

  function recargar({ kpis = true, irAPrimera = true } = {}) {
    if (irAPrimera) pagina = 1;
    guardarEnUrl();
    pintarFiltrosActivos();
    cargar();
    if (kpis) cargarKpis();
  }

  async function cargarOpciones() {
    const [planes, valores] = await Promise.all([
      PSM.sb().from('psm_planes').select('id, codigo, anio, nombre, orden').order('anio', { ascending: false }).order('orden'),
      PSM.sb().from(VISTA).select('operador_id, operador_nombre, agente_nombre, portal').limit(10000)
    ]);

    const codigos = [...new Set((planes.data || []).sort((a, b) => a.orden - b.orden).map((p) => p.codigo))];
    llenarSelect($('psmFPlan'), codigos.map((c) => [c, PSM.nombrePlan(c)]), filtros.plan);
    const aniosPlan = [...new Set((planes.data || []).map((p) => p.anio))].sort((a, b) => b - a);
    llenarSelect($('psmFAnioPlan'), aniosPlan.map((a) => [String(a), String(a)]), filtros.anioPlan);

    const v = valores.data || [];
    const agentes = [...new Set(v.map((r) => r.agente_nombre).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    llenarSelect($('psmFAgente'), [['__sin', 'Sin agente 3.5'], ...agentes.map((a) => [a, a])], filtros.agente);
    const operadores = new Map();
    v.forEach((r) => { if (r.operador_id && !operadores.has(r.operador_id)) operadores.set(r.operador_id, r.operador_nombre || 'Sin nombre'); });
    llenarSelect($('psmFOperador'), [...operadores].sort((a, b) => a[1].localeCompare(b[1], 'es')), filtros.operador);
    const portales = [...new Set(v.map((r) => r.portal).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    llenarSelect($('psmFPortal'), portales.map((p) => [p, p]), filtros.portal);
  }

  function llenarSelect(sel, opciones, valor) {
    const primera = sel.options[0];
    sel.innerHTML = '';
    sel.appendChild(primera);
    opciones.forEach(([v, t]) => sel.add(new Option(t, v)));
    // Un valor que llegó por la URL y aún no está en la lista se conserva
    if (valor && ![...sel.options].some((o) => o.value === valor)) sel.add(new Option(valor, valor));
    sel.value = valor || '';
  }

  // ------------------------------------------------------------------ Pintar
  const INICIALES_COLORES = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
  function iniciales(n, a) { return ((n || '').trim()[0] || '') + ((a || '').trim()[0] || ''); }
  function colorIniciales(texto) {
    let h = 0;
    for (const c of texto) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return INICIALES_COLORES[h % INICIALES_COLORES.length];
  }

  // Compacto: nivel (color + texto) y puntaje; el detalle va en el título y en el modal
  function celdaFactores(f) {
    if (!f) return '<span class="psm-tenue">—</span>';
    const nivel = ['rojo', 'amarillo', 'verde'].includes(f.nivel) ? f.nivel : 'verde';
    const detalle = (f.factores || []).join(' · ') || 'Sin factores de riesgo';
    return `<button type="button" class="psm-factor ${nivel}" data-accion="factores" title="${PSM.esc(detalle)}" aria-label="Riesgo ${nivel}, ${PSM.numero(f.score)} puntos: ${PSM.esc(detalle)}">
              <i aria-hidden="true"></i>${PSM.numero(f.score)} pts</button>`;
  }

  function pintarCargando() {
    const cuerpo = $('psmFilas');
    if (cuerpo.children.length && !cuerpo.querySelector('.psm-vacio')) { cuerpo.classList.add('cargando'); return; }
    cuerpo.innerHTML = Array.from({ length: Math.min(tamanio, 6) }, () =>
      `<tr class="psm-fila-esqueleto">${'<td><div class="psm-esqueleto"></div></td>'.repeat(10)}</tr>`).join('');
  }

  function pintarTabla(mensajeError) {
    const cuerpo = $('psmFilas');
    cuerpo.classList.remove('cargando');
    if (mensajeError) {
      cuerpo.innerHTML = `<tr><td colspan="10" class="psm-vacio"><span class="material-symbols-rounded">error</span>${PSM.esc(mensajeError)}</td></tr>`;
      return;
    }
    if (!filas.length) {
      const conFiltros = hayFiltros();
      cuerpo.innerHTML = `<tr><td colspan="10" class="psm-vacio">
          <span class="material-symbols-rounded">${conFiltros ? 'filter_alt_off' : 'inbox'}</span>
          ${conFiltros ? 'No hay pólizas con estos filtros' : 'Aún no hay pólizas PSM registradas'}
          ${conFiltros ? '<button type="button" class="psm-btn" data-accion="limpiar">Limpiar filtros</button>' : ''}
        </td></tr>`;
      return;
    }
    const editar = PSM.puede('psm_editar');
    cuerpo.innerHTML = filas.map((p) => {
      const nombre = PSM.nombreCompleto(p);
      return `<tr data-id="${PSM.esc(p.id)}"${p.archivado ? ' class="archivada"' : ''}>
        <td>
          <div class="psm-cliente">
            <span class="psm-avatar ${colorIniciales(nombre)}" aria-hidden="true">${PSM.esc(iniciales(p.nombres, p.apellidos).toUpperCase())}</span>
            <div>
              <button type="button" class="psm-cliente-nombre" data-accion="vista">${PSM.esc(nombre)}</button>
              <small>${PSM.esc(p.telefono1 || '')}</small>
            </div>
          </div>
        </td>
        <td>${celdaFactores(p.factores)}</td>
        <td class="psm-numero">${PSM.esc(p.numero)}</td>
        <td>${PSM.esc(PSM.nombrePlan(p.plan_codigo))}</td>
        <td><div class="psm-estado-celda">${PSM.insigniaEstado(p.estado)}${p.archivado ? '<span class="psm-insignia archivada">Archivada</span>' : ''}${p.aviso_suspension ? '<span class="material-symbols-rounded psm-alerta" title="Aviso de suspensión: el pago del próximo mes no está registrado">warning</span>' : ''}</div></td>
        <td>${PSM.fecha(p.fecha_inicio)}</td>
        <td class="centro">${PSM.numero(p.aplicantes)}</td>
        <td class="psm-col-persona">${p.agente_nombre ? PSM.esc(p.agente_nombre) : '<span class="psm-tenue">—</span>'}</td>
        <td class="psm-col-persona">${PSM.esc(p.operador_nombre || '—')}</td>
        <td class="derecha">
          <div class="psm-acciones-fila">
            <button type="button" class="psm-btn psm-btn-icono" data-accion="vista" aria-label="Vista rápida de ${PSM.esc(nombre)}" title="Vista rápida"><span class="material-symbols-rounded">visibility</span></button>
            ${editar ? `<a class="psm-btn psm-btn-icono" href="./psm_poliza.html?id=${encodeURIComponent(p.id)}&editar=1" aria-label="Editar ${PSM.esc(nombre)}" title="Editar"><span class="material-symbols-rounded">edit</span></a>` : ''}
            <button type="button" class="psm-btn psm-btn-icono" data-accion="menu" aria-haspopup="menu" aria-label="Más acciones" title="Más acciones"><span class="material-symbols-rounded">more_horiz</span></button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  function pintarKpis(cuentas) {
    $('psmKpis').innerHTML = KPIS.map((k, i) => {
      const activo = filtros.estado === k.estado && (k.estado || !filtros.estado);
      const valor = cuentas ? (cuentas[i] === null ? '—' : PSM.numero(cuentas[i])) : '<span class="psm-esqueleto psm-esqueleto-num"></span>';
      return `<button type="button" class="psm-kpi psm-kpi-filtro${activo ? ' seleccionado' : ''}" data-estado="${k.estado}" aria-pressed="${activo}">
          <span class="psm-kpi-icono ${k.color}"><span class="material-symbols-rounded">${k.icono}</span></span>
          <span class="psm-kpi-datos">
            <span class="psm-kpi-valor">${valor}</span>
            <span class="psm-kpi-etiqueta">${k.etiqueta}</span>
          </span>
        </button>`;
    }).join('');
  }

  function pintarPaginacion() {
    const paginas = Math.max(1, Math.ceil(total / tamanio));
    const ini = total ? (pagina - 1) * tamanio + 1 : 0;
    const fin = Math.min(pagina * tamanio, total);
    $('psmMostrando').textContent = total ? `Mostrando ${PSM.numero(ini)}–${PSM.numero(fin)} de ${PSM.numero(total)}` : 'Sin resultados';

    const nums = new Set([1, paginas, pagina - 1, pagina, pagina + 1].filter((n) => n >= 1 && n <= paginas));
    const lista = [...nums].sort((a, b) => a - b);
    let html = `<button type="button" class="psm-pag" data-pagina="${pagina - 1}" ${pagina <= 1 ? 'disabled' : ''} aria-label="Página anterior"><span class="material-symbols-rounded">chevron_left</span></button>`;
    lista.forEach((n, i) => {
      if (i && n - lista[i - 1] > 1) html += '<span class="psm-pag-salto">…</span>';
      html += `<button type="button" class="psm-pag${n === pagina ? ' actual' : ''}" data-pagina="${n}" ${n === pagina ? 'aria-current="page"' : ''}>${n}</button>`;
    });
    html += `<button type="button" class="psm-pag" data-pagina="${pagina + 1}" ${pagina >= paginas ? 'disabled' : ''} aria-label="Página siguiente"><span class="material-symbols-rounded">chevron_right</span></button>`;
    $('psmPaginas').innerHTML = html;
  }

  function pintarOrden() {
    document.querySelectorAll('.psm-orden').forEach((b) => {
      const activo = b.dataset.orden === orden.campo;
      b.classList.toggle('activo', activo);
      b.closest('th').setAttribute('aria-sort', activo ? (orden.asc ? 'ascending' : 'descending') : 'none');
      b.dataset.flecha = activo ? (orden.asc ? '↑' : '↓') : '⇅';
    });
  }

  function pintarAnios() {
    const actual = Number(PSM.hoy().slice(0, 4));
    const anios = [];
    for (let a = ANIO_INICIO_PROGRAMA; a <= actual + 1; a++) anios.push(a);
    const caja = $('psmAnios');
    caja.querySelectorAll('label').forEach((l) => l.remove());
    anios.forEach((a) => {
      const l = document.createElement('label');
      l.className = 'psm-check';
      l.innerHTML = `<input type="checkbox" value="${a}" ${filtros.anios.includes(String(a)) ? 'checked' : ''}> ${a}`;
      caja.appendChild(l);
    });
  }

  // Etiquetas de los filtros que no se ven en la barra (avanzados y los que llegan del dashboard)
  function filtrosAvanzadosActivos() {
    const sel = (id) => { const s = $(id); return s.options[s.selectedIndex]?.text || ''; };
    const lista = [];
    if (filtros.operador) lista.push(['operador', `Operador: ${sel('psmFOperador')}`]);
    if (filtros.portal) lista.push(['portal', `Portal: ${filtros.portal}`]);
    if (filtros.anioPlan) lista.push(['anioPlan', `Año del plan: ${filtros.anioPlan}`]);
    if (filtros.inicioDesde || filtros.inicioHasta) lista.push(['inicio', `Inicio: ${rangoTexto(filtros.inicioDesde, filtros.inicioHasta)}`]);
    if (filtros.registroDesde || filtros.registroHasta) lista.push(['registro', `Registro: ${rangoTexto(filtros.registroDesde, filtros.registroHasta)}`]);
    if (filtros.pagos) lista.push(['pagos', 'Con pagos pendientes']);
    if (filtros.seguimiento) lista.push(['seguimiento', 'Con seguimiento programado']);
    if (filtros.salud && PSM.puede('psm_ver_salud')) lista.push(['salud', 'Con respuestas Sí en salud']);
    if (filtros.archivadas) lista.push(['archivadas', 'Incluye archivadas']);
    return lista;
  }
  function rangoTexto(d, h) {
    if (d && h) return `${PSM.fecha(d)} – ${PSM.fecha(h)}`;
    return d ? `desde ${PSM.fecha(d)}` : `hasta ${PSM.fecha(h)}`;
  }

  function pintarFiltrosActivos() {
    const lista = filtrosAvanzadosActivos();
    const cont = $('psmContadorFiltros');
    cont.hidden = !lista.length;
    cont.textContent = lista.length;
    const caja = $('psmFiltrosActivos');
    caja.hidden = !lista.length;
    caja.innerHTML = lista.map(([k, t]) =>
      `<span class="psm-chip">${PSM.esc(t)}<button type="button" data-quitar="${k}" aria-label="Quitar filtro ${PSM.esc(t)}"><span class="material-symbols-rounded">close</span></button></span>`).join('') +
      (lista.length ? '<button type="button" class="psm-enlace" data-accion="limpiar">Limpiar todo</button>' : '');
  }

  function hayFiltros() {
    return Boolean(filtros.buscar || filtros.anios.length || filtros.estado || filtros.plan || filtros.agente || filtrosAvanzadosActivos().length);
  }

  // ------------------------------------------------------------------ URL
  const PARAMS = { q: 'buscar', estado: 'estado', plan: 'plan', agente: 'agente', operador: 'operador', portal: 'portal',
                   anio_plan: 'anioPlan', inicio_desde: 'inicioDesde', inicio_hasta: 'inicioHasta',
                   desde: 'registroDesde', hasta: 'registroHasta' };
  const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

  function leerUrl() {
    const u = new URLSearchParams(location.search);
    Object.entries(PARAMS).forEach(([p, k]) => {
      const v = u.get(p);
      if (!v) return;
      if (/Desde|Hasta/.test(k) && !FECHA_ISO.test(v)) return;
      filtros[k] = v;
    });
    if (filtros.estado && !PSM.ESTADOS[filtros.estado]) filtros.estado = '';
    filtros.anios = (u.get('anios') || '').split(',').filter((a) => /^\d{4}$/.test(a));
    filtros.pagos = u.get('pagos') === 'pendientes';
    filtros.seguimiento = u.get('seguimiento') === 'pendiente';
    filtros.salud = u.get('salud') === 'si';
    filtros.archivadas = u.get('archivadas') === '1';
    const o = u.get('orden');
    if (o && /^(cliente|numero|plan|estado|fecha_inicio)\.(asc|desc)$/.test(o)) {
      const [c, d] = o.split('.');
      orden = { campo: c, asc: d === 'asc' };
    }
    const pg = Number(u.get('pagina'));
    if (pg > 1) pagina = Math.floor(pg);
  }

  function guardarEnUrl() {
    const u = new URLSearchParams();
    Object.entries(PARAMS).forEach(([p, k]) => { if (filtros[k]) u.set(p, filtros[k]); });
    if (filtros.anios.length) u.set('anios', filtros.anios.join(','));
    if (filtros.pagos) u.set('pagos', 'pendientes');
    if (filtros.seguimiento) u.set('seguimiento', 'pendiente');
    if (filtros.salud) u.set('salud', 'si');
    if (filtros.archivadas) u.set('archivadas', '1');
    if (!(orden.campo === 'numero' && !orden.asc)) u.set('orden', `${orden.campo}.${orden.asc ? 'asc' : 'desc'}`);
    if (pagina > 1) u.set('pagina', pagina);
    const s = u.toString();
    history.replaceState(null, '', location.pathname + (s ? `?${s}` : ''));
  }

  // ------------------------------------------------------------------ Panel de filtros avanzados
  const CAMPOS_PANEL = { psmFOperador: 'operador', psmFPortal: 'portal', psmFAnioPlan: 'anioPlan',
                         psmFInicioDesde: 'inicioDesde', psmFInicioHasta: 'inicioHasta',
                         psmFRegistroDesde: 'registroDesde', psmFRegistroHasta: 'registroHasta' };
  const CHECKS_PANEL = { psmFPagos: 'pagos', psmFSeguimiento: 'seguimiento', psmFSalud: 'salud', psmFArchivadas: 'archivadas' };

  function panelDesdeFiltros() {
    Object.entries(CAMPOS_PANEL).forEach(([id, k]) => { $(id).value = filtros[k] || ''; });
    Object.entries(CHECKS_PANEL).forEach(([id, k]) => { $(id).checked = Boolean(filtros[k]); });
  }

  function abrirPanel(abrir) {
    const panel = $('psmPanelAvanzados');
    if (abrir === undefined) abrir = panel.hidden;
    if (abrir) panelDesdeFiltros();
    panel.hidden = !abrir;
    $('psmBtnAvanzados').setAttribute('aria-expanded', String(abrir));
  }

  function aplicarPanel() {
    const ini = $('psmFInicioDesde').value, fin = $('psmFInicioHasta').value;
    const rd = $('psmFRegistroDesde').value, rh = $('psmFRegistroHasta').value;
    if ((ini && fin && ini > fin) || (rd && rh && rd > rh)) {
      PSM.error('La fecha inicial no puede ser posterior a la final');
      return;
    }
    Object.entries(CAMPOS_PANEL).forEach(([id, k]) => { filtros[k] = $(id).value; });
    Object.entries(CHECKS_PANEL).forEach(([id, k]) => { filtros[k] = $(id).checked; });
    abrirPanel(false);
    recargar();
  }

  function quitarFiltro(k) {
    if (k === 'inicio') { filtros.inicioDesde = ''; filtros.inicioHasta = ''; }
    else if (k === 'registro') { filtros.registroDesde = ''; filtros.registroHasta = ''; }
    else if (typeof filtros[k] === 'boolean') filtros[k] = false;
    else filtros[k] = '';
    if (k === 'operador') $('psmFOperador').value = '';
    if (k === 'portal') $('psmFPortal').value = '';
    recargar();
  }

  function limpiarFiltros() {
    Object.keys(filtros).forEach((k) => {
      filtros[k] = Array.isArray(filtros[k]) ? [] : typeof filtros[k] === 'boolean' ? false : '';
    });
    $('psmBuscar').value = '';
    ['psmFEstado', 'psmFPlan', 'psmFAgente', 'psmFOperador', 'psmFPortal', 'psmFAnioPlan'].forEach((id) => { $(id).value = ''; });
    $('psmAnios').querySelectorAll('input').forEach((c) => { c.checked = false; });
    abrirPanel(false);
    recargar();
  }

  // ------------------------------------------------------------------ Menú de acciones
  let menuPoliza = null;

  function opcionesMenu(p) {
    const ops = [{ k: 'vista', icono: 'visibility', texto: 'Vista rápida' },
                 { k: 'ficha', icono: 'open_in_new', texto: 'Abrir ficha completa' }];
    if (destinosEstado(p).length) ops.push({ k: 'estado', icono: 'swap_horiz', texto: p.estado === 'recuperada' ? 'Aprobar o rechazar recuperación' : 'Cambiar estado' });
    if (PSM.puede('psm_editar') && PSM.puede('psm_archivar')) {
      if (!p.archivado && p.estado === 'cancelada') ops.push({ k: 'archivar', icono: 'inventory_2', texto: 'Archivar' });
      if (p.archivado) ops.push({ k: 'desarchivar', icono: 'unarchive', texto: 'Quitar de archivadas' });
    }
    if (PSM.puede('psm_eliminar') && p.estado === 'pendiente') ops.push({ k: 'eliminar', icono: 'delete', texto: 'Eliminar', peligro: true });
    return ops;
  }

  function abrirMenu(boton, p) {
    const menu = $('psmMenuAcciones');
    if (!menu.hidden && menuPoliza === p) return cerrarMenu();
    menuPoliza = p;
    menu.innerHTML = opcionesMenu(p).map((o) =>
      `<button type="button" role="menuitem" data-menu="${o.k}"${o.peligro ? ' class="peligro"' : ''}><span class="material-symbols-rounded">${o.icono}</span>${o.texto}</button>`).join('');
    menu.hidden = false;
    const r = boton.getBoundingClientRect();
    const ancho = menu.offsetWidth, alto = menu.offsetHeight;
    let top = r.bottom + 6 + window.scrollY;
    if (r.bottom + 6 + alto > window.innerHeight) top = r.top - alto - 6 + window.scrollY;
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(8, r.right - ancho + window.scrollX)}px`;
    boton.setAttribute('aria-expanded', 'true');
    menu.querySelector('button')?.focus();
    menu._boton = boton;
  }

  function cerrarMenu() {
    const menu = $('psmMenuAcciones');
    if (menu.hidden) return;
    menu.hidden = true;
    menu._boton?.setAttribute('aria-expanded', 'false');
    menuPoliza = null;
  }

  function ejecutar(accion, p) {
    switch (accion) {
      case 'vista': return PSM.vistaRapida.abrir(p.id, { alCambiar: () => recargar({ irAPrimera: false }) });
      case 'ficha': window.location.href = `./psm_poliza.html?id=${encodeURIComponent(p.id)}`; return;
      case 'factores': return abrirFactores(p);
      case 'estado': return abrirCambioEstado(p);
      case 'archivar': return confirmar(p, 'archivar');
      case 'desarchivar': return confirmar(p, 'desarchivar');
      case 'eliminar': return confirmar(p, 'eliminar');
    }
  }

  // ------------------------------------------------------------------ Modales
  let ultimoFoco = null;
  function abrirModal(id) {
    ultimoFoco = document.activeElement;
    const m = $(id);
    m.hidden = false;
    document.body.classList.add('psm-sin-scroll');
    (m.querySelector('select, textarea, input, button[type="submit"]') || m.querySelector('button'))?.focus();
  }
  function cerrarModal(id) {
    const m = $(id);
    if (m.hidden) return;
    m.hidden = true;
    if (!document.querySelector('.psm-modal:not([hidden])')) document.body.classList.remove('psm-sin-scroll');
    ultimoFoco?.focus?.();
  }

  function abrirFactores(p) {
    const f = p.factores || { score: 0, nivel: 'verde', factores: [] };
    const nivel = ['rojo', 'amarillo', 'verde'].includes(f.nivel) ? f.nivel : 'verde';
    $('psmFactoresTitulo').textContent = PSM.nombreCompleto(p);
    $('psmFactoresCuerpo').innerHTML = `
      <p class="psm-modal-sub">${PSM.esc(p.numero)} · ${PSM.esc(PSM.nombrePlan(p.plan_codigo))}</p>
      <span class="psm-factor ${nivel} grande"><i aria-hidden="true"></i>${PSM.numero(f.score)} pts · ${nivel[0].toUpperCase() + nivel.slice(1)}</span>
      ${(f.factores || []).length
        ? `<ul class="psm-lista-factores">${f.factores.map((t) => `<li><span class="material-symbols-rounded">flag</span>${PSM.esc(t)}</li>`).join('')}</ul>`
        : '<p class="psm-tenue">No se detectaron factores de riesgo.</p>'}`;
    abrirModal('psmModalFactores');
  }

  function destinosEstado(p) {
    if (!PSM.puede('psm_editar')) return [];
    if (p.estado === 'recuperada') return PSM.puede('psm_aprobar_recuperacion') ? TRANSICIONES.recuperada : [];
    if (!PSM.puede('psm_cambiar_estado')) return [];
    return TRANSICIONES[p.estado] || [];
  }

  let polizaEstado = null;
  function abrirCambioEstado(p) {
    polizaEstado = p;
    $('psmEstadoPoliza').innerHTML = `${PSM.esc(PSM.nombreCompleto(p))} · ${PSM.esc(p.numero)} · ${PSM.insigniaEstado(p.estado)}`;
    const sel = $('psmNuevoEstado');
    sel.innerHTML = '<option value="">Seleccione…</option>' + destinosEstado(p).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    $('psmMotivo').value = '';
    $('psmMotivoDetalle').value = '';
    actualizarCamposEstado();
    abrirModal('psmModalEstado');
  }

  function actualizarCamposEstado() {
    const nuevo = $('psmNuevoEstado').value;
    const conMotivo = nuevo === 'suspendida' || nuevo === 'cancelada';
    $('psmMotivoCampo').hidden = !conMotivo;
    $('psmDetalleCampo').hidden = !conMotivo;
    $('psmMotivo').required = conMotivo;
    const otro = conMotivo && $('psmMotivo').value === 'otro';
    $('psmDetalleReq').hidden = !otro;
    $('psmMotivoDetalle').required = otro;
  }

  async function guardarEstado(e) {
    e.preventDefault();
    const p = polizaEstado;
    const nuevo = $('psmNuevoEstado').value;
    if (!p || !nuevo) return;
    const cambios = { estado: nuevo };
    if (nuevo === 'suspendida' || nuevo === 'cancelada') {
      cambios.estado_motivo = $('psmMotivo').value;
      cambios.estado_motivo_detalle = $('psmMotivoDetalle').value.trim() || null;
      if (!cambios.estado_motivo) return PSM.error('Seleccione el motivo');
      if (cambios.estado_motivo === 'otro' && !cambios.estado_motivo_detalle) return PSM.error('Escriba el detalle del motivo');
    }
    const btn = $('psmGuardarEstado');
    btn.disabled = true;
    try {
      const { data, error } = await PSM.sb().from('psm_polizas').update(cambios).eq('id', p.id).select('id, estado');
      if (error) throw error;
      if (!data || !data.length) throw new Error('No tiene permiso para cambiar esta póliza');
      cerrarModal('psmModalEstado');
      PSM.aviso(nuevo === 'recuperada' ? 'Recuperación solicitada; queda pendiente de aprobación'
                                       : `Estado cambiado a ${PSM.ESTADOS[nuevo]}`);
      recargar({ irAPrimera: false });
    } catch (err) {
      PSM.error(err);
    } finally {
      btn.disabled = false;
    }
  }

  const TEXTOS_CONFIRMAR = {
    archivar:    { titulo: 'Archivar póliza', boton: 'Archivar', motivo: true,
                   texto: (p) => `La póliza ${p.numero} de ${PSM.nombreCompleto(p)} dejará de verse en el listado (se puede consultar con «Incluir archivadas»).` },
    desarchivar: { titulo: 'Quitar de archivadas', boton: 'Quitar de archivadas',
                   texto: (p) => `La póliza ${p.numero} de ${PSM.nombreCompleto(p)} volverá a verse en el listado.` },
    eliminar:    { titulo: 'Eliminar póliza', boton: 'Eliminar', peligro: true,
                   texto: (p) => `Se eliminará la póliza ${p.numero} de ${PSM.nombreCompleto(p)} con sus dependientes, seguimientos y notas. Esta acción no se puede deshacer.` }
  };
  let confirmacion = null;
  function confirmar(p, tipo) {
    const t = TEXTOS_CONFIRMAR[tipo];
    confirmacion = { p, tipo };
    $('psmConfirmarTitulo').textContent = t.titulo;
    $('psmConfirmarTexto').textContent = t.texto(p);
    $('psmConfirmarMotivoCampo').hidden = !t.motivo;
    $('psmConfirmarMotivo').value = '';
    const b = $('psmConfirmarBoton');
    b.textContent = t.boton;
    b.classList.toggle('psm-btn-rojo', Boolean(t.peligro));
    abrirModal('psmModalConfirmar');
  }

  async function ejecutarConfirmacion(e) {
    e.preventDefault();
    if (!confirmacion) return;
    const { p, tipo } = confirmacion;
    const b = $('psmConfirmarBoton');
    b.disabled = true;
    try {
      let r;
      const tabla = PSM.sb().from('psm_polizas');
      if (tipo === 'archivar') r = await tabla.update({ archivado: true, motivo_archivo: $('psmConfirmarMotivo').value.trim() || null }).eq('id', p.id).select('id');
      if (tipo === 'desarchivar') r = await tabla.update({ archivado: false }).eq('id', p.id).select('id');
      if (tipo === 'eliminar') r = await tabla.delete().eq('id', p.id).select('id');
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error('No tiene permiso para esta acción');
      cerrarModal('psmModalConfirmar');
      PSM.aviso({ archivar: 'Póliza archivada', desarchivar: 'La póliza volvió al listado', eliminar: 'Póliza eliminada' }[tipo]);
      recargar({ irAPrimera: false });
    } catch (err) {
      PSM.error(err);
    } finally {
      b.disabled = false;
    }
  }

  // ------------------------------------------------------------------ Exportar
  // Excel guarda fechas sin zona: se escriben tal como se ven en Bogotá
  function fechaExcel(v) {
    if (!v) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [a, m, d] = v.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); }
    const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(v)).map((x) => [x.type, x.value]));
    return new Date(Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute));
  }

  async function esperarExcel() {
    for (let i = 0; i < 50 && !window.ExcelJS; i++) await new Promise((r) => setTimeout(r, 100));
    if (!window.ExcelJS) throw new Error('No se pudo cargar el generador de Excel');
  }

  async function exportar() {
    if (!PSM.puede('psm_exportar')) return;
    const btn = $('psmExportar');
    btn.disabled = true;
    const textoOriginal = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-rounded psm-girar">progress_activity</span>Exportando…';
    try {
      await esperarExcel();
      const todas = [];
      const LOTE = 1000;
      for (let desde = 0; ; desde += LOTE) {
        const q = aplicarOrden(aplicarFiltros(PSM.sb().from(VISTA).select(COLUMNAS_EXPORTAR))).range(desde, desde + LOTE - 1);
        const { data, error } = await q;
        if (error) throw error;
        todas.push(...(data || []));
        if (!data || data.length < LOTE) break;
      }
      if (!todas.length) { PSM.aviso('No hay pólizas para exportar con estos filtros', 'error'); return; }

      const salud = PSM.puede('psm_ver_salud');
      const columnas = [
        ['N.º PSM', 14, (r) => r.numero], ['Nombres', 20, (r) => r.nombres], ['Apellidos', 20, (r) => r.apellidos],
        ['Teléfono', 16, (r) => r.telefono1], ['Correo', 28, (r) => r.email],
        ['Plan', 16, (r) => PSM.nombrePlan(r.plan_codigo)], ['Año del plan', 12, (r) => r.plan_anio],
        ['Estado', 13, (r) => PSM.ESTADOS[r.estado] || r.estado], ['Archivada', 11, (r) => (r.archivado ? 'Sí' : 'No')],
        ['Fecha de inicio', 14, (r) => fechaExcel(r.fecha_inicio)], ['Fecha de fin', 14, (r) => fechaExcel(r.fecha_fin)],
        ['Fecha de efectividad', 18, (r) => fechaExcel(r.fecha_efectividad)], ['Fecha de registro', 16, (r) => fechaExcel(r.fecha_registro)],
        ['Pago mensual (USD)', 17, (r) => (r.prima_mensual === null ? null : Number(r.prima_mensual))],
        ['Aplicantes', 11, (r) => r.aplicantes], ['Portal', 16, (r) => r.portal], ['Agente 3.5', 20, (r) => r.agente_nombre],
        ['Operador', 20, (r) => r.operador_nombre], ['Pagado hasta', 14, (r) => fechaExcel(r.pagado_hasta)],
        ['Próximo seguimiento', 19, (r) => fechaExcel(r.proximo_seguimiento)],
        ['Documentos', 12, (r) => Number(r.documentos) || 0],
        ...(salud ? [['Respuestas Sí en salud', 20, (r) => Number(r.salud_si) || 0]] : []),
        ['Nivel de riesgo', 15, (r) => (r.factores?.nivel ? r.factores.nivel[0].toUpperCase() + r.factores.nivel.slice(1) : '')],
        ['Puntaje de riesgo', 15, (r) => r.factores?.score ?? null],
        ['Factores', 45, (r) => (r.factores?.factores || []).join(' · ')]
      ];

      const libro = new ExcelJS.Workbook();
      libro.creator = 'Asesorías S&S';
      const hoja = libro.addWorksheet('Pólizas PSM', { views: [{ state: 'frozen', ySplit: 1 }] });
      hoja.columns = columnas.map(([header, width]) => ({ header, width }));
      todas.forEach((r) => hoja.addRow(columnas.map(([, , f]) => f(r) ?? null)));
      const cab = hoja.getRow(1);
      cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
      cab.alignment = { vertical: 'middle' };
      cab.height = 22;
      columnas.forEach(([h], i) => {
        const col = hoja.getColumn(i + 1);
        if (/^Fecha|Pagado hasta/.test(h)) col.numFmt = 'dd/mm/yyyy';
        if (h === 'Próximo seguimiento') col.numFmt = 'dd/mm/yyyy hh:mm';
        if (h === 'Pago mensual (USD)') col.numFmt = '"$"#,##0.00';
      });
      hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };

      const buf = await libro.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `polizas_psm_${PSM.hoy()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      PSM.aviso(`Se exportaron ${PSM.numero(todas.length)} pólizas`);
    } catch (err) {
      PSM.error(err);
    } finally {
      btn.disabled = false;
      btn.innerHTML = textoOriginal;
    }
  }

  // ------------------------------------------------------------------ Eventos
  function polizaDe(el) {
    const tr = el.closest('tr[data-id]');
    return tr ? filas.find((f) => f.id === tr.dataset.id) : null;
  }

  function enlazar() {
    const buscarDiferido = PSM.debounce(() => { filtros.buscar = $('psmBuscar').value.trim(); recargar(); }, 350);
    $('psmBuscar').addEventListener('input', buscarDiferido);

    [['psmFEstado', 'estado'], ['psmFPlan', 'plan'], ['psmFAgente', 'agente']].forEach(([id, k]) => {
      $(id).addEventListener('change', () => { filtros[k] = $(id).value; recargar(); });
    });

    $('psmAnios').addEventListener('change', () => {
      filtros.anios = [...$('psmAnios').querySelectorAll('input:checked')].map((c) => c.value);
      recargar();
    });

    $('psmKpis').addEventListener('click', (e) => {
      const b = e.target.closest('.psm-kpi-filtro');
      if (!b) return;
      filtros.estado = filtros.estado === b.dataset.estado ? '' : b.dataset.estado;
      $('psmFEstado').value = filtros.estado;
      recargar({ kpis: false });
      pintarKpisSeleccion();
    });

    $('psmBtnAvanzados').addEventListener('click', (e) => { e.stopPropagation(); abrirPanel(); });
    $('psmAplicar').addEventListener('click', aplicarPanel);
    $('psmLimpiar').addEventListener('click', limpiarFiltros);
    $('psmPanelAvanzados').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); aplicarPanel(); } });

    $('psmFiltrosActivos').addEventListener('click', (e) => {
      const q = e.target.closest('[data-quitar]');
      if (q) return quitarFiltro(q.dataset.quitar);
      if (e.target.closest('[data-accion="limpiar"]')) limpiarFiltros();
    });

    document.querySelector('.psm-tabla-listado thead').addEventListener('click', (e) => {
      const b = e.target.closest('.psm-orden');
      if (!b) return;
      const campo = b.dataset.orden;
      orden = orden.campo === campo ? { campo, asc: !orden.asc } : { campo, asc: campo === 'cliente' || campo === 'plan' };
      pintarOrden();
      recargar({ kpis: false });
    });

    $('psmFilas').addEventListener('click', (e) => {
      if (e.target.closest('[data-accion="limpiar"]')) return limpiarFiltros();
      const b = e.target.closest('[data-accion]');
      if (!b) return;
      const p = polizaDe(b);
      if (!p) return;
      if (b.dataset.accion === 'menu') { e.stopPropagation(); return abrirMenu(b, p); }
      ejecutar(b.dataset.accion, p);
    });

    $('psmMenuAcciones').addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu]');
      if (!b || !menuPoliza) return;
      const p = menuPoliza;
      cerrarMenu();
      ejecutar(b.dataset.menu, p);
    });
    $('psmMenuAcciones').addEventListener('keydown', (e) => {
      const items = [...$('psmMenuAcciones').querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#psmMenuAcciones')) cerrarMenu();
      if (!e.target.closest('#psmAvanzados') && !$('psmPanelAvanzados').hidden) abrirPanel(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('psmMenuAcciones').hidden) { const b = $('psmMenuAcciones')._boton; cerrarMenu(); b?.focus(); return; }
      if (!$('psmPanelAvanzados').hidden) { abrirPanel(false); $('psmBtnAvanzados').focus(); return; }
      ['psmModalConfirmar', 'psmModalEstado', 'psmModalFactores'].forEach((id) => cerrarModal(id));
    });
    window.addEventListener('scroll', cerrarMenu, { passive: true });
    window.addEventListener('resize', cerrarMenu);

    ['psmModalFactores', 'psmModalEstado', 'psmModalConfirmar'].forEach((id) => {
      $(id).addEventListener('click', (e) => {
        if (e.target === $(id) || e.target.closest('[data-cerrar]')) cerrarModal(id);
      });
    });
    $('psmNuevoEstado').addEventListener('change', actualizarCamposEstado);
    $('psmMotivo').addEventListener('change', actualizarCamposEstado);
    $('psmFormEstado').addEventListener('submit', guardarEstado);
    $('psmFormConfirmar').addEventListener('submit', ejecutarConfirmacion);

    $('psmPaginas').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pagina]');
      if (!b || b.disabled) return;
      pagina = Number(b.dataset.pagina);
      guardarEnUrl();
      cargar();
      document.querySelector('.psm-tabla-listado').scrollIntoView({ block: 'nearest' });
    });
    $('psmTamanio').addEventListener('change', () => {
      tamanio = Number($('psmTamanio').value);
      localStorage.setItem('psm_listado_tamanio', tamanio);
      recargar({ kpis: false });
    });

    $('psmExportar').addEventListener('click', exportar);
  }

  function pintarKpisSeleccion() {
    document.querySelectorAll('.psm-kpi-filtro').forEach((b) => {
      const activo = b.dataset.estado === filtros.estado;
      b.classList.toggle('seleccionado', activo);
      b.setAttribute('aria-pressed', String(activo));
    });
  }

  // ------------------------------------------------------------------ Inicio
  async function iniciar() {
    try { await PSM.exigirAcceso(); } catch (e) { return; }

    if (PSM.puede('psm_crear')) $('psmCrear').hidden = false;
    if (PSM.puede('psm_exportar')) $('psmExportar').hidden = false;
    if (PSM.puede('psm_ver_salud')) $('psmFSaludEtiqueta').hidden = false;

    if (![10, 25, 50, 100].includes(tamanio)) tamanio = 10;
    $('psmTamanio').value = String(tamanio);
    leerUrl();
    $('psmBuscar').value = filtros.buscar;
    $('psmFEstado').value = filtros.estado;
    pintarAnios();
    pintarOrden();
    pintarKpis(null);
    enlazar();

    cargarOpciones().then(pintarFiltrosActivos).catch(() => { /* las listas quedan con "Todos" */ });
    pintarFiltrosActivos();
    cargar();
    cargarKpis();

    // Enlace directo a la vista rápida: psm_polizas.html?ver=<id>
    const ver = PSM.parametro('ver');
    if (ver && /^[0-9a-f-]{36}$/i.test(ver)) PSM.vistaRapida.abrir(ver, { alCambiar: () => recargar({ irAPrimera: false }) });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
