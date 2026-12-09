// Selector de nacionalidad con buscador.
// Convierte <input id="nacionalidad"> en un combo que solo acepta países de la lista.
// El input sigue existiendo (mismo id y .value), así el resto del código no cambia.
// Requiere normalizar_nacionalidad.js (para convertir valores antiguos a país).

(function () {
    const PAISES = [
        // Opción para cuando no se sabe de dónde es el cliente
        'Se desconoce',
        // Más frecuentes primero
        'Cuba', 'México', 'Venezuela', 'Estados Unidos', 'Nicaragua', 'Honduras', 'Colombia',
        'Guatemala', 'El Salvador', 'República Dominicana', 'Puerto Rico', 'Haití',
        // Resto, en orden alfabético
        'Afganistán', 'Albania', 'Alemania', 'Andorra', 'Angola', 'Antigua y Barbuda', 'Arabia Saudita',
        'Argelia', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaiyán', 'Bahamas', 'Bangladés',
        'Barbados', 'Baréin', 'Bélgica', 'Belice', 'Benín', 'Bielorrusia', 'Bolivia', 'Bosnia y Herzegovina',
        'Botsuana', 'Brasil', 'Brunéi', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Bután', 'Cabo Verde',
        'Camboya', 'Camerún', 'Canadá', 'Catar', 'Chad', 'Chile', 'China', 'Chipre', 'Comoras',
        'Corea del Norte', 'Corea del Sur', 'Costa de Marfil', 'Costa Rica', 'Croacia', 'Dinamarca',
        'Dominica', 'Ecuador', 'Egipto', 'Emiratos Árabes Unidos', 'Eritrea', 'Eslovaquia', 'Eslovenia',
        'España', 'Estonia', 'Esuatini', 'Etiopía', 'Filipinas', 'Finlandia', 'Fiyi', 'Francia', 'Gabón',
        'Gambia', 'Georgia', 'Ghana', 'Granada', 'Grecia', 'Guinea', 'Guinea Ecuatorial', 'Guinea-Bisáu',
        'Guyana', 'Hungría', 'India', 'Indonesia', 'Irak', 'Irán', 'Irlanda', 'Islandia', 'Israel',
        'Italia', 'Jamaica', 'Japón', 'Jordania', 'Kazajistán', 'Kenia', 'Kirguistán', 'Kuwait', 'Laos',
        'Lesoto', 'Letonia', 'Líbano', 'Liberia', 'Libia', 'Liechtenstein', 'Lituania', 'Luxemburgo',
        'Macedonia del Norte', 'Madagascar', 'Malasia', 'Malaui', 'Maldivas', 'Malí', 'Malta', 'Marruecos',
        'Mauricio', 'Mauritania', 'Moldavia', 'Mónaco', 'Mongolia', 'Montenegro', 'Mozambique', 'Myanmar',
        'Namibia', 'Nepal', 'Níger', 'Nigeria', 'Noruega', 'Nueva Zelanda', 'Omán', 'Países Bajos',
        'Pakistán', 'Palestina', 'Panamá', 'Papúa Nueva Guinea', 'Paraguay', 'Perú', 'Polonia', 'Portugal',
        'Reino Unido', 'República Centroafricana', 'República Checa', 'República del Congo',
        'República Democrática del Congo', 'Ruanda', 'Rumania', 'Rusia', 'San Cristóbal y Nieves',
        'San Vicente y las Granadinas', 'Santa Lucía', 'Senegal', 'Serbia', 'Sierra Leona', 'Singapur',
        'Siria', 'Somalia', 'Sri Lanka', 'Sudáfrica', 'Sudán', 'Sudán del Sur', 'Suecia', 'Suiza',
        'Surinam', 'Tailandia', 'Taiwán', 'Tanzania', 'Tayikistán', 'Timor Oriental', 'Togo',
        'Trinidad y Tobago', 'Túnez', 'Turkmenistán', 'Turquía', 'Ucrania', 'Uganda', 'Uruguay',
        'Uzbekistán', 'Venezuela', 'Vietnam', 'Yemen', 'Yibuti', 'Zambia', 'Zimbabue'
    ].filter((p, i, arr) => arr.indexOf(p) === i);

    const sinAcentos = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const PAIS_POR_CLAVE = new Map(PAISES.map(p => [sinAcentos(p), p]));

    // Texto libre -> país de la lista ('' si está vacío o no se reconoce)
    function aPais(texto) {
        if (!texto) return '';
        const directo = PAIS_POR_CLAVE.get(sinAcentos(texto));
        if (directo) return directo;
        if (typeof window.normalizarNacionalidad === 'function') {
            const n = window.normalizarNacionalidad(texto);
            return PAIS_POR_CLAVE.get(sinAcentos(n)) || '';
        }
        return '';
    }

    function inyectarEstilos() {
        if (document.getElementById('selector-nacionalidad-css')) return;
        const st = document.createElement('style');
        st.id = 'selector-nacionalidad-css';
        st.textContent = `
.selnac { position: relative; }
.selnac input { width: 100%; padding-right: 30px; }
.selnac::after { content: '▾'; position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
  pointer-events: none; color: #6b7280; font-size: 0.85rem; }
.selnac-lista { position: absolute; z-index: 1000; left: 0; right: 0; top: calc(100% + 4px);
  max-height: 240px; overflow-y: auto; background: #fff; border: 1px solid #d1d5db; border-radius: 8px;
  box-shadow: 0 8px 20px rgba(0,0,0,0.12); margin: 0; padding: 4px 0; list-style: none; display: none; }
.selnac.abierto .selnac-lista { display: block; }
.selnac-lista li { padding: 8px 12px; cursor: pointer; font-size: 0.9rem; color: #111827; }
.selnac-lista li.activo, .selnac-lista li:hover { background: #eef2ff; }
.selnac-lista li.vacio { color: #6b7280; cursor: default; background: none; }
.selnac-aviso { color: #b45309; font-size: 0.8rem; margin-top: 4px; }
body.dark-mode .selnac-lista { background: #1f2937; border-color: #374151; }
body.dark-mode .selnac-lista li { color: #f3f4f6; }
body.dark-mode .selnac-lista li.activo, body.dark-mode .selnac-lista li:hover { background: #374151; }`;
        document.head.appendChild(st);
    }

    function crear(input) {
        if (!input || input.dataset.selnac) return;
        input.dataset.selnac = '1';
        inyectarEstilos();

        const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        const leer = () => proto.get.call(input);
        const escribir = v => proto.set.call(input, v);

        const cont = document.createElement('div');
        cont.className = 'selnac';
        input.parentNode.insertBefore(cont, input);
        cont.appendChild(input);
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('placeholder', 'Busca y selecciona un país');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-expanded', 'false');

        const lista = document.createElement('ul');
        lista.className = 'selnac-lista';
        lista.setAttribute('role', 'listbox');
        cont.appendChild(lista);

        const aviso = document.createElement('div');
        aviso.className = 'selnac-aviso';
        aviso.style.display = 'none';
        cont.parentNode.insertBefore(aviso, cont.nextSibling);

        let seleccionado = '';   // último país válido
        let activo = -1;
        let visibles = [];

        function mostrarAviso(original) {
            if (original) {
                aviso.textContent = `Valor anterior "${original}" no reconocido: selecciona un país de la lista.`;
                aviso.style.display = '';
            } else {
                aviso.style.display = 'none';
            }
        }

        // Asignar un valor (desde código o al elegir): siempre queda un país de la lista
        function fijar(texto, avisarSiNoReconoce) {
            const pais = aPais(texto);
            seleccionado = pais;
            escribir(pais);
            mostrarAviso(avisarSiNoReconoce && texto && !pais ? String(texto).trim() : '');
            input.setCustomValidity('');
        }

        // input.value = '...' desde cualquier script normaliza a país
        Object.defineProperty(input, 'value', {
            configurable: true,
            get: leer,
            set: v => fijar(v, true)
        });

        function pintar(filtro) {
            const f = sinAcentos(filtro);
            visibles = f ? PAISES.filter(p => sinAcentos(p).includes(f)) : PAISES.slice();
            // Los que empiezan por el texto, primero
            if (f) visibles.sort((a, b) => (sinAcentos(b).startsWith(f) ? 1 : 0) - (sinAcentos(a).startsWith(f) ? 1 : 0));
            activo = visibles.length ? 0 : -1;
            lista.innerHTML = '';
            if (!visibles.length) {
                const li = document.createElement('li');
                li.className = 'vacio';
                li.textContent = 'Sin resultados';
                lista.appendChild(li);
                return;
            }
            visibles.forEach((p, i) => {
                const li = document.createElement('li');
                li.textContent = p;
                li.setAttribute('role', 'option');
                if (i === activo) li.classList.add('activo');
                li.addEventListener('mousedown', e => { e.preventDefault(); elegir(p); });
                lista.appendChild(li);
            });
        }

        function marcar() {
            Array.from(lista.children).forEach((li, i) => li.classList.toggle('activo', i === activo));
            const li = lista.children[activo];
            if (li) li.scrollIntoView({ block: 'nearest' });
        }

        function abrir() {
            cont.classList.add('abierto');
            input.setAttribute('aria-expanded', 'true');
        }
        function cerrar() {
            cont.classList.remove('abierto');
            input.setAttribute('aria-expanded', 'false');
        }

        function elegir(p) {
            fijar(p, false);
            cerrar();
            input.dispatchEvent(new Event('change', { bubbles: true }));
        }

        input.addEventListener('focus', () => { pintar(''); abrir(); input.select(); });
        input.addEventListener('input', () => { pintar(leer()); abrir(); });
        input.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!cont.classList.contains('abierto')) { pintar(leer()); abrir(); }
                if (!visibles.length) return;
                activo = (activo + (e.key === 'ArrowDown' ? 1 : -1) + visibles.length) % visibles.length;
                marcar();
            } else if (e.key === 'Enter') {
                if (cont.classList.contains('abierto') && visibles[activo]) {
                    e.preventDefault();
                    elegir(visibles[activo]);
                }
            } else if (e.key === 'Escape') {
                escribir(seleccionado);
                cerrar();
            }
        });
        // Al salir: si lo escrito coincide con un país, se toma; si no, vuelve al último válido
        input.addEventListener('blur', () => {
            const pais = aPais(leer());
            if (pais && pais !== seleccionado) elegir(pais);
            else escribir(seleccionado);
            cerrar();
        });

        // Valor inicial (si ya venía algo en el HTML)
        if (leer()) fijar(leer(), true);
    }

    function iniciar() {
        crear(document.getElementById('nacionalidad'));
    }

    window.selectorNacionalidad = { iniciar, aPais, PAISES };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
})();
