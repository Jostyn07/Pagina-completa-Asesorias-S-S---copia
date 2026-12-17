/* ============================================================================
 * Ruta en el repo: js/cig_dashboard.js
 * Complementario Cigna: dashboard (pages/cig.html).
 * Todos los datos llegan en una sola llamada: cig_dashboard(desde, hasta).
 * Requiere (antes): psm_comun.js, cig_comun.js y ApexCharts.
 * ==========================================================================*/
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const oscuro = () => document.documentElement.getAttribute('data-theme') === 'dark';

  // Colores validados (claro / oscuro). Estado: identidad + etiqueta en la leyenda.
  const COLORES_ESTADO = {
    claro:  { activa: '#0d9488', pendiente: '#d97706', suspendida: '#0284c7', cancelada: '#dc2626', recuperada: '#7c3aed' },
    oscuro: { activa: '#0d9488', pendiente: '#d97706', suspendida: '#0ea5e9', cancelada: '#ef4444', recuperada: '#8b5cf6' }
  };
  // Planes: un color por tipo (mismo tono que sus insignias en el listado)
  const COLORES_PLAN = {
    claro:  { dental: '#2563eb', accidente: '#ea580c', hospitalario: '#db2777' },
    oscuro: { dental: '#60a5fa', accidente: '#fb923c', hospitalario: '#f472b6' }
  };
  const ORDEN_ESTADOS =['activa', 'pendiente', 'suspendida', 'cancelada', 'recuperada'];
  const NOMBRES_ESTADO = { activa: 'Activas', pendiente: 'Pendientes', suspendida: 'Suspendidas', cancelada: 'Canceladas', recuperada: 'Recuperadas' };

  const L = './cig_aplicaciones.html';
  const KPIS = [
    { k: 'total',                   etiqueta: 'Total de aplicaciones',   icono: 'description',     color: '',       enlace: () => L },
    { k: 'activas',                 etiqueta: 'Aplicaciones activas',    icono: 'check_circle',    color: 'verde',  enlace: () => `${L}?estado=activa` },
    { k: 'pendientes',              etiqueta: 'Aplicaciones pendientes', icono: 'hourglass_top',   color: 'ambar',  enlace: () => `${L}?estado=pendiente` },
    { k: 'canceladas',              etiqueta: 'Aplicaciones canceladas', icono: 'cancel',          color: 'rojo',   enlace: () => `${L}?estado=cancelada`, invertido: true },
    { k: 'mensualidad',             etiqueta: 'Mensualidad vigente',     icono: 'payments',        color: 'verde',  enlace: null, dinero: true },
    { k: 'registros',               etiqueta: 'Registros del periodo',   icono: 'event_available', color: '',       enlace: (p) => `${L}?desde=${p.desde}&hasta=${p.hasta}` },
    { k: 'pagos_pendientes',        etiqueta: 'Pagos pendientes',        icono: 'credit_card',     color: 'ambar',  enlace: () => `${L}?pagos=pendientes`, invertido: true },
    { k: 'seguimientos_pendientes', etiqueta: 'Seguimientos pendientes', icono: 'pending_actions', color: '',       enlace: () => `${L}?seguimiento=pendiente` }
  ];

  let datos = null;
  let graficos = [];
  let solicitud = 0;

  // ------------------------------------------------------------------ Periodo
  function sumarMeses(isoFecha, n) {
    const [a, m] = isoFecha.split('-').map(Number);
    const f = new Date(a, m - 1 + n, 1);
    return PSM.iso(f);
  }
  function finDeMes(isoInicio) {
    const [a, m] = isoInicio.split('-').map(Number);
    return PSM.iso(new Date(a, m, 0));
  }

  function periodo() {
    const hoy = PSM.hoy();
    const inicioMes = hoy.slice(0, 8) + '01';
    switch ($('psmPeriodo').value) {
      case 'mes_anterior': { const d = sumarMeses(inicioMes, -1); return { desde: d, hasta: finDeMes(d), comparacion: 'vs. mes anterior' }; }
      case 'tres_meses':   return { desde: sumarMeses(inicioMes, -2), hasta: hoy, comparacion: 'vs. periodo anterior' };
      case 'anio':         return { desde: hoy.slice(0, 4) + '-01-01', hasta: hoy, comparacion: 'vs. periodo anterior' };
      case 'personalizado': {
        const desde = $('psmDesde').value, hasta = $('psmHasta').value;
        if (!desde || !hasta || hasta < desde) return null;
        const mismoMes = desde.slice(0, 7) === hasta.slice(0, 7) && desde.endsWith('-01');
        return { desde, hasta, comparacion: mismoMes ? 'vs. mes anterior' : 'vs. periodo anterior' };
      }
      default: return { desde: inicioMes, hasta: hoy, comparacion: 'vs. mes anterior' };
    }
  }

  // ------------------------------------------------------------------ Carga
  async function cargar() {
    const p = periodo();
    if (!p) return;
    const mia = ++solicitud;
    pintarCargando();
    try {
      const r = await PSM.rpc('cig_dashboard', { p_desde: p.desde, p_hasta: p.hasta });
      if (mia !== solicitud) return;          // llegó una respuesta más nueva
      datos = { ...r, comparacion: p.comparacion };
      pintar();
    } catch (e) {
      if (mia !== solicitud) return;
      PSM.error(e);
      $('psmKpis').innerHTML = '';
    }
  }

  // ------------------------------------------------------------------ Pintar
  function pintarCargando() {
    $('psmKpis').innerHTML = KPIS.map(() =>
      '<div class="psm-kpi"><div class="psm-kpi-icono psm-esqueleto"></div><div class="psm-kpi-datos">'
      + '<div class="psm-esqueleto" style="height:12px;width:60%;margin-bottom:8px"></div>'
      + '<div class="psm-esqueleto" style="height:22px;width:40%"></div></div></div>').join('');
  }

  function pintar() {
    pintarKpis();
    pintarGraficos();
    pintarSeguimientos();
  }

  function pintarKpis() {
    const t = datos.tarjetas || {};
    $('psmKpis').innerHTML = KPIS.map((c) => {
      const v = t[c.k] || {};
      const vari = PSM.variacion(v.actual, v.anterior);
      let pastilla = '';
      if (vari) {
        const bueno = vari.clase === 'igual' ? 'igual' : ((vari.clase === 'sube') !== !!c.invertido ? 'sube' : 'baja');
        pastilla = `<div class="psm-kpi-var"><span class="psm-variacion ${bueno}">${vari.flecha} ${vari.texto}</span>${PSM.esc(datos.comparacion)}</div>`;
      }
      const etiqueta = c.k === 'registros' && datos.comparacion === 'vs. mes anterior' ? 'Registros del mes' : c.etiqueta;
      const cuerpo = `
        <div class="psm-kpi-icono ${c.color}"><span class="material-symbols-rounded">${c.icono}</span></div>
        <div class="psm-kpi-datos">
          <div class="psm-kpi-etiqueta">${etiqueta}</div>
          <div class="psm-kpi-valor">${c.dinero ? CIG.dinero(v.actual || 0) : PSM.numero(v.actual)}</div>
          ${pastilla}
        </div>`;
      return c.enlace
        ? `<a class="psm-kpi" href="${c.enlace(datos.periodo)}">${cuerpo}</a>`
        : `<div class="psm-kpi">${cuerpo}</div>`;
    }).join('');
  }

  function destruirGraficos() {
    graficos.forEach((g) => { try { g.destroy(); } catch (e) { /* ya destruido */ } });
    graficos = [];
  }

  function baseApex() {
    const o = oscuro();
    return {
      chart: { fontFamily: 'Poppins, system-ui, sans-serif', foreColor: o ? '#9ca3b4' : '#6b7280', toolbar: { show: false },
               background: 'transparent', animations: { speed: 350 } },
      theme: { mode: o ? 'dark' : 'light' },
      legend: { show: false },
      states: { active: { filter: { type: 'none' } } }
    };
  }

  function pintarGraficos() {
    destruirGraficos();
    if (typeof ApexCharts === 'undefined') return;
    const o = oscuro();
    const superficie = o ? '#1a1a24' : '#ffffff';

    // Registros mensuales: un solo tono; el último mes resaltado
    const mensual = datos.mensual || [];
    const coloresBarras = mensual.map((_, i) => (i === mensual.length - 1
      ? (o ? '#38bdf8' : '#0369a1')
      : (o ? '#0c4a6e' : '#7dd3fc')));
    $('psmGrafMensual').innerHTML = '';
    const barras = new ApexCharts($('psmGrafMensual'), {
      ...baseApex(),
      chart: { ...baseApex().chart, type: 'bar', height: 260 },
      series: [{ name: 'Registros', data: mensual.map((m) => m.registros) }],
      colors: coloresBarras,
      plotOptions: { bar: { distributed: true, columnWidth: '55%', borderRadius: 4, borderRadiusApplication: 'end',
                            dataLabels: { position: 'top' } } },
      dataLabels: { enabled: true, offsetY: -22, style: { fontSize: '12px', fontWeight: 600, colors: [o ? '#e2e4e9' : '#1f2937'] } },
      xaxis: { categories: mensual.map((m) => PSM.mesCorto(m.mes)), axisBorder: { show: false }, axisTicks: { show: false } },
      yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v) => PSM.numero(Math.round(v)) } },
      grid: { borderColor: o ? '#2e2e3e' : '#eef2f7', strokeDashArray: 3 },
      tooltip: { x: { formatter: (_, { dataPointIndex }) => PSM.mesLargo(mensual[dataPointIndex]?.mes) },
                 y: { formatter: (v) => `${PSM.numero(v)} registro${v === 1 ? '' : 's'}`, title: { formatter: () => '' } } }
    });
    barras.render();
    graficos.push(barras);

    // Estado
    const est = datos.por_estado || {};
    const estados = ORDEN_ESTADOS.filter((e) => (est[e] || 0) > 0 || e !== 'recuperada');
    const coloresEst = COLORES_ESTADO[o ? 'oscuro' : 'claro'];
    dona('psmGrafEstado', 'psmLeyendaEstado',
      estados.map((e) => ({ nombre: NOMBRES_ESTADO[e], valor: est[e] || 0, color: coloresEst[e] })), superficie, 'Aplicaciones');

    // Plan: aplicaciones que tienen cada tipo de plan
    const colPlan = COLORES_PLAN[o ? 'oscuro' : 'claro'];
    const planes = (datos.por_plan || []).filter((p) => CIG.PLANES[p.tipo])
      .map((p) => ({ nombre: CIG.PLANES[p.tipo], valor: p.aplicaciones, color: colPlan[p.tipo], enlace: `${L}?plan=${p.tipo}` }));
    dona('psmGrafPlan', 'psmLeyendaPlan', planes, superficie, 'Planes');
  }

  function dona(idGrafico, idLeyenda, items, superficie, rotulo) {
    const total = items.reduce((s, i) => s + i.valor, 0);
    const cont = $(idGrafico);
    cont.innerHTML = '';
    $(idLeyenda).innerHTML = items.length
      ? items.map((i) => `
          <li><span class="punto" style="background:${i.color}"></span>
              <span class="nombre">${i.enlace ? `<a href="${i.enlace}">${PSM.esc(i.nombre)}</a>` : PSM.esc(i.nombre)}</span>
              <span class="valor">${PSM.pct(total ? (i.valor / total) * 100 : 0)} (<b>${PSM.numero(i.valor)}</b>)</span></li>`).join('')
      : '<li class="psm-vacio">Sin aplicaciones en el periodo</li>';
    if (!total || typeof ApexCharts === 'undefined') return;

    const g = new ApexCharts(cont, {
      ...baseApex(),
      chart: { ...baseApex().chart, type: 'donut', height: 210 },
      series: items.map((i) => i.valor),
      labels: items.map((i) => i.nombre),
      colors: items.map((i) => i.color),
      stroke: { width: 2, colors: [superficie] },
      dataLabels: { enabled: false },
      plotOptions: { pie: { expandOnClick: false, donut: { size: '72%', labels: {
        show: true,
        name: { show: true, offsetY: 22, fontSize: '13px' },
        value: { show: true, offsetY: -14, fontSize: '24px', fontWeight: 700, color: oscuro() ? '#e2e4e9' : '#1f2937',
                 formatter: (v) => PSM.numero(v) },
        total: { show: true, showAlways: true, label: rotulo, fontSize: '13px', color: oscuro() ? '#9ca3b4' : '#6b7280',
                 formatter: () => PSM.numero(total) }
      } } } },
      tooltip: { y: { formatter: (v) => `${PSM.numero(v)} (${PSM.pct((v / total) * 100)})` } }
    });
    g.render();
    graficos.push(g);
  }

  function pintarSeguimientos() {
    const filas = datos.proximos_seguimientos || [];
    const ahora = Date.now();
    $('psmSeguimientos').innerHTML = filas.length
      ? filas.map((s) => {
          const vencido = new Date(s.fecha).getTime() < ahora;
          return `<tr>
            <td><span class="psm-fecha-celda"><span class="material-symbols-rounded">calendar_today</span>${PSM.fechaHora(s.fecha)}</span></td>
            <td><a href="./cig_aplicacion.html?id=${encodeURIComponent(s.aplicacion_id)}">${PSM.esc(s.cliente)}</a></td>
            <td>${PSM.esc(s.numero)}</td>
            <td>${PSM.esc(s.agente_nombre || '—')}</td>
            <td>${PSM.esc(PSM.SEGUIMIENTO_MOTIVOS[s.motivo] || s.motivo)}</td>
            <td>${PSM.esc(s.responsable || '—')}</td>
            <td>${vencido ? PSM.insignia('vencido', 'Vencido') : PSM.insigniaSeguimiento('programado')}</td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="7" class="psm-vacio">No hay seguimientos programados</td></tr>';
  }

  // ------------------------------------------------------------------ Inicio
  async function iniciar() {
    try { await PSM.exigirAcceso('cig_ver'); } catch (e) { return; }

    if (PSM.puede('cig_crear')) $('psmCrear').hidden = false;

    const guardado = localStorage.getItem('cig_dash_periodo');
    if (guardado && guardado !== 'personalizado') $('psmPeriodo').value = guardado;

    $('psmPeriodo').addEventListener('change', () => {
      const v = $('psmPeriodo').value;
      localStorage.setItem('cig_dash_periodo', v);
      $('psmRango').hidden = v !== 'personalizado';
      if (v === 'personalizado') {
        const hoy = PSM.hoy();
        if (!$('psmDesde').value) $('psmDesde').value = hoy.slice(0, 8) + '01';
        if (!$('psmHasta').value) $('psmHasta').value = hoy;
      }
      cargar();
    });
    ['psmDesde', 'psmHasta'].forEach((id) => $(id).addEventListener('change', cargar));

    // Al cambiar el tema se vuelven a dibujar los gráficos con sus colores de modo oscuro/claro
    new MutationObserver(() => { if (datos) pintarGraficos(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    cargar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
