(function () {
  'use strict';
  const sb = () => window.supabaseClient || (typeof supabaseClient !== 'undefined' ? supabaseClient : null);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString('es-CO');
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const us = (s) => { const [a, m, d] = String(s || '').split('-'); return a ? `${m}/${d}/${a}` : ''; };
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  // [campo, título, ¿subir es bueno?]
  const INDICADORES = [
    ['polizas', 'Pólizas', true], ['miembros', 'Miembros', true],
    ['activas_mercado', 'Activas (Mercado)', true], ['activas_compania', 'Activas (Compañía)', true],
    ['canceladas', 'Canceladas', false], ['nuevas', 'Nuevas del día', true], ['renovadas', 'Renovadas del día', true],
    ['pagos_pendientes', 'Pagos pendientes', false], ['sin_seguimiento', 'Sin seguimiento +30 días', false],
  ];

  // PSM Maxguard y Cigna: indicadores calculados por psm_trazabilidad / cig_trazabilidad
  // (sql/psm/06_trazabilidad_psm.sql y sql/cig/06_integraciones_cig.sql)
  const INDICADORES_PSM = [
    ['polizas', 'Pólizas', true], ['activas', 'Activas', true], ['canceladas', 'Canceladas', false], ['aplicantes', 'Aplicantes', true],
  ];
  const COLOR_POL = '#6366f1', COLOR_PSM = '#0f766e';
  const MODS = {
    psm: { rpc: 'psm_trazabilidad', color: COLOR_PSM, corto: 'PSM', unidad: 'Pólizas PSM', meta: 'psm_nuevas', primer: 'Pólizas' },
    cig: { rpc: 'cig_trazabilidad', color: '#0284c7', corto: 'Cigna', unidad: 'Aplicaciones Cigna', meta: 'cig_nuevas', primer: 'Aplicaciones' },
  };
  const esModulo = (m) => !!MODS[m];
  // Módulos extra que se muestran: el elegido, o todos los que el usuario ve en "Todos"
  const extrasActivos = () => (esModulo(modulo()) ? [modulo()] : (window.Modulos ? Modulos.extras() : []));
  let selModulo = { valor: () => 'polizas' };
  const modulo = () => selModulo.valor();
  const insignia = (m) => (window.Modulos ? Modulos.insignia(m) : '');
  const operadorElegido = () => (st.dimension === 'operador' ? st.valor : null);
  async function datosPsm(desde, hasta, antes, despues, m = 'psm') {
    const { data, error } = await sb().rpc(MODS[m].rpc, {
      p_desde: desde, p_hasta: hasta, p_antes: antes || null, p_despues: despues || null, p_operador: operadorElegido() });
    if (error) throw error;
    return data || { serie: [] };
  }
  const deltaHtml = (a, b, subeBien) => {
    const d = b - a;
    const cls = d === 0 ? 'igual' : (d > 0 ? (subeBien ? 'sube-bien' : 'sube-mal') : (subeBien ? 'baja-mal' : 'baja-bien'));
    const pct = a ? ` (${d > 0 ? '+' : ''}${((d / a) * 100).toFixed(1).replace('.', ',')}%)` : '';
    return `<div class="tz-kpi-d ${cls}">${d > 0 ? '▲ +' : d < 0 ? '▼ ' : '= '}${fmt(d)}${pct}</div>`;
  };

  const st = { anio: String(new Date().getFullYear()), dimension: 'total', valor: 'Todas', fechas: [], puedeMeta: false, operadores: [] };
  let chEvo = null, chVentas = null;

  function avisar(msg) { (window.notyf?.error?.(msg)) || dbg.warn(msg); }

  // ---------------------------------------------------------------- comparativo
  async function cargarFechas() {
    const { data, error } = await sb().from('foto_diaria').select('fecha, anio_ef').eq('dimension', 'total').order('fecha', { ascending: false }).limit(2000);
    if (error) throw error;
    st.fechas = [...new Set((data || []).map((x) => x.fecha))];
    const anios = [...new Set((data || []).map((x) => x.anio_ef))].filter((a) => /^\d{4}$/.test(a)).sort().reverse();
    if (!anios.includes(st.anio) && anios.length) st.anio = anios.find((a) => a <= st.anio) || anios[0];
    $('tzAnio').innerHTML = anios.map((a) => `<option value="${a}"${a === st.anio ? ' selected' : ''}>Año ${a}</option>`).join('');
    const b = st.fechas[0] || iso(new Date());
    const a = st.fechas[1] || b;
    $('tzFechaB').value = b;
    $('tzFechaA').value = a;
  }

  async function cargarValores() {
    const sel = $('tzValor');
    if (st.dimension === 'total') { sel.hidden = true; st.valor = 'Todas'; return; }
    const ult = st.fechas[0];
    const { data } = await sb().from('foto_diaria').select('valor, polizas').eq('anio_ef', st.anio).eq('dimension', st.dimension).eq('fecha', ult).order('polizas', { ascending: false });
    const lista = (data || []).map((x) => x.valor);
    sel.innerHTML = lista.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    sel.hidden = !lista.length;
    st.valor = lista[0] || '';
  }

  // La foto más cercana en o antes de la fecha pedida
  const fotoEnOAntes = (f) => st.fechas.find((x) => x <= f) || null;

  async function comparativo() {
    if (esModulo(modulo())) return comparativoPsm();
    if (modulo() === 'todos') return comparativoAmbos();
    const fa = fotoEnOAntes($('tzFechaA').value), fb = fotoEnOAntes($('tzFechaB').value);
    const cont = $('tzKpis');
    if (!fa || !fb) { cont.innerHTML = '<p class="tz-vacio">Todavía no hay fotos para esas fechas.</p>'; $('tzComparaFechas').textContent = ''; return; }
    const { data, error } = await sb().from('foto_diaria').select('*').eq('anio_ef', st.anio).eq('dimension', st.dimension).eq('valor', st.valor).in('fecha', [fa, fb]);
    if (error) { avisar('No se pudo cargar el comparativo'); return; }
    const A = (data || []).find((x) => x.fecha === fa) || {};
    const B = (data || []).find((x) => x.fecha === fb) || {};
    $('tzComparaFechas').textContent = `${us(fa)} → ${us(fb)}`;
    cont.innerHTML = INDICADORES.map(([k, t, subeBien]) => {
      const a = A[k] || 0, b = B[k] || 0, d = b - a;
      const cls = d === 0 ? 'igual' : (d > 0 ? (subeBien ? 'sube-bien' : 'sube-mal') : (subeBien ? 'baja-mal' : 'baja-bien'));
      const pct = a ? ` (${d > 0 ? '+' : ''}${((d / a) * 100).toFixed(1).replace('.', ',')}%)` : '';
      return `<div class="tz-kpi"><div class="tz-kpi-t">${esc(t)}</div><div class="tz-kpi-v">${fmt(b)}</div>
        <div class="tz-kpi-d ${cls}">${d > 0 ? '▲ +' : d < 0 ? '▼ ' : '= '}${fmt(d)}${pct}</div><div class="tz-kpi-a">Antes: ${fmt(a)}</div></div>`;
    }).join('');
  }

  async function comparativoPsm() {
    const fa = $('tzFechaA').value, fb = $('tzFechaB').value;
    const cont = $('tzKpis');
    if (!fa || !fb) { cont.innerHTML = '<p class="tz-vacio">Elige las dos fechas.</p>'; return; }
    try {
      const m = modulo();
      const r = await datosPsm(fb, fb, fa, fb, m);
      const A = r.antes || {}, B = r.despues || {};
      $('tzComparaFechas').textContent = `${us(fa)} → ${us(fb)}`;
      cont.innerHTML = `<div class="tz-kpi"><div class="tz-kpi-t">Registros nuevos</div><div class="tz-kpi-v">${fmt(r.nuevas_periodo)}</div>
          <div class="tz-kpi-a">Del ${us(fa)} al ${us(fb)}</div></div>` +
        INDICADORES_PSM.map(([k, t, subeBien]) => `<div class="tz-kpi"><div class="tz-kpi-t">${esc(k === 'polizas' ? MODS[m].primer : t)}</div><div class="tz-kpi-v">${fmt(B[k])}</div>
          ${deltaHtml(A[k] || 0, B[k] || 0, subeBien)}<div class="tz-kpi-a">Antes: ${fmt(A[k])}</div></div>`).join('');
    } catch (e) { cont.innerHTML = `<p class="tz-vacio">No se pudo cargar el comparativo ${MODS[modulo()]?.corto || ''}.</p>`; }
  }

  // Todos: cada tarjeta con el valor de Pólizas y el de cada módulo, y la variación de cada módulo
  async function comparativoAmbos() {
    const fa = $('tzFechaA').value, fb = $('tzFechaB').value;
    const cont = $('tzKpis');
    if (!fa || !fb) { cont.innerHTML = '<p class="tz-vacio">Elige las dos fechas.</p>'; return; }
    const pa = fotoEnOAntes(fa), pb = fotoEnOAntes(fb);
    const sig = new Date(fa + 'T00:00:00'); sig.setDate(sig.getDate() + 1);
    const mods = extrasActivos();
    try {
      const [fotos, vent, ...rs] = await Promise.all([
        pa && pb ? sb().from('foto_diaria').select('*').eq('anio_ef', st.anio).eq('dimension', st.dimension).eq('valor', st.valor).in('fecha', [pa, pb])
                 : Promise.resolve({ data: [] }),
        fb > fa ? sb().rpc('trazabilidad_ventas', { p_desde: iso(sig), p_hasta: fb, p_operador: operadorElegido() }) : Promise.resolve({ data: [] }),
        ...mods.map((m) => datosPsm(fb, fb, fa, fb, m)),
      ]);
      const B = (fotos.data || []).find((x) => x.fecha === pb) || {};
      const nuevasPol = (vent.data || []).reduce((a, x) => a + (x.nuevas || 0), 0);
      // [título, valor Pólizas, clave en los módulos, ¿subir es bueno?]
      const tarjetas = [
        ['Registros nuevos', nuevasPol, null, null],
        ['Activas', B.activas_compania, 'activas', true],
        ['Canceladas', B.canceladas, 'canceladas', false],
        ['Aplicantes', B.miembros, 'aplicantes', true],
      ];
      $('tzComparaFechas').textContent = `${us(fa)} → ${us(fb)}`;
      cont.innerHTML = tarjetas.map(([t, vp, k, subeBien]) => {
        const pies = k ? mods.map((m, i) => {
          const a = rs[i].antes?.[k] || 0, b = rs[i].despues?.[k] || 0, dif = b - a;
          const cls = dif === 0 ? 'igual' : (dif > 0 ? (subeBien ? 'sube-bien' : 'sube-mal') : (subeBien ? 'baja-mal' : 'baja-bien'));
          const pct = a ? Math.abs((dif / a) * 100).toFixed(1).replace('.', ',') + '%' : fmt(Math.abs(dif));
          return `<div class="tz-kpi-d ${cls}">${dif > 0 ? '▲' : dif < 0 ? '▼' : '='} ${pct} ${MODS[m].corto}</div>`;
        }).join('') : '';
        const valores = mods.map((m, i) => `<div>${insignia(m)}<div class="tz-kpi-v">${fmt(k ? rs[i].despues?.[k] : rs[i].nuevas_periodo)}</div></div>`).join('');
        return `<div class="tz-kpi tz-kpi-doble"><div class="tz-kpi-t">${esc(t)}</div>
          <div class="tz-kpi-par${mods.length > 1 ? ' tz-kpi-trio' : ''}"><div>${insignia('polizas')}<div class="tz-kpi-v">${pa && pb ? fmt(vp) : '—'}</div></div>
          ${valores}</div>${pies}</div>`;
      }).join('');
    } catch (e) { cont.innerHTML = '<p class="tz-vacio">No se pudo cargar el comparativo.</p>'; }
  }

  // ---------------------------------------------------------------- evolución
  async function evolucion() {
    const dias = Number($('tzRango').value);
    const desde = new Date(); desde.setDate(desde.getDate() - dias);
    if (modulo() !== 'polizas') return evolucionPsm(desde);
    const { data, error } = await sb().from('foto_diaria')
      .select('fecha, polizas, activas_mercado, activas_compania, canceladas')
      .eq('anio_ef', st.anio).eq('dimension', st.dimension).eq('valor', st.valor).gte('fecha', iso(desde)).order('fecha');
    if (error) { avisar('No se pudo cargar la evolución'); return; }
    const filas = data || [];
    const series = [['polizas', 'Pólizas', '#6366f1'], ['activas_mercado', 'Activas (Mercado)', '#22c55e'],
      ['activas_compania', 'Activas (Compañía)', '#22b8cf'], ['canceladas', 'Canceladas', '#ef4444']];
    chEvo?.destroy();
    chEvo = new Chart($('tzEvolucion'), {
      type: 'line',
      data: { labels: filas.map((x) => us(x.fecha)), datasets: series.map(([k, t, c]) => ({ label: t, data: filas.map((x) => x[k]), borderColor: c, backgroundColor: c, tension: .25, pointRadius: filas.length > 60 ? 0 : 3 })) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } } },
    });
  }

  async function evolucionPsm(desde) {
    try {
      const ambos = modulo() === 'todos';
      const mods = extrasActivos();
      const [fotos, ...rs] = await Promise.all([
        ambos ? sb().from('foto_diaria').select('fecha, activas_compania').eq('anio_ef', st.anio).eq('dimension', st.dimension)
          .eq('valor', st.valor).gte('fecha', iso(desde)).order('fecha') : Promise.resolve({ data: [] }),
        ...mods.map((m) => datosPsm(iso(desde), iso(new Date()), null, null, m)),
      ]);
      const serie = rs[0]?.serie || [];
      const porFecha = new Map((fotos.data || []).map((x) => [x.fecha, x.activas_compania]));
      const punto = serie.length > 60 ? 0 : 3;
      const datasets = ambos
        ? [{ label: 'Pólizas', data: serie.map((x) => porFecha.get(x.dia) ?? null), borderColor: COLOR_POL, backgroundColor: COLOR_POL, tension: .25, pointRadius: 0, spanGaps: true },
           ...mods.map((m, i) => ({ label: Modulos.NOMBRES[m], data: (rs[i].serie || []).map((x) => x.activas), borderColor: MODS[m].color, backgroundColor: MODS[m].color, tension: .25, pointRadius: punto }))]
        : [['polizas', MODS[mods[0]].unidad, MODS[mods[0]].color], ['activas', 'Activas', '#22c55e'], ['canceladas', 'Canceladas', '#ef4444']]
            .map(([k, t, c]) => ({ label: t, data: serie.map((x) => x[k]), borderColor: c, backgroundColor: c, tension: .25, pointRadius: punto }));
      chEvo?.destroy();
      chEvo = new Chart($('tzEvolucion'), {
        type: 'line',
        data: { labels: serie.map((x) => us(x.dia)), datasets },
        options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } } },
      });
    } catch (e) { avisar('No se pudo cargar la evolución'); }
  }

  // ---------------------------------------------------------------- ventas y proyección
  async function ventas() {
    const [y, m] = $('tzMes').value.split('-').map(Number);
    const ini = new Date(y, m - 1, 1), fin = new Date(y, m, 0);
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    // 30 días antes del mes para calcular el ritmo
    const base = new Date(ini); base.setDate(base.getDate() - 30);
    const operador = st.dimension === 'operador' ? st.valor : null;
    if (modulo() !== 'polizas') return ventasPsm(ini, fin, base, hoy, operador);
    $('tzVentasGrafica').hidden = false;
    const [{ data: dias, error }, { data: metas }] = await Promise.all([
      sb().rpc('trazabilidad_ventas', { p_desde: iso(base), p_hasta: iso(fin), p_operador: operador }),
      sb().from('metas_ventas').select('tipo, meta, operador').eq('mes', iso(ini)).eq('operador', operador || ''),
    ]);
    if (error) { avisar('No se pudieron cargar las ventas'); return; }
    const lista = dias || [];
    const delMes = lista.filter((x) => x.dia >= iso(ini));
    const corte = hoy < fin ? hoy : fin;
    const transcurridos = delMes.filter((x) => new Date(x.dia + 'T00:00:00') <= corte);
    // ritmo = promedio diario de los últimos 30 días hasta hoy (o hasta fin de mes si ya pasó)
    const ult30 = lista.filter((x) => { const d = new Date(x.dia + 'T00:00:00'); return d <= corte && d > new Date(corte.getTime() - 30 * 864e5); });
    const ritmo = (k) => ult30.reduce((a, x) => a + x[k], 0) / Math.max(1, ult30.length);
    const meta = (k) => (metas || []).find((x) => x.tipo === k)?.meta ?? null;

    const acum = (k) => { let s = 0; return delMes.map((x) => (new Date(x.dia + 'T00:00:00') <= corte ? (s += x[k]) : null)); };
    const proy = (k) => {
      let s = transcurridos.reduce((a, x) => a + x[k], 0);
      const r = ritmo(k);
      return delMes.map((x) => { const d = new Date(x.dia + 'T00:00:00'); if (d < corte) return null; if (d.getTime() === corte.getTime()) return s; s += r; return Math.round(s); });
    };
    const real = (k) => transcurridos.reduce((a, x) => a + x[k], 0);
    const final = (k) => Math.round(real(k) + ritmo(k) * delMes.filter((x) => new Date(x.dia + 'T00:00:00') > corte).length);

    $('tzVentasResumen').innerHTML = ['nuevas', 'renovadas'].map((k) => {
      const t = k === 'nuevas' ? 'Nuevas' : 'Renovadas', mt = meta(k);
      return `<div class="tz-kpi"><div class="tz-kpi-t">${t} en el mes</div><div class="tz-kpi-v">${fmt(real(k))}</div>
        <div class="tz-kpi-a">Proyección a fin de mes: <b>${fmt(final(k))}</b></div>
        <div class="tz-kpi-a">Ritmo: ${ritmo(k).toFixed(1).replace('.', ',')} por día${mt != null ? ` · Meta: <b>${fmt(mt)}</b> (${Math.round((final(k) / Math.max(1, mt)) * 100)}% proyectado)` : ''}</div></div>`;
    }).join('');

    const etiquetas = delMes.map((x) => x.dia.slice(8));
    const ds = [
      { label: 'Nuevas (real)', data: acum('nuevas'), borderColor: '#8b5cf6', backgroundColor: '#8b5cf6', tension: .2 },
      { label: 'Nuevas (proyección)', data: proy('nuevas'), borderColor: '#8b5cf6', borderDash: [6, 4], pointRadius: 0, tension: .2 },
      { label: 'Renovadas (real)', data: acum('renovadas'), borderColor: '#22b8cf', backgroundColor: '#22b8cf', tension: .2 },
      { label: 'Renovadas (proyección)', data: proy('renovadas'), borderColor: '#22b8cf', borderDash: [6, 4], pointRadius: 0, tension: .2 },
    ];
    if (meta('nuevas') != null) ds.push({ label: 'Meta nuevas', data: delMes.map(() => meta('nuevas')), borderColor: '#f59e0b', borderDash: [2, 3], pointRadius: 0 });
    if (meta('renovadas') != null) ds.push({ label: 'Meta renovadas', data: delMes.map(() => meta('renovadas')), borderColor: '#ef4444', borderDash: [2, 3], pointRadius: 0 });
    chVentas?.destroy();
    chVentas = new Chart($('tzVentas'), {
      type: 'line', data: { labels: etiquetas, datasets: ds },
      options: { maintainAspectRatio: false, spanGaps: true, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } } },
    });
  }

  // PSM / Cigna: registros del mes con ritmo y proyección; en Todos, avance contra la meta de cada módulo
  async function ventasPsm(ini, fin, base, hoy, operador) {
    const ambos = modulo() === 'todos';
    const mods = extrasActivos();
    const cfg = MODS[mods[0]];
    try {
      const [r, pol, { data: metas }, ...otros] = await Promise.all([
        datosPsm(iso(base), iso(fin), null, null, mods[0]),
        ambos ? sb().rpc('trazabilidad_ventas', { p_desde: iso(ini), p_hasta: iso(fin), p_operador: operador }) : Promise.resolve({ data: [] }),
        sb().from('metas_ventas').select('tipo, meta, operador').eq('mes', iso(ini)).eq('operador', operador || ''),
        ...mods.slice(1).map((m) => datosPsm(iso(ini), iso(fin), null, null, m)),
      ]);
      const meta = (k) => (metas || []).find((x) => x.tipo === k)?.meta ?? null;
      const lista = r.serie || [];
      const corte = hoy < fin ? hoy : fin;
      const enFecha = (x) => new Date(x.dia + 'T00:00:00');
      const delMes = lista.filter((x) => x.dia >= iso(ini));
      const transcurridos = delMes.filter((x) => enFecha(x) <= corte);
      const real = transcurridos.reduce((a, x) => a + x.nuevas, 0);
      const realDe = (serie) => (serie || []).filter((x) => x.dia >= iso(ini) && enFecha(x) <= corte).reduce((a, x) => a + x.nuevas, 0);

      if (ambos) {
        const realPol = (pol.data || []).filter((x) => new Date(x.dia + 'T00:00:00') <= corte).reduce((a, x) => a + (x.nuevas || 0), 0);
        const barra = (m, valor, mt) => {
          const pct = mt ? Math.min(100, Math.round((valor / Math.max(1, mt)) * 100)) : null;
          return `<div class="tz-avance tz-avance-${m}">${insignia(m)}
            <div class="tz-avance-fila"><span>${fmt(valor)}${mt != null ? ` de ${fmt(mt)} (meta)` : ' registros nuevos'}</span><b>${pct != null ? pct + '%' : ''}</b></div>
            <div class="tz-avance-barra"><span style="width:${pct ?? 0}%"></span></div></div>`;
        };
        $('tzVentasResumen').innerHTML = `<div class="tz-avances">${barra('polizas', realPol, meta('nuevas'))}${
          mods.map((m, i) => barra(m, i === 0 ? real : realDe(otros[i - 1]?.serie), meta(MODS[m].meta))).join('')}</div>`;
        $('tzVentasGrafica').hidden = true;
        chVentas?.destroy(); chVentas = null;
        return;
      }

      $('tzVentasGrafica').hidden = false;
      const ult30 = lista.filter((x) => { const d = enFecha(x); return d <= corte && d > new Date(corte.getTime() - 30 * 864e5); });
      const ritmo = ult30.reduce((a, x) => a + x.nuevas, 0) / Math.max(1, ult30.length);
      const final = Math.round(real + ritmo * delMes.filter((x) => enFecha(x) > corte).length);
      const mt = meta(cfg.meta);
      $('tzVentasResumen').innerHTML = `<div class="tz-kpi"><div class="tz-kpi-t">Registros ${cfg.corto} en el mes</div><div class="tz-kpi-v">${fmt(real)}</div>
        <div class="tz-kpi-a">Proyección a fin de mes: <b>${fmt(final)}</b></div>
        <div class="tz-kpi-a">Ritmo: ${ritmo.toFixed(1).replace('.', ',')} por día${mt != null ? ` · Meta: <b>${fmt(mt)}</b> (${Math.round((final / Math.max(1, mt)) * 100)}% proyectado)` : ''}</div></div>`;
      let s1 = 0;
      const acum = delMes.map((x) => (enFecha(x) <= corte ? (s1 += x.nuevas) : null));
      let s2 = real;
      const proy = delMes.map((x) => { const d = enFecha(x); if (d < corte) return null; if (d.getTime() === corte.getTime()) return s2; s2 += ritmo; return Math.round(s2); });
      const ds = [
        { label: `Registros ${cfg.corto} (real)`, data: acum, borderColor: cfg.color, backgroundColor: cfg.color, tension: .2 },
        { label: `Registros ${cfg.corto} (proyección)`, data: proy, borderColor: cfg.color, borderDash: [6, 4], pointRadius: 0, tension: .2 },
      ];
      if (mt != null) ds.push({ label: `Meta ${cfg.corto}`, data: delMes.map(() => mt), borderColor: '#f59e0b', borderDash: [2, 3], pointRadius: 0 });
      chVentas?.destroy();
      chVentas = new Chart($('tzVentas'), {
        type: 'line', data: { labels: delMes.map((x) => x.dia.slice(8)), datasets: ds },
        options: { maintainAspectRatio: false, spanGaps: true, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } } },
      });
    } catch (e) { avisar('No se pudieron cargar los registros ' + (cfg?.corto || '')); }
  }

  // ---------------------------------------------------------------- cohortes
  async function cohortes() {
    const hasta = new Date(), desde = new Date(hasta.getFullYear(), hasta.getMonth() - 11, 1);
    const { data, error } = await sb().rpc('trazabilidad_cohortes', { p_desde: iso(desde), p_hasta: iso(hasta), p_anio_ef: Number(st.anio) || null });
    const cont = $('tzCohortes');
    if (error) { cont.innerHTML = '<p class="tz-vacio">No se pudieron cargar las cohortes.</p>'; return; }
    const filas = data || [];
    if (!filas.length) { cont.innerHTML = '<p class="tz-vacio">Sin datos.</p>'; return; }
    const meses = [...new Set(filas.flatMap((f) => Object.keys(f.cancel_por_mes || {})))].sort((a, b) => (a === 'sin_fecha') - (b === 'sin_fecha') || a.localeCompare(b));
    const nombreMes = (k) => (k === 'sin_fecha' ? 'Sin fecha' : `${MESES[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`);
    cont.innerHTML = `<table class="tz-tabla"><thead><tr><th>Ingreso</th><th>Pólizas</th><th>Activas hoy</th><th>Canceladas</th><th>% cancel.</th>
      ${meses.map((k) => `<th>${nombreMes(k)}</th>`).join('')}</tr></thead><tbody>
      ${filas.map((f) => `<tr><td>${nombreMes(f.mes)}</td><td>${fmt(f.total)}</td><td>${fmt(f.activas)}</td><td>${fmt(f.canceladas)}</td>
        <td>${f.total ? ((f.canceladas / f.total) * 100).toFixed(1).replace('.', ',') : '0'}%</td>
        ${meses.map((k) => { const v = (f.cancel_por_mes || {})[k]; return `<td class="${v ? 'tz-cel-c' : ''}">${v ? fmt(v) : ''}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table>`;
  }

  // ---------------------------------------------------------------- metas
  async function abrirMetas() {
    $('tzMetaMes').value = $('tzMes').value;
    $('tzMetaOperador').innerHTML = '<option value="">General</option>' + st.operadores.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
    if (st.dimension === 'operador') $('tzMetaOperador').value = st.valor;
    await llenarMetas();
    $('tzModalMeta').hidden = false;
  }
  async function llenarMetas() {
    const mes = $('tzMetaMes').value + '-01';
    const { data } = await sb().from('metas_ventas').select('tipo, meta').eq('mes', mes).eq('operador', $('tzMetaOperador').value);
    $('tzMetaNuevas').value = (data || []).find((x) => x.tipo === 'nuevas')?.meta ?? '';
    $('tzMetaRenovadas').value = (data || []).find((x) => x.tipo === 'renovadas')?.meta ?? '';
    $('tzMetaPsm').value = (data || []).find((x) => x.tipo === 'psm_nuevas')?.meta ?? '';
    $('tzMetaCig').value = (data || []).find((x) => x.tipo === 'cig_nuevas')?.meta ?? '';
  }
  async function guardarMetas() {
    const mes = $('tzMetaMes').value + '-01', operador = $('tzMetaOperador').value;
    const filas = [['nuevas', $('tzMetaNuevas').value], ['renovadas', $('tzMetaRenovadas').value]];
    if (!$('tzMetaPsmCampo').hidden) filas.push(['psm_nuevas', $('tzMetaPsm').value]);
    if (!$('tzMetaCigCampo').hidden) filas.push(['cig_nuevas', $('tzMetaCig').value]);
    try {
      for (const [tipo, v] of filas) {
        if (v === '') { await sb().from('metas_ventas').delete().eq('mes', mes).eq('tipo', tipo).eq('operador', operador); continue; }
        const { error } = await sb().from('metas_ventas').upsert({ mes, tipo, operador, meta: Number(v), actualizado_en: new Date().toISOString() }, { onConflict: 'mes,tipo,operador' });
        if (error) throw error;
      }
      $('tzModalMeta').hidden = true;
      window.notyf?.success?.('Metas guardadas');
      ventas();
    } catch (e) { avisar('No se pudieron guardar las metas: ' + (e.message || e)); }
  }

  // ---------------------------------------------------------------- inicio
  async function aplicarModulo() {
    const m = modulo();
    $('tzSecCohortes').hidden = esModulo(m);
    $('tzAnio').hidden = esModulo(m);
    const dim = $('tzDimension');
    [...dim.options].forEach((o) => { o.hidden = m !== 'polizas' && !['total', 'operador'].includes(o.value); });
    if (m !== 'polizas' && !['total', 'operador'].includes(st.dimension)) {
      dim.value = 'total'; st.dimension = 'total';
      await cargarValores();
    }
  }

  async function recargarTodo() { await Promise.all([comparativo(), evolucion(), ventas()]); }

  async function iniciar() {
    if (!sb()) return setTimeout(iniciar, 150);
    const permiso = async (k) => { try { const { data } = await sb().rpc('tiene_permiso', { p_clave: k }); return !!data; } catch (e) { return false; } };
    if (!(await permiso('ver_trazabilidad'))) { location.href = './home.html'; return; }
    st.puedeMeta = await permiso('editar_metas_ventas');
    $('tzBtnMeta').hidden = !st.puedeMeta;
    const hoy = new Date();
    $('tzMes').value = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    try {
      await cargarFechas();
      const { data: ops } = await sb().from('foto_diaria').select('valor').eq('dimension', 'operador').eq('fecha', st.fechas[0] || iso(hoy));
      st.operadores = [...new Set((ops || []).map((x) => x.valor))].filter((v) => v !== 'Sin operador').sort();
    } catch (e) { avisar('Falta crear la foto diaria (sql/foto_diaria.sql)'); }

    // Selector de módulo (con psm_ver o cig_ver). PSM y Cigna solo se filtran por toda la cartera o por operador.
    try { if (typeof cargarRolUsuario === 'function' && window.Modulos && !Modulos.hayExtras()) await cargarRolUsuario(); } catch (e) {}
    if (window.Modulos && Modulos.hayExtras()) {
      $('tzMetaPsmCampo').hidden = !Modulos.puedePsm();
      $('tzMetaCigCampo').hidden = !Modulos.puedeCig();
      selModulo = Modulos.selector($('tzModulo'), { clave: 'trazabilidad', textoTodos: 'Ambos', alCambiar: async () => { await aplicarModulo(); recargarTodo(); } });
      await aplicarModulo();
    }

    $('tzAnio').addEventListener('change', async (e) => { st.anio = e.target.value; await cargarValores(); recargarTodo(); cohortes(); });
    $('tzDimension').addEventListener('change', async (e) => { st.dimension = e.target.value; await cargarValores(); recargarTodo(); });
    $('tzValor').addEventListener('change', (e) => { st.valor = e.target.value; recargarTodo(); });
    $('tzFechaA').addEventListener('change', comparativo);
    $('tzFechaB').addEventListener('change', comparativo);
    $('tzRango').addEventListener('change', evolucion);
    $('tzMes').addEventListener('change', ventas);
    $('tzBtnMeta').addEventListener('click', abrirMetas);
    $('tzMetaCerrar').addEventListener('click', () => { $('tzModalMeta').hidden = true; });
    $('tzMetaMes').addEventListener('change', llenarMetas);
    $('tzMetaOperador').addEventListener('change', llenarMetas);
    $('tzMetaGuardar').addEventListener('click', guardarMetas);

    recargarTodo();
    cohortes();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();