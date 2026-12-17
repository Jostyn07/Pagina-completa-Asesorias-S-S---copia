/* ============================================================================
 * Ruta en el repo: js/cig_aplicacion_planes.js
 * Ficha de la aplicación Cigna: pestaña Planes (dental, accidente, hospitalario).
 * Requiere (antes): psm_comun.js, cig_comun.js, cig_aplicacion.js (PSM.ficha).
 * ========================================================================== */
(function () {
  'use strict';
  const esc = (v) => PSM.esc(v);
  const TIPOS = ['dental', 'accidente', 'hospitalario'];
  const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(n * 100) / 100;

  let F = null;
  let planes = [];          // planes activos de la aplicación
  let riders = [];          // catálogo cig_riders
  let coberturas = [];      // catálogo cig_tipos_cobertura
  let catalogos = false;
  let editando = null;      // tipo en edición

  const caja = () => document.getElementById('fPlanes');
  const editable = () => F.puedeEditar() && ['pendiente', 'activa'].includes(F.poliza?.estado) && !F.poliza?.archivado;
  const planDe = (t) => planes.find((p) => p.tipo === t);
  const nombreRider = (id) => riders.find((r) => r.id === Number(id))?.nombre || `Rider ${id}`;

  async function cargarCatalogos() {
    if (catalogos) return;
    const [cob, rid] = await Promise.all([
      PSM.sb().from('cig_tipos_cobertura').select('codigo, nombre, orden').order('orden'),
      PSM.sb().from('cig_riders').select('id, tipo_plan, nombre, con_monto, orden').order('orden')
    ]);
    if (cob.error) throw cob.error;
    if (rid.error) throw rid.error;
    coberturas = (cob.data && cob.data.length) ? cob.data : Object.entries(CIG.COBERTURAS).map(([codigo, nombre]) => ({ codigo, nombre }));
    riders = (rid.data || []).map((r) => ({ ...r, id: Number(r.id) }));
    catalogos = true;
  }

  async function cargar() {
    await cargarCatalogos();
    const { data, error } = await PSM.sb().from('cig_planes')
      .select('id, tipo, tipo_cobertura, prima_base, riders, prima, detalles, actualizado_en')
      .eq('aplicacion_id', F.id).eq('activo', true);
    if (error) throw error;
    planes = data || [];
    editando = null;
    pintar();
  }

  // ------------------------------------------------------------------ Vista
  const nombreCobertura = (c) => coberturas.find((x) => x.codigo === c)?.nombre || CIG.COBERTURAS[c] || c || '';

  function filaRiders(p) {
    const lista = Array.isArray(p.riders) ? p.riders : [];
    if (!lista.length) return '';
    return `<ul class="cig-ficha-riders">${lista.map((r) => `<li><span>${esc(nombreRider(r.rider_id))}${r.monto ? ` · ${esc(CIG.dinero(r.monto))}` : ''}</span>
      <strong>${esc(CIG.dinero(r.prima))}</strong></li>`).join('')}</ul>`;
  }

  function tarjeta(t) {
    const p = planDe(t);
    const puede = editable();
    const icono = `<span class="cig-plan-icono cig-plan-${t}"><span class="material-symbols-rounded">${CIG.ICONOS[t]}</span></span>`;
    if (editando === t) return `<article class="cig-ficha-plan editando" data-plan="${t}">${cabecera(t, p, icono, false)}${formulario(t, p)}</article>`;
    if (!p) {
      return `<article class="cig-ficha-plan vacio" data-plan="${t}">
        <div class="cig-ficha-plan-cab">${icono}<span class="cig-plan-nombre">${esc(CIG.PLANES[t])}</span>
          <span class="psm-tenue">No incluido</span>
          ${puede ? `<button type="button" class="psm-btn psm-btn-chico" data-accion="editar"><span class="material-symbols-rounded">add</span>Agregar</button>` : ''}
        </div></article>`;
    }
    return `<article class="cig-ficha-plan" data-plan="${t}">
      ${cabecera(t, p, icono, puede)}
      <dl class="cig-ficha-datos">
        <div><dt>Tipo de cobertura</dt><dd>${esc(nombreCobertura(p.tipo_cobertura))}</dd></div>
        <div><dt>Prima del plan</dt><dd>${esc(CIG.dinero(p.prima_base))}</dd></div>
        <div class="ancho"><dt>Detalles</dt><dd>${esc(CIG.textoDetalles(p.detalles, t)) || '—'}</dd></div>
      </dl>
      ${filaRiders(p)}
    </article>`;
  }

  function cabecera(t, p, icono, botones) {
    return `<div class="cig-ficha-plan-cab">${icono}<span class="cig-plan-nombre">${esc(CIG.PLANES[t])}</span>
      <strong class="cig-plan-total" data-total>${esc(CIG.dinero(p ? p.prima : 0))}</strong>
      ${botones ? `<button type="button" class="psm-btn psm-btn-chico" data-accion="editar"><span class="material-symbols-rounded">edit</span>Editar</button>
        <button type="button" class="psm-btn psm-btn-chico psm-btn-icono" data-accion="quitar" aria-label="Quitar plan" title="Quitar plan"><span class="material-symbols-rounded">delete</span></button>` : ''}
    </div>`;
  }

  function pintar() {
    const el = caja();
    if (!el) return;
    el.innerHTML = TIPOS.map(tarjeta).join('');
    const total = r2(planes.reduce((a, p) => a + Number(p.prima || 0), 0));
    document.getElementById('fPlanesTotal').textContent = CIG.dinero(total);
    F.pintarCuenta?.('planes', planes.length);
    if (editando) recalcular();
  }

  // ------------------------------------------------------------------ Formulario
  const radios = (name, opciones, valor) => `<div class="psm-opciones psm-opciones-chicas" data-grupo="${name}" role="radiogroup">${
    opciones.map(([v, e]) => `<label class="psm-opcion"><input type="radio" name="pl_${name}" value="${esc(v)}"${String(valor) === String(v) ? ' checked' : ''}><span>${esc(e)}</span></label>`).join('')}</div>`;
  const campo = (etq, html, extra = '') => `<div class="psm-campo"${extra}><label>${etq}<span class="req">*</span></label>${html}<span class="psm-error"></span></div>`;
  const dineroInput = (nombre, v) => `<input type="text" class="psm-input" data-f="${nombre}" data-mascara="dinero" inputmode="decimal" placeholder="0.00" value="${v === null || v === undefined || v === '' ? '' : Number(v).toFixed(2)}">`;

  function formulario(t, p) {
    const d = p?.detalles || {};
    const sel = `<select class="psm-select" data-f="cobertura"><option value="">Selecciona...</option>${
      coberturas.map((c) => `<option value="${esc(c.codigo)}"${p?.tipo_cobertura === c.codigo ? ' selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>`;
    let h = campo('Tipo de cobertura', sel) + campo('Prima mensual (USD)', dineroInput('prima', p?.prima_base));
    const niveles = Object.entries(CIG.NIVELES);
    if (t === 'dental') {
      h += campo('Deducible', radios('deducible', [['0', '$0'], ['50', '$50'], ['100', '$100']], d.deducible));
      h += campo('Preventivo', radios('preventivo', [['incremental', 'Incremental'], ['completo', 'Completo']], d.preventivo));
      h += campo('Beneficio máximo anual (USD)', dineroInput('beneficio', d.beneficio_maximo));
    } else {
      h += campo('Nivel', radios('nivel', niveles, d.nivel));
    }
    if (t === 'hospitalario') {
      h += campo('Opción de beneficio', radios('opcion', Object.entries(CIG.OPCIONES_HOSP), d.opcion));
      h += campo('Número de días', `<input type="text" class="psm-input" data-f="dias" inputmode="numeric" placeholder="1 - 365" value="${d.dias ?? ''}">`, ` data-campo-dias${d.opcion === 'dias' ? '' : ' hidden'}`);
      h += campo('Monto por día (USD)', dineroInput('monto', d.monto));
    }
    const propios = riders.filter((r) => r.tipo_plan === t);
    const actuales = new Map((p?.riders || []).map((r) => [Number(r.rider_id), r]));
    if (propios.length) {
      h += `<div class="psm-campo cig-riders"><label>Riders</label><div class="cig-riders-lista">${propios.map((r) => {
        const a = actuales.get(r.id);
        const oculto = a ? '' : ' hidden';
        return `<div class="cig-rider" data-rider-id="${r.id}" data-con-monto="${r.con_monto ? '1' : ''}">
          <label class="psm-check"><input type="checkbox" data-rider-sel${a ? ' checked' : ''}><span>${esc(r.nombre)}</span></label>
          ${r.con_monto ? `<div class="psm-campo" data-rider-campo${oculto}><label>Monto del beneficio (USD)<span class="req">*</span></label>
            <input type="text" class="psm-input" data-rider-monto data-mascara="dinero" inputmode="decimal" placeholder="0.00" value="${a?.monto ? Number(a.monto).toFixed(2) : ''}"><span class="psm-error"></span></div>` : ''}
          <div class="psm-campo" data-rider-campo${oculto}><label>Prima mensual (USD)<span class="req">*</span></label>
            <input type="text" class="psm-input" data-rider-prima data-mascara="dinero" inputmode="decimal" placeholder="0.00" value="${a ? Number(a.prima).toFixed(2) : ''}"><span class="psm-error"></span></div>
        </div>`;
      }).join('')}</div></div>`;
    }
    return `<form class="cig-ficha-form" novalidate>
      <div class="psm-rejilla">${h}</div>
      <div class="cig-ficha-form-acciones">
        <button type="button" class="psm-btn" data-accion="cancelar">Cancelar</button>
        <button type="submit" class="psm-btn psm-btn-primario"><span class="material-symbols-rounded">save</span>${p ? 'Guardar plan' : 'Agregar plan'}</button>
      </div>
    </form>`;
  }

  const articulo = () => caja().querySelector('.cig-ficha-plan.editando');
  const valorRadio = (art, name) => art.querySelector(`input[name="pl_${name}"]:checked`)?.value || '';
  const valorF = (art, f) => art.querySelector(`[data-f="${f}"]`)?.value.trim() || '';
  const ridersMarcados = (art) => [...art.querySelectorAll('.cig-rider')].filter((r) => r.querySelector('[data-rider-sel]').checked);

  function recalcular() {
    const art = articulo();
    if (!art) return;
    art.querySelectorAll('.cig-rider').forEach((r) => {
      const on = r.querySelector('[data-rider-sel]').checked;
      r.querySelectorAll('[data-rider-campo]').forEach((c) => { c.hidden = !on; });
    });
    const dias = art.querySelector('[data-campo-dias]');
    if (dias) dias.hidden = valorRadio(art, 'opcion') !== 'dias';
    const total = num(valorF(art, 'prima')) + ridersMarcados(art).reduce((a, r) => a + num(r.querySelector('[data-rider-prima]').value), 0);
    art.querySelector('[data-total]').textContent = CIG.dinero(r2(total));
  }

  function validar(art, t) {
    const errores = [];
    const marcar = (el, msg) => {
      const c = el?.closest('.psm-campo');
      if (!c) return;
      c.classList.toggle('con-error', !!msg);
      const e = c.querySelector(':scope > .psm-error');
      if (e) e.textContent = msg || '';
      if (msg) errores.push(el);
    };
    const monto = (el, cero = false) => {
      const v = el.value.trim();
      marcar(el, !v ? 'Obligatorio' : ((cero ? num(v) >= 0 : num(v) > 0) && num(v) < 1000000 ? '' : 'Debe ser mayor que 0'));
    };
    const grupo = (name) => marcar(art.querySelector(`[data-grupo="${name}"]`), valorRadio(art, name) ? '' : 'Selecciona una opción');
    const q = (f) => art.querySelector(`[data-f="${f}"]`);
    marcar(q('cobertura'), q('cobertura').value ? '' : 'Selecciona la cobertura');
    monto(q('prima'));
    if (t === 'dental') { grupo('deducible'); grupo('preventivo'); monto(q('beneficio')); } else grupo('nivel');
    if (t === 'hospitalario') {
      grupo('opcion');
      if (valorRadio(art, 'opcion') === 'dias') {
        const d = q('dias').value.trim();
        marcar(q('dias'), !d ? 'Obligatorio' : (/^\d+$/.test(d) && +d >= 1 && +d <= 365 ? '' : 'Entre 1 y 365'));
      } else marcar(q('dias'), '');
      monto(q('monto'));
    }
    ridersMarcados(art).forEach((r) => {
      if (r.dataset.conMonto === '1') monto(r.querySelector('[data-rider-monto]'));
      monto(r.querySelector('[data-rider-prima]'), true);
    });
    errores[0]?.focus?.();
    return !errores.length;
  }

  function payload(art, t) {
    let detalles;
    if (t === 'dental') {
      detalles = { beneficio_maximo: num(valorF(art, 'beneficio')), deducible: Number(valorRadio(art, 'deducible')), preventivo: valorRadio(art, 'preventivo') };
    } else if (t === 'accidente') {
      detalles = { nivel: valorRadio(art, 'nivel') };
    } else {
      const op = valorRadio(art, 'opcion');
      detalles = { nivel: valorRadio(art, 'nivel'), opcion: op, dias: op === 'dias' ? Number(valorF(art, 'dias')) : null, monto: num(valorF(art, 'monto')) };
    }
    return {
      tipo: t, tipo_cobertura: valorF(art, 'cobertura'), forma_pago: 'eft_mensual',
      prima_base: r2(num(valorF(art, 'prima'))), detalles,
      riders: ridersMarcados(art).map((r) => ({
        rider_id: Number(r.dataset.riderId),
        monto: r.dataset.conMonto === '1' ? num(r.querySelector('[data-rider-monto]').value) : null,
        prima: r2(num(r.querySelector('[data-rider-prima]').value))
      }))
    };
  }

  async function despuesDeCambio() {
    await F.recargarPoliza();
    await cargar();
    PSM.fichaPagos?.alCambiarPoliza?.();
    if (F.cargados?.has('historial')) F.cargados.delete('historial');
  }

  async function guardar(art) {
    const t = art.dataset.plan;
    if (!validar(art, t)) return;
    const boton = art.querySelector('button[type="submit"]');
    boton.disabled = true;
    try {
      await F.rpc('cig_guardar_plan', { p_aplicacion: F.id, pl: payload(art, t) });
      PSM.aviso(planDe(t) ? 'Plan actualizado' : 'Plan agregado');
      await despuesDeCambio();
    } catch (e) {
      PSM.error(e);
      boton.disabled = false;
    }
  }

  async function quitar(t) {
    if (planes.length <= 1) {
      PSM.error('La aplicación debe conservar al menos un plan. Para terminarla, cámbiale el estado a cancelada.');
      return;
    }
    const ok = await F.confirmar({
      titulo: 'Quitar plan', texto: `Se quitará el plan ${CIG.PLANES[t]} y la mensualidad se recalculará.`,
      boton: 'Quitar plan', peligro: true
    });
    if (!ok) return;
    try {
      await F.rpc('cig_quitar_plan', { p_aplicacion: F.id, p_tipo: t });
      PSM.aviso('Plan quitado');
      await despuesDeCambio();
    } catch (e) { PSM.error(e); }
  }

  function enlazar() {
    const el = caja();
    if (!el || el.dataset.enlazado) return;
    el.dataset.enlazado = '1';
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-accion]');
      if (!b) return;
      const t = b.closest('[data-plan]').dataset.plan;
      if (b.dataset.accion === 'editar') {
        if (editando && editando !== t && !window.confirm('Hay otro plan en edición. ¿Descartar esos cambios?')) return;
        editando = t; pintar();
        articulo()?.querySelector('[data-f="cobertura"]')?.focus();
      } else if (b.dataset.accion === 'cancelar') { editando = null; pintar(); }
      else if (b.dataset.accion === 'quitar') quitar(t);
    });
    el.addEventListener('input', (ev) => {
      const i = ev.target;
      if (i.dataset.mascara === 'dinero') {
        const limpio = i.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
        const [ent, dec] = limpio.split('.');
        i.value = dec !== undefined ? `${ent}.${dec.slice(0, 2)}` : ent;
      }
      if (i.dataset.f === 'dias') i.value = i.value.replace(/\D/g, '').slice(0, 3);
      recalcular();
    });
    el.addEventListener('change', recalcular);
    el.addEventListener('submit', (ev) => {
      ev.preventDefault();
      guardar(ev.target.closest('.cig-ficha-plan'));
    });
  }

  function iniciar(ficha) {
    F = ficha;
    enlazar();
  }

  PSM.fichaPlanes = { iniciar, cargar };
})();
