/* ============================================================================
 * Ruta en el repo: js/modulos.js
 * Selector de módulo (Todos / Pólizas / PSM Maxguard / Complementario Cigna) e
 * insignias de módulo para las pantallas compartidas. Va después de permisos.js.
 *
 *   Modulos.puedePsm() / puedeCig()           → permiso psm_ver / cig_ver
 *   Modulos.extras()                          → módulos extra que el usuario ve: ['psm', 'cig']
 *   Modulos.hayExtras()                       → true si ve al menos uno (se muestra el selector)
 *   Modulos.selector(el, { inicial, alCambiar, clave, textoTodos }) → pinta el selector dentro de el
 *   Modulos.insignia('polizas' | 'psm' | 'cig') → HTML de la insignia
 *   Modulos.incluye(valor, m)                 → true si el valor del selector abarca el módulo m
 *
 * Sin psm_ver ni cig_ver el selector no se muestra y las pantallas se ven como siempre.
 * El módulo elegido se recuerda por pantalla en localStorage.
 * ==========================================================================*/
(function () {
  'use strict';

  const NOMBRES = { todos: 'Todos', polizas: 'Pólizas', psm: 'PSM Maxguard', cig: 'Complementario Cigna' };
  const CORTOS = { todos: 'Todos', polizas: 'Pólizas', psm: 'PSM', cig: 'Cigna' };
  const ICONOS = { polizas: 'description', psm: 'verified_user', cig: 'health_and_safety' };

  const permiso = (k) => typeof tienePermiso === 'function' && tienePermiso(k);
  const puedePsm = () => permiso('psm_ver');
  const puedeCig = () => permiso('cig_ver');
  const extras = () => [puedePsm() && 'psm', puedeCig() && 'cig'].filter(Boolean);
  const hayExtras = () => extras().length > 0;
  const incluye = (valor, m) => valor === 'todos' || valor === m;

  function insignia(modulo) {
    const m = NOMBRES[modulo] && modulo !== 'todos' ? modulo : 'polizas';
    return `<span class="mod-insignia ${m}"><span class="material-symbols-rounded">${ICONOS[m]}</span>${NOMBRES[m]}</span>`;
  }

  /**
   * Pinta el selector. Devuelve { valor(), fijar(m) }.
   * opciones.clave: nombre para recordar la elección (por defecto la ruta de la página)
   */
  function selector(el, { inicial = 'todos', alCambiar, clave, textoTodos } = {}) {
    if (!el) return { valor: () => 'polizas', fijar() {} };
    const lista = ['todos', 'polizas', ...extras()];
    if (lista.length === 2) {
      el.hidden = true;
      return { valor: () => 'polizas', fijar() {} };
    }
    const llave = 'modulo:' + (clave || location.pathname);
    let actual = localStorage.getItem(llave) || inicial;
    if (!lista.includes(actual)) actual = 'todos';
    const varios = lista.length > 3;   // con los dos módulos extra se usan nombres cortos

    el.classList.add('mod-selector');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Módulo');
    el.innerHTML = `<span class="mod-selector-etiqueta">Módulo</span>` +
      lista.map((m) => `<button type="button" data-modulo="${m}" aria-pressed="false" title="${NOMBRES[m]}">` +
        `${ICONOS[m] ? `<span class="material-symbols-rounded">${ICONOS[m]}</span>` : ''}` +
        `${m === 'todos' && textoTodos && !varios ? textoTodos : (varios ? CORTOS[m] : NOMBRES[m])}</button>`).join('');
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

    return { valor: () => actual, fijar(m) { if (lista.includes(m)) { actual = m; pintar(); } } };
  }

  window.Modulos = { puedePsm, puedeCig, extras, hayExtras, incluye, insignia, selector, NOMBRES, CORTOS };
})();
