/* Ceder el hilo principal en tareas largas (mantiene la UI fluida).
   - window.cederHilo(): scheduler.yield() si existe; si no, setTimeout 0.
   - window.procesarPorLotes(items, fn, presupuestoMs=50): recorre items llamando fn(item, i)
     y cede el hilo cada vez que se supera el presupuesto de tiempo.
   - Con ss_debug=1 registra (dbg.info) las tareas largas (>50 ms) vía PerformanceObserver 'longtask'. */
(function () {
  window.cederHilo = function () {
    if (typeof scheduler !== 'undefined' && scheduler && typeof scheduler.yield === 'function') {
      return scheduler.yield();
    }
    return new Promise(function (r) { setTimeout(r, 0); });
  };

  window.procesarPorLotes = async function (items, fn, presupuestoMs) {
    var presupuesto = presupuestoMs == null ? 50 : presupuestoMs;
    var inicio = performance.now();
    for (var i = 0; i < items.length; i++) {
      fn(items[i], i);
      if (performance.now() - inicio >= presupuesto) {
        await window.cederHilo();
        inicio = performance.now();
      }
    }
  };

  // Medición de tareas largas, solo en modo depuración
  try {
    if (localStorage.getItem('ss_debug') === '1' && typeof PerformanceObserver !== 'undefined' &&
        (PerformanceObserver.supportedEntryTypes || []).indexOf('longtask') !== -1) {
      new PerformanceObserver(function (lista) {
        lista.getEntries().forEach(function (e) {
          if (window.dbg) dbg.info('[longtask] ' + Math.round(e.duration) + ' ms (inicio ' + Math.round(e.startTime) + ' ms)');
        });
      }).observe({ entryTypes: ['longtask'] });
    }
  } catch (e) { /* sin soporte: se ignora */ }
})();
