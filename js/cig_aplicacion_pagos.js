/* ============================================================================
 * Ruta en el repo: js/cig_aplicacion_pagos.js
 * Ficha de la aplicación Cigna: pestaña "Método de pago" (EFT mensual).
 * Tarjeta del método activo (datos completos con el ojo, cig_ver_pago),
 * registrar o cambiar el método (cig_guardar_metodo_pago), desactivarlo y la
 * tabla de pagos mensuales con el estado editable (cig_editar_pago).
 * Necesita js/psm_comun.js y js/cig_aplicacion.js (PSM.ficha).
 * ==========================================================================*/
(function () {
  'use strict';
  if (!window.PSM) return;

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);
  const sb = () => PSM.sb();
  let F = null;
  let metodo = null;
  let pagos = [];

  const COLS_METODO = 'id, tipo, titular, tarjeta_tipo, tarjeta_ult4, tarjeta_vencimiento, banco_nombre, banco_cuenta_ult4, ' +
    'banco_tipo_cuenta, dia_cobro, facturacion_misma_dir, facturacion_direccion, activo, created_at';
  const TIPOS = { tarjeta: 'Tarjeta', cuenta_bancaria: 'Cuenta bancaria', manual: 'Pago manual' };
  const ORDEN_ESTADOS = ['pendiente', 'pendiente_confirmar', 'pagado', 'pago_declinado'];

  const puedeEditar = () => PSM.puede('cig_editar_pago');
  const valor = (id) => $(id).value.trim();

  // ------------------------------------------------------------------ Carga
  async function cargar() {
    const [m, p] = await Promise.all([
      sb().from('cig_metodos_pago').select(COLS_METODO).eq('aplicacion_id', F.id).eq('activo', true).maybeSingle(),
      sb().from('cig_pagos_mensuales').select('id, mes, monto, estado, registrado_por, actualizado_en').eq('aplicacion_id', F.id).order('mes')
    ]);
    if (m.error) throw m.error;
    if (p.error) throw p.error;
    metodo = m.data;
    pagos = p.data || [];
    pintarMetodo();
    pintarPagos();
  }

  // ------------------------------------------------------------------ Método
  function fila(etiqueta, contenido) {
    return `<div class="psm-dato-fila"><span>${esc(etiqueta)}</span>${typeof contenido === 'string' ? `<strong>${contenido}</strong>` : '<strong data-hueco></strong>'}</div>`;
  }

  function pintarMetodo() {
    const cont = $('fMetodo');
    PSM.ocultarSensibles(cont);
    $('fPagoCambiar').hidden = !puedeEditar();
    $('fPagoCambiar').querySelector('span:last-child').textContent = metodo ? 'Cambiar método' : 'Registrar método';
    $('fPagoDesactivar').hidden = !puedeEditar() || !metodo;

    if (!metodo) {
      cont.innerHTML = `<div class="psm-vacio"><span class="material-symbols-rounded">credit_card_off</span>Sin método de pago activo</div>`;
      return;
    }
    const m = metodo;
    const huecos = [];
    let visual = '';
    let filas = fila('Tipo', esc(TIPOS[m.tipo] || m.tipo)) + fila('Titular', esc(m.titular));

    if (m.tipo === 'tarjeta') {
      visual = `
        <div class="psm-tarjeta-visual">
          <div class="psm-tv-arriba"><span class="material-symbols-rounded">contactless</span><strong>${esc(m.tarjeta_tipo || '')}</strong></div>
          <div class="psm-tv-numero">•••• •••• •••• ${esc(m.tarjeta_ult4 || '')}</div>
          <div class="psm-tv-abajo"><div><span>Titular</span><strong>${esc(m.titular)}</strong></div>
            <div><span>Vence</span><strong>${esc(m.tarjeta_vencimiento || '')}</strong></div></div>
        </div>`;
      filas += fila('Número', null);
      huecos.push({ campo: 'tarjeta', ult4: m.tarjeta_ult4 });
      filas += fila('CVV', null);
      huecos.push({ campo: 'cvv', ult4: null });
      filas += fila('Vencimiento', esc(m.tarjeta_vencimiento || '') + (vencida(m.tarjeta_vencimiento) ? ' <span class="psm-insignia cancelada">Vencida</span>' : ''));
    } else if (m.tipo === 'cuenta_bancaria') {
      filas += fila('Banco', esc(m.banco_nombre || ''));
      filas += fila('Número de ruta', null);
      huecos.push({ campo: 'ruta', ult4: null });
      filas += fila('Número de cuenta', null);
      huecos.push({ campo: 'cuenta', ult4: m.banco_cuenta_ult4 });
      filas += fila('Tipo de cuenta', esc(m.banco_tipo_cuenta === 'ahorros' ? 'Ahorros' : 'Corriente'));
    }
    filas += fila('Día de cobro', esc(String(m.dia_cobro)));
    filas += fila('Facturación', esc(m.facturacion_misma_dir ? 'Misma dirección residencial' : (m.facturacion_direccion || '')));
    filas += fila('Registrado', esc(PSM.fecha(m.created_at)));

    cont.innerHTML = `<div class="psm-metodo">${visual}<div class="psm-datos-lista">${filas}</div></div>`;
    cont.querySelectorAll('[data-hueco]').forEach((el, i) => el.appendChild(PSM.datoSensible({ campo: huecos[i].campo, id: m.id, ult4: huecos[i].ult4 })));
  }

  function vencida(v) {
    const r = /^(\d{2})\/(\d{2})$/.exec(v || '');
    if (!r) return false;
    const fin = new Date(2000 + Number(r[2]), Number(r[1]), 1);   // primer día del mes siguiente
    return fin <= new Date();
  }

  // ------------------------------------------------------------------ Modal del método
  function tipoElegido() { return document.querySelector('input[name="fMpTipo"]:checked')?.value || ''; }

  function mostrarCamposTipo() {
    const t = tipoElegido();
    document.querySelectorAll('#fModalPago .psm-mp').forEach((c) => {
      const mp = c.dataset.mp;
      c.hidden = !t || (mp !== 'comun' && mp !== t);
    });
  }

  function abrirModal() {
    const m = metodo;
    document.querySelectorAll('input[name="fMpTipo"]').forEach((r) => { r.checked = m ? r.value === m.tipo : false; });
    $('fMpTitular').value = m ? m.titular : PSM.nombreCompleto(F.cliente);
    $('fMpTarjetaTipo').value = '';
    $('fMpTarjetaNumero').value = '';
    $('fMpVence').value = '';
    $('fMpCvv').value = '';
    $('fMpBanco').value = '';
    $('fMpRuta').value = '';
    $('fMpCuenta').value = '';
    $('fMpTipoCuenta').value = '';
    $('fMpDia').value = m ? String(m.dia_cobro) : '';
    $('fMpMisma').checked = m ? m.facturacion_misma_dir : true;
    $('fMpFacturacion').value = m?.facturacion_direccion || '';
    $('fMpFacturacion').hidden = $('fMpMisma').checked;
    $('fPagoTitulo').textContent = m ? 'Cambiar método de pago' : 'Registrar método de pago';
    document.querySelectorAll('#fModalPago .psm-campo').forEach((c) => F.errorCampo(c.querySelector('input, select'), ''));
    $('fMpTipos').classList.remove('invalido');
    mostrarCamposTipo();
    F.abrirModal('fModalPago');
  }

  function validarModal() {
    const t = tipoElegido();
    const errores = {};
    if (!t) errores.tipo = true;
    if (!valor('fMpTitular')) errores.fMpTitular = 'Obligatorio';
    if (t === 'tarjeta') {
      if (!$('fMpTarjetaTipo').value) errores.fMpTarjetaTipo = 'Obligatorio';
      const n = F.digitos(valor('fMpTarjetaNumero'));
      if (!n) errores.fMpTarjetaNumero = 'Obligatorio';
      else if (n.length < 13 || !F.luhn(n)) errores.fMpTarjetaNumero = 'Número de tarjeta no válido';
      const v = valor('fMpVence');
      const r = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(v);
      if (!v) errores.fMpVence = 'Obligatorio';
      else if (!r) errores.fMpVence = 'Formato MM/AA';
      else if (vencida(v)) errores.fMpVence = 'La tarjeta está vencida';
      const largo = $('fMpTarjetaTipo').value === 'American Express' ? 4 : 3;
      const cvv = valor('fMpCvv');
      if (!cvv) errores.fMpCvv = 'Obligatorio';
      else if (!new RegExp(`^\\d{${largo}}$`).test(cvv)) errores.fMpCvv = `Debe tener ${largo} dígitos`;
    }
    if (t === 'cuenta_bancaria') {
      if (!valor('fMpBanco')) errores.fMpBanco = 'Obligatorio';
      if (!/^\d{9}$/.test(valor('fMpRuta'))) errores.fMpRuta = valor('fMpRuta') ? 'Debe tener 9 dígitos' : 'Obligatorio';
      if (!/^\d{4,17}$/.test(valor('fMpCuenta'))) errores.fMpCuenta = valor('fMpCuenta') ? 'Entre 4 y 17 dígitos' : 'Obligatorio';
      if (!$('fMpTipoCuenta').value) errores.fMpTipoCuenta = 'Obligatorio';
    }
    const dia = Number(valor('fMpDia'));
    if (!valor('fMpDia')) errores.fMpDia = 'Obligatorio';
    else if (!(dia >= 1 && dia <= 31)) errores.fMpDia = 'Entre 1 y 31';
    if (!$('fMpMisma').checked && !valor('fMpFacturacion')) errores.fMpFacturacion = 'Obligatorio';

    $('fMpTipos').classList.toggle('invalido', !!errores.tipo);
    ['fMpTitular', 'fMpTarjetaTipo', 'fMpTarjetaNumero', 'fMpVence', 'fMpCvv', 'fMpBanco', 'fMpRuta', 'fMpCuenta', 'fMpTipoCuenta', 'fMpDia', 'fMpFacturacion']
      .forEach((id) => F.errorCampo($(id), errores[id] || ''));
    return Object.keys(errores).length === 0;
  }

  async function guardarMetodo(ev) {
    ev.preventDefault();
    if (!validarModal()) {
      if (!tipoElegido()) PSM.error('Elige el tipo de método');
      return;
    }
    const t = tipoElegido();
    const mp = {
      tipo: t, titular: valor('fMpTitular'),
      tarjeta_tipo: t === 'tarjeta' ? $('fMpTarjetaTipo').value : null,
      tarjeta_numero: t === 'tarjeta' ? F.digitos(valor('fMpTarjetaNumero')) : null,
      tarjeta_vencimiento: t === 'tarjeta' ? valor('fMpVence') : null,
      tarjeta_cvv: t === 'tarjeta' ? valor('fMpCvv') : null,
      banco_nombre: t === 'cuenta_bancaria' ? valor('fMpBanco') : null,
      banco_ruta: t === 'cuenta_bancaria' ? valor('fMpRuta') : null,
      banco_cuenta: t === 'cuenta_bancaria' ? valor('fMpCuenta') : null,
      banco_tipo_cuenta: t === 'cuenta_bancaria' ? $('fMpTipoCuenta').value : null,
      dia_cobro: Number(valor('fMpDia')),
      facturacion_misma_dir: $('fMpMisma').checked,
      facturacion_direccion: $('fMpMisma').checked ? null : valor('fMpFacturacion')
    };
    const b = $('fMpGuardar');
    b.disabled = true;
    try {
      await F.rpc('cig_guardar_metodo_pago', { p_aplicacion: F.id, mp });
      F.cerrarModal('fModalPago');
      ['fMpTarjetaNumero', 'fMpCvv', 'fMpRuta', 'fMpCuenta'].forEach((id) => { $(id).value = ''; });
      await cargar();
      PSM.aviso('Método de pago guardado');
    } catch (e) {
      PSM.error(e);
    } finally {
      b.disabled = false;
    }
  }

  async function desactivar() {
    const r = await F.confirmar({
      titulo: 'Desactivar método de pago',
      texto: `${TIPOS[metodo.tipo]} · ${metodo.titular}`,
      boton: 'Desactivar', peligro: true
    });
    if (!r) return;
    try {
      await F.rpc('cig_desactivar_metodo_pago', { p_aplicacion: F.id });
      await cargar();
      PSM.aviso('Método de pago desactivado');
    } catch (e) {
      PSM.error(e);
    }
  }

  // ------------------------------------------------------------------ Pagos mensuales
  function pintarPagos() {
    const editar = puedeEditar();
    const mesActual = PSM.hoy().slice(0, 7);
    $('fPagos').innerHTML = pagos.length ? pagos.map((p) => {
      const actual = p.mes.slice(0, 7) === mesActual;
      const estado = editar
        ? `<select class="psm-select psm-select-pago ${esc(p.estado)}" data-pago="${esc(p.id)}" aria-label="Estado de ${esc(PSM.mesLargo(p.mes))}">
            ${ORDEN_ESTADOS.map((e) => `<option value="${e}" ${e === p.estado ? 'selected' : ''}>${esc(PSM.PAGOS[e])}</option>`).join('')}</select>`
        : PSM.insigniaPago(p.estado);
      return `<tr class="${actual ? 'psm-fila-actual' : ''}">
        <td class="psm-nowrap"><span class="psm-mes">${esc(PSM.mesLargo(p.mes))}</span>${actual ? ' <span class="psm-insignia plan">Este mes</span>' : ''}</td>
        <td class="psm-nowrap">${esc(PSM.dinero(p.monto))}</td>
        <td>${estado}</td>
        <td>${esc(F.nombreUsuario(p.registrado_por) || '—')}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="4" class="psm-vacio-celda">Sin meses generados</td></tr>';

    // Pagado hasta: último mes de la racha de pagos desde el inicio
    let hasta = null;
    for (const p of pagos) { if (p.estado === 'pagado') hasta = p.mes; else break; }
    const pagados = pagos.filter((p) => p.estado === 'pagado').length;
    $('fPagadoHasta').textContent = hasta ? `Pagado hasta ${PSM.mesLargo(hasta)}` : 'Sin pagos';
    $('fPagadoHasta').title = `${pagados} de ${pagos.length} meses pagados`;
  }

  async function cambiarEstadoPago(sel) {
    const p = pagos.find((x) => x.id === sel.dataset.pago);
    if (!p) return;
    const nuevo = sel.value;
    if (nuevo === 'pago_declinado') {
      const r = await F.confirmar({
        titulo: 'Marcar pago declinado',
        texto: `${PSM.mesLargo(p.mes)} · ${PSM.dinero(p.monto)}. Se creará un seguimiento para confirmar el pago.`,
        boton: 'Marcar declinado', peligro: true
      });
      if (!r) { sel.value = p.estado; return; }
    }
    sel.disabled = true;
    try {
      await F.actualizar('cig_pagos_mensuales', p.id, { estado: nuevo });
      await cargar();
      if (nuevo === 'pago_declinado') F.cargados.delete('seguimiento');
      if (F.poliza.estado === 'pendiente' && nuevo === 'pagado') await F.recargarPoliza();
    } catch (e) {
      PSM.error(e);
      sel.value = p.estado;
      sel.disabled = false;
    }
  }

  // ------------------------------------------------------------------ Inicio
  function iniciar(ficha) {
    F = ficha;
    $('fPagoCambiar').addEventListener('click', abrirModal);
    $('fPagoDesactivar').addEventListener('click', desactivar);
    $('fMpTipos').addEventListener('change', () => { $('fMpTipos').classList.remove('invalido'); mostrarCamposTipo(); });
    $('fMpMisma').addEventListener('change', (ev) => {
      $('fMpFacturacion').hidden = ev.target.checked;
      if (!ev.target.checked) $('fMpFacturacion').focus();
      else F.errorCampo($('fMpFacturacion'), '');
    });
    $('fFormPago').addEventListener('submit', guardarMetodo);
    // Los números completos no se quedan en el formulario al cerrarlo
    $('fModalPago').addEventListener('psm-cerrado', () => ['fMpTarjetaNumero', 'fMpCvv', 'fMpRuta', 'fMpCuenta'].forEach((id) => { $(id).value = ''; }));
    $('fMpCvv').addEventListener('input', (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 4); });
    $('fPagos').addEventListener('change', (ev) => { if (ev.target.dataset.pago) cambiarEstadoPago(ev.target); });
  }

  // Tras cambiar prima o fechas de la aplicación (o los planes), los meses se recalculan en la base
  function alCambiarPoliza() {
    if (F?.cargados.has('pago')) cargar().catch(PSM.error);
  }

  PSM.fichaPagos = { iniciar, cargar, alCambiarPoliza };
})();
