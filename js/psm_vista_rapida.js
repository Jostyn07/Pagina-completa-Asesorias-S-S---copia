(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (v) => PSM.esc(v);

  const PARENTESCOS = { 'Hijo/a': 'Hijo/a', 'Esposo/a': 'Esposo/a', 'Padre/Madre': 'Padre/Madre', Otro: 'Otro' };
  const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

  let solicitud = 0;
  let ultimoFoco = null;
  let opciones = {};

  // ------------------------------------------------------------------ Datos
  async function cargar(id) {
    const sb = PSM.sb();
    const { data: v, error } = await sb.from('v_psm_polizas_listado')
      .select('id, numero, estado, fecha_inicio, fecha_fin, fecha_efectividad, fecha_registro, prima_mensual, aplicantes, ' +
              'portal, agente_nombre, operador_nombre, archivado, plan_codigo, plan_anio, plan_nombre, cliente_id, ' +
              'nombres, apellidos, telefono1, email, documentos, salud_si, aviso_suspension, factores')
      .eq('id', id).maybeSingle();
    if (error) throw error;
    if (!v) throw new Error('La póliza no existe o no tiene acceso a ella');

    const verSalud = PSM.puede('psm_ver_salud') && Number(v.salud_si) > 0;
    const verDocs = PSM.puede('psm_ver_documentos');
    const verHist = PSM.puede('psm_ver_historial');
    const nada = Promise.resolve({ data: null, error: null });

    const [poliza, cliente, deps, metodo, pagos, proximo, ultimo, nota, docs, salud, hist] = await Promise.all([
      sb.from('psm_polizas').select('estado_motivo, estado_motivo_detalle, actualizado_en, recuperacion_solicitada_en').eq('id', id).maybeSingle(),
      sb.from('psm_clientes').select('tiene_ssn, ssn_ult4').eq('id', v.cliente_id).maybeSingle(),
      sb.from('psm_dependientes').select('id, nombres, apellidos, parentesco, aplica').eq('poliza_id', id).order('created_at'),
      sb.from('psm_metodos_pago').select('id, tipo, tarjeta_tipo, tarjeta_ult4, banco_nombre, banco_cuenta_ult4, dia_cobro')
        .eq('poliza_id', id).eq('activo', true).maybeSingle(),
      sb.from('psm_pagos_mensuales').select('mes, monto, estado').eq('poliza_id', id).order('mes'),
      sb.from('psm_seguimientos').select('fecha, motivo, canal, estado, responsable:usuarios!psm_seguimientos_responsable_id_fkey(nombre)')
        .eq('poliza_id', id).eq('estado', 'programado').order('fecha').limit(1),
      sb.from('psm_seguimientos').select('fecha, canal, estado, detalle')
        .eq('poliza_id', id).in('estado', ['completado', 'no_contesta']).order('fecha', { ascending: false }).limit(1),
      sb.from('psm_notas').select('mensaje, created_at').eq('poliza_id', id).eq('fijada', true).order('created_at', { ascending: false }).limit(1),
      verDocs ? sb.from('psm_documentos').select('id, nombre, nombre_archivo, tipo_archivo, es_audio')
        .eq('poliza_id', id).is('eliminado_en', null).eq('estado_carga', 'completo').order('created_at', { ascending: false }).limit(8) : nada,
      verSalud ? sb.from('psm_salud_respuestas').select('aplica_titular, dependiente_ids, detalle, pregunta:psm_salud_preguntas(numero, texto)')
        .eq('poliza_id', id).eq('respuesta', true) : nada,
      verHist ? sb.from('psm_historial').select('created_at, usuario_nombre').eq('poliza_id', id).order('created_at', { ascending: false }).limit(1) : nada
    ]);

    return {
      v,
      poliza: poliza.data || {},
      cliente: cliente.data || {},
      deps: deps.data || [],
      metodo: metodo.data,
      pagos: pagos.data || [],
      proximo: (proximo.data || [])[0] || null,
      ultimo: (ultimo.data || [])[0] || null,
      nota: (nota.data || [])[0] || null,
      docs: verDocs ? docs.data || [] : null,
      salud: verSalud ? (salud.data || []).sort((a, b) => (a.pregunta?.numero || 0) - (b.pregunta?.numero || 0)) : null,
      hist: (hist.data || [])[0] || null
    };
  }

  // ------------------------------------------------------------------ Piezas
  const fila = (etiqueta, valor) => `<div class="psm-vr-fila"><span>${etiqueta}</span><b>${valor}</b></div>`;
  const vacio = (t) => `<p class="psm-vr-vacio">${t}</p>`;
  const titulo = (icono, texto, enlace) => `<div class="psm-vr-seccion-titulo"><h3><span class="material-symbols-rounded">${icono}</span>${texto}</h3>${enlace || ''}</div>`;
  const verTodos = (id, ancla) => `<a class="psm-enlace" href="./psm_poliza.html?id=${encodeURIComponent(id)}#${ancla}">Ver todos</a>`;

  function fechaCobro(mesIso, dia) {
    const [a, m] = mesIso.split('-').map(Number);
    const ultimoDia = new Date(a, m, 0).getDate();
    return PSM.iso(new Date(a, m - 1, Math.min(dia || 1, ultimoDia)));
  }

  function proximoCobro(d) {
    const pendiente = d.pagos.find((p) => p.estado !== 'pagado');
    if (!pendiente) return d.pagos.length ? '<span class="psm-insignia pagado">Todos pagados</span>' : '—';
    const fecha = fechaCobro(pendiente.mes, d.metodo?.dia_cobro);
    const vencido = fecha < PSM.hoy();
    const clase = vencido ? 'vencido' : pendiente.estado;
    const texto = vencido ? 'Vencido' : (PSM.PAGOS[pendiente.estado] || pendiente.estado);
    return `<span class="psm-insignia ${esc(clase)}">${PSM.fecha(fecha)} · ${esc(texto)}</span>`;
  }

  function textoMetodo(m) {
    if (!m) return '<span class="psm-tenue">Sin método activo</span>';
    if (m.tipo === 'tarjeta') return `${esc(m.tarjeta_tipo || 'Tarjeta')} •••• ${esc(m.tarjeta_ult4 || '')}`;
    if (m.tipo === 'cuenta_bancaria') return `${esc(m.banco_nombre || 'Cuenta')} •••• ${esc(m.banco_cuenta_ult4 || '')}`;
    return 'Pago manual';
  }

  function seccionMeses(d) {
    if (!d.pagos.length) return vacio('Aún no hay meses generados');
    const hoyMes = PSM.hoy().slice(0, 7);
    return `<div class="psm-vr-meses">${d.pagos.map((p) => {
      const [a, m] = p.mes.split('-').map(Number);
      const vencido = p.estado !== 'pagado' && p.mes.slice(0, 7) <= hoyMes;
      const clase = p.estado === 'pagado' ? 'pagado' : p.estado === 'pago_declinado' ? 'declinado'
                  : p.estado === 'pendiente_confirmar' ? 'confirmar' : vencido ? 'vencido' : '';
      const estado = vencido && p.estado === 'pendiente' ? 'Vencido' : (PSM.PAGOS[p.estado] || p.estado);
      const desc = `${MESES[m - 1]} ${a}: ${estado} · ${PSM.dinero(p.monto)}`;
      return `<span class="psm-vr-mes ${clase}" title="${esc(desc)}" aria-label="${esc(desc)}">${MESES[m - 1]}${p.estado === 'pagado' ? '<span class="material-symbols-rounded">check</span>' : ''}</span>`;
    }).join('')}</div>`;
  }

  function tituloMeses(d) {
    if (!d.pagos.length) return 'Meses pagados';
    const a1 = d.pagos[0].mes.slice(0, 4), a2 = d.pagos[d.pagos.length - 1].mes.slice(0, 4);
    const pagados = d.pagos.filter((p) => p.estado === 'pagado').length;
    return `Meses pagados (${a1 === a2 ? a1 : `${a1}–${a2.slice(2)}`}) · ${pagados}/${d.pagos.length}`;
  }

  function seccionDocs(d) {
    if (d.docs === null) return '';
    const lista = d.docs.length
      ? `<div class="psm-vr-docs">${d.docs.map((doc) => {
          const icono = doc.es_audio ? 'graphic_eq' : doc.tipo_archivo === 'application/pdf' ? 'picture_as_pdf' : 'image';
          const tipo = doc.es_audio ? 'audio' : doc.tipo_archivo === 'application/pdf' ? 'pdf' : 'imagen';
          return `<button type="button" class="psm-vr-doc" data-doc="${esc(doc.id)}" title="${esc(doc.nombre_archivo)}">
                    <span class="material-symbols-rounded ${tipo}">${icono}</span><span>${esc(doc.nombre || doc.nombre_archivo)}</span></button>`;
        }).join('')}</div>`
      : vacio('Sin documentos cargados');
    return `<section class="psm-vr-seccion">${titulo('folder', `Documentos (${PSM.numero(d.v.documentos)})`, Number(d.v.documentos) > d.docs.length ? verTodos(d.v.id, 'documentos') : '')}${lista}</section>`;
  }

  function seccionFactores(f) {
    f = f || { score: 0, nivel: 'verde', factores: [] };
    const nivel = ['rojo', 'amarillo', 'verde'].includes(f.nivel) ? f.nivel : 'verde';
    return `<section class="psm-vr-seccion">
        ${titulo('monitor_heart', 'Factores de riesgo', `<span class="psm-factor ${nivel}"><i aria-hidden="true"></i>${PSM.numero(f.score)} pts</span>`)}
        ${(f.factores || []).length
          ? `<ul class="psm-lista-factores">${f.factores.map((t) => `<li><span class="material-symbols-rounded">flag</span>${esc(t)}</li>`).join('')}</ul>`
          : vacio('No se detectaron factores de riesgo')}
      </section>`;
  }

  function seccionSalud(d) {
    if (!d.salud || !d.salud.length) return '';
    const nombresDep = new Map(d.deps.map((x) => [x.id, PSM.nombreCompleto(x)]));
    return `<section class="psm-vr-salud" aria-label="Aviso de salud">
        <div class="psm-vr-salud-titulo"><span class="material-symbols-rounded">medical_information</span>
          ${d.salud.length === 1 ? '1 respuesta Sí' : `${d.salud.length} respuestas Sí`} en el cuestionario de salud</div>
        <ol>${d.salud.map((r) => {
          const personas = [r.aplica_titular ? 'Titular' : null, ...(r.dependiente_ids || []).map((x) => nombresDep.get(x) || 'Dependiente')].filter(Boolean);
          return `<li value="${esc(r.pregunta?.numero)}"><p>${esc(r.pregunta?.texto || '')}</p>
                    <small>${esc(personas.join(', '))}${r.detalle ? ` · ${esc(r.detalle)}` : ''}</small></li>`;
        }).join('')}</ol>
      </section>`;
  }

  function avisos(d) {
    const out = [];
    const { v, poliza } = d;
    if (v.aviso_suspension) {
      out.push(`<div class="psm-vr-aviso ambar"><span class="material-symbols-rounded">warning</span>El pago del próximo mes no está registrado: la póliza puede pasar a suspendida.</div>`);
    }
    if ((v.estado === 'suspendida' || v.estado === 'cancelada') && poliza.estado_motivo) {
      const motivo = PSM.MOTIVOS_ESTADO[poliza.estado_motivo] || poliza.estado_motivo;
      out.push(`<div class="psm-vr-aviso ${v.estado === 'cancelada' ? 'rojo' : 'gris'}"><span class="material-symbols-rounded">info</span>
        ${esc(PSM.ESTADOS[v.estado])}: ${esc(motivo)}${poliza.estado_motivo_detalle ? ` · ${esc(poliza.estado_motivo_detalle)}` : ''}</div>`);
    }
    if (v.estado === 'recuperada') {
      out.push(`<div class="psm-vr-aviso morado"><span class="material-symbols-rounded">history</span>Recuperación pendiente de aprobación${poliza.recuperacion_solicitada_en ? ` (solicitada el ${PSM.fechaHora(poliza.recuperacion_solicitada_en)})` : ''}.</div>`);
    }
    if (v.archivado) out.push('<div class="psm-vr-aviso gris"><span class="material-symbols-rounded">inventory_2</span>Póliza archivada.</div>');
    return out.join('');
  }

  // ------------------------------------------------------------------ Pintar
  function pintar(d) {
    const { v, cliente, deps, metodo } = d;
    const nombre = PSM.nombreCompleto(v);
    const ficha = `./psm_poliza.html?id=${encodeURIComponent(v.id)}`;

    const segProximo = d.proximo
      ? `<div class="psm-vr-seg">
           <div class="psm-vr-seg-titulo"><b>${esc(PSM.SEGUIMIENTO_MOTIVOS[d.proximo.motivo] || d.proximo.motivo)}</b>${PSM.insigniaSeguimiento(d.proximo.estado)}</div>
           <p><span class="material-symbols-rounded">event</span>${esc(PSM.fechaHora(d.proximo.fecha))}${d.proximo.canal ? ` · ${esc(d.proximo.canal)}` : ''}${d.proximo.responsable?.nombre ? ` · ${esc(d.proximo.responsable.nombre)}` : ''}</p>
         </div>`
      : vacio('Sin seguimientos programados');
    const segUltimo = d.ultimo
      ? `<div class="psm-vr-ultimo"><small>Último · ${esc(PSM.fecha(d.ultimo.fecha))}${d.ultimo.canal ? ` · ${esc(d.ultimo.canal)}` : ''} · ${esc(PSM.SEGUIMIENTO_ESTADOS[d.ultimo.estado] || d.ultimo.estado)}</small>
           ${d.ultimo.detalle ? `<p>${esc(d.ultimo.detalle)}</p>` : ''}</div>`
      : '';

    const dependientes = deps.length
      ? `<ul class="psm-vr-deps">${deps.slice(0, 4).map((x) => `
          <li><span class="material-symbols-rounded">person</span><span class="nombre">${esc(PSM.nombreCompleto(x))}</span>
              <span class="psm-insignia gris-claro">${esc(PARENTESCOS[x.parentesco] || x.parentesco)}</span>
              ${x.aplica ? '<span class="psm-insignia activa">Aplica</span>' : '<span class="psm-insignia suspendida">No aplica</span>'}</li>`).join('')}</ul>`
      : vacio('Sin dependientes');

    const actualizado = d.hist
      ? `Última actualización: ${esc(PSM.fechaHora(d.hist.created_at))}${d.hist.usuario_nombre ? ` por ${esc(d.hist.usuario_nombre)}` : ''}`
      : d.poliza.actualizado_en ? `Última actualización: ${esc(PSM.fechaHora(d.poliza.actualizado_en))}` : '';

    $('psmVrCuerpo').innerHTML = `
      <section class="psm-vr-cliente">
        <div class="psm-vr-cliente-cabecera">
          <div class="psm-vr-avatar"><span class="material-symbols-rounded">person</span></div>
          <div class="psm-vr-cliente-datos">
            <div class="psm-vr-nombre"><h3>${esc(nombre)}</h3>${PSM.insigniaEstado(v.estado)}
              ${d.salud && d.salud.length ? `<span class="psm-insignia salud"><span class="material-symbols-rounded">medical_information</span>Salud: ${d.salud.length} Sí</span>` : ''}</div>
            <p>N.º PSM: <b>${esc(v.numero)}</b><span class="sep">|</span>Plan: ${esc(PSM.nombrePlan(v.plan_codigo))}</p>
          </div>
          <div class="psm-vr-botones">
            <a class="psm-btn psm-btn-contorno" href="${ficha}"><span class="material-symbols-rounded">open_in_new</span>Ver registro completo</a>
            ${PSM.puede('psm_editar') ? `<a class="psm-btn psm-btn-primario" href="${ficha}&editar=1"><span class="material-symbols-rounded">edit</span>Editar</a>` : ''}
          </div>
        </div>
        <div class="psm-vr-franja">
          <div><span class="material-symbols-rounded">fingerprint</span><div><small>SSN</small><span id="psmVrSsn"></span></div></div>
          <div><span class="material-symbols-rounded">call</span><div><small>Teléfono</small>${v.telefono1 ? `<a href="tel:${esc(v.telefono1.replace(/[^\d+]/g, ''))}">${esc(v.telefono1)}</a>` : '—'}</div></div>
          <div><span class="material-symbols-rounded">mail</span><div><small>Correo</small>${v.email ? `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` : '—'}</div></div>
          <div><span class="material-symbols-rounded">calendar_today</span><div><small>Fecha de registro</small>${esc(PSM.fecha(v.fecha_registro))}</div></div>
        </div>
      </section>

      ${avisos(d)}
      ${seccionSalud(d)}

      <div class="psm-vr-grilla">
        <section class="psm-vr-seccion">
          ${titulo('verified_user', 'Información del plan')}
          ${fila('Plan contratado', PSM.insigniaPlan(v.plan_codigo))}
          ${fila('Inicio de vigencia', esc(PSM.fecha(v.fecha_inicio)) || '—')}
          ${fila('Fecha de efectividad', esc(PSM.fecha(v.fecha_efectividad)) || '—')}
          ${fila('Fin / renovación', esc(PSM.fecha(v.fecha_fin)) || '—')}
          ${fila('Pago mensual', `${esc(PSM.dinero(v.prima_mensual))} USD`)}
          ${fila('Aplicantes', PSM.numero(v.aplicantes))}
          ${fila('Portal', esc(v.portal || '—'))}
          ${fila('Agente 3.5', esc(v.agente_nombre || '—'))}
          ${fila('Operador', esc(v.operador_nombre || '—'))}
        </section>

        <section class="psm-vr-seccion">
          ${titulo('family_restroom', `Dependientes (${deps.length})`, deps.length > 4 ? verTodos(v.id, 'dependientes') : '')}
          ${dependientes}
          ${titulo('credit_card', 'Pago')}
          ${fila('Método', `<span id="psmVrMetodo">${textoMetodo(metodo)}</span>`)}
          ${fila('Día de cobro', metodo?.dia_cobro ? `${esc(metodo.dia_cobro)} de cada mes` : '—')}
          ${fila('Pagado hasta', esc(PSM.fecha(pagadoHasta(d.pagos))) || '—')}
          ${fila('Próximo cobro', proximoCobro(d))}
        </section>

        <section class="psm-vr-seccion">
          ${titulo('event_note', 'Seguimiento', verTodos(v.id, 'seguimiento'))}
          ${segProximo}
          ${segUltimo}
          ${d.nota ? `${titulo('push_pin', 'Nota fijada')}<p class="psm-vr-nota">${esc(d.nota.mensaje)}</p>` : ''}
        </section>
      </div>

      <div class="psm-vr-grilla">
        ${seccionFactores(v.factores)}
        ${seccionDocs(d) || ''}
        <section class="psm-vr-seccion">${titulo('payments', tituloMeses(d))}${seccionMeses(d)}</section>
      </div>

      ${actualizado ? `<div class="psm-vr-pie"><span class="material-symbols-rounded">info</span>${actualizado}</div>` : ''}`;

    // SSN con ojo (solo con psm_ver_sensible; se oculta solo a los 5 minutos)
    const ssn = $('psmVrSsn');
    if (cliente.tiene_ssn === false) ssn.textContent = 'No tiene';
    else ssn.appendChild(PSM.datoSensible({ campo: 'ssn', id: v.cliente_id, ult4: cliente.ssn_ult4 }));

    // Tarjeta o cuenta con ojo (solo con psm_ver_pago)
    if (metodo && (metodo.tipo === 'tarjeta' || metodo.tipo === 'cuenta_bancaria') && PSM.puede('psm_ver_pago')) {
      const cont = $('psmVrMetodo');
      const campo = metodo.tipo === 'tarjeta' ? 'tarjeta' : 'cuenta';
      cont.innerHTML = `${esc(metodo.tipo === 'tarjeta' ? metodo.tarjeta_tipo || 'Tarjeta' : metodo.banco_nombre || 'Cuenta')} `;
      cont.appendChild(PSM.datoSensible({ campo, id: metodo.id, ult4: campo === 'tarjeta' ? metodo.tarjeta_ult4 : metodo.banco_cuenta_ult4 }));
    }
  }

  function pagadoHasta(pagos) {
    let ultimo = null;
    for (const p of pagos) { if (p.estado !== 'pagado') break; ultimo = p.mes; }
    if (!ultimo) return null;
    const [a, m] = ultimo.split('-').map(Number);
    return PSM.iso(new Date(a, m, 0));
  }

  function pintarCargando() {
    $('psmVrCuerpo').innerHTML = `
      <div class="psm-vr-cargando">
        <div class="psm-esqueleto" style="height:118px"></div>
        <div class="psm-vr-grilla">${'<div class="psm-esqueleto" style="height:260px"></div>'.repeat(3)}</div>
      </div>`;
  }

  // ------------------------------------------------------------------ Abrir / cerrar
  async function abrir(polizaId, opts = {}) {
    opciones = opts;
    const modal = $('psmVistaRapida');
    if (modal.hidden) ultimoFoco = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('psm-sin-scroll');
    pintarCargando();
    modal.querySelector('.psm-vr-cerrar').focus();

    const mia = ++solicitud;
    try {
      const datos = await cargar(polizaId);
      if (mia !== solicitud || modal.hidden) return;
      pintar(datos);
    } catch (e) {
      if (mia !== solicitud) return;
      $('psmVrCuerpo').innerHTML = `<div class="psm-vacio"><span class="material-symbols-rounded">error</span>${esc(PSM.mensajeError(e))}</div>`;
    }
  }

  function cerrar() {
    const modal = $('psmVistaRapida');
    if (modal.hidden) return;
    solicitud++;
    PSM.ocultarSensibles(modal);
    modal.hidden = true;
    $('psmVrCuerpo').innerHTML = '';
    if (!document.querySelector('.psm-modal:not([hidden])')) document.body.classList.remove('psm-sin-scroll');
    ultimoFoco?.focus?.();
  }

  function enlazar() {
    const modal = $('psmVistaRapida');
    if (!modal || modal._psmListo) return;
    modal._psmListo = true;
    modal.addEventListener('click', async (e) => {
      if (e.target === modal || e.target.closest('[data-cerrar]')) return cerrar();
      const doc = e.target.closest('[data-doc]');
      if (doc) {
        doc.disabled = true;
        try { await PSM.archivos.ver(doc.dataset.doc); } catch (err) { PSM.error(err); } finally { doc.disabled = false; }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.hidden && !document.querySelector('.psm-modal:not(#psmVistaRapida):not([hidden])')) cerrar();
      // Mantiene el foco dentro del modal
      if (e.key === 'Tab' && !modal.hidden) {
        const focos = [...modal.querySelectorAll('a[href], button:not([disabled])')].filter((x) => x.offsetParent);
        if (!focos.length) return;
        const [pri, ult] = [focos[0], focos[focos.length - 1]];
        if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
        else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enlazar);
  else enlazar();

  PSM.vistaRapida = { abrir, cerrar, get opciones() { return opciones; } };
})();
