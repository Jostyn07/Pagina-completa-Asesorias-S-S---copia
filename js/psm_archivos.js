/* ============================================================================
 * Ruta en el repo: js/psm_archivos.js
 * PSM Maxguard: documentos y audios en Cloudflare R2, por medio de la función
 * psm-archivos de Supabase. El navegador nunca recibe llaves de R2, solo
 * enlaces firmados que vencen en pocos minutos.
 * Requiere (antes): supabase_config.js y psm_comun.js. Expone PSM.archivos.
 * Sirve a PSM y a Complementario Cigna: el módulo sale de PSM.modulo ('psm' o 'cig').
 *
 * Subida en tres pasos: pedir enlace → subir el archivo a R2 → confirmar.
 * Si algo falla después de pedir el enlace, la carga se descarta; si el
 * navegador se cierra a mitad, la tarea psm-limpiar-cargas-r2 la borra.
 * ==========================================================================*/
(function () {
  'use strict';
  if (!window.PSM) { console.error('psm_archivos.js necesita psm_comun.js'); return; }

  const MB = 1024 * 1024;
  const LIMITE_DOC = 10 * MB;
  const LIMITE_AUDIO = 100 * MB;

  // Tipos que acepta la base de datos
  const TIPOS = ['application/pdf', 'image/jpeg', 'image/png',
                 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/ogg', 'audio/webm'];
  // Cuando el navegador no da el tipo (o da uno equivalente), se deduce por la extensión
  const POR_EXTENSION = {
    pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    mp3: 'audio/mpeg', m4a: 'audio/x-m4a', mp4: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
    webm: 'audio/webm'
  };
  const EQUIVALENTES = { 'audio/mp3': 'audio/mpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav',
                         'audio/vnd.wave': 'audio/wav', 'audio/m4a': 'audio/x-m4a', 'image/jpg': 'image/jpeg' };

  const ACEPTA = '.pdf,.jpg,.jpeg,.png,.mp3,.m4a,.mp4,.wav,.ogg,.webm';

  function tipoDe(archivo) {
    let t = (archivo.type || '').toLowerCase();
    t = EQUIVALENTES[t] || t;
    if (TIPOS.includes(t)) return t;
    const ext = (archivo.name.split('.').pop() || '').toLowerCase();
    return POR_EXTENSION[ext] || null;
  }

  const esAudio = (tipo) => /^audio\//.test(tipo || '');
  const tamanioLegible = (b) => (b >= MB ? `${(b / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  // Devuelve { tipo, audio } o lanza un error con un mensaje para el usuario
  function validar(archivo) {
    if (!archivo) throw new Error('No se eligió ningún archivo');
    const tipo = tipoDe(archivo);
    if (!tipo) throw new Error(`"${archivo.name}": solo se aceptan PDF, JPG, PNG o audios (MP3, M4A, WAV, OGG, WEBM)`);
    const audio = esAudio(tipo);
    const limite = audio ? LIMITE_AUDIO : LIMITE_DOC;
    if (archivo.size <= 0) throw new Error(`"${archivo.name}" está vacío`);
    if (archivo.size > limite) {
      throw new Error(`"${archivo.name}" pesa ${tamanioLegible(archivo.size)}; el máximo es ${audio ? '100 MB para audios' : '10 MB para documentos'}`);
    }
    return { tipo, audio };
  }

  // Duración de un audio en segundos (null si el navegador no la puede leer)
  function duracionAudio(archivo) {
    return new Promise((resolver) => {
      const url = URL.createObjectURL(archivo);
      const a = new Audio();
      const fin = (v) => { URL.revokeObjectURL(url); resolver(v); };
      const t = setTimeout(() => fin(null), 8000);
      a.preload = 'metadata';
      a.onloadedmetadata = () => { clearTimeout(t); fin(isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : null); };
      a.onerror = () => { clearTimeout(t); fin(null); };
      a.src = url;
    });
  }

  // Llama a la función psm-archivos y devuelve su respuesta o lanza el mensaje de error
  async function llamar(cuerpo) {
    const modulo = PSM.modulo === 'cig' ? 'cig' : 'psm';
    const { data, error } = await PSM.sb().functions.invoke('psm-archivos', { body: { modulo, ...cuerpo } });
    if (error) {
      let mensaje = error.message;
      try {
        const r = error.context;
        if (r && typeof r.json === 'function') mensaje = (await r.json())?.error || mensaje;
      } catch (e) { /* respuesta sin JSON */ }
      throw new Error(PSM.mensajeError({ message: mensaje }));
    }
    return data;
  }

  // PUT directo a R2 con progreso. señal: AbortSignal opcional
  function subirAR2(url, archivo, cabeceras, alProgreso, senal) {
    return new Promise((resolver, rechazar) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      Object.entries(cabeceras || {}).forEach(([k, v]) => xhr.setRequestHeader(k, v));
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && alProgreso) alProgreso(e.loaded / e.total); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
        ? resolver()
        : rechazar(new Error(`El almacenamiento rechazó el archivo (${xhr.status})`)));
      xhr.onerror = () => rechazar(new Error('Se perdió la conexión mientras se subía el archivo'));
      xhr.onabort = () => rechazar(Object.assign(new Error('Carga cancelada'), { cancelada: true }));
      if (senal) {
        if (senal.aborted) return xhr.abort();
        senal.addEventListener('abort', () => xhr.abort(), { once: true });
      }
      xhr.send(archivo);
    });
  }

  /**
   * Sube un documento o audio de una póliza PSM.
   *   datos:    { poliza_id (PSM) o aplicacion_id (Cigna), nombre?, dependiente_id?, categoria?, subtipo? }
   *   opciones: { alProgreso(fraccion 0..1), senal: AbortSignal }
   * Devuelve el id del documento ya confirmado.
   */
  async function subir(archivo, datos, opciones = {}) {
    const { tipo, audio } = validar(archivo);
    const duracion = audio ? await duracionAudio(archivo) : null;

    const inicio = await llamar({
      accion: 'subir',
      poliza_id: datos.poliza_id || null,
      aplicacion_id: datos.aplicacion_id || null,
      nombre: datos.nombre || archivo.name.replace(/\.[^.]+$/, ''),
      nombre_archivo: archivo.name,
      tipo_archivo: tipo,
      tamanio: archivo.size,
      dependiente_id: datos.dependiente_id || null,
      duracion_segundos: duracion,
      categoria: datos.categoria || null,
      subtipo: audio ? 'audio' : (datos.subtipo || null)
    });

    try {
      await subirAR2(inicio.url, archivo, inicio.cabeceras, opciones.alProgreso, opciones.senal);
      await llamar({ accion: 'confirmar', documento_id: inicio.documento_id });
      if (opciones.alProgreso) opciones.alProgreso(1);
      return inicio.documento_id;
    } catch (e) {
      // La carga quedó a medias: se descarta para que no quede un registro pendiente
      try { await llamar({ accion: 'descartar', documento_id: inicio.documento_id }); } catch (e2) { /* la limpieza programada la borra */ }
      throw e;
    }
  }

  // Enlace firmado de corta duración (5 minutos)
  async function enlace(documentoId, accion = 'ver') {
    const r = await llamar({ accion, documento_id: documentoId });
    return r.url;
  }

  // Abre el documento en otra pestaña. La pestaña se abre antes de pedir el
  // enlace para que el navegador no la bloquee como ventana emergente.
  async function ver(documentoId) {
    const ventana = window.open('', '_blank');
    try {
      const url = await enlace(documentoId, 'ver');
      if (ventana) { ventana.opener = null; ventana.location.href = url; }
      else window.location.href = url;
    } catch (e) {
      if (ventana) ventana.close();
      throw e;
    }
  }

  async function descargar(documentoId) {
    const url = await enlace(documentoId, 'descargar');
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function eliminar(documentoId) {
    await llamar({ accion: 'eliminar', documento_id: documentoId });
  }

  /**
   * Fila de progreso para mostrar mientras se sube un archivo.
   *   const fila = PSM.archivos.filaCarga(archivo); contenedor.appendChild(fila.el);
   *   fila.progreso(0.4); fila.lista(); fila.fallo('mensaje');
   */
  function filaCarga(archivo) {
    const el = document.createElement('div');
    el.className = 'psm-carga';
    el.innerHTML = `
      <div class="psm-carga-fila">
        <span class="material-symbols-rounded">${esAudio(tipoDe(archivo)) ? 'graphic_eq' : 'description'}</span>
        <span class="psm-carga-nombre">${PSM.esc(archivo.name)}</span>
        <span class="psm-carga-pct">0%</span>
      </div>
      <div class="psm-barra"><i></i></div>`;
    const barra = el.querySelector('.psm-barra > i');
    const pct = el.querySelector('.psm-carga-pct');
    return {
      el,
      progreso(f) { const p = Math.round(Math.min(1, Math.max(0, f)) * 100); barra.style.width = p + '%'; pct.textContent = p + '%'; },
      lista() { el.classList.add('lista'); barra.style.width = '100%'; pct.textContent = 'Listo'; },
      fallo(mensaje) { el.classList.add('error'); pct.textContent = mensaje || 'Error'; }
    };
  }

  PSM.archivos = { ACEPTA, LIMITE_DOC, LIMITE_AUDIO, validar, tipoDe, esAudio, tamanioLegible,
                   subir, enlace, ver, descargar, eliminar, filaCarga };
})();
