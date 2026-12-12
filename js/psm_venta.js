/* ============================================================================
 * Ruta en el repo: js/psm_venta.js
 * Registro de venta PSM Maxguard (pages/psm_venta.html).
 * Datos personales, dirección, plan, dependientes, cuestionario de salud,
 * método de pago (opcional) y nota. Envía todo por psm_registrar_venta.
 * Necesita js/psm_comun.js.
 * ==========================================================================*/
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);

  const MIGRATORIO = ['Ciudadano', 'Residente Permanente', 'Permiso de trabajo', 'Asilo politico', 'I-94', 'Otro'];
  const PARENTESCOS = ['Hijo/a', 'Esposo/a', 'Padre/Madre', 'Otro'];
  const PORTALES = ['Evelyn Morillo', 'Dante SY', 'Isabel SY', 'Alfred Nieves'];
  const ROLES_OPERADOR = ['operador', 'supervisor', 'admin', 'admin_general'];
  const TIPOS_PAGO = { tarjeta: 'Tarjeta', cuenta_bancaria: 'Cuenta bancaria', manual: 'Manual' };
  const MAX_DEPENDIENTES = 15;

  let form = null;
  let planes = [];
  let preguntas = [];
  const salud = {};                 // numero -> { respuesta, titular, deps:Set(clave), detalle }
  let contadorDep = 0;
  const operadoresPorPortal = {};
  let finManual = false;
  let mostrarTodos = false;
  let sucio = false;
  let enviando = false;
  let payloadListo = null;

  // ------------------------------------------------------------------ Utilidades
  const digitos = (v) => String(v ?? '').replace(/\D/g, '');
  const texto = (id) => ($(id)?.value || '').trim();
  const radio = (nombre, raiz = document) => raiz.querySelector(`input[name="${nombre}"]:checked`)?.value || '';

  function sumarMeses(isoFecha, meses) {
    const [a, m] = isoFecha.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1 + meses, 1));
    return f.toISOString().slice(0, 10);
  }
  // Antes del 18: el 1 del mes siguiente; desde el 18: el 1 de dentro de dos meses
  function inicioSugerido() {
    const hoy = PSM.hoy();
    const dia = Number(hoy.slice(8, 10));
    return sumarMeses(hoy, dia < 18 ? 1 : 2);
  }
  // Un año después del inicio, menos un día
  function finSugerido(inicio) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio || '')) return '';
    const [a, m, d] = inicio.split('-').map(Number);
    const f = new Date(Date.UTC(a + 1, m - 1, d));
    f.setUTCDate(f.getUTCDate() - 1);
    return f.toISOString().slice(0, 10);
  }

  // ------------------------------------------------------------------ Máscaras
  const MASCARAS = {
    telefono(v) {
      const d = digitos(v).replace(/^1(?=\d{10})/, '').slice(0, 10);
      if (d.length === 0) return '';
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
    vencimiento(v) {
      const d = digitos(v).slice(0, 4);
      return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
    },
    numero(v) { return digitos(v); },
    dinero(v) {
      let s = String(v ?? '').replace(/[^\d.]/g, '');
      const i = s.indexOf('.');
      if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '').slice(0, 2);
      return s.slice(0, 9);
    }
  };

  function aplicarMascara(el) {
    const tipo = el.dataset.mascara;
    if (!tipo || !MASCARAS[tipo]) return;
    const antes = el.value;
    const nuevo = MASCARAS[tipo](antes);
    if (nuevo !== antes) {
      const finalDelTexto = el.selectionStart === antes.length;
      el.value = nuevo;
      if (finalDelTexto) el.setSelectionRange(nuevo.length, nuevo.length);
    }
  }

  function luhn(num) {
    let suma = 0, doble = false;
    for (let i = num.length - 1; i >= 0; i--) {
      let n = Number(num[i]);
      if (doble) { n *= 2; if (n > 9) n -= 9; }
      suma += n; doble = !doble;
    }
    return suma % 10 === 0;
  }

  // ------------------------------------------------------------------ Validaciones
  const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  function fechaValida(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00')); }
  function fechaNacimiento(v) {
    if (!v) return 'Obligatorio';
    if (!fechaValida(v) || v < '1900-01-01') return 'Fecha no válida';
    if (v > PSM.hoy()) return 'No puede ser una fecha futura';
    return '';
  }

  function evaluar() {
    const e = { personal: [], direccion: [], plan: [], dependientes: [], salud: [], pago: [], nota: [] };
    const add = (paso, el, msg) => { if (msg && el) e[paso].push({ el: el.closest('.psm-campo, .psm-pregunta') || el, msg }); };
    const req = (paso, id, msg = 'Obligatorio') => add(paso, $(id), texto(id) ? '' : msg);

    // Datos personales
    add('personal', $('vPortales'), radio('vPortal') ? '' : 'Selecciona el portal');
    req('personal', 'vOperador', 'Selecciona el operador');
    req('personal', 'vNombres');
    req('personal', 'vApellidos');
    req('personal', 'vGenero');
    add('personal', $('vFechaNacimiento'), fechaNacimiento(texto('vFechaNacimiento')));
    add('personal', $('vEmail'), !texto('vEmail') ? 'Obligatorio' : (EMAIL.test(texto('vEmail')) ? '' : 'Correo no válido'));
    add('personal', $('vTelefono1'), !texto('vTelefono1') ? 'Obligatorio' : (digitos(texto('vTelefono1')).length === 10 ? '' : 'Debe tener 10 dígitos'));
    add('personal', $('vTelefono2'), !texto('vTelefono2') || digitos(texto('vTelefono2')).length === 10 ? '' : 'Debe tener 10 dígitos');
    req('personal', 'vEstadoMigratorio');
    if (!$('vSinSsn').checked) {
      add('personal', $('vSsn'), !texto('vSsn') ? 'Obligatorio' : (digitos(texto('vSsn')).length === 9 ? '' : 'Formato XXX-XX-XXXX'));
    }

    // Dirección
    req('direccion', 'direccion');
    req('direccion', 'ciudad');
    req('direccion', 'condado');
    req('direccion', 'estado');
    add('direccion', $('codigoPostal'), !texto('codigoPostal') ? 'Obligatorio' : (/^\d{5}$/.test(texto('codigoPostal')) ? '' : 'Debe tener 5 dígitos'));
    if ($('vTienePoBox').checked) req('direccion', 'vPoBox');

    // Plan
    req('plan', 'vAnio');
    req('plan', 'vPlan');
    const prima = Number(texto('vPrima'));
    add('plan', $('vPrima'), !texto('vPrima') ? 'Obligatorio' : (prima > 0 && prima < 100000 ? '' : 'Debe ser mayor que 0'));
    const inicio = texto('vFechaInicio'), fin = texto('vFechaFin');
    add('plan', $('vFechaInicio'), !inicio ? 'Obligatorio' : (fechaValida(inicio) ? '' : 'Fecha no válida'));
    add('plan', $('vFechaFin'), !fin ? '' : (!fechaValida(fin) ? 'Fecha no válida' : (inicio && fin < inicio ? 'Debe ser posterior al inicio' : '')));
    req('plan', 'vVentaPor', 'Selecciona quién hizo la venta');
    const enlace = texto('vEnlace');
    add('plan', $('vEnlace'), !enlace || /^https?:\/\/\S+\.\S+/i.test(enlace) ? '' : 'Enlace no válido');

    // Dependientes
    tarjetasDependientes().forEach((t) => {
      const q = (c) => t.querySelector(`[data-dep="${c}"]`);
      ['nombres', 'apellidos', 'parentesco', 'genero'].forEach((c) => add('dependientes', q(c), q(c).value.trim() ? '' : 'Obligatorio'));
      add('dependientes', q('fecha_nacimiento'), fechaNacimiento(q('fecha_nacimiento').value));
      add('dependientes', q('aplica'), radio(`aplica_${t.dataset.clave}`, t) ? '' : 'Obligatorio');
      const ssn = q('ssn').value.trim();
      add('dependientes', q('ssn'), !ssn || digitos(ssn).length === 9 ? '' : 'Formato XXX-XX-XXXX');
    });

    // Cuestionario
    preguntas.forEach((p) => {
      const r = salud[p.numero];
      const li = form.querySelector(`.psm-pregunta[data-numero="${p.numero}"]`);
      if (r.respuesta === null) add('salud', li, 'Respuesta obligatoria');
      else if (r.respuesta && !r.titular && r.deps.size === 0) add('salud', li, 'Indica quién tiene la condición');
    });

    // Método de pago (solo si se eligió un tipo)
    const tipo = $('vPagoTipo').value;
    if (tipo) {
      req('pago', 'vPagoTitular');
      const dia = texto('vDiaCobro');
      add('pago', $('vDiaCobro'), !dia ? 'Obligatorio' : (/^\d{1,2}$/.test(dia) && +dia >= 1 && +dia <= 31 ? '' : 'Entre 1 y 31'));
      if (tipo === 'tarjeta') {
        req('pago', 'vTarjetaTipo');
        const num = digitos(texto('vTarjetaNumero'));
        add('pago', $('vTarjetaNumero'), !num ? 'Obligatorio' : (num.length >= 13 && num.length <= 19 && luhn(num) ? '' : 'Número no válido'));
        add('pago', $('vTarjetaVence'), vencimientoError(texto('vTarjetaVence')));
        const cvv = texto('vTarjetaCvv');
        const largo = $('vTarjetaTipo').value === 'American Express' ? 4 : 3;
        add('pago', $('vTarjetaCvv'), !cvv ? 'Obligatorio' : (new RegExp(`^\\d{${largo}}$`).test(cvv) ? '' : `Debe tener ${largo} dígitos`));
      }
      if (tipo === 'cuenta_bancaria') {
        req('pago', 'vBanco');
        add('pago', $('vRuta'), !texto('vRuta') ? 'Obligatorio' : (/^\d{9}$/.test(texto('vRuta')) ? '' : 'Debe tener 9 dígitos'));
        add('pago', $('vCuenta'), !texto('vCuenta') ? 'Obligatorio' : (/^\d{4,17}$/.test(texto('vCuenta')) ? '' : 'Entre 4 y 17 dígitos'));
        req('pago', 'vTipoCuenta');
      }
      if (!$('vFactMisma').checked) req('pago', 'vFactDireccion');
    }
    return e;
  }

  function vencimientoError(v) {
    if (!v) return 'Obligatorio';
    const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(v);
    if (!m) return 'Formato MM/AA';
    const hoy = PSM.hoy();
    const actual = Number(hoy.slice(2, 4)) * 100 + Number(hoy.slice(5, 7));
    return Number(m[2]) * 100 + Number(m[1]) < actual ? 'La tarjeta está vencida' : '';
  }

  // ------------------------------------------------------------------ Pintar estado
  function pintar() {
    const e = evaluar();
    const errores = new Map();
    Object.values(e).flat().forEach(({ el, msg }) => { if (!errores.has(el)) errores.set(el, msg); });

    form.querySelectorAll('.psm-campo, .psm-pregunta').forEach((c) => {
      const msg = errores.get(c);
      const ver = !!msg && (mostrarTodos || c.classList.contains('tocado'));
      c.classList.toggle('invalido', ver);
      const s = c.querySelector(':scope > .psm-error');
      if (s) s.textContent = ver ? msg : '';
    });

    const obligatorios = [...form.querySelectorAll('.psm-paso[data-obligatorio]')];
    let hechos = 0;
    form.querySelectorAll('.psm-paso').forEach((sec) => {
      const paso = sec.dataset.paso;
      const n = e[paso].length;
      const span = sec.querySelector('.psm-paso-estado');
      let clase = 'completo', etiqueta = 'Completo';
      if (n > 0) { clase = 'falta'; etiqueta = n === 1 ? 'Falta 1' : `Faltan ${n}`; }
      else if (paso === 'dependientes') {
        const c = tarjetasDependientes().length;
        if (!c) { clase = 'opcional'; etiqueta = 'Sin dependientes'; } else etiqueta = c === 1 ? '1 dependiente' : `${c} dependientes`;
      } else if (paso === 'pago' && !$('vPagoTipo').value) { clase = 'opcional'; etiqueta = 'Registrar después'; }
      else if (paso === 'nota' && !texto('vNota')) { clase = 'opcional'; etiqueta = 'Opcional'; }
      span.className = `psm-paso-estado ${clase}`;
      span.textContent = etiqueta;
      sec.classList.toggle('con-error', n > 0 && mostrarTodos);
      if (sec.hasAttribute('data-obligatorio') && n === 0) hechos++;
    });
    // Estado de cada pestaña: faltantes o completa
    Object.entries(TABS_PASOS).forEach(([tab, pasos]) => {
      const n = pasos.reduce((a, x) => a + e[x].length, 0);
      const span = document.querySelector(`[data-tab-estado="${tab}"]`);
      if (!span) return;
      const obligatoria = pasos.some((x) => form.querySelector(`.psm-paso[data-paso="${x}"][data-obligatorio]`));
      span.className = 'psm-tab-estado' + (n ? ' falta' : obligatoria ? ' completo' : '');
      span.innerHTML = n ? (n === 1 ? 'Falta 1' : `Faltan ${n}`) : obligatoria ? '<span class="material-symbols-rounded">check</span>' : '';
    });
    $('psmPasosHechos').textContent = hechos;
    $('psmPasosTotal').textContent = obligatorios.length;
    $('psmPasosBarra').style.width = `${(hechos / obligatorios.length) * 100}%`;

    // Progreso del cuestionario
    const resp = preguntas.filter((p) => salud[p.numero].respuesta !== null).length;
    $('vSaludHechas').textContent = resp;
    $('vSaludTotal').textContent = preguntas.length;
    $('vSaludBarra').style.width = preguntas.length ? `${(resp / preguntas.length) * 100}%` : '0';
    const faltan = preguntas.length - resp;
    $('vSaludFaltan').hidden = faltan === 0;
    $('vSaludFaltan').textContent = `${faltan} sin responder`;

    // Aplicantes: titular + dependientes que aplican
    const aplican = tarjetasDependientes().filter((t) => radio(`aplica_${t.dataset.clave}`, t) === 'si').length;
    $('vAplicantes').value = String(1 + aplican);
    return e;
  }

  // ------------------------------------------------------------------ Pestañas (misma distribución que la ficha)
  const TABS_PASOS = { general: ['personal', 'direccion', 'plan', 'salud'], dependientes: ['dependientes'], pago: ['pago'], nota: ['nota'] };
  const tabDePaso = (paso) => Object.keys(TABS_PASOS).find((t) => TABS_PASOS[t].includes(paso));
  function cambiarTab(tab) {
    document.querySelectorAll('#vPestanas [data-tab]').forEach((b) => {
      const sel = b.dataset.tab === tab;
      b.classList.toggle('activo', sel);
      b.setAttribute('aria-selected', String(sel));
    });
    form.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  }

  // ------------------------------------------------------------------ Acordeón
  function abrirPaso(sec, abrir = true) {
    if (sec.classList.contains('psm-paso-fijo')) abrir = true;
    sec.classList.toggle('abierto', abrir);
    sec.querySelector('.psm-paso-cabecera').setAttribute('aria-expanded', String(abrir));
  }

  // ------------------------------------------------------------------ Selects
  function opciones(select, lista, { vacio = 'Selecciona...', valor = (x) => x, etiqueta = (x) => x } = {}) {
    select.innerHTML = (vacio !== null ? `<option value="">${esc(vacio)}</option>` : '') +
      lista.map((x) => `<option value="${esc(valor(x))}">${esc(etiqueta(x))}</option>`).join('');
  }

  async function portalesPermitidos() {
    const rol = (typeof datosUsuario !== 'undefined' && datosUsuario?.rol) || '';
    if (rol === 'admin_general') return PORTALES.slice();
    const propios = (typeof datosUsuario !== 'undefined' && Array.isArray(datosUsuario?.portales)) ? datosUsuario.portales : [];
    let completos = [];
    try { completos = (await PSM.rpc('mis_portales_completos')) || []; } catch (e) { /* sin carteras */ }
    const permitidos = new Set([...propios, ...completos]);
    return PORTALES.filter((p) => permitidos.has(p));
  }

  async function prepararPortales() {
    const permitidos = await portalesPermitidos();
    document.querySelectorAll('input[name="vPortal"]').forEach((r) => {
      const ok = permitidos.includes(r.value);
      r.disabled = !ok;
      r.closest('.psm-opcion').hidden = !ok;
    });
    if (!permitidos.length) {
      $('vPortales').insertAdjacentHTML('beforeend', '<span class="psm-sin-opciones">No tiene portales asignados</span>');
    } else if (permitidos.length === 1) {
      const r = document.querySelector(`input[name="vPortal"][value="${permitidos[0]}"]`);
      r.checked = true;
      await cargarOperadores(permitidos[0]);
    }
  }

  async function cargarOperadores(portal) {
    const sel = $('vOperador');
    const previo = sel.value;
    sel.disabled = true;
    sel.innerHTML = '<option value="">Cargando...</option>';
    try {
      if (!operadoresPorPortal[portal]) {
        const { data, error } = await PSM.sb().from('usuarios').select('id, nombre')
          .eq('activo', true).in('rol', ROLES_OPERADOR).contains('portales', [portal]).order('nombre');
        if (error) throw error;
        operadoresPorPortal[portal] = data || [];
      }
      const lista = operadoresPorPortal[portal];
      opciones(sel, lista, { vacio: lista.length ? 'Selecciona...' : 'Sin operadores en este portal', valor: (u) => u.id, etiqueta: (u) => u.nombre });
      const yo = PSM.usuarioId();
      if (lista.some((u) => u.id === previo)) sel.value = previo;
      else if (lista.some((u) => u.id === yo)) sel.value = yo;
      else if (lista.length === 1) sel.value = lista[0].id;
      sel.disabled = !lista.length;
    } catch (e) {
      sel.innerHTML = '<option value="">No se pudieron cargar</option>';
      PSM.error(e);
    }
    pintar();
  }

  async function cargarVendedores() {
    const sel = $('vVentaPor');
    try {
      const { data, error } = await PSM.sb().from('usuarios').select('id, nombre')
        .eq('activo', true).in('rol', ROLES_OPERADOR).order('nombre');
      if (error) throw error;
      opciones(sel, data || [], { valor: (u) => u.id, etiqueta: (u) => u.nombre });
      const yo = PSM.usuarioId();
      if ((data || []).some((u) => u.id === yo)) sel.value = yo;
    } catch (e) {
      sel.innerHTML = '<option value="">No se pudieron cargar</option>';
      PSM.error(e);
    }
  }

  async function cargarPlanes() {
    const { data, error } = await PSM.sb().from('psm_planes').select('id, codigo, anio, nombre, red, orden')
      .eq('activo', true).order('anio').order('orden');
    if (error) throw error;
    planes = data || [];
    const anios = [...new Set(planes.map((p) => p.anio))];
    opciones($('vAnio'), anios, { valor: String, etiqueta: String });
    const anioInicio = Number(texto('vFechaInicio').slice(0, 4));
    if (anios.includes(anioInicio)) $('vAnio').value = String(anioInicio);
    else if (anios.length) $('vAnio').value = String(anios[anios.length - 1]);
    llenarPlanes();
  }

  function llenarPlanes() {
    const anio = Number($('vAnio').value);
    const lista = planes.filter((p) => p.anio === anio);
    const previo = $('vPlan').value;
    opciones($('vPlan'), lista, { vacio: anio ? 'Selecciona...' : 'Selecciona el año primero', valor: (p) => p.id, etiqueta: (p) => p.nombre });
    if (lista.some((p) => String(p.id) === previo)) $('vPlan').value = previo;
    mostrarRed();
  }
  function mostrarRed() {
    const p = planes.find((x) => String(x.id) === $('vPlan').value);
    $('vRed').value = p ? p.red : '';
  }

  // ------------------------------------------------------------------ Dependientes
  const tarjetasDependientes = () => [...form.querySelectorAll('.psm-dependiente')];

  function nombreDependiente(t, i) {
    const n = [t.querySelector('[data-dep="nombres"]').value.trim(), t.querySelector('[data-dep="apellidos"]').value.trim()].filter(Boolean).join(' ');
    return n || `Dependiente ${i + 1}`;
  }

  function agregarDependiente() {
    if (tarjetasDependientes().length >= MAX_DEPENDIENTES) return PSM.error(`Máximo ${MAX_DEPENDIENTES} dependientes`);
    const clave = `d${++contadorDep}`;
    const sel = (lista) => `<option value="">Selecciona...</option>${lista.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}`;
    const t = document.createElement('div');
    t.className = 'psm-dependiente';
    t.dataset.clave = clave;
    t.innerHTML = `
      <div class="psm-dependiente-cabecera">
        <span class="psm-avatar c${(contadorDep % 6) + 1}"><span class="material-symbols-rounded">person</span></span>
        <strong class="psm-dependiente-titulo"></strong>
        <button type="button" class="psm-btn psm-btn-icono psm-btn-peligro" data-quitar aria-label="Quitar dependiente" title="Quitar dependiente">
          <span class="material-symbols-rounded">delete</span></button>
      </div>
      <div class="psm-rejilla">
        <div class="psm-campo"><label>Nombres<span class="req">*</span></label>
          <input type="text" class="psm-input" data-dep="nombres" maxlength="80" autocomplete="off"><span class="psm-error"></span></div>
        <div class="psm-campo"><label>Apellidos<span class="req">*</span></label>
          <input type="text" class="psm-input" data-dep="apellidos" maxlength="80" autocomplete="off"><span class="psm-error"></span></div>
        <div class="psm-campo"><label>Parentesco<span class="req">*</span></label>
          <select class="psm-select" data-dep="parentesco">${sel(PARENTESCOS)}</select><span class="psm-error"></span></div>
        <div class="psm-campo"><label>Fecha de nacimiento<span class="req">*</span></label>
          <input type="date" class="psm-input" data-dep="fecha_nacimiento" max="${PSM.hoy()}"><span class="psm-error"></span></div>
        <div class="psm-campo"><label>Género<span class="req">*</span></label>
          <select class="psm-select" data-dep="genero">${sel(['Masculino', 'Femenino'])}</select><span class="psm-error"></span></div>
        <div class="psm-campo"><label>Estado migratorio</label>
          <select class="psm-select" data-dep="estado_migratorio">${sel(MIGRATORIO)}</select></div>
        <div class="psm-campo"><label>SSN</label>
          <input type="text" class="psm-input" data-dep="ssn" data-mascara="ssn" placeholder="XXX-XX-XXXX" autocomplete="off"><span class="psm-error"></span></div>
        <div class="psm-campo"><label>¿Aplica?<span class="req">*</span></label>
          <div class="psm-opciones psm-opciones-chicas" data-dep="aplica">
            <label class="psm-opcion"><input type="radio" name="aplica_${clave}" value="si"><span>Sí</span></label>
            <label class="psm-opcion"><input type="radio" name="aplica_${clave}" value="no"><span>No</span></label>
          </div><span class="psm-error"></span></div>
      </div>`;
    $('vDependientes').appendChild(t);
    actualizarDependientes();
    t.querySelector('[data-dep="nombres"]').focus();
    sucio = true;
  }

  function quitarDependiente(t) {
    const clave = t.dataset.clave;
    t.remove();
    Object.values(salud).forEach((r) => r.deps.delete(clave));
    actualizarDependientes();
    sucio = true;
  }

  function actualizarDependientes() {
    tarjetasDependientes().forEach((t, i) => { t.querySelector('.psm-dependiente-titulo').textContent = nombreDependiente(t, i); });
    preguntas.forEach((p) => pintarQuien(p.numero));
    pintar();
  }

  // ------------------------------------------------------------------ Cuestionario
  async function cargarPreguntas() {
    const { data, error } = await PSM.sb().from('psm_salud_preguntas').select('numero, texto').eq('activa', true).order('numero');
    if (error) throw error;
    preguntas = data || [];
    preguntas.forEach((p) => { salud[p.numero] = { respuesta: null, titular: false, deps: new Set(), detalle: '' }; });
    $('vSalud').innerHTML = preguntas.map((p) => `
      <li class="psm-pregunta" data-numero="${p.numero}">
        <div class="psm-pregunta-fila">
          <span class="psm-pregunta-num">${p.numero}</span>
          <p>${esc(p.texto)}<span class="req">*</span></p>
          <div class="psm-segmento" role="group" aria-label="Respuesta a la pregunta ${p.numero}">
            <button type="button" data-resp="si" aria-pressed="false">Sí</button>
            <button type="button" data-resp="no" aria-pressed="false">No</button>
          </div>
        </div>
        <div class="psm-pregunta-extra" hidden>
          <div class="psm-quien">
            <span class="psm-quien-titulo">¿Quién?<span class="req">*</span></span>
            <div class="psm-chips-quien"></div>
          </div>
          <div class="psm-campo">
            <label for="vDetalle${p.numero}">Detalle de la condición</label>
            <textarea id="vDetalle${p.numero}" class="psm-textarea" rows="2" maxlength="1000" data-detalle></textarea>
          </div>
        </div>
        <span class="psm-error"></span>
      </li>`).join('');
    preguntas.forEach((p) => pintarQuien(p.numero));
  }

  function pintarQuien(numero) {
    const li = form.querySelector(`.psm-pregunta[data-numero="${numero}"]`);
    if (!li) return;
    const r = salud[numero];
    const titular = [texto('vNombres'), texto('vApellidos')].filter(Boolean).join(' ');
    const chips = [{ clave: 'titular', nombre: titular ? `${titular} (titular)` : 'Titular', activo: r.titular }]
      .concat(tarjetasDependientes().map((t, i) => ({ clave: t.dataset.clave, nombre: nombreDependiente(t, i), activo: r.deps.has(t.dataset.clave) })));
    li.querySelector('.psm-chips-quien').innerHTML = chips.map((c) =>
      `<button type="button" class="psm-chip-quien" data-quien="${esc(c.clave)}" aria-pressed="${c.activo}">
         <span class="material-symbols-rounded">${c.activo ? 'check_circle' : 'radio_button_unchecked'}</span>${esc(c.nombre)}</button>`).join('');
  }

  function responder(li, valor) {
    const numero = Number(li.dataset.numero);
    const r = salud[numero];
    r.respuesta = valor;
    li.querySelectorAll('[data-resp]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.resp === 'si') === valor)));
    li.classList.toggle('respondida-si', valor === true);
    li.querySelector('.psm-pregunta-extra').hidden = valor !== true;
    // Sin dependientes, el "¿Quién?" solo puede ser el titular
    if (valor === true && !r.titular && r.deps.size === 0 && tarjetasDependientes().length === 0) r.titular = true;
    li.classList.add('tocado');
    pintarQuien(numero);
    sucio = true;
    pintar();
  }

  // ------------------------------------------------------------------ Método de pago
  function mostrarPago() {
    const tipo = $('vPagoTipo').value;
    form.querySelectorAll('.psm-pago-comun').forEach((el) => { el.hidden = !tipo; });
    form.querySelectorAll('.psm-pago-tarjeta').forEach((el) => { el.hidden = tipo !== 'tarjeta'; });
    form.querySelectorAll('.psm-pago-cuenta').forEach((el) => { el.hidden = tipo !== 'cuenta_bancaria'; });
    if (tipo && !texto('vPagoTitular')) {
      const n = [texto('vNombres'), texto('vApellidos')].filter(Boolean).join(' ');
      if (n) $('vPagoTitular').value = n;
    }
    $('vFactDireccion').hidden = $('vFactMisma').checked;
  }

  // ------------------------------------------------------------------ Payload
  function construirPayload() {
    const nul = (v) => (v === '' || v === undefined ? null : v);
    const sinSsn = $('vSinSsn').checked;
    const deps = tarjetasDependientes();
    const indice = new Map(deps.map((t, i) => [t.dataset.clave, i]));
    const tipo = $('vPagoTipo').value;

    return {
      cliente: {
        nombres: texto('vNombres'), apellidos: texto('vApellidos'), genero: $('vGenero').value,
        fecha_nacimiento: texto('vFechaNacimiento'), email: texto('vEmail').toLowerCase(),
        telefono1: MASCARAS.telefono(texto('vTelefono1')), telefono2: nul(MASCARAS.telefono(texto('vTelefono2'))),
        estado_migratorio: $('vEstadoMigratorio').value,
        ssn: sinSsn ? null : MASCARAS.ssn(texto('vSsn')),
        documento_id: nul(texto('vDocumento')), nacionalidad: nul(texto('nacionalidad')), idioma: nul($('vIdioma').value),
        direccion: texto('direccion'), casa_apartamento: nul(texto('casaApartamento')),
        ciudad: texto('ciudad'), condado: texto('condado'), estado: $('estado').value, codigo_postal: texto('codigoPostal'),
        tiene_po_box: $('vTienePoBox').checked, po_box: $('vTienePoBox').checked ? texto('vPoBox') : null
      },
      poliza: {
        plan_id: Number($('vPlan').value), member_id: nul(texto('vMemberId')),
        prima_mensual: Math.round(Number(texto('vPrima')) * 100) / 100,
        fecha_inicio: texto('vFechaInicio'), fecha_efectividad: null, fecha_fin: nul(texto('vFechaFin')),
        portal: radio('vPortal'), operador_id: $('vOperador').value, venta_realizada_por_id: $('vVentaPor').value,
        agente_nombre: nul($('vAgente').value), enlace_portal: nul(texto('vEnlace')), clave_seguridad: nul($('vClave').value)
      },
      dependientes: deps.map((t) => {
        const v = (c) => t.querySelector(`[data-dep="${c}"]`).value.trim();
        return {
          nombres: v('nombres'), apellidos: v('apellidos'), parentesco: v('parentesco'),
          fecha_nacimiento: v('fecha_nacimiento'), genero: v('genero'), estado_migratorio: nul(v('estado_migratorio')),
          ssn: nul(MASCARAS.ssn(v('ssn'))), aplica: radio(`aplica_${t.dataset.clave}`, t) === 'si'
        };
      }),
      salud: preguntas.map((p) => {
        const r = salud[p.numero];
        const si = r.respuesta === true;
        return {
          numero: p.numero, respuesta: si,
          titular: si && r.titular,
          dependientes: si ? [...r.deps].map((c) => indice.get(c)).filter((i) => i !== undefined).sort((a, b) => a - b) : [],
          detalle: si ? nul((form.querySelector(`#vDetalle${p.numero}`)?.value || '').trim()) : null
        };
      }),
      metodo_pago: !tipo ? null : {
        tipo, titular: texto('vPagoTitular'),
        tarjeta_tipo: tipo === 'tarjeta' ? $('vTarjetaTipo').value : null,
        tarjeta_numero: tipo === 'tarjeta' ? digitos(texto('vTarjetaNumero')) : null,
        tarjeta_vencimiento: tipo === 'tarjeta' ? texto('vTarjetaVence') : null,
        tarjeta_cvv: tipo === 'tarjeta' ? texto('vTarjetaCvv') : null,
        banco_nombre: tipo === 'cuenta_bancaria' ? texto('vBanco') : null,
        banco_ruta: tipo === 'cuenta_bancaria' ? texto('vRuta') : null,
        banco_cuenta: tipo === 'cuenta_bancaria' ? texto('vCuenta') : null,
        banco_tipo_cuenta: tipo === 'cuenta_bancaria' ? $('vTipoCuenta').value : null,
        dia_cobro: Number(texto('vDiaCobro')),
        facturacion_misma_dir: $('vFactMisma').checked,
        facturacion_direccion: $('vFactMisma').checked ? null : texto('vFactDireccion')
      },
      nota: nul(texto('vNota'))
    };
  }

  // ------------------------------------------------------------------ Revisión y envío
  function fila(etiqueta, valor) {
    return `<div class="psm-rev-fila"><span>${esc(etiqueta)}</span><strong>${valor}</strong></div>`;
  }
  const ult4 = (v) => (v ? `•••• ${esc(digitos(v).slice(-4))}` : '');

  function pintarRevision(p) {
    const plan = planes.find((x) => x.id === p.poliza.plan_id);
    const nombreSel = (id) => $(id).selectedOptions[0]?.textContent || '';
    const si = p.salud.filter((r) => r.respuesta);
    const mp = p.metodo_pago;
    const pago = !mp ? 'Registrar después'
      : mp.tipo === 'tarjeta' ? `${esc(mp.tarjeta_tipo)} ${ult4(mp.tarjeta_numero)}`
      : mp.tipo === 'cuenta_bancaria' ? `${esc(mp.banco_nombre)} ${ult4(mp.banco_cuenta)}` : 'Manual';
    $('psmRevisionCuerpo').innerHTML = `
      <div class="psm-rev-grilla">
        <div class="psm-rev-bloque">
          <h3><span class="material-symbols-rounded">person</span>Cliente</h3>
          ${fila('Nombre', esc(PSM.nombreCompleto(p.cliente)))}
          ${fila('Nacimiento', esc(PSM.fecha(p.cliente.fecha_nacimiento)))}
          ${fila('Teléfono', esc(p.cliente.telefono1))}
          ${fila('Correo', esc(p.cliente.email))}
          ${fila('SSN', p.cliente.ssn ? ult4(p.cliente.ssn) : 'No tiene')}
          ${fila('Dirección', esc([p.cliente.direccion, p.cliente.ciudad, p.cliente.estado, p.cliente.codigo_postal].filter(Boolean).join(', ')))}
        </div>
        <div class="psm-rev-bloque">
          <h3><span class="material-symbols-rounded">shield</span>Plan</h3>
          ${fila('Plan', esc(plan ? plan.nombre : ''))}
          ${fila('Prima mensual', esc(PSM.dinero(p.poliza.prima_mensual)))}
          ${fila('Inicio', esc(PSM.fecha(p.poliza.fecha_inicio)))}
          ${fila('Fin', esc(PSM.fecha(p.poliza.fecha_fin || finSugerido(p.poliza.fecha_inicio))))}
          ${fila('Portal', esc(p.poliza.portal))}
          ${fila('Operador', esc(nombreSel('vOperador')))}
          ${fila('Venta realizada por', esc(nombreSel('vVentaPor')))}
        </div>
        <div class="psm-rev-bloque">
          <h3><span class="material-symbols-rounded">family_restroom</span>Aplicantes</h3>
          ${fila('Aplicantes', esc($('vAplicantes').value))}
          ${fila('Dependientes', esc(String(p.dependientes.length)))}
          ${p.dependientes.map((d) => fila(d.parentesco, `${esc(PSM.nombreCompleto(d))}${d.aplica ? '' : ' · no aplica'}`)).join('')}
        </div>
        <div class="psm-rev-bloque">
          <h3><span class="material-symbols-rounded">medical_information</span>Salud y pago</h3>
          ${fila('Respuestas Sí', si.length ? `<span class="psm-insignia pendiente">${si.length} Sí</span>` : '<span class="psm-insignia activa">Ninguna</span>')}
          ${si.length ? fila('Preguntas', esc(si.map((r) => r.numero).join(', '))) : ''}
          ${fila('Método de pago', pago)}
          ${mp ? fila('Día de cobro', esc(String(mp.dia_cobro))) : ''}
        </div>
      </div>`;
  }

  function guardar() {
    if (enviando) return;
    mostrarTodos = true;
    const e = pintar();
    const lista = Object.values(e).flat();
    if (lista.length) {
      form.querySelectorAll('.psm-paso').forEach((sec) => { if (e[sec.dataset.paso].length) abrirPaso(sec, true); });
      const pasoError = Object.keys(e).find((k) => e[k].length);
      cambiarTab(tabDePaso(pasoError) || 'general');
      const primero = e[pasoError][0].el;
      primero.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const foco = primero.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea, button');
      setTimeout(() => foco?.focus({ preventScroll: true }), 350);
      PSM.error(lista.length === 1 ? 'Falta 1 campo por completar' : `Faltan ${lista.length} campos por completar`);
      return;
    }
    if (PSM.ventaDocs?.validar()) {
      cambiarTab('documentos');
      PSM.error('Falta el nombre de un documento');
      return;
    }
    payloadListo = construirPayload();
    pintarRevision(payloadListo);
    abrirModal('psmModalRevision');
  }

  async function confirmar() {
    if (enviando || !payloadListo) return;
    enviando = true;
    const btn = $('psmConfirmarVenta');
    btn.disabled = true;
    $('psmGuardarVenta').disabled = true;
    const original = btn.innerHTML;
    btn.innerHTML = '<span class="material-symbols-rounded psm-girando">progress_activity</span>Registrando...';
    try {
      const clavesDeps = tarjetasDependientes().map((t) => t.dataset.clave);
      const r = await PSM.rpc('psm_registrar_venta', { p: payloadListo });
      sucio = false;
      cerrarModal('psmModalRevision');
      mostrarResultado(r || {});
      await subirDocumentos(r || {}, clavesDeps);
    } catch (err) {
      PSM.error(err);
      $('psmGuardarVenta').disabled = false;
    } finally {
      enviando = false;
      btn.disabled = false;
      btn.innerHTML = original;
    }
  }

  // Documentos elegidos en la pestaña "Documentos": se suben con la póliza ya creada
  async function subirDocumentos(r, clavesDeps) {
    if (!PSM.ventaDocs || !PSM.ventaDocs.cantidad() || !r.poliza_id) return;
    const acciones = [$('psmOtraVenta'), $('psmVerPoliza')];
    acciones.forEach((b) => b.classList.add('psm-deshabilitado'));
    $('psmResultadoCuerpo').insertAdjacentHTML('beforeend', '<div class="psm-cargas psm-resultado-cargas" id="psmResultadoCargas"></div>');
    try {
      const { ok, fallos } = await PSM.ventaDocs.subirTras(r, payloadListo.dependientes, clavesDeps, $('psmResultadoCargas'));
      if (ok) PSM.aviso(ok === 1 ? 'Documento subido' : `${ok} documentos subidos`);
      if (fallos) PSM.error(fallos === 1 ? 'Un documento no se pudo subir; súbelo desde la póliza' : `${fallos} documentos no se pudieron subir; súbelos desde la póliza`);
    } catch (e) {
      PSM.error(e);
    } finally {
      acciones.forEach((b) => b.classList.remove('psm-deshabilitado'));
    }
  }

  function mostrarResultado(r) {
    const avisos = Array.isArray(r.avisos) ? r.avisos : [];
    $('psmResultadoCuerpo').innerHTML = `
      <div class="psm-resultado-ok">
        <span class="material-symbols-rounded">check_circle</span>
        <div><p>Póliza PSM <strong>${esc(r.numero || '')}</strong> registrada.</p>
        <p class="psm-resultado-sub">${esc(PSM.nombreCompleto(payloadListo.cliente))}</p></div>
      </div>
      ${avisos.length ? `<ul class="psm-resultado-avisos">${avisos.map((a) =>
        `<li><span class="material-symbols-rounded">warning</span>${esc(a)}</li>`).join('')}</ul>` : ''}`;
    $('psmVerPoliza').href = r.poliza_id ? `./psm_poliza.html?id=${encodeURIComponent(r.poliza_id)}` : './psm_polizas.html';
    abrirModal('psmModalResultado', false);
  }

  // ------------------------------------------------------------------ Modales
  let focoAnterior = null;
  function abrirModal(id, cerrable = true) {
    focoAnterior = document.activeElement;
    const m = $(id);
    m.hidden = false;
    m.dataset.cerrable = cerrable ? '1' : '';
    (m.querySelector('.psm-btn-primario') || m.querySelector('button'))?.focus();
  }
  function cerrarModal(id) {
    $(id).hidden = true;
    focoAnterior?.focus?.();
  }

  // ------------------------------------------------------------------ Eventos
  function enlazar() {
    form.addEventListener('submit', (ev) => ev.preventDefault());
    $('vPestanas')?.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-tab]');
      if (b) cambiarTab(b.dataset.tab);
    });
    $('vTarjetaCvv').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 4); });

    form.addEventListener('click', (ev) => {
      const cab = ev.target.closest('.psm-paso-cabecera');
      if (cab) { const sec = cab.closest('.psm-paso'); abrirPaso(sec, !sec.classList.contains('abierto')); return; }

      const resp = ev.target.closest('[data-resp]');
      if (resp) { responder(resp.closest('.psm-pregunta'), resp.dataset.resp === 'si'); return; }

      const quien = ev.target.closest('[data-quien]');
      if (quien) {
        const li = quien.closest('.psm-pregunta');
        const r = salud[Number(li.dataset.numero)];
        const c = quien.dataset.quien;
        if (c === 'titular') r.titular = !r.titular;
        else if (r.deps.has(c)) r.deps.delete(c); else r.deps.add(c);
        pintarQuien(Number(li.dataset.numero));
        sucio = true;
        pintar();
        return;
      }

      const quitar = ev.target.closest('.psm-dependiente [data-quitar]');
      if (quitar) { quitarDependiente(quitar.closest('.psm-dependiente')); }
    });

    form.addEventListener('input', (ev) => {
      const el = ev.target;
      sucio = true;
      if (el.dataset.mascara) aplicarMascara(el);
      if (el.id === 'codigoPostal' || el.id === 'vRuta' || el.id === 'vCuenta') el.value = digitos(el.value).slice(0, el.maxLength > 0 ? el.maxLength : 20);
      if (el.id === 'vPrima') el.value = MASCARAS.dinero(el.value);
      if (el.id === 'vDiaCobro') el.value = digitos(el.value).slice(0, 2);
      if (el.id === 'vFechaFin') finManual = !!el.value;
      if (el.id === 'vNombres' || el.id === 'vApellidos') preguntas.forEach((p) => pintarQuien(p.numero));
      if (el.closest('.psm-dependiente') && (el.dataset.dep === 'nombres' || el.dataset.dep === 'apellidos')) actualizarDependientes();
      pintar();
    });

    form.addEventListener('change', async (ev) => {
      const el = ev.target;
      sucio = true;
      el.closest('.psm-campo')?.classList.add('tocado');
      if (el.name === 'vPortal') await cargarOperadores(el.value);
      if (el.id === 'vSinSsn') {
        $('vSsn').disabled = el.checked;
        if (el.checked) $('vSsn').value = '';
        $('vSsnReq').hidden = el.checked;
      }
      if (el.id === 'vTienePoBox') { $('vPoBox').hidden = !el.checked; if (el.checked) $('vPoBox').focus(); else $('vPoBox').value = ''; }
      if (el.id === 'vAnio') llenarPlanes();
      if (el.id === 'vPlan') mostrarRed();
      if (el.id === 'vFechaInicio' && !finManual) $('vFechaFin').value = finSugerido(el.value);
      if (el.id === 'vFechaFin' && !el.value) { finManual = false; $('vFechaFin').value = finSugerido(texto('vFechaInicio')); }
      if (el.id === 'vPagoTipo' || el.id === 'vFactMisma') mostrarPago();
      if (el.id === 'vFactMisma' && !el.checked) $('vFactDireccion').focus();
      pintar();
    });

    form.addEventListener('focusout', (ev) => {
      const c = ev.target.closest('.psm-campo');
      if (c && !ev.target.closest('.psm-paso-cabecera')) { c.classList.add('tocado'); pintar(); }
    });

    // El autocompletado de dirección cambia los valores por código
    ['direccion', 'ciudad', 'condado', 'estado', 'codigoPostal'].forEach((id) => $(id).addEventListener('change', () => pintar()));

    $('vAgregarDependiente').addEventListener('click', agregarDependiente);
    $('vVerClave').addEventListener('click', () => {
      const i = $('vClave');
      const ver = i.type === 'password';
      i.type = ver ? 'text' : 'password';
      $('vVerClave').querySelector('.material-symbols-rounded').textContent = ver ? 'visibility_off' : 'visibility';
      $('vVerClave').setAttribute('aria-label', ver ? 'Ocultar clave' : 'Mostrar clave');
    });

    $('psmGuardarVenta').addEventListener('click', guardar);
    $('psmConfirmarVenta').addEventListener('click', confirmar);
    $('psmOtraVenta').addEventListener('click', () => { if (!PSM.ventaDocs?.subiendo()) window.location.href = './psm_venta.html'; });
    $('psmVerPoliza').addEventListener('click', (ev) => { if (PSM.ventaDocs?.subiendo()) ev.preventDefault(); });

    document.querySelectorAll('.psm-modal').forEach((m) => {
      m.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-cerrar]') || (ev.target === m && m.dataset.cerrable)) cerrarModal(m.id);
      });
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || enviando) return;
      const m = [...document.querySelectorAll('.psm-modal')].find((x) => !x.hidden && x.dataset.cerrable);
      if (m) cerrarModal(m.id);
    });

    window.addEventListener('beforeunload', (ev) => {
      if (!sucio || enviando) return;
      ev.preventDefault();
      ev.returnValue = '';
    });
  }

  // ------------------------------------------------------------------ Inicio
  async function iniciar() {
    form = $('psmFormVenta');
    if (!form) return;
    try { await PSM.exigirAcceso('psm_ver'); } catch (e) { return; }
    if (!PSM.puede('psm_crear')) { window.location.href = './psm_polizas.html'; return; }
    $('psmCrear').hidden = false;

    $('vFechaRegistro').value = PSM.fecha(PSM.hoy());
    $('vFechaNacimiento').max = PSM.hoy();
    opciones($('vEstadoMigratorio'), MIGRATORIO);
    const inicio = inicioSugerido();
    $('vFechaInicio').value = inicio;
    $('vFechaFin').value = finSugerido(inicio);

    enlazar();
    PSM.ventaDocs?.iniciar();
    mostrarPago();
    try {
      await Promise.all([cargarPlanes(), cargarPreguntas(), cargarVendedores(), prepararPortales()]);
    } catch (e) {
      PSM.error(e);
    }
    pintar();
    sucio = false;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
