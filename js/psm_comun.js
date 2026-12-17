/* ============================================================================
 * Ruta en el repo: js/psm_comun.js
 * PSM Maxguard: funciones compartidas por todas las páginas del módulo.
 * Requiere (antes): supabase_config.js, permisos.js y main.js.
 * Expone window.PSM.
 * ==========================================================================*/
(function () {
  'use strict';
  if (window.PSM) return;

  const sb = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);

  // ------------------------------------------------------------------ Textos
  const ESTADOS = {
    pendiente:  'Pendiente',
    activa:     'Activa',
    suspendida: 'Suspendida',
    cancelada:  'Cancelada',
    recuperada: 'Recuperada'
  };
  const MOTIVOS_ESTADO = {
    pago_declinado: 'Pago declinado',
    solicitud_cliente: 'Solicitud del cliente',
    otro: 'Otro'
  };
  const PAGOS = {
    pendiente: 'Pendiente',
    pendiente_confirmar: 'Pendiente de confirmar',
    pagado: 'Pagado',
    pago_declinado: 'Pago declinado'
  };
  const SEGUIMIENTO_MOTIVOS = {
    confirmar_pago: 'Confirmar pago',
    envio_documentos: 'Envío de documentos',
    seguimiento_aplicacion: 'Seguimiento de aplicación',
    validacion_plan: 'Validación de plan',
    otro: 'Otro'
  };
  const SEGUIMIENTO_ESTADOS = {
    programado: 'Programado',
    completado: 'Completado',
    no_contesta: 'No contesta',
    cancelado: 'Cancelado'
  };
  const DOC_SUBTIPOS = {
    permiso_trabajo: 'Permiso de trabajo',
    residencia: 'Residencia',
    ciudadania_acta_nacimiento: 'Ciudadanía · Acta de nacimiento',
    ciudadania_pasaporte: 'Ciudadanía · Pasaporte',
    ciudadania_licencia: 'Ciudadanía · Licencia',
    ciudadania_naturalizacion: 'Ciudadanía · Naturalización',
    f1: 'F1',
    consentimiento: 'Consentimiento',
    evidencia: 'Evidencia',
    ssn: 'SSN',
    licencia: 'Licencia',
    audio: 'Audio',
    resumen_plan: 'Resumen del plan',
    factura_aseguradora: 'Factura de la aseguradora',
    carta_aseguradora: 'Carta de la aseguradora',
    tarjeta_seguro: 'Tarjeta del seguro',
    carta_uscis: 'Carta de USCIS',
    otro: 'Otro'
  };

  // ------------------------------------------------------------------ Formatos
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 'YYYY-MM-DD' se toma como fecha local (sin correr un día por zona horaria)
  function aFecha(v) {
    if (!v) return null;
    if (v instanceof Date) return v;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [a, m, d] = v.split('-').map(Number); return new Date(a, m - 1, d); }
    const f = new Date(v);
    return isNaN(f) ? null : f;
  }
  const dos = (n) => String(n).padStart(2, '0');
  function fecha(v) { const f = aFecha(v); return f ? `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()}` : ''; }
  function fechaHora(v) {
    const f = aFecha(v);
    if (!f) return '';
    const h = f.getHours(), m = f.getMinutes();
    return `${fecha(f)} ${((h + 11) % 12) + 1}:${dos(m)} ${h < 12 ? 'a. m.' : 'p. m.'}`;
  }
  function iso(f) { f = aFecha(f); return f ? `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}` : null; }
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function mesCorto(v) { const f = aFecha(v); return f ? MESES[f.getMonth()] : ''; }
  function mesLargo(v) { const f = aFecha(v); return f ? `${MESES_LARGOS[f.getMonth()]} ${f.getFullYear()}` : ''; }

  const fmtDinero = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const fmtNumero = new Intl.NumberFormat('en-US');
  const dinero = (v) => (v === null || v === undefined || v === '' ? '' : fmtDinero.format(Number(v)));
  const numero = (v) => fmtNumero.format(Number(v) || 0);
  const pct = (v, dec = 1) => `${(Number(v) || 0).toFixed(dec)}%`;

  // Hoy en Bogotá (zona del CRM), como 'YYYY-MM-DD'
  function hoy() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }

  function insignia(clase, texto) { return `<span class="psm-insignia ${esc(clase)}">${esc(texto)}</span>`; }
  const insigniaEstado = (e) => insignia(e, ESTADOS[e] || e);
  const insigniaPago = (e) => insignia(e, PAGOS[e] || e);
  const insigniaSeguimiento = (e) => insignia(e, SEGUIMIENTO_ESTADOS[e] || e);
  const nombrePlan = (codigo) => (codigo ? `Maxguard ${codigo}` : '');
  const insigniaPlan = (codigo) => insignia('plan', nombrePlan(codigo));

  function nombreCompleto(o) { return [o?.nombres, o?.apellidos].filter(Boolean).join(' '); }

  // ------------------------------------------------------------------ Usuario y permisos
  let listoPromesa = null;
  function listo() {
    if (listoPromesa) return listoPromesa;
    listoPromesa = new Promise((resolver) => {
      const cargado = () => typeof datosUsuario !== 'undefined' && datosUsuario && typeof permisosEfectivos !== 'undefined'
                            && Object.keys(permisosEfectivos).length > 0;
      if (cargado()) return resolver(datosUsuario);
      let vueltas = 0;
      const t = setInterval(async () => {
        if (cargado()) { clearInterval(t); return resolver(datosUsuario); }
        // main.js carga el usuario al abrir la página; si no lo hizo en 8 s, se carga aquí
        if (++vueltas === 80) {
          clearInterval(t);
          try { if (typeof cargarRolUsuario === 'function') await cargarRolUsuario(); } catch (e) { /* sin sesión */ }
          resolver(typeof datosUsuario !== 'undefined' ? datosUsuario : null);
        }
      }, 100);
    });
    return listoPromesa;
  }

  const puede = (clave) => (typeof tienePermiso === 'function' ? tienePermiso(clave) : false);
  const usuarioId = () => (typeof datosUsuario !== 'undefined' && datosUsuario ? datosUsuario.id : null);

  // Para páginas PSM: espera al usuario y, si no tiene psm_ver, lo lleva al inicio
  async function exigirAcceso(clave = 'psm_ver') {
    await listo();
    if (!puede(clave)) {
      window.location.href = './home.html';
      throw new Error('Sin acceso a PSM Maxguard');
    }
  }

  // ------------------------------------------------------------------ Supabase
  // Quita el prefijo técnico "PSM: " de los mensajes de la base de datos
  function mensajeError(error) {
    const m = (error && (error.message || error.error || error.msg)) || String(error || 'Error desconocido');
    if (error?.code === '42501' && !/^PSM:/.test(m)) return 'No tiene permiso para esta acción';
    return m.replace(/^PSM:\s*/, '');
  }

  async function rpc(nombre, params) {
    const { data, error } = await sb().rpc(nombre, params || {});
    if (error) throw Object.assign(new Error(mensajeError(error)), { original: error });
    return data;
  }

  // ------------------------------------------------------------------ Avisos
  let notyf = null;
  function aviso(mensaje, tipo = 'exito') {
    try {
      if (window.Notyf) {
        notyf ||= new Notyf({ duration: 3500, position: { x: 'right', y: 'top' }, dismissible: true });
        return tipo === 'error' ? notyf.error(mensaje) : notyf.success(mensaje);
      }
    } catch (e) { /* sin Notyf */ }
    if (tipo === 'error') alert(mensaje);
  }
  const error = (e) => aviso(typeof e === 'string' ? e : mensajeError(e), 'error');

  // ------------------------------------------------------------------ Dato sensible (ojo)
  // campos: ssn | documento_id (id del cliente) · ssn_dependiente (id del dependiente)
  //         clave_seguridad (id de la póliza) · tarjeta | ruta | cuenta (id del método de pago)
  const CAMPOS_PAGO = ['tarjeta', 'cvv', 'ruta', 'cuenta'];
  const VISIBLE_MS = 5 * 60 * 1000;

  function mascara(campo, ult4) {
    const u = ult4 ? esc(ult4) : '••••';
    switch (campo) {
      case 'ssn':
      case 'ssn_dependiente': return `•••-••-${u}`;
      case 'tarjeta':         return `•••• •••• •••• ${u}`;
      case 'clave_seguridad': return '••••••••';
      case 'ruta':            return '•••••••••';
      case 'cvv':             return '•••';
      default:                return `••••${u}`;
    }
  }

  function formatoCompleto(campo, valor) {
    const d = String(valor ?? '').replace(/\D/g, '');
    if ((campo === 'ssn' || campo === 'ssn_dependiente') && d.length === 9) return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
    if (campo === 'tarjeta' && d.length >= 13) return d.replace(/(.{4})(?=.)/g, '$1 ');
    return String(valor ?? '');
  }

  /**
   * Pinta un dato oculto con su ojo. Devuelve el elemento.
   *   PSM.datoSensible({ campo: 'ssn', id: clienteId, ult4: '6721' })
   * Sin el permiso correspondiente solo muestra la máscara.
   */
  function datoSensible({ campo, id, ult4 }) {
    const cont = document.createElement('span');
    cont.className = 'psm-sensible';
    const valor = document.createElement('span');
    valor.className = 'psm-sensible-valor';
    valor.innerHTML = mascara(campo, ult4);
    cont.appendChild(valor);

    const mod = window.PSM?.modulo || 'psm';   // 'cig' en las páginas de Complementario Cigna
    const permiso = CAMPOS_PAGO.includes(campo) ? `${mod}_ver_pago` : `${mod}_ver_sensible`;
    if (!id || !puede(permiso)) return cont;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'psm-ojo';
    btn.setAttribute('aria-label', 'Mostrar dato completo');
    btn.innerHTML = '<span class="material-symbols-rounded">visibility</span>';
    cont.appendChild(btn);

    let temporizador = null;
    const ocultar = () => {
      clearTimeout(temporizador);
      temporizador = null;
      valor.innerHTML = mascara(campo, ult4);
      cont.classList.remove('visible');
      btn.setAttribute('aria-label', 'Mostrar dato completo');
      btn.firstElementChild.textContent = 'visibility';
    };

    btn.addEventListener('click', async () => {
      if (cont.classList.contains('visible')) return ocultar();
      btn.disabled = true;
      try {
        const completo = await rpc(`${mod}_ver_dato`, { p_campo: campo, p_id: id });
        if (!completo) { aviso('Este dato no está registrado', 'error'); return; }
        valor.textContent = formatoCompleto(campo, completo);
        cont.classList.add('visible');
        btn.setAttribute('aria-label', 'Ocultar dato');
        btn.firstElementChild.textContent = 'visibility_off';
        temporizador = setTimeout(ocultar, VISIBLE_MS);
      } catch (e) {
        error(e);
      } finally {
        btn.disabled = false;
      }
    });

    // Si el elemento sale de la página, se borra el dato de la memoria
    cont._psmOcultar = ocultar;
    return cont;
  }

  // Oculta todos los datos visibles (por ejemplo, al cerrar un modal)
  function ocultarSensibles(raiz = document) {
    raiz.querySelectorAll('.psm-sensible.visible').forEach((el) => el._psmOcultar && el._psmOcultar());
  }

  // ------------------------------------------------------------------ Utilidades
  function debounce(fn, ms = 300) {
    let t = null;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  // Variación contra el periodo anterior: { texto, clase } o null si no hay base
  function variacion(actual, anterior) {
    if (anterior === null || anterior === undefined) return null;
    const a = Number(actual) || 0, b = Number(anterior) || 0;
    if (b === 0) return a === 0 ? { texto: '0%', clase: 'igual', flecha: '' } : null;
    const v = ((a - b) / b) * 100;
    if (Math.abs(v) < 0.05) return { texto: '0%', clase: 'igual', flecha: '' };
    return { texto: `${Math.abs(v).toFixed(1)}%`, clase: v > 0 ? 'sube' : 'baja', flecha: v > 0 ? '▲' : '▼' };
  }

  const parametro = (nombre) => new URLSearchParams(window.location.search).get(nombre);

  window.PSM = {
    sb, ESTADOS, MOTIVOS_ESTADO, PAGOS, SEGUIMIENTO_MOTIVOS, SEGUIMIENTO_ESTADOS, DOC_SUBTIPOS,
    esc, aFecha, fecha, fechaHora, iso, mesCorto, mesLargo, dinero, numero, pct, hoy,
    insignia, insigniaEstado, insigniaPago, insigniaSeguimiento, insigniaPlan, nombrePlan, nombreCompleto,
    listo, puede, usuarioId, exigirAcceso, rpc, mensajeError, aviso, error,
    datoSensible, ocultarSensibles, debounce, variacion, parametro
  };
})();
