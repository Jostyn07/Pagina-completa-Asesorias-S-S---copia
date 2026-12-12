(function () {
  'use strict';

  const NOMBRES = { todos: 'Todos', polizas: 'Pólizas', psm: 'PSM Maxguard' };
  const ICONOS = { polizas: 'description', psm: 'verified_user' };

  function puedePsm() {
    return typeof tienePermiso === 'function' && tienePermiso('psm_ver');
  }

  function insignia(modulo) {
    const m = modulo === 'psm' ? 'psm' : 'polizas';
    return `<span class="mod-insignia ${m}"><span class="material-symbols-rounded">${ICONOS[m]}</span>${NOMBRES[m]}</span>`;
  }

  /**
   * Pinta el selector. Devuelve { valor() , fijar(m) }.
   * opciones.clave: nombre para recordar la elección (por defecto la ruta de la página)
   */
  function selector(el, { inicial = 'todos', alCambiar, clave, textoTodos } = {}) {
    if (!el) return { valor: () => 'polizas', fijar() {} };
    if (!puedePsm()) {
      el.hidden = true;
      return { valor: () => 'polizas', fijar() {} };
    }
    const llave = 'modulo:' + (clave || location.pathname);
    let actual = localStorage.getItem(llave) || inicial;
    if (!NOMBRES[actual]) actual = 'todos';

    el.classList.add('mod-selector');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Módulo');
    el.innerHTML = `<span class="mod-selector-etiqueta">Módulo</span>` +
      ['todos', 'polizas', 'psm'].map((m) => `<button type="button" data-modulo="${m}" aria-pressed="false">` +
        `${ICONOS[m] ? `<span class="material-symbols-rounded">${ICONOS[m]}</span>` : ''}${m === 'todos' && textoTodos ? textoTodos : NOMBRES[m]}</button>`).join('');
    el.hidden = false;

    const pintar = () => el.querySelectorAll('[data-modulo]').forEach((b) => {
      const on = b.dataset.modulo === actual;
      b.classList.toggle('activo', on);
      b.setAttribute('aria-pressed', String(on));
    });
    pintar();

    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-modulo]');
      if (!b || b.dataset.modulo === actual) return;
      actual = b.dataset.modulo;
      localStorage.setItem(llave, actual);
      pintar();
      alCambiar?.(actual);
    });

    return { valor: () => actual, fijar(m) { if (NOMBRES[m]) { actual = m; pintar(); } } };
  }

  window.Modulos = { puedePsm, insignia, selector, NOMBRES };
})();
