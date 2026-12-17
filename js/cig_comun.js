/* ============================================================================
 * Ruta en el repo: js/cig_comun.js
 * Complementario Cigna: utilidades propias del módulo (window.CIG).
 * Requiere (antes): psm_comun.js (window.PSM).
 * ========================================================================== */
(function () {
  'use strict';
  // Las funciones compartidas de psm_comun.js / psm_archivos.js usan el prefijo cig_
  if (window.PSM) window.PSM.modulo = 'cig';

  const PLANES = {
    dental: 'Dental, Visión y Audición',
    accidente: 'Accidente',
    hospitalario: 'Hospitalario'
  };
  const PLANES_CORTOS = { dental: 'Dental', accidente: 'Accidente', hospitalario: 'Hospital' };
  const ICONOS = { dental: 'dentistry', accidente: 'personal_injury', hospitalario: 'local_hospital' };
  const COBERTURAS = {
    individual: 'Individual',
    individual_conyuge: 'Individual + cónyuge',
    individual_hijos: 'Individual + hijos',
    familia: 'Familia'
  };
  const NIVELES = { core: 'Core', preferred: 'Preferred', premier: 'Premier' };

  const formatoDinero = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  function dinero(v) {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    return Number.isFinite(n) ? formatoDinero.format(n) : '—';
  }

  function insigniaPlan(tipo) {
    if (!PLANES[tipo]) return '';
    return `<span class="cig-plan cig-plan-${tipo}" title="${PSM.esc(PLANES[tipo])}">`
      + `<span class="material-symbols-rounded">${ICONOS[tipo]}</span>${PSM.esc(PLANES_CORTOS[tipo])}</span>`;
  }

  function insigniasPlanes(lista) {
    const tipos = (lista || []).filter((t) => PLANES[t]);
    if (!tipos.length) return '<span class="psm-tenue">Sin planes</span>';
    return `<span class="cig-planes">${tipos.map(insigniaPlan).join('')}</span>`;
  }

  function textoPlanes(lista) {
    return (lista || []).map((t) => PLANES[t] || t).join(' + ');
  }

  const OPCIONES_HOSP = { un_dia: '1 día', dias: 'Varios días' };
  // Resumen legible de los detalles de un plan
  function textoDetalles(d, tipo) {
    if (!d || typeof d !== 'object') return '';
    const partes = [];
    if (d.nivel) partes.push(`Nivel ${NIVELES[d.nivel] || d.nivel}`);
    if (d.beneficio_maximo !== undefined) partes.push(`Beneficio máx. ${dinero(d.beneficio_maximo)}`);
    if (d.deducible !== undefined) partes.push(`Deducible ${dinero(d.deducible)}`);
    if (d.preventivo) partes.push(`Preventivo ${d.preventivo === 'completo' ? 'completo' : 'incremental'}`);
    if (d.opcion) partes.push(d.opcion === 'dias' ? `${d.dias} días` : '1 día');
    if (d.monto !== undefined && tipo !== 'dental') partes.push(`${dinero(d.monto)} por día`);
    return partes.join(' · ');
  }

  window.CIG = { PLANES, PLANES_CORTOS, ICONOS, COBERTURAS, NIVELES, OPCIONES_HOSP, dinero, textoDetalles, insigniaPlan, insigniasPlanes, textoPlanes };
})();
