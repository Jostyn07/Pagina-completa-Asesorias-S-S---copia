/* ============================================================================
 * Ruta en el repo: js/psm_poliza.js
 * Ficha de la póliza PSM Maxguard (pages/psm_poliza.html?id=...).
 * Información general (datos personales, dirección, plan y cuestionario de
 * salud), dependientes, estado y seguimiento, notas e historial.
 * Cada campo se guarda al salir de él. Los datos cifrados (SSN, documento,
 * clave) se leen y se guardan solo con psm_ver_dato / psm_guardar_dato.
 * Método de pago: js/psm_poliza_pagos.js · Documentos: js/psm_poliza_documentos.js
 * Expone PSM.ficha para esos dos archivos. Necesita js/psm_comun.js.
 * ==========================================================================*/
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);
  const sb = () => PSM.sb();

  const MIGRATORIO = ['Ciudadano', 'Residente Permanente', 'Permiso de trabajo', 'Asilo politico', 'I-94', 'Otro'];
  const PARENTESCOS = ['Hijo/a', 'Esposo/a', 'Padre/Madre', 'Otro'];
  const PORTALES = ['Evelyn Morillo', 'Dante SY', 'Isabel SY', 'Alfred Nieves'];
  const ROLES_OPERADOR = ['operador', 'supervisor', 'admin', 'admin_general'];
  const TRANSICIONES = {
    pendiente:  [['activa', 'Activar'], ['cancelada', 'Cancelar']],
    activa:     [['suspendida', 'Suspender'], ['cancelada', 'Cancelar']],
    suspendida: [['activa', 'Reactivar'], ['cancelada', 'Cancelar']],
    cancelada:  [['recuperada', 'Solicitar recuperación']],
    recuperada: [['activa', 'Aprobar recuperación'], ['cancelada', 'Rechazar recuperación']]
  };
  const ICONO_ESTADO = { activa: 'check_circle', pendiente: 'schedule', suspendida: 'pause_circle', cancelada: 'cancel', recuperada: 'restore' };

  const COLS_POLIZA = 'id, numero, cliente_id, plan_id, member_id, prima_mensual, fecha_inicio, fecha_efectividad, fecha_fin, ' +
    'aplicantes, estado, estado_motivo, estado_motivo_detalle, estado_desde, portal, operador_id, venta_realizada_por_id, ' +
    'agente_nombre, enlace_portal, fecha_registro, archivado, archivado_en, motivo_archivo, ' +
    'recuperacion_solicitada_en, recuperacion_revisada_en, created_at, actualizado_en';
  const COLS_CLIENTE = 'id, nombres, apellidos, genero, fecha_nacimiento, email, telefono1, telefono2, estado_migratorio, ' +
    'tiene_ssn, ssn_ult4, documento_id_ult4, nacionalidad, idioma, direccion, casa_apartamento, ciudad, condado, estado, ' +
    'codigo_postal, tiene_po_box, po_box';
  const COLS_DEP = 'id, nombres, apellidos, parentesco, fecha_nacimiento, genero, estado_migratorio, ssn_ult4, aplica, created_at';

  // Nombres de campos y secciones para el historial
  const SECCIONES = {
    psm_clientes: 'Cliente', psm_polizas: 'Póliza', psm_dependientes: 'Dependiente', psm_salud_respuestas: 'Salud',
    psm_seguimientos: 'Seguimiento', psm_metodos_pago: 'Método de pago', psm_pagos_mensuales: 'Pagos',
    psm_documentos: 'Documentos', psm_notas: 'Notas'
  };
  const CAMPOS = {
    numero: 'Número', nombres: 'Nombres', apellidos: 'Apellidos', genero: 'Género', fecha_nacimiento: 'Fecha de nacimiento', email: 'Correo',
    telefono1: 'Teléfono 1', telefono2: 'Teléfono 2', estado_migratorio: 'Estado migratorio', tiene_ssn: 'Tiene SSN',
    ssn_ult4: 'SSN', documento_id_ult4: 'ID / documento', nacionalidad: 'Nacionalidad', idioma: 'Idioma',
    direccion: 'Dirección', casa_apartamento: 'Casa / apartamento', ciudad: 'Ciudad', condado: 'Condado', estado: 'Estado',
    codigo_postal: 'Código postal', tiene_po_box: 'Tiene PO Box', po_box: 'PO Box', plan_id: 'Plan', member_id: 'Member ID',
    prima_mensual: 'Prima mensual', fecha_inicio: 'Fecha de inicio', fecha_efectividad: 'Fecha de efectividad',
    fecha_fin: 'Fecha de fin', estado_motivo: 'Motivo del estado', estado_motivo_detalle: 'Detalle del motivo',
    portal: 'Portal', operador_id: 'Operador', venta_realizada_por_id: 'Venta realizada por', agente_nombre: 'Agente 3.5',
    enlace_portal: 'Enlace del portal', archivado: 'Archivada', motivo_archivo: 'Motivo de archivo',
    parentesco: 'Parentesco', aplica: 'Aplica', respuesta: 'Respuesta', aplica_titular: 'Aplica al titular',
    dependiente_ids: 'Dependientes', detalle: 'Detalle', fecha: 'Fecha', responsable_id: 'Responsable', canal: 'Canal',
    motivo: 'Motivo', tipo: 'Tipo', titular: 'Titular', tarjeta_tipo: 'Tipo de tarjeta', tarjeta_ult4: 'Tarjeta',
    tarjeta_vencimiento: 'Vencimiento', banco_nombre: 'Banco', banco_cuenta_ult4: 'Cuenta', banco_tipo_cuenta: 'Tipo de cuenta',
    dia_cobro: 'Día de cobro', facturacion_misma_dir: 'Facturación en la misma dirección', facturacion_direccion: 'Dirección de facturación',
    activo: 'Activo', mes: 'Mes', monto: 'Monto', mensaje: 'Mensaje', fijada: 'Fijada', nombre: 'Nombre', subtipo: 'Tipo',
    categoria: 'Categoría', vigente: 'Vigente', registrado_por: 'Registrado por', recuperacion_solicitada_en: 'Recuperación solicitada',
    recuperacion_revisada_en: 'Recuperación revisada', archivado_en: 'Archivada el'
  };

  // ------------------------------------------------------------------ Estado compartido
  const F = {
    id: null, poliza: null, cliente: null, deps: [], planes: [], usuarios: new Map(), salud: [],
    cargados: new Set()
  };
  PSM.ficha = F;

  // ------------------------------------------------------------------ Utilidades
  const digitos = (v) => String(v ?? '').replace(/\D/g, '');
  const MASCARAS = {
    telefono(v) {
      const d = digitos(v).replace(/^1(?=\d{10})/, '').slice(0, 10);
      if (!d) return '';
      if (d.length < 4) return `(${d}`;
      if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
      return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    },
    ssn(v) {
      const d = digitos(v).slice(0, 9);
      if (d.length < 4) return d;
      if (d.length < 6) return `${d.slice(0, 3)}-${d.slice(3)}`;
      return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
    },
    tarjeta(v) { return digitos(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 '); },
    vencimiento(v) { const d = digitos(v).slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; },
    numero(v) { return digitos(v); },
    dinero(v) {
      let s = String(v ?? '').replace(/[^\d.]/g, '');
      const i = s.indexOf('.');
      if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '').slice(0, 2);
      return s.slice(0, 9);
    }
  };
  F.mascaras = MASCARAS;
  F.digitos = digitos;

  function luhn(num) {
    let suma = 0, doble = false;
    for (let i = num.length - 1; i >= 0; i--) {
      let n = Number(num[i]);
      if (doble) { n *= 2; if (n > 9) n -= 9; }
      suma += n; doble = !doble;
    }
    return suma % 10 === 0;
  }
  F.luhn = luhn;

  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const fechaValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00'));
  function errorFechaNacimiento(v) {
    if (!v) return 'Obligatorio';
    if (!fechaValida(v) || v < '1900-01-01') return 'Fecha no válida';
    return v > PSM.hoy() ? 'No puede ser una fecha futura' : '';
  }
  F.errorFechaNacimiento = errorFechaNacimiento;

  F.nombreUsuario = (id) => (id && F.usuarios.get(id)?.nombre) || '';
  F.esAdmin = () => typeof datosUsuario !== 'undefined' && datosUsuario?.rol === 'admin_general';
  F.puedeEditar = () => PSM.puede('psm_editar');

  // Fecha y hora en Bogotá (zona del CRM) para los campos datetime-local
  const ZONA = 'America/Bogota';
  F.aLocal = (iso) => {
    const f = new Date(iso);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(f).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  F.deLocal = (v) => new Date(`${v}:00-05:00`).toISOString();   // Bogotá no tiene horario de verano
  const fechaHoraBogota = (iso) => {
    if (!iso) return '';
    const t = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
    return t.replace(',', ' ·').replace(/\s?a\.\s?m\./, ' am').replace(/\s?p\.\s?m\./, ' pm');
  };
  F.fechaHora = fechaHoraBogota;

  function opciones(select, lista, { vacio = null, valor = (x) => x, etiqueta = (x) => x } = {}) {
    select.innerHTML = (vacio !== null ? `<option value="">${esc(vacio)}</option>` : '') +
      lista.map((x) => `<option value="${esc(valor(x))}">${esc(etiqueta(x))}</option>`).join('');
  }
  F.opciones = opciones;

  function errorCampo(el, msg) {
    const c = el.closest('.psm-campo');
    if (!c) return;
    c.classList.toggle('invalido', !!msg);
    const s = c.querySelector(':scope > .psm-error');
    if (s) s.textContent = msg || '';
  }
  F.errorCampo = errorCampo;

  // ------------------------------------------------------------------ Indicador de guardado
  let pendientes = 0;
  let ultimoError = false;
  function indicador() {
    const el = $('fGuardado');
    const [estado, icono, texto] = pendientes ? ['guardando', 'cloud_sync', 'Guardando...']
      : ultimoError ? ['error', 'cloud_off', 'No se guardó el último cambio'] : ['ok', 'cloud_done', 'Todos los cambios guardados'];
    el.dataset.estado = estado;
    el.innerHTML = `<span class="material-symbols-rounded">${icono}</span><span>${texto}</span>`;
  }
  F.guardando = async (fn) => {
    pendientes++; indicador();
    try { const r = await fn(); ultimoError = false; return r; }
    catch (e) { ultimoError = true; throw e; }
    finally { pendientes--; indicador(); }
  };
  function lanzar(error) { throw Object.assign(new Error(PSM.mensajeError(error)), { original: error }); }
  F.lanzar = lanzar;

  // Actualiza una fila y comprueba que de verdad se guardó (RLS devuelve 0 filas sin error)
  F.actualizar = (tabla, id, cambios) => F.guardando(async () => {
    const { data, error } = await sb().from(tabla).update(cambios).eq('id', id).select('id');
    if (error) lanzar(error);
    if (!data || !data.length) throw new Error('No tiene permiso para esta acción');
    return data[0];
  });
  F.rpc = (nombre, params) => F.guardando(() => PSM.rpc(nombre, params));

  // ------------------------------------------------------------------ Modales
  let focoAnterior = null;
  F.abrirModal = (id) => {
    focoAnterior = document.activeElement;
    const m = $(id);
    m.hidden = false;
    setTimeout(() => (m.querySelector('input:not([type=hidden]):not([disabled]), select, textarea') || m.querySelector('.psm-btn-primario'))?.focus(), 30);
  };
  F.cerrarModal = (id) => {
    const m = $(id);
    if (m.hidden) return;
    m.hidden = true;
    PSM.ocultarSensibles(m);
    m.dispatchEvent(new Event('psm-cerrado'));
    focoAnterior?.focus?.();
  };

  // Confirmación genérica: resuelve { motivo } o null si se cancela
  F.confirmar = ({ titulo, texto, boton = 'Confirmar', peligro = false, motivo = null }) => new Promise((resolver) => {
    $('fConfirmarTitulo').textContent = titulo;
    $('fConfirmarTexto').textContent = texto || '';
    $('fConfirmarTexto').hidden = !texto;
    const b = $('fConfirmarBoton');
    b.textContent = boton;
    b.classList.toggle('psm-btn-rojo', peligro);
    $('fConfirmarCampo').hidden = !motivo;
    $('fConfirmarMotivo').value = '';
    if (motivo) $('fConfirmarEtiqueta').textContent = motivo.etiqueta || 'Motivo';
    const form = $('fFormConfirmar');
    const modal = $('fModalConfirmar');
    let listo = false;
    const alEnviar = (ev) => {
      ev.preventDefault();
      const m = $('fConfirmarMotivo').value.trim();
      if (motivo?.obligatorio && !m) { $('fConfirmarMotivo').focus(); return; }
      listo = true;
      F.cerrarModal('fModalConfirmar');
      resolver({ motivo: m });
    };
    const alCerrar = () => {
      form.removeEventListener('submit', alEnviar);
      modal.removeEventListener('psm-cerrado', alCerrar);
      if (!listo) resolver(null);
    };
    form.addEventListener('submit', alEnviar);
    modal.addEventListener('psm-cerrado', alCerrar);
    F.abrirModal('fModalConfirmar');
  });

  // ------------------------------------------------------------------ Carga
  async function cargarUsuarios() {
    const { data, error } = await sb().from('usuarios').select('id, nombre, activo, rol, portales').order('nombre');
    if (error) throw error;
    F.usuarios = new Map((data || []).map((u) => [u.id, u]));
  }
  F.usuariosActivos = (portal) => [...F.usuarios.values()].filter((u) => u.activo && ROLES_OPERADOR.includes(u.rol)
    && (!portal || (u.portales || []).includes(portal)));

  async function cargarPoliza() {
    const { data: p, error } = await sb().from('psm_polizas').select(COLS_POLIZA).eq('id', F.id).maybeSingle();
    if (error) throw error;
    if (!p) return false;
    const { data: c, error: e2 } = await sb().from('psm_clientes').select(COLS_CLIENTE).eq('id', p.cliente_id).maybeSingle();
    if (e2) throw e2;
    F.poliza = p;
    F.cliente = c || {};
    return true;
  }
  F.recargarPoliza = async () => { await cargarPoliza(); pintarCabecera(); };

  async function cargarPlanes() {
    const { data, error } = await sb().from('psm_planes').select('id, codigo, anio, nombre, red, activo, orden').order('anio').order('orden');
    if (error) throw error;
    F.planes = data || [];
  }

  async function cargarDependientes() {
    const { data, error } = await sb().from('psm_dependientes').select(COLS_DEP).eq('poliza_id', F.id).order('created_at');
    if (error) throw error;
    F.deps = data || [];
    pintarCuenta('dependientes', F.deps.length);
  }

  async function contar(tabla, filtro) {
    let q = sb().from(tabla).select('id', { count: 'exact', head: true });
    q = filtro(q);
    const { count, error } = await q;
    return error ? null : count;
  }
  function pintarCuenta(tab, n) {
    const el = document.querySelector(`[data-cuenta="${tab}"]`);
    if (el) { el.textContent = n === null || n === undefined ? '' : PSM.numero(n); el.hidden = !n; }
  }
  F.pintarCuenta = pintarCuenta;

  async function cargarCuentas() {
    const tareas = [contar('psm_notas', (q) => q.eq('poliza_id', F.id)).then((n) => pintarCuenta('notas', n))];
    if (PSM.puede('psm_ver_documentos')) {
      tareas.push(contar('psm_documentos', (q) => q.eq('poliza_id', F.id).is('eliminado_en', null).eq('estado_carga', 'completo'))
        .then((n) => pintarCuenta('documentos', n)));
    }
    if (PSM.puede('psm_ver_historial')) {
      tareas.push(contar('psm_historial', (q) => q.or(`poliza_id.eq.${F.id},cliente_id.eq.${F.cliente.id}`)).then((n) => pintarCuenta('historial', n)));
    }
    await Promise.all(tareas);
  }

  // ------------------------------------------------------------------ Cabecera
  function pintarCabecera() {
    const p = F.poliza, c = F.cliente;
    const nombre = PSM.nombreCompleto(c);
    $('fNombre').textContent = nombre;
    $('fMiga').textContent = nombre;
    document.title = `${nombre} · ${p.numero} - PSM Maxguard`;
    $('fNumero').innerHTML = `<span class="material-symbols-rounded">verified_user</span>${esc(p.numero)}`;
    $('fEstado').innerHTML = `<span class="psm-insignia ${esc(p.estado)}"><span class="material-symbols-rounded">${ICONO_ESTADO[p.estado] || 'circle'}</span>${esc(PSM.ESTADOS[p.estado] || p.estado)}</span>`;
    $('fArchivada').hidden = !p.archivado;
    $('fAplicantes').value = String(p.aplicantes);

    const archivar = $('fArchivar');
    const puedeArchivar = p.estado === 'cancelada' && PSM.puede('psm_editar') && PSM.puede('psm_archivar');
    archivar.hidden = !puedeArchivar;
    archivar.querySelector('span:last-child').textContent = p.archivado ? 'Desarchivar' : 'Archivar';
    archivar.querySelector('.material-symbols-rounded').textContent = p.archivado ? 'unarchive' : 'archive';
  }

  async function alArchivar() {
    const p = F.poliza;
    if (p.archivado) {
      const r = await F.confirmar({ titulo: 'Desarchivar póliza', texto: `${PSM.nombreCompleto(F.cliente)} · ${p.numero}`, boton: 'Desarchivar' });
      if (!r) return;
      try { await F.actualizar('psm_polizas', p.id, { archivado: false }); PSM.aviso('Póliza desarchivada'); }
      catch (e) { return PSM.error(e); }
    } else {
      const r = await F.confirmar({ titulo: 'Archivar póliza', texto: `${PSM.nombreCompleto(F.cliente)} · ${p.numero}`, boton: 'Archivar', motivo: { etiqueta: 'Motivo' } });
      if (!r) return;
      try { await F.actualizar('psm_polizas', p.id, { archivado: true, motivo_archivo: r.motivo || null }); PSM.aviso('Póliza archivada'); }
      catch (e) { return PSM.error(e); }
    }
    await F.recargarPoliza();
    if (F.cargados.has('seguimiento')) pintarEstado();
  }

  // ------------------------------------------------------------------ Pestañas
  const PESTANAS = ['general', 'dependientes', 'seguimiento', 'pago', 'documentos', 'notas', 'historial'];
  const CARGAS = {
    seguimiento: () => cargarSeguimiento(),
    pago: () => PSM.fichaPagos?.cargar(),
    documentos: () => PSM.fichaDocs?.cargar(),
    notas: () => cargarNotas(),
    historial: () => cargarHistorial(),
    dependientes: () => pintarDependientes()
  };

  function pestanaVisible(tab) {
    const b = document.querySelector(`[data-tab="${tab}"]`);
    return b && !b.hidden;
  }

  async function activar(tab, { url = true } = {}) {
    if (!PESTANAS.includes(tab) || !pestanaVisible(tab)) tab = 'general';
    document.querySelectorAll('#fPestanas [data-tab]').forEach((b) => {
      const sel = b.dataset.tab === tab;
      b.classList.toggle('activo', sel);
      b.setAttribute('aria-selected', String(sel));
      b.tabIndex = sel ? 0 : -1;
    });
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    if (url) history.replaceState(null, '', `${location.pathname}?id=${encodeURIComponent(F.id)}${tab === 'general' ? '' : '#' + tab}`);
    if (!F.cargados.has(tab) && CARGAS[tab]) {
      F.cargados.add(tab);
      try { await CARGAS[tab](); } catch (e) { F.cargados.delete(tab); PSM.error(e); }
    }
  }
  F.activar = activar;

  // ------------------------------------------------------------------ Información general
  async function portalesPermitidos() {
    if (F.esAdmin()) return PORTALES.slice();
    const propios = (typeof datosUsuario !== 'undefined' && Array.isArray(datosUsuario?.portales)) ? datosUsuario.portales : [];
    let completos = [];
    try { completos = (await PSM.rpc('mis_portales_completos')) || []; } catch (e) { /* sin carteras */ }
    const permitidos = new Set([...propios, ...completos]);
    return PORTALES.filter((p) => permitidos.has(p));
  }

  function llenarOperadores() {
    const portal = $('fPortal').value;
    const lista = F.usuariosActivos(portal);
    const actual = F.poliza.operador_id;
    if (actual && !lista.some((u) => u.id === actual)) lista.unshift({ id: actual, nombre: F.nombreUsuario(actual) || 'Usuario' });
    opciones($('fOperador'), lista, { valor: (u) => u.id, etiqueta: (u) => u.nombre });
    $('fOperador').value = actual || '';
  }

  function llenarPlanes(anio) {
    const plan = F.planes.find((x) => x.id === F.poliza.plan_id);
    const lista = F.planes.filter((x) => x.anio === anio && (x.activo || x.id === F.poliza.plan_id));
    opciones($('fPlan'), lista, { vacio: lista.some((x) => x.id === F.poliza.plan_id) ? null : 'Selecciona...', valor: (x) => x.id, etiqueta: (x) => x.nombre });
    $('fPlan').value = lista.some((x) => x.id === F.poliza.plan_id) ? String(F.poliza.plan_id) : '';
    $('fRed').value = plan && $('fPlan').value ? plan.red : '';
  }

  function valorCampo(fuente, col) {
    const v = fuente[col];
    if (col === 'prima_mensual') return v === null || v === undefined ? '' : Number(v).toFixed(2);
    return v === null || v === undefined ? '' : String(v);
  }

  async function prepararGeneral() {
    opciones($('fEstadoMigratorio'), MIGRATORIO);
    const permitidos = await portalesPermitidos();
    const portales = PORTALES.filter((p) => permitidos.includes(p) || p === F.poliza.portal);
    if (F.poliza.portal && !portales.includes(F.poliza.portal)) portales.push(F.poliza.portal);
    opciones($('fPortal'), portales);
    opciones($('fVentaPor'), (() => {
      const l = F.usuariosActivos();
      const v = F.poliza.venta_realizada_por_id;
      if (v && !l.some((u) => u.id === v)) l.unshift({ id: v, nombre: F.nombreUsuario(v) || 'Usuario' });
      return l;
    })(), { valor: (u) => u.id, etiqueta: (u) => u.nombre });
    const anios = [...new Set(F.planes.map((x) => x.anio))];
    opciones($('fAnio'), anios, { valor: String, etiqueta: String });
    if (F.poliza.agente_nombre && ![...$('fAgente').options].some((o) => o.value === F.poliza.agente_nombre)) {
      $('fAgente').insertAdjacentHTML('beforeend', `<option value="${esc(F.poliza.agente_nombre)}">${esc(F.poliza.agente_nombre)}</option>`);
    }
    $('fFechaNacimiento').max = PSM.hoy();
    llenarGeneral();
    aplicarPermisosGeneral();
    pintarSensibles();
  }

  function llenarGeneral() {
    const p = F.poliza, c = F.cliente;
    $('fFechaRegistro').value = PSM.fecha(p.fecha_registro);
    $('fAplicantes').value = String(p.aplicantes);
    document.querySelectorAll('[data-panel="general"] [data-tabla][data-col]').forEach((el) => {
      const fuente = el.dataset.tabla === 'cliente' ? c : p;
      if (el.id === 'fOperador' || el.id === 'fPlan') return;
      el.value = valorCampo(fuente, el.dataset.col);
    });
    llenarOperadores();
    const plan = F.planes.find((x) => x.id === p.plan_id);
    if (plan) $('fAnio').value = String(plan.anio);
    llenarPlanes(plan ? plan.anio : Number($('fAnio').value));
    $('fTienePoBox').checked = !!c.tiene_po_box;
    $('fPoBox').hidden = !c.tiene_po_box;
    $('fPoBox').value = c.po_box || '';
    pintarEnlace();
  }

  function pintarEnlace() {
    const v = $('fEnlace').value.trim();
    const ok = /^https?:\/\/\S+\.\S+/i.test(v);
    $('fAbrirEnlace').hidden = !ok;
    if (ok) $('fAbrirEnlace').href = v; else $('fAbrirEnlace').removeAttribute('href');
  }

  function aplicarPermisosGeneral() {
    const editar = F.puedeEditar();
    document.querySelectorAll('[data-panel="general"] [data-tabla][data-col], #fTienePoBox, #fPoBox, #fAnio').forEach((el) => { el.disabled = !editar; });
    if (editar && !PSM.puede('reasignar_operador')) $('fOperador').disabled = true;
    if (!['pendiente', 'activa'].includes(F.poliza.estado)) { $('fPlan').disabled = true; $('fAnio').disabled = true; }
    if (!editar) document.querySelectorAll('[data-panel="general"] .req').forEach((r) => { r.hidden = true; });
  }

  // Valor que se guarda a partir del campo
  function leer(el) {
    const col = el.dataset.col;
    let v = el.value.trim();
    if (col === 'telefono1' || col === 'telefono2') v = MASCARAS.telefono(v);
    if (col === 'email') v = v.toLowerCase();
    if (col === 'prima_mensual') return v === '' ? null : Math.round(Number(v) * 100) / 100;
    if (col === 'plan_id') return v === '' ? null : Number(v);
    return v === '' ? null : v;
  }

  const OBLIGATORIOS = ['nombres', 'apellidos', 'email', 'telefono1', 'direccion', 'ciudad', 'condado', 'codigo_postal',
    'prima_mensual', 'fecha_inicio', 'plan_id', 'portal', 'operador_id', 'venta_realizada_por_id', 'genero', 'estado_migratorio', 'estado'];

  function validar(col, v) {
    if (OBLIGATORIOS.includes(col) && (v === null || v === '')) return 'Obligatorio';
    if (v === null) return '';
    switch (col) {
      case 'email': return EMAIL.test(v) ? '' : 'Correo no válido';
      case 'telefono1': case 'telefono2': return digitos(v).length === 10 ? '' : 'Debe tener 10 dígitos';
      case 'codigo_postal': return /^\d{5}$/.test(v) ? '' : 'Debe tener 5 dígitos';
      case 'fecha_nacimiento': return errorFechaNacimiento(v);
      case 'prima_mensual': return v > 0 && v < 100000 ? '' : 'Debe ser mayor que 0';
      case 'fecha_inicio': {
        if (!fechaValida(v)) return 'Fecha no válida';
        const fin = F.poliza.fecha_fin;
        return fin && fin < v ? 'Debe ser anterior a la fecha de fin' : '';
      }
      case 'fecha_fin': {
        if (!fechaValida(v)) return 'Fecha no válida';
        return v < F.poliza.fecha_inicio ? 'Debe ser posterior al inicio' : '';
      }
      case 'fecha_efectividad': return fechaValida(v) ? '' : 'Fecha no válida';
      case 'enlace_portal': return /^https?:\/\/\S+\.\S+/i.test(v) ? '' : 'Enlace no válido';
      default: return '';
    }
  }

  const igual = (a, b) => (a ?? null) === (b ?? null) || (a !== null && b !== null && String(a) === String(b));

  // Los guardados van en fila para que no se crucen
  let cola = Promise.resolve();
  function enCola(fn) { cola = cola.then(fn, fn); return cola; }

  function guardarCampo(el) {
    return enCola(async () => {
      const tabla = el.dataset.tabla, col = el.dataset.col;
      const fuente = tabla === 'cliente' ? F.cliente : F.poliza;
      const valor = leer(el);
      const msg = validar(col, valor);
      errorCampo(el, msg);
      if (msg) return;
      if (igual(fuente[col], valor)) { el.value = valorCampo(fuente, col); return; }
      try {
        await F.actualizar(tabla === 'cliente' ? 'psm_clientes' : 'psm_polizas', fuente.id, { [col]: valor });
        fuente[col] = valor;
        el.value = valorCampo(fuente, col);
        despuesDeGuardar(col);
      } catch (e) {
        PSM.error(e);
        el.value = valorCampo(fuente, col);
        if (col === 'portal') llenarOperadores();
      }
    });
  }

  function despuesDeGuardar(col) {
    if (col === 'nombres' || col === 'apellidos') { pintarCabecera(); if (F.salud.length) pintarSalud(); }
    if (col === 'portal') llenarOperadores();
    if (col === 'plan_id') { const pl = F.planes.find((x) => x.id === F.poliza.plan_id); $('fRed').value = pl ? pl.red : ''; }
    if (['prima_mensual', 'fecha_inicio', 'fecha_fin'].includes(col)) PSM.fichaPagos?.alCambiarPoliza?.();
    if (col === 'enlace_portal') pintarEnlace();
  }

  function guardarPoBox() {
    return enCola(async () => {
      const tiene = $('fTienePoBox').checked;
      const valor = $('fPoBox').value.trim();
      if (tiene && !valor) { errorCampo($('fPoBox'), 'Obligatorio'); return; }
      errorCampo($('fPoBox'), '');
      const cambios = { tiene_po_box: tiene, po_box: tiene ? valor : null };
      if (cambios.tiene_po_box === !!F.cliente.tiene_po_box && igual(cambios.po_box, F.cliente.po_box)) return;
      try {
        await F.actualizar('psm_clientes', F.cliente.id, cambios);
        Object.assign(F.cliente, cambios);
      } catch (e) {
        PSM.error(e);
        $('fTienePoBox').checked = !!F.cliente.tiene_po_box;
        $('fPoBox').value = F.cliente.po_box || '';
        $('fPoBox').hidden = !F.cliente.tiene_po_box;
      }
    });
  }

  // ------------------------------------------------------------------ Datos sensibles
  const SENSIBLES = {
    ssn: { titulo: 'SSN', mascara: 'ssn', quitar: 'No tiene SSN' },
    documento_id: { titulo: 'ID / documento', quitar: 'Quitar el documento' },
    clave_seguridad: { titulo: 'Clave de seguridad', quitar: 'Quitar la clave' },
    ssn_dependiente: { titulo: 'SSN del dependiente', mascara: 'ssn', quitar: 'Sin SSN' }
  };

  function cajaSensible({ campo, id, ult4, vacio, alCambiar }) {
    const caja = document.createElement('div');
    caja.className = 'psm-sensible-caja';
    if (vacio) caja.innerHTML = `<span class="psm-sin-dato">${esc(vacio)}</span>`;
    else caja.appendChild(PSM.datoSensible({ campo, id, ult4 }));
    if (F.puedeEditar()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'psm-btn psm-btn-icono psm-btn-chico';
      b.title = `Cambiar ${SENSIBLES[campo].titulo}`;
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span class="material-symbols-rounded">edit</span>';
      b.addEventListener('click', () => abrirSensible(campo, id, alCambiar));
      caja.appendChild(b);
    }
    return caja;
  }
  F.cajaSensible = cajaSensible;

  function pintarSensibles() {
    const c = F.cliente;
    const poner = (campo, caja) => {
      const cont = document.querySelector(`[data-sensible="${campo}"]`);
      PSM.ocultarSensibles(cont);
      cont.replaceChildren(caja);
    };
    poner('ssn', cajaSensible({ campo: 'ssn', id: c.id, ult4: c.ssn_ult4, vacio: c.tiene_ssn ? null : 'No tiene',
      alCambiar: (r, v) => { c.tiene_ssn = !!v; c.ssn_ult4 = r?.ult4 || null; pintarSensibles(); } }));
    poner('documento_id', cajaSensible({ campo: 'documento_id', id: c.id, ult4: c.documento_id_ult4, vacio: c.documento_id_ult4 ? null : 'Sin registrar',
      alCambiar: (r) => { c.documento_id_ult4 = r?.ult4 || null; pintarSensibles(); } }));
    poner('clave_seguridad', cajaSensible({ campo: 'clave_seguridad', id: F.poliza.id, ult4: null,
      alCambiar: () => pintarSensibles() }));
  }

  let sensibleActual = null;
  function abrirSensible(campo, id, alCambiar) {
    const d = SENSIBLES[campo];
    sensibleActual = { campo, id, alCambiar };
    $('fSensibleTitulo').textContent = `Cambiar ${d.titulo}`;
    $('fSensibleEtiqueta').textContent = d.titulo;
    const input = $('fSensibleValor');
    input.value = '';
    input.disabled = false;
    if (d.mascara) { input.dataset.mascara = d.mascara; input.placeholder = 'XXX-XX-XXXX'; }
    else { delete input.dataset.mascara; input.placeholder = ''; }
    $('fSensibleQuitar').checked = false;
    $('fSensibleQuitarTexto').textContent = d.quitar;
    errorCampo(input, '');
    F.abrirModal('fModalSensible');
  }

  async function guardarSensible(ev) {
    ev.preventDefault();
    const { campo, id, alCambiar } = sensibleActual || {};
    if (!campo) return;
    const input = $('fSensibleValor');
    const quitar = $('fSensibleQuitar').checked;
    const valor = quitar ? '' : input.value.trim();
    if (!quitar) {
      if (!valor) return errorCampo(input, 'Obligatorio');
      if (SENSIBLES[campo].mascara === 'ssn' && digitos(valor).length !== 9) return errorCampo(input, 'Formato XXX-XX-XXXX');
    }
    try {
      const r = await F.rpc('psm_guardar_dato', { p_campo: campo, p_id: id, p_valor: valor });
      F.cerrarModal('fModalSensible');
      input.value = '';
      alCambiar?.(r, valor);
      PSM.aviso('Dato actualizado');
    } catch (e) {
      errorCampo(input, e.message);
    }
  }

  // ------------------------------------------------------------------ Cuestionario de salud
  let saludEditando = null;   // copia de trabajo mientras se edita

  async function cargarSalud() {
    if (!PSM.puede('psm_ver_salud')) return;
    const { data, error } = await sb().from('psm_salud_respuestas')
      .select('id, respuesta, aplica_titular, dependiente_ids, detalle, respondido_por, respondido_en, pregunta:psm_salud_preguntas(numero, texto)')
      .eq('poliza_id', F.id);
    if (error) throw error;
    F.salud = (data || []).sort((a, b) => (a.pregunta?.numero || 0) - (b.pregunta?.numero || 0));
    pintarSalud();
  }

  function nombrePersona(clave) {
    if (clave === 'titular') return `${PSM.nombreCompleto(F.cliente)} (titular)`;
    const d = F.deps.find((x) => x.id === clave);
    return d ? `${PSM.nombreCompleto(d)} (${d.parentesco.toLowerCase()})` : null;
  }

  function pintarSalud() {
    const lista = $('fSalud');
    const si = F.salud.filter((r) => r.respuesta).length;
    const no = F.salud.length - si;
    const primero = F.salud.reduce((a, r) => (!a || r.respondido_en < a.respondido_en ? r : a), null);
    $('fSaludResumen').innerHTML = F.salud.length ? `
      ${primero ? `<span class="psm-salud-quien">Respondido el ${esc(PSM.fecha(primero.respondido_en))}${F.nombreUsuario(primero.respondido_por) ? ` por ${esc(F.nombreUsuario(primero.respondido_por))}` : ''}</span>` : ''}
      ${si ? `<span class="psm-insignia pendiente"><span class="material-symbols-rounded">warning</span>${si === 1 ? '1 respuesta Sí' : `${si} respuestas Sí`}</span>` : ''}
      <span class="psm-insignia suspendida">${no} No</span>` : '<span class="psm-salud-quien">Sin respuestas</span>';
    $('fSaludEditar').hidden = !PSM.puede('psm_editar_salud') || !F.salud.length || !!saludEditando;
    $('fSaludAcciones').hidden = !saludEditando;

    if (saludEditando) {
      lista.innerHTML = saludEditando.map((r, i) => {
        const chips = [['titular', r.aplica_titular]].concat(F.deps.map((d) => [d.id, r.dependiente_ids.includes(d.id)]));
        return `
        <li class="psm-pregunta ${r.respuesta ? 'respondida-si' : ''}" data-i="${i}">
          <div class="psm-pregunta-fila">
            <span class="psm-pregunta-num">${r.pregunta?.numero ?? ''}</span>
            <p>${esc(r.pregunta?.texto || '')}</p>
            <div class="psm-segmento" role="group" aria-label="Respuesta">
              <button type="button" data-resp="si" aria-pressed="${r.respuesta}">Sí</button>
              <button type="button" data-resp="no" aria-pressed="${!r.respuesta}">No</button>
            </div>
          </div>
          <div class="psm-pregunta-extra" ${r.respuesta ? '' : 'hidden'}>
            <div class="psm-quien">
              <span class="psm-quien-titulo">¿Quién?<span class="req">*</span></span>
              <div class="psm-chips-quien">${chips.map(([k, on]) => `<button type="button" class="psm-chip-quien" data-quien="${esc(k)}" aria-pressed="${on}">
                <span class="material-symbols-rounded">${on ? 'check_circle' : 'radio_button_unchecked'}</span>${esc(nombrePersona(k) || '')}</button>`).join('')}</div>
            </div>
            <div class="psm-campo"><label for="fSd${i}">Detalle de la condición</label>
              <textarea id="fSd${i}" class="psm-textarea" rows="2" maxlength="1000" data-detalle>${esc(r.detalle || '')}</textarea></div>
          </div>
          <span class="psm-error"></span>
        </li>`;
      }).join('');
      return;
    }

    lista.innerHTML = F.salud.map((r) => {
      const personas = (r.aplica_titular ? ['titular'] : []).concat(r.dependiente_ids || []).map(nombrePersona).filter(Boolean);
      return `
      <li class="psm-salud-fila ${r.respuesta ? 'si' : ''}">
        <span class="psm-pregunta-num">${r.pregunta?.numero ?? ''}</span>
        <div class="psm-salud-texto">
          <p>${esc(r.pregunta?.texto || '')}</p>
          ${r.respuesta ? `<p class="psm-salud-persona"><span class="material-symbols-rounded">person</span>${esc(personas.join(', '))}${r.detalle ? ` · ${esc(r.detalle)}` : ''}</p>` : ''}
        </div>
        ${r.respuesta ? '<span class="psm-insignia pendiente"><span class="material-symbols-rounded">warning</span>Sí</span>' : '<span class="psm-insignia suspendida">No</span>'}
      </li>`;
    }).join('');
  }

  function editarSalud() {
    saludEditando = F.salud.map((r) => ({ ...r, dependiente_ids: [...(r.dependiente_ids || [])].filter((id) => F.deps.some((d) => d.id === id)) }));
    const sec = document.querySelector('[data-seccion="salud"]');
    abrirSeccion(sec, true);
    pintarSalud();
  }

  async function guardarSalud() {
    const filas = [...$('fSalud').querySelectorAll('.psm-pregunta')];
    let error = null;
    saludEditando.forEach((r, i) => {
      r.detalle = filas[i].querySelector('[data-detalle]')?.value.trim() || null;
      const falta = r.respuesta && !r.aplica_titular && r.dependiente_ids.length === 0;
      filas[i].classList.toggle('invalido', falta);
      filas[i].querySelector(':scope > .psm-error').textContent = falta ? 'Indica quién tiene la condición' : '';
      if (falta && !error) error = filas[i];
    });
    if (error) { error.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }

    const cambios = saludEditando.map((r) => {
      const o = F.salud.find((x) => x.id === r.id);
      const nuevo = r.respuesta
        ? { respuesta: true, aplica_titular: r.aplica_titular, dependiente_ids: r.dependiente_ids, detalle: r.detalle }
        : { respuesta: false, aplica_titular: false, dependiente_ids: [], detalle: null };
      const igualA = o.respuesta === nuevo.respuesta && o.aplica_titular === nuevo.aplica_titular && (o.detalle || null) === nuevo.detalle
        && JSON.stringify([...(o.dependiente_ids || [])].sort()) === JSON.stringify([...nuevo.dependiente_ids].sort());
      return igualA ? null : [r.id, nuevo];
    }).filter(Boolean);

    const boton = $('fSaludGuardar');
    boton.disabled = true;
    try {
      for (const [id, nuevo] of cambios) await F.actualizar('psm_salud_respuestas', id, nuevo);
      saludEditando = null;
      await cargarSalud();
      if (cambios.length) PSM.aviso('Cuestionario actualizado');
    } catch (e) {
      PSM.error(e);
    } finally {
      boton.disabled = false;
    }
  }

  // ------------------------------------------------------------------ Secciones
  function abrirSeccion(sec, abrir) {
    sec.classList.toggle('abierto', abrir);
    sec.querySelector('.psm-paso-cabecera').setAttribute('aria-expanded', String(abrir));
  }

  // ------------------------------------------------------------------ Dependientes
  function selectHTML(lista, valor, attrs, vacio = 'Selecciona...') {
    return `<select class="psm-select" ${attrs}>${vacio !== null ? `<option value="">${esc(vacio)}</option>` : ''}${lista.map((x) =>
      `<option value="${esc(x)}" ${x === valor ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  }

  function tarjetaDependiente(d, i) {
    const nuevo = !d.id;
    const dis = F.puedeEditar() ? '' : 'disabled';
    const clave = d.id || 'nuevo';
    return `
      <div class="psm-dependiente ${nuevo ? 'nuevo' : ''}" data-dep="${esc(clave)}">
        <div class="psm-dependiente-cabecera">
          <span class="psm-avatar c${(i % 6) + 1}">${esc(((d.nombres || '?')[0] + (d.apellidos || '')[0] || '').toUpperCase())}</span>
          <strong class="psm-dependiente-titulo">${nuevo ? 'Nuevo dependiente' : esc(PSM.nombreCompleto(d))}</strong>
          ${!nuevo ? `<span class="psm-insignia ${d.aplica ? 'activa' : 'suspendida'}">${d.aplica ? 'Aplica' : 'No aplica'}</span>` : ''}
          ${!nuevo && F.puedeEditar() ? `<button type="button" class="psm-btn psm-btn-icono psm-btn-peligro" data-quitar-dep aria-label="Eliminar dependiente" title="Eliminar dependiente"><span class="material-symbols-rounded">delete</span></button>` : ''}
        </div>
        <div class="psm-rejilla">
          <div class="psm-campo"><label>Nombres<span class="req">*</span></label>
            <input type="text" class="psm-input" data-dcol="nombres" maxlength="80" value="${esc(d.nombres || '')}" ${dis}><span class="psm-error"></span></div>
          <div class="psm-campo"><label>Apellidos<span class="req">*</span></label>
            <input type="text" class="psm-input" data-dcol="apellidos" maxlength="80" value="${esc(d.apellidos || '')}" ${dis}><span class="psm-error"></span></div>
          <div class="psm-campo"><label>Parentesco<span class="req">*</span></label>
            ${selectHTML(PARENTESCOS, d.parentesco, `data-dcol="parentesco" ${dis}`, nuevo ? 'Selecciona...' : null)}<span class="psm-error"></span></div>
          <div class="psm-campo"><label>Fecha de nacimiento<span class="req">*</span></label>
            <input type="date" class="psm-input" data-dcol="fecha_nacimiento" max="${PSM.hoy()}" value="${esc(d.fecha_nacimiento || '')}" ${dis}><span class="psm-error"></span></div>
          <div class="psm-campo"><label>Género<span class="req">*</span></label>
            ${selectHTML(['Masculino', 'Femenino'], d.genero, `data-dcol="genero" ${dis}`, nuevo ? 'Selecciona...' : null)}<span class="psm-error"></span></div>
          <div class="psm-campo"><label>Estado migratorio</label>
            ${selectHTML(MIGRATORIO, d.estado_migratorio, `data-dcol="estado_migratorio" ${dis}`, 'Sin definir')}</div>
          <div class="psm-campo"><label>SSN</label>
            ${nuevo ? `<input type="text" class="psm-input" data-dnuevo-ssn data-mascara="ssn" placeholder="XXX-XX-XXXX" autocomplete="off"><span class="psm-error"></span>`
                    : '<div class="psm-sensible-campo" data-dep-ssn></div>'}</div>
          <div class="psm-campo"><label>¿Aplica?<span class="req">*</span></label>
            ${selectHTML(['Sí', 'No'], d.aplica === true ? 'Sí' : d.aplica === false ? 'No' : '', `data-dcol="aplica" ${dis}`, nuevo ? 'Selecciona...' : null)}<span class="psm-error"></span></div>
        </div>
        ${nuevo ? `<div class="psm-dependiente-pie">
          <button type="button" class="psm-btn" data-cancelar-dep>Cancelar</button>
          <button type="button" class="psm-btn psm-btn-primario" data-guardar-dep><span class="material-symbols-rounded">save</span>Guardar dependiente</button>
        </div>` : ''}
      </div>`;
  }

  function pintarDependientes() {
    const cont = $('fDependientes');
    PSM.ocultarSensibles(cont);
    cont.innerHTML = F.deps.map(tarjetaDependiente).join('');
    cont.querySelectorAll('[data-dep-ssn]').forEach((caja) => {
      const id = caja.closest('[data-dep]').dataset.dep;
      const d = F.deps.find((x) => x.id === id);
      caja.replaceChildren(cajaSensible({ campo: 'ssn_dependiente', id, ult4: d.ssn_ult4, vacio: d.ssn_ult4 ? null : 'Sin registrar',
        alCambiar: (r) => { d.ssn_ult4 = r?.ult4 || null; pintarDependientes(); } }));
    });
    $('fDepVacio').hidden = F.deps.length > 0;
    $('fAgregarDep').hidden = !F.puedeEditar();
    pintarCuenta('dependientes', F.deps.length);
  }

  function leerDep(el) {
    const col = el.dataset.dcol;
    const v = el.value.trim();
    if (col === 'aplica') return v === '' ? null : v === 'Sí';
    return v === '' ? null : v;
  }
  function validarDep(col, v) {
    if (col === 'estado_migratorio') return '';
    if (v === null || v === '') return 'Obligatorio';
    if (col === 'fecha_nacimiento') return errorFechaNacimiento(v);
    return '';
  }

  function guardarCampoDep(el) {
    return enCola(async () => {
      const tarjeta = el.closest('[data-dep]');
      const d = F.deps.find((x) => x.id === tarjeta.dataset.dep);
      if (!d) return;
      const col = el.dataset.dcol;
      const v = leerDep(el);
      const msg = validarDep(col, v);
      errorCampo(el, msg);
      if (msg || igual(d[col], v)) return;
      try {
        await F.actualizar('psm_dependientes', d.id, { [col]: v });
        d[col] = v;
        if (col === 'aplica') { await F.recargarPoliza(); pintarDependientes(); }
        if (col === 'nombres' || col === 'apellidos') {
          tarjeta.querySelector('.psm-dependiente-titulo').textContent = PSM.nombreCompleto(d);
          if (F.salud.length) pintarSalud();
        }
      } catch (e) {
        PSM.error(e);
        el.value = col === 'aplica' ? (d.aplica ? 'Sí' : 'No') : (d[col] ?? '');
      }
    });
  }

  function agregarDependiente() {
    if (document.querySelector('.psm-dependiente.nuevo')) return document.querySelector('.psm-dependiente.nuevo [data-dcol="nombres"]').focus();
    $('fDependientes').insertAdjacentHTML('beforeend', tarjetaDependiente({}, F.deps.length));
    $('fDepVacio').hidden = true;
    const t = document.querySelector('.psm-dependiente.nuevo');
    t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    t.querySelector('[data-dcol="nombres"]').focus();
  }

  async function guardarNuevoDep(t) {
    const datos = { poliza_id: F.id };
    let error = false;
    t.querySelectorAll('[data-dcol]').forEach((el) => {
      const v = leerDep(el);
      const msg = validarDep(el.dataset.dcol, v);
      errorCampo(el, msg);
      if (msg) error = true;
      datos[el.dataset.dcol] = v;
    });
    const ssnEl = t.querySelector('[data-dnuevo-ssn]');
    const ssn = ssnEl.value.trim();
    if (ssn && digitos(ssn).length !== 9) { errorCampo(ssnEl, 'Formato XXX-XX-XXXX'); error = true; } else errorCampo(ssnEl, '');
    if (error) return;
    const boton = t.querySelector('[data-guardar-dep]');
    boton.disabled = true;
    try {
      const nuevo = await F.guardando(async () => {
        const { data, error: e } = await sb().from('psm_dependientes').insert(datos).select('id').single();
        if (e) lanzar(e);
        return data;
      });
      if (ssn) {
        try { await F.rpc('psm_guardar_dato', { p_campo: 'ssn_dependiente', p_id: nuevo.id, p_valor: ssn }); }
        catch (e) { PSM.error(`Dependiente guardado, pero el SSN no: ${e.message}`); }
      }
      await Promise.all([cargarDependientes(), F.recargarPoliza()]);
      pintarDependientes();
      if (F.salud.length) pintarSalud();
      PSM.aviso('Dependiente agregado');
    } catch (e) {
      PSM.error(e);
      boton.disabled = false;
    }
  }

  async function eliminarDependiente(id) {
    const d = F.deps.find((x) => x.id === id);
    // Si es la única persona de una respuesta Sí, primero hay que cambiar esa respuesta
    const bloquea = F.salud.filter((r) => r.respuesta && !r.aplica_titular && (r.dependiente_ids || []).length === 1 && r.dependiente_ids[0] === id);
    if (bloquea.length) {
      return PSM.error(`Primero cambia la respuesta ${bloquea.map((r) => r.pregunta?.numero).join(', ')} del cuestionario de salud`);
    }
    const r = await F.confirmar({ titulo: 'Eliminar dependiente', texto: PSM.nombreCompleto(d), boton: 'Eliminar', peligro: true });
    if (!r) return;
    try {
      await F.guardando(async () => {
        const { data, error } = await sb().from('psm_dependientes').delete().eq('id', id).select('id');
        if (error) lanzar(error);
        if (!data || !data.length) throw new Error('No tiene permiso para esta acción');
      });
      // Se quita de las respuestas de salud que lo mencionan
      for (const s of F.salud.filter((x) => (x.dependiente_ids || []).includes(id))) {
        try { await F.actualizar('psm_salud_respuestas', s.id, { dependiente_ids: s.dependiente_ids.filter((x) => x !== id) }); } catch (e) { /* sin permiso de salud */ }
      }
      await Promise.all([cargarDependientes(), F.recargarPoliza(), cargarSalud()]);
      pintarDependientes();
      PSM.aviso('Dependiente eliminado');
    } catch (e) {
      PSM.error(e);
    }
  }

  // ------------------------------------------------------------------ Estado y seguimiento
  let seguimientos = [];
  let lineaEstados = [];

  function destinosEstado() {
    const p = F.poliza;
    if (!F.puedeEditar()) return [];
    if (p.estado === 'recuperada') return PSM.puede('psm_aprobar_recuperacion') ? TRANSICIONES.recuperada : [];
    if (!PSM.puede('psm_cambiar_estado')) return [];
    return TRANSICIONES[p.estado] || [];
  }

  async function cargarSeguimiento() {
    const tareas = [cargarSeguimientos()];
    if (PSM.puede('psm_ver_historial')) {
      tareas.push(sb().from('psm_historial').select('id, accion, campo, valor_anterior, valor_nuevo, usuario_nombre, created_at')
        .eq('poliza_id', F.id).eq('tabla', 'psm_polizas').or('campo.eq.estado,accion.eq.crear').order('created_at', { ascending: false }).limit(50)
        .then(({ data }) => { lineaEstados = data || []; }));
    }
    await Promise.all(tareas);
    pintarEstado();
  }

  async function cargarSeguimientos() {
    const { data, error } = await sb().from('psm_seguimientos')
      .select('id, fecha, responsable_id, canal, motivo, detalle, estado, creado_por, created_at')
      .eq('poliza_id', F.id).order('fecha', { ascending: false });
    if (error) throw error;
    seguimientos = data || [];
    pintarSeguimientos();
  }

  function pintarEstado() {
    const p = F.poliza;
    const motivo = p.estado_motivo ? `${PSM.MOTIVOS_ESTADO[p.estado_motivo] || p.estado_motivo}${p.estado_motivo_detalle ? ` · ${p.estado_motivo_detalle}` : ''}` : '';
    $('fEstadoActual').innerHTML = `
      <div class="psm-estado-grande ${esc(p.estado)}">
        <span class="material-symbols-rounded">${ICONO_ESTADO[p.estado] || 'circle'}</span>
        <div><strong>${esc(PSM.ESTADOS[p.estado] || p.estado)}</strong><span>Desde ${esc(PSM.fecha(p.estado_desde))}</span></div>
      </div>
      ${motivo ? `<div class="psm-dato-fila"><span>Motivo</span><strong>${esc(motivo)}</strong></div>` : ''}
      ${p.estado === 'recuperada' ? `<div class="psm-aviso-linea morado"><span class="material-symbols-rounded">hourglass_top</span>Recuperación solicitada el ${esc(PSM.fecha(p.recuperacion_solicitada_en))}, pendiente de aprobación</div>` : ''}
      ${p.archivado ? `<div class="psm-aviso-linea"><span class="material-symbols-rounded">inventory_2</span>Archivada el ${esc(PSM.fecha(p.archivado_en))}${p.motivo_archivo ? ` · ${esc(p.motivo_archivo)}` : ''}</div>` : ''}`;

    const destinos = destinosEstado();
    $('fEstadoAcciones').innerHTML = destinos.map(([v, t]) =>
      `<button type="button" class="psm-btn psm-btn-estado ${esc(v)}" data-destino="${esc(v)}"><span class="material-symbols-rounded">${ICONO_ESTADO[v]}</span>${esc(t)}</button>`).join('');
    $('fEstadoAcciones').hidden = !destinos.length;

    const linea = $('fEstadoLinea');
    linea.hidden = !PSM.puede('psm_ver_historial') || !lineaEstados.length;
    linea.innerHTML = `<h3>Cambios de estado</h3><ol>${lineaEstados.map((h) => {
      const txt = h.accion === 'crear' ? 'Registro creado (Pendiente)'
        : `${esc(PSM.ESTADOS[h.valor_anterior] || h.valor_anterior || '')} → ${esc(PSM.ESTADOS[h.valor_nuevo] || h.valor_nuevo || '')}`;
      return `<li><strong>${h.accion === 'crear' ? esc(txt) : txt}</strong><span>${esc(PSM.fecha(h.created_at))}${h.usuario_nombre ? ` · ${esc(h.usuario_nombre)}` : ''}</span></li>`;
    }).join('')}</ol>`;
  }

  function puedeTocarSeg(s, accion) {
    const yo = PSM.usuarioId();
    if (PSM.puede('psm_editar_eliminar_seguimientos')) return true;
    if (accion === 'eliminar') return s.creado_por === yo;
    return s.creado_por === yo || s.responsable_id === yo;
  }

  function pintarSeguimientos() {
    $('fNuevoSeg').hidden = !PSM.puede('psm_crear_seguimientos');
    const ahora = new Date().toISOString();
    $('fSeguimientos').innerHTML = seguimientos.length ? seguimientos.map((s) => {
      const vencido = s.estado === 'programado' && s.fecha < ahora;
      return `
      <tr data-seg="${esc(s.id)}">
        <td class="psm-col-fecha">${esc(fechaHoraBogota(s.fecha)).replace(' · ', '<br><small>')}</small>${vencido ? ' <span class="psm-insignia cancelada">Vencido</span>' : ''}</td>
        <td>${esc(F.nombreUsuario(s.responsable_id))}</td>
        <td>${esc(s.canal)}</td>
        <td>${esc(PSM.SEGUIMIENTO_MOTIVOS[s.motivo] || s.motivo)}</td>
        <td class="psm-col-detalle">${esc(s.detalle || '')}</td>
        <td>${PSM.insigniaSeguimiento(s.estado)}</td>
        <td class="psm-acciones-fila">
          ${s.estado === 'programado' && puedeTocarSeg(s, 'editar') ? `<button type="button" class="psm-btn psm-btn-icono" data-seg-accion="completar" title="Marcar completado" aria-label="Marcar completado"><span class="material-symbols-rounded">task_alt</span></button>` : ''}
          ${puedeTocarSeg(s, 'editar') ? `<button type="button" class="psm-btn psm-btn-icono" data-seg-accion="editar" title="Editar" aria-label="Editar seguimiento"><span class="material-symbols-rounded">edit</span></button>` : ''}
          ${puedeTocarSeg(s, 'eliminar') ? `<button type="button" class="psm-btn psm-btn-icono psm-btn-peligro" data-seg-accion="eliminar" title="Eliminar" aria-label="Eliminar seguimiento"><span class="material-symbols-rounded">delete</span></button>` : ''}
        </td>
      </tr>`;
    }).join('') : '<tr><td colspan="7" class="psm-vacio-celda">Sin seguimientos</td></tr>';

    const prox = seguimientos.filter((s) => s.estado === 'programado').sort((a, b) => (a.fecha < b.fecha ? -1 : 1))[0];
    if (!prox) { $('fProximo').innerHTML = '<div class="psm-vacio psm-vacio-chico"><span class="material-symbols-rounded">event_available</span>Sin seguimientos programados</div>'; return; }
    const local = F.aLocal(prox.fecha);
    const [a, m, d] = local.slice(0, 10).split('-');
    $('fProximo').innerHTML = `
      <div class="psm-proximo ${prox.fecha < ahora ? 'vencido' : ''}">
        <div class="psm-proximo-dia"><strong>${Number(d)}</strong><span>${esc(PSM.mesCorto(`${a}-${m}-15`).toUpperCase())}</span></div>
        <div><strong>${esc(PSM.SEGUIMIENTO_MOTIVOS[prox.motivo] || prox.motivo)}</strong>
          <span>${esc(fechaHoraBogota(prox.fecha).split(' · ')[1] || '')} · ${esc(F.nombreUsuario(prox.responsable_id))} · ${esc(prox.canal)}</span>
          ${prox.detalle ? `<span>${esc(prox.detalle)}</span>` : ''}</div>
      </div>`;
  }

  // Cambio de estado
  let destinoActual = null;
  function abrirCambioEstado(destino) {
    destinoActual = destino;
    const p = F.poliza;
    const conMotivo = ['suspendida', 'cancelada'].includes(destino);
    $('fEstadoTitulo').textContent = (TRANSICIONES[p.estado].find(([v]) => v === destino) || [, 'Cambiar estado'])[1];
    $('fEstadoCambio').innerHTML = `${PSM.insigniaEstado(p.estado)}<span class="material-symbols-rounded">arrow_forward</span>${PSM.insigniaEstado(destino)}`;
    $('fCampoMotivo').hidden = !conMotivo;
    $('fMotivo').value = '';
    $('fMotivoDetalle').value = '';
    actualizarCamposEstado();
    errorCampo($('fMotivo'), '');
    errorCampo($('fMotivoDetalle'), '');
    F.abrirModal('fModalEstado');
  }
  function actualizarCamposEstado() {
    const conMotivo = ['suspendida', 'cancelada'].includes(destinoActual);
    $('fCampoDetalle').hidden = !conMotivo;
    $('fDetalleReq').hidden = $('fMotivo').value !== 'otro';
  }
  async function guardarEstado(ev) {
    ev.preventDefault();
    const conMotivo = ['suspendida', 'cancelada'].includes(destinoActual);
    const cambios = { estado: destinoActual };
    if (conMotivo) {
      const motivo = $('fMotivo').value;
      const detalle = $('fMotivoDetalle').value.trim();
      errorCampo($('fMotivo'), motivo ? '' : 'Obligatorio');
      errorCampo($('fMotivoDetalle'), motivo === 'otro' && !detalle ? 'Obligatorio' : '');
      if (!motivo || (motivo === 'otro' && !detalle)) return;
      cambios.estado_motivo = motivo;
      cambios.estado_motivo_detalle = detalle || null;
    }
    const b = $('fEstadoGuardar');
    b.disabled = true;
    try {
      await F.actualizar('psm_polizas', F.id, cambios);
      F.cerrarModal('fModalEstado');
      await F.recargarPoliza();
      llenarGeneral();
      aplicarPermisosGeneral();
      await cargarSeguimiento();
      PSM.aviso(`Estado: ${PSM.ESTADOS[F.poliza.estado]}`);
    } catch (e) {
      PSM.error(e);
    } finally {
      b.disabled = false;
    }
  }

  // Seguimientos
  let segActual = null;
  function abrirSeguimiento(s = null) {
    segActual = s;
    $('fSegTitulo').textContent = s ? 'Editar seguimiento' : 'Nuevo seguimiento';
    const lista = F.usuariosActivos();
    const resp = s ? s.responsable_id : PSM.usuarioId();
    if (resp && !lista.some((u) => u.id === resp)) lista.unshift({ id: resp, nombre: F.nombreUsuario(resp) || 'Usuario' });
    opciones($('fSegResponsable'), lista, { vacio: 'Selecciona...', valor: (u) => u.id, etiqueta: (u) => u.nombre });
    opciones($('fSegMotivo'), Object.keys(PSM.SEGUIMIENTO_MOTIVOS), { vacio: 'Selecciona...', etiqueta: (k) => PSM.SEGUIMIENTO_MOTIVOS[k] });
    opciones($('fSegEstado'), Object.keys(PSM.SEGUIMIENTO_ESTADOS), { etiqueta: (k) => PSM.SEGUIMIENTO_ESTADOS[k] });
    if (s) {
      $('fSegFecha').value = F.aLocal(s.fecha);
      if (s.canal && ![...$('fSegCanal').options].some((o) => o.value === s.canal)) $('fSegCanal').insertAdjacentHTML('beforeend', `<option value="${esc(s.canal)}">${esc(s.canal)}</option>`);
      $('fSegCanal').value = s.canal;
      $('fSegMotivo').value = s.motivo;
      $('fSegDetalle').value = s.detalle || '';
      $('fSegEstado').value = s.estado;
    } else {
      const manana = new Date(Date.now() + 86400000);
      $('fSegFecha').value = F.aLocal(manana.toISOString()).slice(0, 10) + 'T10:00';
      $('fSegCanal').value = 'Teléfono';
      $('fSegMotivo').value = '';
      $('fSegDetalle').value = '';
      $('fSegEstado').value = 'programado';
    }
    $('fSegResponsable').value = resp || '';
    ['fSegFecha', 'fSegResponsable', 'fSegCanal', 'fSegMotivo'].forEach((id) => errorCampo($(id), ''));
    F.abrirModal('fModalSeg');
  }

  async function guardarSeguimiento(ev) {
    ev.preventDefault();
    let ok = true;
    ['fSegFecha', 'fSegResponsable', 'fSegCanal', 'fSegMotivo'].forEach((id) => {
      const falta = !$(id).value;
      errorCampo($(id), falta ? 'Obligatorio' : '');
      if (falta) ok = false;
    });
    if (!ok) return;
    const datos = {
      fecha: F.deLocal($('fSegFecha').value), responsable_id: $('fSegResponsable').value, canal: $('fSegCanal').value,
      motivo: $('fSegMotivo').value, detalle: $('fSegDetalle').value.trim() || null, estado: $('fSegEstado').value
    };
    const b = $('fSegGuardar');
    b.disabled = true;
    try {
      if (segActual) await F.actualizar('psm_seguimientos', segActual.id, datos);
      else {
        await F.guardando(async () => {
          const { error } = await sb().from('psm_seguimientos').insert({ poliza_id: F.id, ...datos });
          if (error) lanzar(error);
        });
      }
      F.cerrarModal('fModalSeg');
      await cargarSeguimientos();
      PSM.aviso(segActual ? 'Seguimiento actualizado' : 'Seguimiento creado');
    } catch (e) {
      PSM.error(e);
    } finally {
      b.disabled = false;
    }
  }

  async function accionSeguimiento(accion, id) {
    const s = seguimientos.find((x) => x.id === id);
    if (!s) return;
    if (accion === 'editar') return abrirSeguimiento(s);
    try {
      if (accion === 'completar') {
        await F.actualizar('psm_seguimientos', id, { estado: 'completado' });
        PSM.aviso('Seguimiento completado');
      }
      if (accion === 'eliminar') {
        const r = await F.confirmar({ titulo: 'Eliminar seguimiento', texto: `${fechaHoraBogota(s.fecha)} · ${PSM.SEGUIMIENTO_MOTIVOS[s.motivo] || s.motivo}`, boton: 'Eliminar', peligro: true });
        if (!r) return;
        await F.guardando(async () => {
          const { data, error } = await sb().from('psm_seguimientos').delete().eq('id', id).select('id');
          if (error) lanzar(error);
          if (!data || !data.length) throw new Error('No tiene permiso para esta acción');
        });
        PSM.aviso('Seguimiento eliminado');
      }
      await cargarSeguimientos();
    } catch (e) {
      PSM.error(e);
    }
  }

  // ------------------------------------------------------------------ Notas
  let notas = [];
  async function cargarNotas() {
    const { data, error } = await sb().from('psm_notas').select('id, mensaje, fijada, autor_id, created_at, actualizado_en')
      .eq('poliza_id', F.id).order('fijada', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    notas = data || [];
    pintarNotas();
  }

  const iniciales = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

  function pintarNotas() {
    const yo = PSM.usuarioId();
    $('fNotas').innerHTML = notas.map((n, i) => {
      const propia = n.autor_id === yo || F.esAdmin();
      const autor = F.nombreUsuario(n.autor_id) || 'Usuario';
      const editada = n.actualizado_en && Math.abs(new Date(n.actualizado_en) - new Date(n.created_at)) > 60000;
      return `
      <article class="psm-nota ${n.fijada ? 'fijada' : ''}" data-nota="${esc(n.id)}">
        <span class="psm-avatar c${(i % 6) + 1}">${esc(iniciales(autor))}</span>
        <div class="psm-nota-cuerpo">
          <div class="psm-nota-cabecera">
            <strong>${esc(autor)}</strong>
            <span>${esc(fechaHoraBogota(n.created_at))}${editada ? ' · editada' : ''}</span>
            ${n.fijada ? '<span class="psm-insignia plan"><span class="material-symbols-rounded">push_pin</span>Fijada</span>' : ''}
            ${propia ? `<span class="psm-nota-acciones">
              <button type="button" class="psm-btn psm-btn-icono psm-btn-chico" data-nota-accion="fijar" title="${n.fijada ? 'Desfijar' : 'Fijar'}" aria-label="${n.fijada ? 'Desfijar' : 'Fijar'}"><span class="material-symbols-rounded">${n.fijada ? 'keep_off' : 'push_pin'}</span></button>
              <button type="button" class="psm-btn psm-btn-icono psm-btn-chico" data-nota-accion="editar" title="Editar" aria-label="Editar nota"><span class="material-symbols-rounded">edit</span></button>
              <button type="button" class="psm-btn psm-btn-icono psm-btn-chico psm-btn-peligro" data-nota-accion="eliminar" title="Eliminar" aria-label="Eliminar nota"><span class="material-symbols-rounded">delete</span></button>
            </span>` : ''}
          </div>
          <p class="psm-nota-texto">${esc(n.mensaje)}</p>
        </div>
      </article>`;
    }).join('');
    $('fNotasVacio').hidden = notas.length > 0;
    pintarCuenta('notas', notas.length);
  }

  async function agregarNota(ev) {
    ev.preventDefault();
    const mensaje = $('fNotaTexto').value.trim();
    if (!mensaje) return $('fNotaTexto').focus();
    const b = $('fNotaAgregar');
    b.disabled = true;
    try {
      await F.guardando(async () => {
        const { error } = await sb().from('psm_notas').insert({ poliza_id: F.id, mensaje, fijada: $('fNotaFijar').checked });
        if (error) lanzar(error);
      });
      $('fNotaTexto').value = '';
      $('fNotaFijar').checked = false;
      await cargarNotas();
    } catch (e) {
      PSM.error(e);
    } finally {
      b.disabled = false;
    }
  }

  async function accionNota(accion, id, art) {
    const n = notas.find((x) => x.id === id);
    if (!n) return;
    try {
      if (accion === 'fijar') { await F.actualizar('psm_notas', id, { fijada: !n.fijada }); return cargarNotas(); }
      if (accion === 'eliminar') {
        const r = await F.confirmar({ titulo: 'Eliminar nota', texto: n.mensaje.slice(0, 140), boton: 'Eliminar', peligro: true });
        if (!r) return;
        await F.guardando(async () => {
          const { data, error } = await sb().from('psm_notas').delete().eq('id', id).select('id');
          if (error) lanzar(error);
          if (!data || !data.length) throw new Error('No tiene permiso para esta acción');
        });
        return cargarNotas();
      }
      if (accion === 'editar') {
        const p = art.querySelector('.psm-nota-texto');
        p.outerHTML = `<div class="psm-nota-edicion"><textarea class="psm-textarea" rows="3" maxlength="2000">${esc(n.mensaje)}</textarea>
          <div class="psm-nota-nueva-pie"><button type="button" class="psm-btn" data-nota-accion="cancelar">Cancelar</button>
          <button type="button" class="psm-btn psm-btn-primario" data-nota-accion="guardar">Guardar</button></div></div>`;
        art.querySelector('textarea').focus();
      }
      if (accion === 'cancelar') return pintarNotas();
      if (accion === 'guardar') {
        const mensaje = art.querySelector('textarea').value.trim();
        if (!mensaje) return;
        await F.actualizar('psm_notas', id, { mensaje });
        return cargarNotas();
      }
    } catch (e) {
      PSM.error(e);
    }
  }

  // ------------------------------------------------------------------ Historial
  let historial = [];
  async function cargarHistorial() {
    const { data, error } = await sb().from('psm_historial')
      .select('id, tabla, accion, campo, valor_anterior, valor_nuevo, usuario_nombre, created_at')
      .or(`poliza_id.eq.${F.id},cliente_id.eq.${F.cliente.id}`).order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    historial = data || [];
    const campos = [...new Set(historial.map((h) => h.campo || '_registro'))];
    opciones($('fHisCampo'), campos.sort((a, b) => etiquetaCampo(a).localeCompare(etiquetaCampo(b))), { vacio: 'Todos los campos', etiqueta: etiquetaCampo });
    const usuarios = [...new Set(historial.map((h) => h.usuario_nombre || 'Sistema'))].sort();
    opciones($('fHisUsuario'), usuarios, { vacio: 'Todos los usuarios' });
    pintarHistorial();
  }

  const etiquetaCampo = (c) => (c === '_registro' ? 'Creación / eliminación' : CAMPOS[c] || c);

  function formatoValor(campo, v) {
    if (v === null || v === undefined || v === '') return '—';
    if (Array.isArray(v)) {
      if (campo === 'dependiente_ids') return v.map((id) => { const d = F.deps.find((x) => x.id === id); return d ? PSM.nombreCompleto(d) : '(eliminado)'; }).join(', ') || '—';
      return v.map((x) => formatoValor(null, x)).join(', ');
    }
    if (typeof v === 'object') {
      if (v.campo !== undefined) return `${etiquetaCampo(v.campo)}: ${formatoValor(v.campo, v.despues ?? v.antes)}`;
      return JSON.stringify(v);
    }
    if (typeof v === 'boolean') return v ? 'Sí' : 'No';
    const s = String(v);
    if (['operador_id', 'venta_realizada_por_id', 'responsable_id', 'registrado_por', 'autor_id'].includes(campo)) return F.nombreUsuario(s) || s;
    if (campo === 'plan_id') return F.planes.find((x) => String(x.id) === s)?.nombre || s;
    if (campo === 'estado' && PSM.ESTADOS[s]) return PSM.ESTADOS[s];
    if (campo === 'estado_motivo') return PSM.MOTIVOS_ESTADO[s] || s;
    if (campo === 'motivo') return PSM.SEGUIMIENTO_MOTIVOS[s] || s;
    if (campo === 'subtipo') return PSM.DOC_SUBTIPOS[s] || s;
    if (campo === 'prima_mensual' || campo === 'monto') return PSM.dinero(s);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return PSM.fecha(s);
    if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return fechaHoraBogota(s);
    if (campo === 'idioma') return s === 'es' ? 'Español' : s === 'en' ? 'Inglés' : s;
    return s;
  }

  function pintarHistorial() {
    const campo = $('fHisCampo').value, usuario = $('fHisUsuario').value;
    const desde = $('fHisDesde').value, hasta = $('fHisHasta').value;
    const filas = historial.filter((h) => {
      if (campo && (h.campo || '_registro') !== campo) return false;
      if (usuario && (h.usuario_nombre || 'Sistema') !== usuario) return false;
      const dia = F.aLocal(h.created_at).slice(0, 10);
      if (desde && dia < desde) return false;
      if (hasta && dia > hasta) return false;
      return true;
    });
    $('fHistorial').innerHTML = filas.length ? filas.slice(0, 500).map((h) => {
      const registro = !h.campo;
      const accion = h.accion === 'crear' ? 'Registro creado' : h.accion === 'eliminar' ? 'Registro eliminado' : etiquetaCampo(h.campo);
      const detalle = registro ? (h.valor_nuevo || h.valor_anterior || []) : null;
      return `
      <tr>
        <td class="psm-nowrap">${esc(fechaHoraBogota(h.created_at))}</td>
        <td>${esc(SECCIONES[h.tabla] || h.tabla)}</td>
        <td>${esc(accion)}</td>
        ${registro
          ? `<td colspan="2" class="psm-col-detalle">${esc(Array.isArray(detalle) ? detalle.slice(0, 6).map((x) => formatoValor(null, x)).join(' · ') + (detalle.length > 6 ? ' …' : '') : '')}</td>`
          : `<td class="psm-col-detalle">${esc(formatoValor(h.campo, h.valor_anterior))}</td><td class="psm-col-detalle">${esc(formatoValor(h.campo, h.valor_nuevo))}</td>`}
        <td>${esc(h.usuario_nombre || 'Sistema')}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="6" class="psm-vacio-celda">Sin cambios registrados</td></tr>';
  }

  // ------------------------------------------------------------------ Eventos
  function enlazar() {
    // Máscaras (también en los modales de pagos)
    document.addEventListener('input', (ev) => {
      const el = ev.target;
      const tipo = el?.dataset?.mascara;
      if (!tipo || !MASCARAS[tipo] || !el.closest('#psmFicha, .psm-modal')) return;
      const antes = el.value;
      const nuevo = MASCARAS[tipo](antes);
      if (nuevo !== antes) {
        const fin = el.selectionStart === antes.length;
        el.value = nuevo;
        if (fin) el.setSelectionRange(nuevo.length, nuevo.length);
      }
    });

    $('fPestanas').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-tab]');
      if (b) activar(b.dataset.tab);
    });
    $('fPestanas').addEventListener('keydown', (ev) => {
      if (!['ArrowRight', 'ArrowLeft'].includes(ev.key)) return;
      const tabs = [...document.querySelectorAll('#fPestanas [data-tab]:not([hidden])')];
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const sig = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      sig.focus();
      activar(sig.dataset.tab);
    });

    const general = document.querySelector('[data-panel="general"]');
    general.addEventListener('click', (ev) => {
      if (ev.target.closest('#fSaludEditar')) { ev.stopPropagation(); return editarSalud(); }
      const cab = ev.target.closest('.psm-paso-cabecera');
      if (cab && !ev.target.closest('button:not(.psm-paso-cabecera)')) {
        const sec = cab.closest('.psm-paso');
        return abrirSeccion(sec, !sec.classList.contains('abierto'));
      }
      if (!saludEditando) return;
      const resp = ev.target.closest('[data-resp]');
      if (resp) {
        const li = resp.closest('.psm-pregunta');
        const r = saludEditando[Number(li.dataset.i)];
        guardarDetalles();
        r.respuesta = resp.dataset.resp === 'si';
        if (r.respuesta && !r.aplica_titular && !r.dependiente_ids.length && !F.deps.length) r.aplica_titular = true;
        return pintarSalud();
      }
      const quien = ev.target.closest('[data-quien]');
      if (quien) {
        const li = quien.closest('.psm-pregunta');
        const r = saludEditando[Number(li.dataset.i)];
        guardarDetalles();
        const k = quien.dataset.quien;
        if (k === 'titular') r.aplica_titular = !r.aplica_titular;
        else r.dependiente_ids = r.dependiente_ids.includes(k) ? r.dependiente_ids.filter((x) => x !== k) : r.dependiente_ids.concat(k);
        pintarSalud();
      }
    });
    general.querySelector('.psm-salud-cabecera').addEventListener('keydown', (ev) => {
      if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === ev.currentTarget) { ev.preventDefault(); ev.currentTarget.click(); }
    });
    // Conserva lo escrito en los detalles al repintar el cuestionario
    function guardarDetalles() {
      $('fSalud').querySelectorAll('.psm-pregunta').forEach((li) => {
        const t = li.querySelector('[data-detalle]');
        if (t) saludEditando[Number(li.dataset.i)].detalle = t.value.trim() || null;
      });
    }
    $('fSaludCancelar').addEventListener('click', () => { saludEditando = null; pintarSalud(); });
    $('fSaludGuardar').addEventListener('click', guardarSalud);

    general.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.id === 'fAnio') { llenarPlanes(Number(el.value)); return; }
      if (el.id === 'fTienePoBox') {
        $('fPoBox').hidden = !el.checked;
        if (el.checked) { $('fPoBox').focus(); if ($('fPoBox').value.trim()) guardarPoBox(); } else { $('fPoBox').value = ''; guardarPoBox(); }
        return;
      }
      if (el.id === 'fPoBox') { guardarPoBox(); return; }
      if (el.dataset.col && el.dataset.tabla) {
        if (el.id === 'fPortal') {
          // Al cambiar de portal se guarda y el operador se elige de la lista del nuevo portal
          guardarCampo(el);
          return;
        }
        guardarCampo(el);
      }
    });
    general.addEventListener('input', (ev) => {
      if (ev.target.id === 'fEnlace') pintarEnlace();
    });

    // Dependientes
    const deps = $('fDependientes');
    deps.addEventListener('change', (ev) => {
      const el = ev.target;
      if (!el.dataset.dcol || el.closest('.nuevo')) return;
      guardarCampoDep(el);
    });
    deps.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-dep]');
      if (!t) return;
      if (ev.target.closest('[data-quitar-dep]')) eliminarDependiente(t.dataset.dep);
      if (ev.target.closest('[data-guardar-dep]')) guardarNuevoDep(t);
      if (ev.target.closest('[data-cancelar-dep]')) { t.remove(); $('fDepVacio').hidden = F.deps.length > 0; }
    });
    $('fAgregarDep').addEventListener('click', agregarDependiente);

    // Estado y seguimiento
    $('fEstadoAcciones').addEventListener('click', (ev) => { const b = ev.target.closest('[data-destino]'); if (b) abrirCambioEstado(b.dataset.destino); });
    $('fMotivo').addEventListener('change', actualizarCamposEstado);
    $('fFormEstado').addEventListener('submit', guardarEstado);
    $('fNuevoSeg').addEventListener('click', () => abrirSeguimiento());
    $('fFormSeg').addEventListener('submit', guardarSeguimiento);
    $('fSeguimientos').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-seg-accion]');
      if (b) accionSeguimiento(b.dataset.segAccion, b.closest('[data-seg]').dataset.seg);
    });

    // Notas
    $('fNotaForm').addEventListener('submit', agregarNota);
    $('fNotas').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-nota-accion]');
      if (!b) return;
      const art = b.closest('[data-nota]');
      accionNota(b.dataset.notaAccion, art.dataset.nota, art);
    });

    // Historial
    ['fHisCampo', 'fHisUsuario', 'fHisDesde', 'fHisHasta'].forEach((id) => $(id).addEventListener('change', pintarHistorial));

    // Datos sensibles y archivo
    $('fFormSensible').addEventListener('submit', guardarSensible);
    $('fSensibleQuitar').addEventListener('change', (ev) => {
      $('fSensibleValor').disabled = ev.target.checked;
      if (ev.target.checked) { $('fSensibleValor').value = ''; errorCampo($('fSensibleValor'), ''); }
    });
    $('fArchivar').addEventListener('click', alArchivar);

    // Modales
    document.querySelectorAll('.psm-modal').forEach((m) => {
      m.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-cerrar]') || ev.target === m) F.cerrarModal(m.id);
      });
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const m = [...document.querySelectorAll('.psm-modal')].reverse().find((x) => !x.hidden);
      if (m) F.cerrarModal(m.id);
    });

    window.addEventListener('hashchange', () => activar(location.hash.slice(1) || 'general', { url: false }));
    window.addEventListener('beforeunload', (ev) => {
      if (pendientes > 0) { ev.preventDefault(); ev.returnValue = ''; }
    });
    // Al dejar la pestaña del navegador, los datos sensibles visibles se ocultan
    document.addEventListener('visibilitychange', () => { if (document.hidden) PSM.ocultarSensibles(); });
  }

  // ------------------------------------------------------------------ Inicio
  async function iniciar() {
    if (!$('psmFicha')) return;
    try { await PSM.exigirAcceso('psm_ver'); } catch (e) { return; }
    if (PSM.puede('psm_crear')) $('psmCrear').hidden = false;

    F.id = PSM.parametro('id');
    const noExiste = () => { $('fCargando').hidden = true; $('fNoExiste').hidden = false; };
    if (!/^[0-9a-f-]{36}$/i.test(F.id || '')) return noExiste();

    try {
      const [existe] = await Promise.all([cargarPoliza(), cargarUsuarios(), cargarPlanes()]);
      if (!existe) return noExiste();
      await cargarDependientes();
    } catch (e) {
      PSM.error(e);
      return noExiste();
    }

    document.querySelectorAll('[data-permiso]').forEach((el) => { if (!PSM.puede(el.dataset.permiso)) el.hidden = true; });
    enlazar();
    pintarCabecera();
    await prepararGeneral();
    try { window.selectorNacionalidad?.iniciar?.(); } catch (e) { /* ya iniciado */ }
    $('nacionalidad').value = F.cliente.nacionalidad || '';

    $('fCargando').hidden = true;
    $('fContenido').hidden = false;

    PSM.fichaPagos?.iniciar?.(F);
    PSM.fichaDocs?.iniciar?.(F);

    await Promise.all([cargarSalud().catch(PSM.error), cargarCuentas()]);
    activar(location.hash.slice(1) || 'general', { url: false });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
