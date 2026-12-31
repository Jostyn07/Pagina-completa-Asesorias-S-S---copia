// ============================================
// VARIABLES GLOBALES
// ============================================

let clienteIdSeleccionado = null;
let polizaIdSeleccionada = null;
let datosOriginales = null;
let quillNota = null;
let autosaveTimer = null;
let dependientesCount = 0;
let metodosPagoLista = [];          // Lista en memoria de TODOS los métodos de pago del cliente (banco/tarjeta)
let metodosPagoIdsOriginales = [];
let documentosCount = 0;
let imagenesNotaSeleccionadas = [];
const AUTOSAVE_INTERVAL = 30000; // 30 segundos

// ============================================
// BÚSQUEDA DE CLIENTES
// ============================================

let timerBusqueda = null;

async function buscarClientes(termino) {
    const select = document.getElementById('selectCliente');

    if (!termino || termino.length < 2) {
        select.innerHTML = '<option value="">Escribe para buscar</option>';
        select.disabled = true;
        return;
    }

    clearTimeout(timerBusqueda);
    timerBusqueda = setTimeout(async () => {
        try {
            const palabras = termino.trim().split(/\s+/);
            let query = supabaseClient
                .from('clientes')
                .select('id, nombres, apellidos, email, telefono1, polizas(fecha_efectividad, created_at)')
                .eq('archivado', false)
                .limit(20);

            if (palabras.length === 1) {
                query = query.or(`nombres.ilike.%${palabras[0]}%,apellidos.ilike.%${palabras[0]}%`);
            } else {
                query = query.ilike('nombres', `%${palabras[0]}%`)
                             .ilike('apellidos', `%${palabras[1]}%`);
            }

            const { data, error } = await query;
            if (error) throw error;

            if (!data || data.length === 0) {
                select.innerHTML = '<option value="">Sin resultados</option>';
                select.disabled = true;
                return;
            }

            // Año de efectividad de la póliza más reciente (la misma que se carga al seleccionar)
            const anioEfectividad = (cliente) => {
                const reciente = [...(cliente.polizas || [])]
                    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
                return Number(String(reciente?.fecha_efectividad || '').slice(0, 4)) || 0;
            };
            const nombre = (c) => `${c.nombres || ''} ${c.apellidos || ''}`.trim();

            // Por nombre; si el nombre se repite, el año de efectividad más reciente primero
            const ordenados = data
                .map(c => ({ c, nombre: nombre(c), anio: anioEfectividad(c) }))
                .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) || b.anio - a.anio);

            select.innerHTML = '<option value="">Selecciona un cliente</option>';
            ordenados.forEach(({ c: cliente, nombre: nom, anio }) => {
                const option = document.createElement('option');
                option.value = cliente.id;
                option.textContent = `${nom} — ${anio || 'Sin póliza'} — ${cliente.telefono1 || cliente.email || ''}`;
                select.appendChild(option);
            });
            select.disabled = false;

        } catch (error) {
            console.error('Error buscando clientes:', error?.message);
            mostrarNotificacion('Error al buscar clientes', 'error');
        }
    }, 400);
}

// ============================================
// SELECCIONAR CLIENTE
// ============================================

async function seleccionarCliente(clienteId) {
    if (!clienteId) return;

    try {
        mostrarNotificacion('Cargando información...', 'info');

        const { data: cliente, error } = await supabaseClient
            .from('clientes')
            .select(`*, polizas(*), metodos_pago(*)`)
            .eq('id', clienteId)
            .single();

        if (error) throw error;

        // Guardar ID global
        clienteIdSeleccionado = cliente.id;

        // Tomar la póliza más reciente
        const polizas = cliente.polizas || [];
        const polizaActiva = polizas.sort((a, b) =>
            new Date(b.created_at) - new Date(a.created_at)
        )[0] || null;

        polizaIdSeleccionada = polizaActiva?.id || null;

        // Snapshot antes de cualquier cambio
        datosOriginales = {
            cliente: { ...cliente },
            poliza: polizaActiva ? { ...polizaActiva } : {}
        };

        // Poblar formulario
        await poblarFormulario(cliente, polizaActiva);

        CAMPOS_REQUERIDOS.forEach(campo => {
            const elemento = document.getElementById(campo.id);
            if (elemento) limpiarEstadoCampo(elemento);
        });

        // Cargar dependientes
        await cargarDependientes(clienteId);

        // Cargar notas
        await cargarNotas(clienteId);

        // Cargar método de pago
        cargarMetodoPago(cliente.metodos_pago);

        // Calcular fechas automáticas
        calcularFechasAutomaticas(polizaActiva);

        // Indicador visual
        const estado = document.getElementById('busquedaEstado');
        const texto = document.getElementById('busquedaEstadoTexto');
        if (estado) estado.style.display = 'flex';
        if (texto) texto.textContent = `${cliente.nombres} ${cliente.apellidos} cargado`;

        mostrarNotificacion('Cliente cargado correctamente', 'success');

    } catch (error) {
        console.error('Error al cargar cliente:', error?.message);
        mostrarNotificacion('Error al cargar cliente: ' + error.message, 'error');
    }
}

// ============================================
// POBLAR FORMULARIO
// ============================================

async function poblarFormulario(cliente, poliza) {
    const set = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || '';
    };
    const setCheck = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.checked = val === 'Si' || val === true;
    };

    // ── CLIENTE ──
    set('tipoRegistro',     cliente.tipo_registro);
    set('nombres',          cliente.nombres);
    set('apellidos',        cliente.apellidos);
    set('genero',           cliente.genero);
    set('email',            cliente.email);
    set('telefono1',        cliente.telefono1);
    set('telefono2',        cliente.telefono2);
    set('fechaNacimiento',  formatoUS(cliente.fecha_nacimiento));
    set('estadoMigratorio', cliente.estado_migratorio);
    set('ssn',              cliente.ssn);
    setCheck('tieneSsn',    cliente.tiene_social);
    set('ingresos',         cliente.ingreso_anual);
    set('ocupacion',        cliente.ocupacion);
    set('tipoDeclaracion',  cliente.tipo_declaracion);
    set('nacionalidad',     cliente.nacionalidad);
    set('aplica',           cliente.aplica);
    set('direccion',        cliente.direccion);
    set('casaApartamento',  cliente.casa_apartamento);
    set('condado',          cliente.condado);
    set('ciudad',           cliente.ciudad);
    set('estado',           cliente.estado);
    set('codigoPostal',     cliente.codigo_postal);
    set('poBox',            cliente.po_box);
    if (cliente.portal) {
        const radioPortal = document.querySelector(`input[name="portalClienteDisplay"][value="${cliente.portal}"]`);
        if (radioPortal) radioPortal.checked = true;
    }

    await cargarOperadoresPorPortal(cliente.portal, ['operadorNombre', 'ventaRealizadaPor']);
    set('operadorNombre', cliente.operador_nombre);
    set('ventaRealizadaPor',cliente.venta_realizada_por);

    // ── PÓLIZA ──
    if (poliza) {
        set('aplicantes',           poliza.aplicantes);
        set('compania',             poliza.compania);
        set('plan',                 poliza.plan);
        set('prima',                poliza.prima);
        set('creditoFiscal',        poliza.credito_fiscal);
        set('memberId',             poliza.member_id);
        set('claveSeguridad',       poliza.clave_seguridad);
        set('enlacePoliza',         poliza.enlace_poliza);
        set('nombreAgenteCompania', poliza.agente_nombre);
    }

    // PO Box
    if (cliente.po_box) {
        const checkbox = document.getElementById('tienePOBox');
        if (checkbox) {
            checkbox.checked = true;
            togglePOBox();
        }
    }
}

// ============================================
// CARGAR DEPENDIENTES DESDE BD
// ============================================

async function cargarDependientes(clienteId) {
    try {
        const { data, error } = await supabaseClient
            .from('dependientes')
            .select('*')
            .eq('cliente_id', clienteId)
            .order('created_at', { ascending: true });

        if (error) throw error;
        if (!data || data.length === 0) return;

        data.forEach(dep => agregarDependienteExistente(dep));

    } catch (error) {
        dbg.warn('Error cargando dependientes:', error);
    }
}

function agregarDependienteExistente(dep) {
    dependientesCount++;
    const container = document.getElementById('dependientesContainer');
    if (!container) return;

    const emptyState = container.querySelector('.empty-state');
    if (emptyState) emptyState.remove();

    const edad = calcularEdad(dep.fecha_nacimiento);
    const iniciales = ((dep.nombres || dep.nombre || '?').charAt(0) + (dep.apellidos || '?').charAt(0)).toUpperCase();

    const tarjeta = document.createElement('div');
    tarjeta.className = 'dependiente-card existente';
    tarjeta.id = `dependiente-${dependientesCount}`;
    tarjeta.dataset.depId = dep.id;

    tarjeta.innerHTML = `
        <input type="hidden" name="dep_nombres_${dependientesCount}" value="${dep.nombres || dep.nombre || ''}">
        <input type="hidden" name="dep_apellidos_${dependientesCount}" value="${dep.apellidos || ''}">
        <input type="hidden" name="dep_fecha_nacimiento_${dependientesCount}" value="${formatoUS(dep.fecha_nacimiento) || ''}">
        <input type="hidden" name="dep_sexo_${dependientesCount}" value="${dep.sexo || ''}">
        <input type="hidden" name="dep_ssn_${dependientesCount}" value="${dep.ssn || ''}">
        <input type="hidden" name="dep_estado_migratorio_${dependientesCount}" value="${dep.estado_migratorio || ''}">
        <input type="hidden" name="dep_relacion_${dependientesCount}" value="${dep.relacion || ''}">
        <input type="hidden" name="dep_aplica_${dependientesCount}" value="${dep.aplica || ''}">

        <div class="dependiente-card-header">
            <div class="dependiente-card-info">
                <div class="dependiente-avatar">${iniciales}</div>
                <div class="dependiente-card-nombre">
                    <h4>${dep.nombres || dep.nombre || ''} ${dep.apellidos || ''}</h4>
                    <small>${edad} años • ${dep.sexo || ''} • ${dep.relacion || ''}</small>
                </div>
            </div>
            <div class="dependiente-card-acciones">
                <button type="button" class="btn-icon" onclick="editarDependiente(${dependientesCount})" title="Editar">
                    <span class="material-symbols-rounded">edit</span>
                </button>
                <button type="button" class="btn-icon delete" onclick="eliminarDependienteCard(${dependientesCount}, '${dep.id}')" title="Eliminar">
                    <span class="material-symbols-rounded">delete</span>
                </button>
            </div>
        </div>
    `;

    container.appendChild(tarjeta);
    actualizarContadorDependientes();
}

function agregarDependiente() {
    // Limpiar formulario del modal
    document.getElementById('formDependiente').reset();
    document.getElementById('modal_dep_id').value = '';
    document.getElementById('modal_dep_count').value = '';
    
    // Cambiar título
    document.getElementById('modalDependienteTitulo').textContent = 'Agregar Dependiente';
    
    // Mostrar modal
    document.getElementById('modalDependiente').classList.add('active');
    
    // Focus en primer campo
    setTimeout(() => {
        document.getElementById('modal_dep_nombres').focus();
    }, 300);
}

// ============================================
// MODAL DEPENDIENTE — GUARDAR
// ============================================

function guardarDependienteModal() {
    const nombres = document.getElementById('modal_dep_nombres').value.trim();
    const apellidos = document.getElementById('modal_dep_apellidos').value.trim();
    const fechaNacimiento = document.getElementById('modal_dep_fecha_nacimiento').value;
    const sexo = document.getElementById('modal_dep_sexo').value;

    if (!nombres || !apellidos || !fechaNacimiento || !sexo) {
        alert('Por favor completa todos los campos requeridos (*)');
        return;
    }

    const depCount = document.getElementById('modal_dep_count').value;

    const dependiente = {
        nombres,
        apellidos,
        fecha_nacimiento: fechaNacimiento,
        sexo,
        ssn:               document.getElementById('modal_dep_ssn').value.trim(),
        estado_migratorio: document.getElementById('modal_dep_estado_migratorio').value,
        relacion:          document.getElementById('modal_dep_relacion').value,
        aplica:            document.getElementById('modal_dep_aplica').value,
    };

    if (depCount) {
        actualizarTarjetaDependiente(depCount, dependiente);
    } else {
        dependientesCount++;
        crearTarjetaDependiente(dependientesCount, dependiente, null);
    }

    cerrarModalDependiente();
    actualizarContadorDependientes();
}

function crearTarjetaDependiente(count, dep, depId) {
    const container = document.getElementById('dependientesContainer');
    const emptyState = container.querySelector('.empty-state');
    if (emptyState) emptyState.remove();

    const edad = calcularEdad(dep.fecha_nacimiento);
    const iniciales = (dep.nombres.charAt(0) + dep.apellidos.charAt(0)).toUpperCase();
    const dataDepId = depId ? `data-dep-id="${depId}"` : '';

    const card = document.createElement('div');
    card.className = 'dependiente-card';
    card.id = `dependiente-${count}`;
    if (depId) card.dataset.depId = depId;

    card.innerHTML = `
        <input type="hidden" name="dep_nombres_${count}" value="${dep.nombres}">
        <input type="hidden" name="dep_apellidos_${count}" value="${dep.apellidos}">
        <input type="hidden" name="dep_fecha_nacimiento_${count}" value="${dep.fecha_nacimiento}">
        <input type="hidden" name="dep_sexo_${count}" value="${dep.sexo}">
        <input type="hidden" name="dep_ssn_${count}" value="${dep.ssn || ''}">
        <input type="hidden" name="dep_estado_migratorio_${count}" value="${dep.estado_migratorio || ''}">
        <input type="hidden" name="dep_relacion_${count}" value="${dep.relacion || ''}">
        <input type="hidden" name="dep_aplica_${count}" value="${dep.aplica || ''}">

        <div class="dependiente-card-header">
            <div class="dependiente-card-info">
                <div class="dependiente-avatar">${iniciales}</div>
                <div class="dependiente-card-nombre">
                    <h4>${dep.nombres} ${dep.apellidos}</h4>
                    <small>${edad} años • ${dep.sexo} • ${dep.relacion || ''}</small>
                </div>
            </div>
            <div class="dependiente-card-acciones">
                <button type="button" class="btn-icon" onclick="editarDependiente(${count})" title="Editar">
                    <span class="material-symbols-rounded">edit</span>
                </button>
                <button type="button" class="btn-icon delete" onclick="eliminarDependienteCard(${count}, '${depId || ''}')" title="Eliminar">
                    <span class="material-symbols-rounded">delete</span>
                </button>
            </div>
        </div>
    `;

    container.appendChild(card);
}

function actualizarTarjetaDependiente(count, dep) {
    const card = document.getElementById(`dependiente-${count}`);
    if (!card) return;

    const set = (name, val) => {
        const el = card.querySelector(`[name="dep_${name}_${count}"]`);
        if (el) el.value = val || '';
    };

    set('nombres', dep.nombres);
    set('apellidos', dep.apellidos);
    set('fecha_nacimiento', dep.fecha_nacimiento);
    set('sexo', dep.sexo);
    set('ssn', dep.ssn);
    set('estado_migratorio', dep.estado_migratorio);
    set('relacion', dep.relacion);
    set('aplica', dep.aplica);

    const edad = calcularEdad(dep.fecha_nacimiento);
    const iniciales = (dep.nombres.charAt(0) + dep.apellidos.charAt(0)).toUpperCase();
    const avatarEl = card.querySelector('.dependiente-avatar');
    if (avatarEl) avatarEl.textContent = iniciales;
    const h4 = card.querySelector('h4');
    if (h4) h4.textContent = `${dep.nombres} ${dep.apellidos}`;
    const small = card.querySelector('small');
    if (small) small.textContent = `${edad} años • ${dep.sexo} • ${dep.relacion || ''}`;
}

function eliminarDependienteCard(count, depId) {
    if (!confirm('¿Eliminar este dependiente?')) return;
    const card = document.getElementById(`dependiente-${count}`);
    if (card) card.remove();
    actualizarContadorDependientes();
    const container = document.getElementById('dependientesContainer');
    if (container && !container.querySelector('.dependiente-card')) {
        container.innerHTML = `
            <div class="empty-state">
                <span class="material-symbols-rounded">family_restroom</span>
                <p>No hay dependientes agregados</p>
                <small>Haz clic en "Agregar Dependiente" para comenzar</small>
            </div>`;
    }
}

function editarDependiente(count) {
    const card = document.getElementById(`dependiente-${count}`);
    if (!card) return;

    const get = (name) => card.querySelector(`[name="dep_${name}_${count}"]`)?.value || '';

    document.getElementById('modal_dep_count').value = count;
    document.getElementById('modal_dep_id').value = card.dataset.depId || '';
    document.getElementById('modal_dep_nombres').value = get('nombres');
    document.getElementById('modal_dep_apellidos').value = get('apellidos');
    document.getElementById('modal_dep_fecha_nacimiento').value = get('fecha_nacimiento');
    document.getElementById('modal_dep_sexo').value = get('sexo');
    document.getElementById('modal_dep_ssn').value = get('ssn');
    document.getElementById('modal_dep_estado_migratorio').value = get('estado_migratorio');
    document.getElementById('modal_dep_relacion').value = get('relacion');
    document.getElementById('modal_dep_aplica').value = get('aplica');

    document.getElementById('modalDependienteTitulo').textContent = 'Editar Dependiente';
    document.getElementById('modalDependiente').classList.add('active');
}

// ============================================
// CARGAR MÉTODO DE PAGO
// ============================================

function cargarMetodoPago(metodosExistentes) {
    if (!metodosExistentes || metodosExistentes.length === 0) return;

    metodosPagoLista = metodosExistentes.map(m => ({
        idTemp: generarIdTemporalMetodoPago(),
        tipo: m.tipo,
        activo: m.activo === true,
        nombre_banco: m.nombre_banco,
        numero_cuenta: m.numero_cuenta,
        routing_number: m.routing_number,
        nombre_cuenta: m.nombre_cuenta,
        numero_tarjeta: m.numero_tarjeta,
        nombre_tarjeta: m.nombre_tarjeta,
        fecha_expiracion: m.fecha_expiracion,
        cvv: m.cvv,
        tipo_tarjeta: m.tipo_tarjeta
    }));

    // Si ninguno venía marcado como activo en BD, el primero queda como principal
    if (!metodosPagoLista.some(m => m.activo)) {
        metodosPagoLista[0].activo = true;
    }

    renderizarListaMetodosPago();
}

// ============================================
// FECHAS AUTOMÁTICAS
// ============================================

function calcularFechasAutomaticas(poliza) {
    const hoy = new Date();
    const proximoMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1);
    const mes  = String(proximoMes.getMonth() + 1).padStart(2, '0');
    const dia  = String(proximoMes.getDate()).padStart(2, '0');
    const anio = proximoMes.getFullYear();
    const fechaISO = `${anio}-${mes}-${dia}`;

    // Fecha efectividad: se propone el 1 del próximo mes; el operador la puede cambiar
    const inputEfec = document.getElementById('fechaEfectividad');
    if (inputEfec) inputEfec.value = fechaISO;

    // Fecha inicio y final: vienen de la póliza existente del cliente
    if (poliza) {
        const spanInicio   = document.getElementById('displayFechaInicial');
        const hiddenInicio = document.getElementById('fechaInicialCobertura');
        const spanFinal    = document.getElementById('displayFechaFinal');
        const hiddenFinal  = document.getElementById('fechaFinalCobertura');

        const fInicio = formatoUS(poliza.fecha_inicial_cobertura);
        const fFinal  = formatoUS(poliza.fecha_final_cobertura);

        if (spanInicio) spanInicio.textContent = fInicio || '--/--/----';
        if (hiddenInicio) hiddenInicio.value   = poliza.fecha_inicial_cobertura || '';
        if (spanFinal) spanFinal.textContent   = fFinal  || '--/--/----';
        if (hiddenFinal) hiddenFinal.value     = poliza.fecha_final_cobertura  || '';
    }

    aplicarFechaFinalCobertura();
}

function formatearFechaSinZonaHoraria(fechaStr, formato = 'largo') {
    if (!fechaStr) return '';
    
    let año, mes, dia;
    
    // Parsear fecha YYYY-MM-DD sin conversión de zona horaria
    if (fechaStr.match(/^\d{4}-\d{2}-\d{2}/)) {
        [año, mes, dia] = fechaStr.split(/[-T]/);
    } else {
        // Si no es formato ISO, intentar convertir normalmente
        const d = new Date(fechaStr);
        año = d.getFullYear();
        mes = String(d.getMonth() + 1).padStart(2, '0');
        dia = String(d.getDate()).padStart(2, '0');
    }
    
    if (formato === 'corto') {
        // DD/MM/YYYY
        return `${dia}/${mes}/${año}`;
    } else {
        // "1 de abril de 2026"
        const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
                      'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        return `${parseInt(dia)} de ${meses[parseInt(mes) - 1]} de ${año}`;
    }
}

// ============================================
// DETECTAR CAMPOS MODIFICADOS
// ============================================

function detectarCamposModificados(datosNuevos) {
    if (!datosOriginales) return '';

    const etiquetas = {
        nombres:                'Nombres',
        apellidos:              'Apellidos',
        genero:                 'Género',
        email:                  'Email',
        telefono1:              'Teléfono 1',
        telefono2:              'Teléfono 2',
        fecha_nacimiento:       'Fecha de Nacimiento',
        estado_migratorio:      'Estado Migratorio',
        ssn:                    'SSN',
        ingreso_anual:          'Ingreso Anual',
        ocupacion:              'Ocupación',
        tipo_declaracion:       'Tipo de declaración',
        nacionalidad:           'Nacionalidad',
        direccion:              'Dirección',
        ciudad:                 'Ciudad',
        estado:                 'Estado',
        codigo_postal:          'Código Postal',
        operador_nombre:        'Operador',
        venta_realizada_por:    'Venta Realizada Por',
        compania:               'Compañía',
        plan:                   'Plan',
        prima:                  'Prima',
        credito_fiscal:         'Crédito Fiscal',
        member_id:              'Member ID',
        clave_seguridad:        'Clave de Seguridad',
        enlace_poliza:          'Enlace Póliza',
    };

    const cambios = [];
    Object.keys(etiquetas).forEach(campo => {
        const anterior = String(datosOriginales.cliente[campo] ?? datosOriginales.poliza?.[campo] ?? '');
        const nuevo    = String(datosNuevos[campo] ?? '');
        if (anterior !== nuevo && nuevo !== '') {
            cambios.push(etiquetas[campo]);
        }
    });

    return cambios.join(' | ');
}

// ============================================
// FECHA FINAL DE COBERTURA AUTOMÁTICA
// ============================================
// Recuperada, Cambio de vida y Recuperada y cambio de vida terminan siempre el
// 31 de diciembre del año de la fecha de efectividad (ej. 12/31/2026).
// Se fija aquí para no depender de que el operador la escriba bien.

const TIPOS_FIN_DE_ANIO = ['Recuperada', 'Cambio de vida', 'Recuperada y cambio de vida'];

function fechaFinalCoberturaAutomatica() {
    const tipo = document.getElementById('tipoModificacion')?.value || '';
    if (!TIPOS_FIN_DE_ANIO.includes(tipo)) return null;
    const efectividad = document.getElementById('fechaEfectividad')?.value || '';
    const anio = Number(efectividad.slice(0, 4)) || new Date().getFullYear();
    return `${anio}-12-31`;
}

// Actualiza el campo oculto y lo que se ve en pantalla
function aplicarFechaFinalCobertura() {
    const iso = fechaFinalCoberturaAutomatica();
    if (!iso) return;
    const hidden = document.getElementById('fechaFinalCobertura');
    const span   = document.getElementById('displayFechaFinal');
    if (hidden) hidden.value = iso;
    if (span) {
        const [a, m, d] = iso.split('-');
        span.textContent = `${m}/${d}/${a}`;
    }
}

// ============================================
// OBTENER DATOS DEL FORMULARIO
// ============================================

function obtenerDatosFormulario() {
    const get    = (id) => document.getElementById(id)?.value?.trim() || '';
    const getNum = (id) => {
    const valor = document.getElementById(id)?.value || '0';
    return parseFloat(valor.replace(',', '.')) || 0;
};
    const getFecha = (id) => document.getElementById(id)?.value || '';

    return {
        // CLIENTE
        tipo_registro:           get('tipoRegistro'),
        tipo_modificacion:       get('tipoModificacion'),
        nombres:                 get('nombres'),
        apellidos:               get('apellidos'),
        genero:                  get('genero'),
        email:                   get('email'),
        telefono1:               get('telefono1'),
        telefono2:               get('telefono2'),
        fecha_nacimiento:        getFecha('fechaNacimiento'),
        estado_migratorio:       get('estadoMigratorio'),
        ssn:                     get('ssn'),
        ingreso_anual:           getNum('ingresos'),
        ocupacion:               get('ocupacion'),
        tipo_declaracion:        get('tipoDeclaracion'),
        nacionalidad:            get('nacionalidad'),
        aplica:                  get('aplica'),
        direccion:               get('direccion'),
        casa_apartamento:        get('casaApartamento'),
        condado:                 get('condado'),
        ciudad:                  get('ciudad'),
        estado:                  get('estado'),
        codigo_postal:           get('codigoPostal'),
        po_box:                  get('poBox'),
        operador_nombre:         get('operadorNombre'),
        venta_realizada_por:     get('ventaRealizadaPor'),

        // PÓLIZA
        aplicantes:              getNum('aplicantes'),
        compania:                get('compania'),
        plan:                    get('plan'),
        prima:                   getNum('prima'),
        credito_fiscal:          getNum('creditoFiscal'),
        member_id:               get('memberId'),
        clave_seguridad:         get('claveSeguridad'),
        enlace_poliza:           get('enlacePoliza'),
        agente_nombre:           get('nombreAgenteCompania'),

        // FECHAS (hidden ISO)
        fecha_efectividad:       getFecha('fechaEfectividad'),
        fecha_inicial_cobertura: getFecha('fechaInicialCobertura'),
        fecha_final_cobertura:   fechaFinalCoberturaAutomatica() || getFecha('fechaFinalCobertura'),
    };
}

// ============================================
// OBTENER DEPENDIENTES DEL FORMULARIO
// ============================================

function obtenerDependientes() {
    // Obtener TODOS los dependientes (existentes + nuevos)
    // SQL hará DELETE + INSERT para actualizar completamente
    const cards = document.querySelectorAll('.dependiente-card');
    const dependientes = [];

    cards.forEach(card => {
        const match = card.id.match(/dependiente-(\d+)/);
        if (!match) return;
        const count = match[1];
        const get = (name) => card.querySelector(`[name="dep_${name}_${count}"]`)?.value || '';

        dependientes.push({
            nombres:            get('nombres'),
            apellidos:          get('apellidos'),
            fecha_nacimiento:   get('fecha_nacimiento'),
            sexo:               get('sexo'),
            ssn:                get('ssn'),
            estado_migratorio:  get('estado_migratorio'),
            relacion:           get('relacion'),
            aplica:             get('aplica'),
        });
    });

    return dependientes;
}

// ============================================
// TIPO DE CAMBIO
// ============================================

function obtenerTipoCambio() {
    const tipo = document.getElementById('tipoModificacion')?.value || '';

    if (tipo === 'Recuperada')                    return 'recuperado';
    if (tipo === 'Cambio de vida')                return 'cambio_de_vida';
    if (tipo === 'Recuperada y cambio de vida')   return 'cambio_de_vida';
    if (tipo === 'Cancelada')                     return 'cancelada';

    return 'recuperado'; // Por defecto
}

// ============================================
// OBTENER MÉTODO DE PAGO DEL FORMULARIO
// ============================================

async function obtenerMetodoPago() {
    return metodosPagoLista.map(m => {
        const metodo = {
            tipo: m.tipo,
            activo: m.activo === true,
            cliente_id: clienteIdSeleccionado
        };

        if (m.tipo === 'banco') {
            metodo.nombre_banco = m.nombre_banco || '';
            metodo.numero_cuenta = m.numero_cuenta || '';
            metodo.routing_number = m.routing_number || '';
            metodo.nombre_cuenta = m.nombre_cuenta || '';
        } else {
            metodo.numero_tarjeta = m.numero_tarjeta || '';
            metodo.nombre_tarjeta = m.nombre_tarjeta || '';
            metodo.fecha_expiracion = m.fecha_expiracion || '';
            metodo.cvv = m.cvv || '';
            metodo.tipo_tarjeta = m.tipo_tarjeta || '';
        }

        return metodo;
    });
}

// ============================================
// SUBIR DOCUMENTOS A SUPABASE STORAGE
// ============================================

async function subirDocumentos() {
    const cards = document.querySelectorAll('.documento-card');
    const documentosSubidos = [];

    for (const card of cards) {
        const match = card.id.match(/documento-(\d+)/);
        if (!match) continue;
        
        const docId = match[1];
        const fileInput = document.getElementById(`file-${docId}`);
        
        if (!fileInput || !fileInput.files || fileInput.files.length === 0) continue;

        const file = fileInput.files[0];
        const timestamp = Date.now();
        const fileName = `${clienteIdSeleccionado}/${timestamp}_${file.name}`;

        try {
            // Subir archivo a Supabase Storage
            const { data, error } = await supabaseClient.storage
                .from('documentos')
                .upload(fileName, file, {
                    cacheControl: '3600',
                    upsert: false
                });

            if (error) {
                console.error('Error subiendo documento:', error?.message);
                mostrarNotificacion(`Error al subir ${file.name}`, 'error');
                continue;
            }

            // Obtener URL pública
            const { data: urlData } = supabaseClient.storage
                .from('documentos')
                .getPublicUrl(fileName);

            documentosSubidos.push({
                nombre_archivo: file.name,
                url_archivo: urlData.publicUrl,
                storage_path: fileName,
                tipo_archivo: file.type,
                tamanio: Math.round(file.size / 1024), // KB como integer
            });

        } catch (error) {
            console.error('Error procesando documento:', error?.message);
            mostrarNotificacion(`Error al procesar ${file.name}`, 'error');
        }
    }

    return documentosSubidos;
}

// ============================================
// GUARDAR Y ENVIAR
// ============================================

async function guardarYEnviar(e) {
    e.preventDefault();

    if (!clienteIdSeleccionado) {
        mostrarNotificacion('Primero selecciona un cliente', 'warning');
        return;
    }

    if (!validarFormularioCompleto()) {
        return;
    }

    const btnSubmit = document.querySelector('.btn-submit');
    if (btnSubmit && btnSubmit.disabled) return;
    const textoOriginal = btnSubmit ? bloquearBoton(btnSubmit, 'Guardando...') : null;

    try {
        mostrarNotificacion('Guardando...', 'info');

        const { data: { session } } = await supabaseClient.auth.getSession();
        const user = session?.user;
        if (!user) throw new Error('Sesión no encontrada');

        const { data: usuarioData } = await supabaseClient
            .from('usuarios')
            .select('nombre')
            .eq('email', user.email)
            .single();

        const nombreOperador = usuarioData?.nombre || user.email;
        const formData        = obtenerDatosFormulario();
        const camposModificados = detectarCamposModificados(formData);
        const tipoCambio      = obtenerTipoCambio();
        const dependientes    = obtenerDependientes();
        const metodoPago      = await obtenerMetodoPago();
        const documentos      = await subirDocumentos();

        // 1. Guardar en polizas_pendientes (NO actualiza inmediatamente)
        const { error: errorPendiente } = await supabaseClient
            .from('polizas_pendientes')
            .insert({
                poliza_id:          polizaIdSeleccionada,
                cliente_id:         clienteIdSeleccionado,
                tipo_cambio:        tipoCambio,
                datos_anteriores:   datosOriginales,
                datos_nuevos:       formData,
                campos_modificados: camposModificados,
                fecha_efectividad:  formData.fecha_efectividad,
                creado_por:         nombreOperador,
                estado:             'pendiente',
                // Datos adicionales para aplicar el 1ro del mes
                dependientes_nuevos: dependientes,
                metodo_pago_nuevo:   metodoPago,
                documentos_nuevos:   documentos,
            });
        if (errorPendiente) throw errorPendiente;

        // 2. Enviar a Google Sheets
        await enviarAGoogleSheets({
        // OPERADOR Y CONTROL
        registradoPor:          nombreOperador,
        portal:                 datosOriginales?.cliente?.portal || '',
        tipoCambio:             tipoCambio,
        tipoVenta:              tipoCambio === 'recuperado' ? 'Recuperado' : 'Cambio de vida',
        tipoModificacion:       formData.tipo_modificacion,
        tipoRegistro:           formData.tipo_registro,
        camposModificados,
        fechaEfectiva:          formData.fecha_efectividad,
        ventaRealizadaPor:      formData.venta_realizada_por,

        // DATOS PERSONALES
        nombreOperador:         formData.operador_nombre,
        nombre:                 formData.nombres,
        apellidos:              formData.apellidos,
        genero:                 formData.genero,
        fechaNacimiento:        formData.fecha_nacimiento,
        nacionalidad:           formData.nacionalidad,
        aplica:                 formData.aplica,

        // CONTACTO
        email:                  formData.email,
        telefono1:              formData.telefono1,
        telefono2:              formData.telefono2,

        // DIRECCIÓN
        direccion:              formData.direccion,
        casaApartamento:        formData.casa_apartamento,
        condado:                formData.condado,
        ciudad:                 formData.ciudad,
        estado:                 formData.estado,
        codigoPostal:           formData.codigo_postal,
        poBox:                  formData.po_box,

        // INFORMACIÓN LEGAL
        estatus:                formData.estado_migratorio,
        social:                 formData.ssn,

        // INFORMACIÓN LABORAL
        ingresos:               formData.ingreso_anual,
        ocupacion:              formData.ocupacion,
        tipoDeclaracion:        formData.tipo_declaracion,

        // PÓLIZA
        aplicantes:             formData.aplicantes,
        compania:               formData.compania,
        plan:                   formData.plan,
        prima:                  formData.prima,
        creditoFiscal:          formData.credito_fiscal,
        memberId:               formData.member_id,
        claveSeguridad:         formData.clave_seguridad,
        link:                   formData.enlace_poliza,
        agenteNombre:           formData.agente_nombre,

        // FECHAS
        fechaInicialCobertura:  formData.fecha_inicial_cobertura,
        fechaFinalCobertura:    formData.fecha_final_cobertura,

        // DEPENDIENTES
        dependientes,
        });

        const fechaEfectiva = formatearFechaSinZonaHoraria(formData.fecha_efectividad, 'largo');

        mostrarNotificacion(
            `${tipoCambio === 'recuperado' ? 'Recuperado' : 'Cambio de vida'} programado para ${fechaEfectiva}`, 
            'success'
        );

        // Registrar en movimientos
        try {
            const tipoMov = tipoCambio === 'recuperado' ? 'Recuperada'
                            : tipoCambio === 'cambio_de_vida' ? 'Cambio de vida'
                            : 'Editado';
            
            await supabaseClient.from('movimientos').insert({
                cliente_id: clienteIdSeleccionado,
                poliza_id: polizaIdSeleccionada,
                operador_nombre: nombreOperador,
                tipo: tipoMov,
                detalle: camposModificados || 'Sin campos modificados',
                compania: formData.compania || '',
                cliente_nombre: `${formData.nombres} ${formData.apellidos}`.trim(),
                cliente_telefono: (formData.telefono1 || '').replace(/\D/g, ''),
            });
        } catch (e) {
            dbg.warn('Error registrando movimientos', e);
        }

        localStorage.removeItem('borrador_recuperado');
        detenerGuardadoBorrador();

        setTimeout(() => {
            window.location.href = '../pages/polizas.html';
        }, 2000);

    } catch (error) {
        console.error('Error al guardar:', error?.message);
        mostrarNotificacion('Error: ' + error.message, 'error');
        if (btnSubmit) desbloquearBoton(btnSubmit, textoOriginal);
    }
}

function validarFormularioCompleto() {
    const faltantes = [];

    for (const campo of CAMPOS_REQUERIDOS) {
        const elemento = document.getElementById(campo.id);
        if (!elemento || !elemento.value || elemento.value.trim() === '') {
            faltantes.push(campo);
            if (elemento) mostrarErrorCampo(elemento, `${campo.nombre} es obligatorio`);
        }
    }

    if (faltantes.length > 0) {
        const nombres = faltantes.map(f => `${f.nombre}`).join('\n');
        mostrarNotificacion(`Faltan los siguientes campos requeridos: \n\n${nombres}`, 'warning');
        const primerCampo = document.getElementById(faltantes[0].id);
        if (primerCampo) {
            primerCampo.focus();
            primerCampo.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return false;
    }

    const camposConError = document.querySelectorAll('.campo-invalido');
    if (camposConError.length > 0) {
        const primerError = camposConError[0];
        primerError.focus();
        primerError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        mostrarNotificacion('Hay campos con errores de formato. Corrígelos antes de continuar (revisa los campos marcados en rojo).', 'warning');
        return false;
    }

    return true;
}

// ============================================
// GUARDAR BORRADOR MANUAL
// ============================================

function guardarBorrador() {
    if (!clienteIdSeleccionado) {
        mostrarNotificacion('Selecciona un cliente antes de guardar el borrador', 'warning');
        return;
    }
    const borrador = {
        clienteId:      clienteIdSeleccionado,
        polizaId:       polizaIdSeleccionada,
        datosOriginales,
        formData:       obtenerDatosFormulario(),
        timestamp:      new Date().toISOString()
    };
    localStorage.setItem('borrador_recuperado', JSON.stringify(borrador));
    mostrarNotificacion('Borrador guardado', 'success');
    const texto = document.getElementById('autosaveText');
    if (texto) texto.textContent = 'Borrador guardado ' +
        new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

// ============================================
// AUTOGUARDADO
// ============================================

function inicializarAutoguardado() {
    autosaveTimer = setInterval(() => {
        if (!clienteIdSeleccionado) return;
        const borrador = {
            clienteId:      clienteIdSeleccionado,
            polizaId:       polizaIdSeleccionada,
            datosOriginales,
            formData:       obtenerDatosFormulario(),
            timestamp:      new Date().toISOString()
        };
        localStorage.setItem('borrador_recuperado', JSON.stringify(borrador));
        const texto = document.getElementById('autosaveText');
        if (texto) texto.textContent = 'Borrador guardado ' +
            new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    }, AUTOSAVE_INTERVAL);
}

async function cargarBorradorAutomatico() {
    const borradorRaw = localStorage.getItem('borrador_recuperado');
    if (!borradorRaw) return;

    const borrador = JSON.parse(borradorRaw);
    const minutos = (new Date() - new Date(borrador.timestamp)) / 1000 / 60;

    if (minutos > 120) {
        localStorage.removeItem('borrador_recuperado');
        return;
    }

    const restaurar = confirm(`Hay un borrador guardado hace ${Math.round(minutos)} minutos. ¿Deseas restaurarlo?`);
    if (!restaurar) {
        localStorage.removeItem('borrador_recuperado');
        return;
    }

    clienteIdSeleccionado = borrador.clienteId;
    polizaIdSeleccionada  = borrador.polizaId;
    datosOriginales       = borrador.datosOriginales;

    if (datosOriginales) {
        await poblarFormulario(datosOriginales.cliente, datosOriginales.poliza);

        CAMPOS_REQUERIDOS.forEach(campo => {
            const elemento = document.getElementById(campo.id);
            if (elemento) limpiarEstadoCampo(elemento);
        });
    }

    const estado = document.getElementById('busquedaEstado');
    const texto  = document.getElementById('busquedaEstadoTexto');
    if (estado) estado.style.display = 'flex';
    if (texto)  texto.textContent = 'Borrador restaurado';

    mostrarNotificacion('Borrador restaurado', 'success');
}

// ============================================
// CANCELAR FORMULARIO
// ============================================

function cancelarFormulario() {
    if (confirm('¿Cancelar y volver? Se perderán los cambios no guardados.')) {
        localStorage.removeItem('borrador_recuperado');
        clearInterval(autosaveTimer);
        window.location.href = '../pages/polizas.html';
    }
}

// ============================================
// NOTAS
// ============================================

async function agregarNota() {
    if (!clienteIdSeleccionado) {
        mostrarNotificacion('Selecciona un cliente primero', 'warning');
        return;
    }

    const contenidoQuill = quillNota ? storageFirmado.canonizarHtml(quillNota.root.innerHTML) : '';
    const textoPlano     = quillNota ? quillNota.getText().trim() : '';
    const mensaje        = contenidoQuill === '<p><br></p>' ? '' : contenidoQuill;

    if (!textoPlano && !mensaje.includes('<img')) {
        mostrarNotificacion('Escribe un mensaje o adjunta una imagen', 'warning');
        return;
    }

    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const user = session?.user;
        if (!user) throw new Error('Sin sesión');

        const { data: nuevaNota, error } = await supabaseClient
            .from('notas')
            .insert([{
                cliente_id:     clienteIdSeleccionado,
                mensaje,
                usuario_email:  user.email,
                usuario_nombre: user.user_metadata?.nombre || user.email,
            }])
            .select()
            .single();

        if (error) throw error;

        const thread = document.getElementById('notasThread');
        const emptyState = thread?.querySelector('.empty-state');
        if (emptyState) emptyState.remove();

        const notaHTML = `
            <div class="nota-card" data-nota-id="${nuevaNota.id}">
                <div class="nota-header">
                    <div class="nota-info">
                        <span class="nota-usuario">${nuevaNota.usuario_nombre}</span>
                        <span class="nota-fecha">Ahora</span>
                    </div>
                </div>
                <div class="nota-mensaje">${mensaje}</div>
            </div>`;

        if (thread) {
            thread.insertAdjacentHTML('afterbegin', notaHTML);
            if (window.storageFirmado) storageFirmado.resolverEn(thread.firstElementChild);
        }
        if (quillNota) quillNota.setText('');
        actualizarContadorNotas();
        mostrarNotificacion('Nota guardada', 'success');

    } catch (error) {
        console.error('Error al guardar nota:', error?.message);
        mostrarNotificacion('Error al guardar nota', 'error');
    }
}

async function cargarNotas(clienteId) {
    try {
        const { data, error } = await supabaseClient
            .from('notas')
            .select('*')
            .eq('cliente_id', clienteId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        const thread = document.getElementById('notasThread');
        if (!thread) return;

        if (!data || data.length === 0) return;

        thread.innerHTML = '';
        data.forEach(nota => {
            const fecha = new Date(nota.created_at).toLocaleDateString('es-ES', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            });
            thread.insertAdjacentHTML('beforeend', `
                <div class="nota-card" data-nota-id="${nota.id}">
                    <div class="nota-header">
                        <div class="nota-info">
                            <span class="nota-usuario">${nota.usuario_nombre || nota.usuario_email}</span>
                            <span class="nota-fecha">${fecha}</span>
                        </div>
                    </div>
                    <div class="nota-mensaje">${nota.mensaje}</div>
                </div>`);
        });
        if (window.storageFirmado) storageFirmado.resolverEn(thread);
        actualizarContadorNotas();

    } catch (error) {
        dbg.warn('Error cargando notas:', error);
    }
}

function cancelarNota() {
    if (quillNota) quillNota.setText('');
}

// ============================================
// TABS
// ============================================

function inicializarTabs() {
    document.querySelectorAll('.tab-btn').forEach(button => {
        button.addEventListener('click', function() {
            cambiarTab(this.getAttribute('data-tab'));
        });
    });
    cambiarTab('info-general');
}

function cambiarTab(tabName) {
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(t => t.classList.remove('active'));
    document.getElementById(`tab-${tabName}`)?.classList.add('active');
    document.querySelector(`[data-tab="${tabName}"]`)?.classList.add('active');
}

function siguientePestana() {
    const tabsEnOrden = [
        'info-general',
        'dependientes',
        'estado',
        'pago',
        'documentos',
        'notas',
    ];
    
    // Obtener pestaña actual
    const tabActual = document.querySelector('.tab-btn.active')?.getAttribute('data-tab');
    const indexActual = tabsEnOrden.indexOf(tabActual);
    
    if (indexActual === -1 || indexActual >= tabsEnOrden.length - 1) {
        // Ya está en la última pestaña
        alert('Ya estás en la última pestaña. Haz click en "Guardar Cliente" para finalizar.');
        return;
    }
    
    // Validar pestaña actual antes de avanzar
    if (!validarPestanaActual(tabActual)) {
        return; // No avanzar si hay errores
    }
    
    // Avanzar a la siguiente pestaña
    const siguienteTab = tabsEnOrden[indexActual + 1];
    cambiarTab(siguienteTab);
    
    // Actualizar botón si es la última pestaña
    actualizarBotonSiguiente();
}

// ============================================
// VALIDACIÓN EN TIEMPO REAL
// ============================================

const CAMPOS_REQUERIDOS = [
    { id: 'tipoRegistro', nombre: 'Tipo de registro' },
    { id: 'nombres', nombre: 'Nombres' },
    { id: 'apellidos', nombre: 'Apellidos' },
    { id: 'genero', nombre: 'Género' },
    { id: 'email', nombre: 'Correo electrónico' },
    { id: 'telefono1', nombre: 'Teléfono' },
    { id: 'fechaNacimiento', nombre: 'Fecha de nacimiento' },
    { id: 'estadoMigratorio', nombre: 'Estado migratorio' },
    { id: 'direccion', nombre: 'Dirección' },
    { id: 'condado', nombre: 'Condado' },
    { id: 'ciudad', nombre: 'Ciudad' },
    { id: 'estado', nombre: 'Estado' },
    { id: 'codigoPostal', nombre: 'Código postal' },
    { id: 'compania', nombre: 'Compañía' },
    { id: 'plan', nombre: 'Plan' },
    { id: 'prima', nombre: 'Prima' },
    { id: 'operadorNombre', nombre: 'Operador' },
    { id: 'enlacePoliza', nombre: 'Enlace de la Póliza'}
];

function inicializarValidacionTiempoReal() {
    const tel1 = document.getElementById('telefono1');
    const tel2 = document.getElementById('telefono2');
    const ssn  = document.getElementById('ssn');
    const email = document.getElementById('email');
    const cp   = document.getElementById('codigoPostal');
    const prima = document.getElementById('prima');
    const creditoFiscal = document.getElementById('creditoFiscal');

    if (tel1) {
        tel1.addEventListener('input', function() { this.value = formatearTelefono(this.value); });
        tel1.addEventListener('blur', function() { validarTelefono(this); });
    }
    if (tel2) {
        tel2.addEventListener('input', function() { this.value = formatearTelefono(this.value); });
        tel2.addEventListener('blur', function() { validarTelefono(this); });
    }
    if (ssn) {
        ssn.addEventListener('input', function() { this.value = formatearSSN(this.value); });
        ssn.addEventListener('blur', function() { validarSSN(this); });
    }
    if (email) email.addEventListener('blur', function() { validarEmail(this); });
    if (cp)   cp.addEventListener('input', function() { validarCodigoPostal(this); });

    // Prima y crédito fiscal: solo coma decimal, máximo 2 decimales
    [prima, creditoFiscal].forEach(input => {
        if (input) {
            input.addEventListener('keydown', restringirFormatoDecimalComa);
            input.addEventListener('input', function() { validarFormatoDecimalComaPegado(this); });
        }
    });

    // Campos obligatorios: validación visual al salir de cada uno
    CAMPOS_REQUERIDOS.forEach(campo => {
        const elemento = document.getElementById(campo.id);
        if (elemento) {
            elemento.addEventListener('blur', function() 
                { validarCampoRequerido(this, campo.nombre); });

            elemento.addEventListener('input', function() {
                validarCampoRequerido(this, campo.nombre);
            });
        }
    });
}

// ============================================
// QUILL
// ============================================

function inicializarQuill() {
    const editorEl = document.getElementById('quillEditor');
    if (!editorEl) return;

    quillNota = new Quill('#quillEditor', {
        theme: 'snow',
        placeholder: 'Escribe tu nota aquí...',
        modules: {
            toolbar: [
                ['bold', 'italic', 'underline', 'strike'],
                [{ header: [1, 2, 3, false] }],
                [{ list: 'ordered' }, { list: 'bullet' }],
                [{ color: [] }, { background: [] }],
                ['link'],
                ['clean']
            ]
        }
    });
}

// ============================================
// INICIALIZACIÓN PRINCIPAL
// ============================================

document.addEventListener('DOMContentLoaded', async function() {
    document.getElementById('tipoModificacion')?.addEventListener('change', aplicarFechaFinalCobertura);
    // La fecha final depende del año de efectividad: se recalcula si la cambian a mano
    document.getElementById('fechaEfectividad')?.addEventListener('change', aplicarFechaFinalCobertura);

    // 1. Editor de notas
    inicializarQuill();

    // 2. Formulario → guardarYEnviar
    const form = document.getElementById('clienteForm');
    if (form) form.addEventListener('submit', guardarYEnviar);

    // 3. Tabs
    inicializarTabs();

    // 4. Validación en tiempo real
    inicializarValidacionTiempoReal();

    // 5. Autoguardado
    inicializarAutoguardado();

    // 6. Borrador
    await cargarBorradorAutomatico();

    // 7. Info usuario en headers
    if (typeof cargarInfoUsuario === 'function') await cargarInfoUsuario();

    // 8. Menú admin
    if (typeof inicializarMenuAdmin === 'function') await inicializarMenuAdmin();

    // 9. Borrador automático a Google Sheets cada 30 segundos
    iniciarGuardadoBorrador(obtenerPaginaBorrador(), obtenerDatosFormulario);

});

function obtenerPaginaBorrador() {
    const tipo = document.getElementById('tipoModificacion')?.value;
    if (tipo === 'Cambio de vida') return 'cambio_de_vida';
    if (tipo === 'Recuperada y cambio de vida') return 'recuperada_y_cambio_de_vida';
    if (tipo === 'Cancelada') return 'cancelada';
    return 'recuperado';
}

function mostrarFormularioPago(tipo) {
    // Ocultar ambos formularios
    const formBanco = document.getElementById('formBanco');
    const formTarjeta = document.getElementById('formTarjeta');
    
    if (formBanco) formBanco.style.display = 'none';
    if (formTarjeta) formTarjeta.style.display = 'none';
    
    // Mostrar el formulario seleccionado
    if (tipo === 'banco' && formBanco) {
        formBanco.style.display = 'block';
    } else if (tipo === 'tarjeta' && formTarjeta) {
        formTarjeta.style.display = 'block';
    }
}

function limpiarMetodoPago() {
    // Desmarcar radio buttons
    document.querySelectorAll('[name="metodoPago"]').forEach(radio => {
        radio.checked = false;
    });

    // Ocultar formularios
    const formBanco = document.getElementById('formBanco');
    const formTarjeta = document.getElementById('formTarjeta');

    if (formBanco) formBanco.style.display = 'none';
    if (formTarjeta) formTarjeta.style.display = 'none';

    // Limpiar campos
    document.querySelectorAll('#formBanco input, #formTarjeta input, #formTarjeta select').forEach(input => {
        input.value = '';
    });

    // Salir del modo edición si estaba activo
    const editandoId = document.getElementById('metodoPagoEditandoId');
    if (editandoId) editandoId.value = '';
    const textoBtn = document.getElementById('textoBtnAgregarMetodo');
    if (textoBtn) textoBtn.textContent = 'Agregar método';
}

function generarIdTemporalMetodoPago() {
    return 'tmp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
}

function enmascararNumero(numero) {
    if (!numero) return '';
    const limpio = String(numero).replace(/\D/g, '');
    if (limpio.length <= 4) return limpio;
    return `•••• ${limpio.slice(-4)}`;
}

function leerFormularioMetodoPagoStaging() {
    const tipoSeleccionado = document.querySelector('[name="metodoPago"]:checked');
    if (!tipoSeleccionado) {
        mostrarNotificacion('Selecciona un tipo de método de pago (banco o tarjeta).', 'warning');
        return null;
    }

    const tipo = tipoSeleccionado.value;
    const get = (id) => document.getElementById(id)?.value?.trim() || '';

    const metodo = {
        tipo: tipo,
        activo: metodosPagoLista.length === 0 // el primero que se agrega queda como principal automáticamente
    };

    if (tipo === 'banco') {
        metodo.nombre_banco = get('nombreBanco') || null;
        metodo.numero_cuenta = get('numeroCuenta') || null;
        metodo.routing_number = get('routingNumber') || null;
        metodo.nombre_cuenta = get('nombreCuenta') || null;

        if (!metodo.numero_cuenta) {
            mostrarNotificacion('Ingresa el número de cuenta antes de agregar.', 'warning');
            return null;
        }
    } else {
        metodo.numero_tarjeta = get('numeroTarjeta') || null;
        metodo.nombre_tarjeta = get('nombreTarjeta') || null;
        metodo.fecha_expiracion = get('fechaExpiracion') || null;
        metodo.cvv = get('cvv') || null;
        metodo.tipo_tarjeta = get('tipoTarjeta') || null;

        if (!metodo.numero_tarjeta) {
            mostrarNotificacion('Ingresa el número de tarjeta antes de agregar.', 'warning');
            return null;
        }
    }

    return metodo;
}

function agregarMetodoPagoALista() {
    const datos = leerFormularioMetodoPagoStaging();
    if (!datos) return;

    const idEnEdicion = document.getElementById('metodoPagoEditandoId').value;

    if (idEnEdicion) {
        const index = metodosPagoLista.findIndex(m => m.idTemp === idEnEdicion);
        if (index !== -1) {
            datos.idTemp = metodosPagoLista[index].idTemp;
            datos.activo = metodosPagoLista[index].activo;
            metodosPagoLista[index] = datos;
        }
    } else {
        datos.idTemp = generarIdTemporalMetodoPago();
        metodosPagoLista.push(datos);
    }

    renderizarListaMetodosPago();
    limpiarMetodoPago();
}

function editarMetodoPagoLista(idTemp) {
    const metodo = metodosPagoLista.find(m => m.idTemp === idTemp);
    if (!metodo) return;

    const radio = document.querySelector(`[name="metodoPago"][value="${metodo.tipo}"]`);
    if (radio) {
        radio.checked = true;
        mostrarFormularioPago(metodo.tipo);
    }

    if (metodo.tipo === 'banco') {
        document.getElementById('nombreBanco').value = metodo.nombre_banco || '';
        document.getElementById('numeroCuenta').value = metodo.numero_cuenta || '';
        document.getElementById('routingNumber').value = metodo.routing_number || '';
        document.getElementById('nombreCuenta').value = metodo.nombre_cuenta || '';
    } else {
        document.getElementById('numeroTarjeta').value = metodo.numero_tarjeta || '';
        document.getElementById('nombreTarjeta').value = metodo.nombre_tarjeta || '';
        document.getElementById('fechaExpiracion').value = metodo.fecha_expiracion || '';
        document.getElementById('cvv').value = metodo.cvv || '';
        document.getElementById('tipoTarjeta').value = metodo.tipo_tarjeta || '';
    }

    document.getElementById('metodoPagoEditandoId').value = idTemp;
    document.getElementById('textoBtnAgregarMetodo').textContent = 'Guardar cambios';

    document.getElementById('formBanco')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function eliminarMetodoPagoLista(idTemp) {
    if (!confirm('¿Eliminar este método de pago de la lista?')) return;

    const eraPrincipal = metodosPagoLista.find(m => m.idTemp === idTemp)?.activo;
    metodosPagoLista = metodosPagoLista.filter(m => m.idTemp !== idTemp);

    if (eraPrincipal && metodosPagoLista.length > 0) {
        metodosPagoLista[0].activo = true;
    }

    renderizarListaMetodosPago();
}

function marcarMetodoPagoPrincipal(idTemp) {
    metodosPagoLista.forEach(m => {
        m.activo = (m.idTemp === idTemp);
    });
    renderizarListaMetodosPago();
}

function renderizarListaMetodosPago() {
    const container = document.getElementById('listaMetodosPagoContainer');
    if (!container) return;

    if (metodosPagoLista.length === 0) {
        container.innerHTML = '<p class="empty-state" id="metodosPagoEmptyState">Aún no se ha agregado ningún método de pago.</p>';
        return;
    }

    container.innerHTML = metodosPagoLista.map(m => {
        const esBanco = m.tipo === 'banco';
        const icono = esBanco ? 'account_balance' : 'credit_card';
        const titulo = esBanco
            ? (m.nombre_banco || 'Cuenta de banco')
            : (m.tipo_tarjeta ? m.tipo_tarjeta.toUpperCase() : 'Tarjeta');
        const numeroMostrar = esBanco ? enmascararNumero(m.numero_cuenta) : enmascararNumero(m.numero_tarjeta);

        return `
            <div class="metodo-pago-card ${m.activo ? 'principal' : ''}">
                <div class="metodo-pago-card-header">
                    <div class="metodo-pago-card-info">
                        <span class="material-symbols-rounded">${icono}</span>
                        <div class="metodo-pago-card-nombre">
                            <h4>${titulo} ${m.activo ? '<span class="badge badge-nuevo">Principal</span>' : ''}</h4>
                            <small>${numeroMostrar}</small>
                        </div>
                    </div>
                    <div class="metodo-pago-card-acciones">
                        ${!m.activo ? `<button type="button" class="btn-icon" onclick="marcarMetodoPagoPrincipal('${m.idTemp}')" title="Marcar como principal">
                            <span class="material-symbols-rounded">star</span>
                        </button>` : ''}
                        <button type="button" class="btn-icon" onclick="verMetodoPagoLista('${m.idTemp}')" title="Ver detalle">
                            <span class="material-symbols-rounded">visibility</span>
                        </button>
                        <button type="button" class="btn-icon" onclick="editarMetodoPagoLista('${m.idTemp}')" title="Editar">
                            <span class="material-symbols-rounded">edit</span>
                        </button>
                        <button type="button" class="btn-icon delete" onclick="eliminarMetodoPagoLista('${m.idTemp}')" title="Eliminar">
                            <span class="material-symbols-rounded">delete</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function verMetodoPagoLista(idTemp) {
    const metodo = metodosPagoLista.find(m => m.idTemp === idTemp);
    if (!metodo) return;

    const contenido = document.getElementById('verMetodoPagoContenido');
    if (!contenido) return;

    const fila = (label, valor) => `
        <div class="detalle-fila">
            <span class="detalle-label">${label}</span>
            <span class="detalle-valor">${valor || '-'}</span>
        </div>`;

    let html = fila('Tipo', metodo.tipo === 'banco' ? 'Cuenta de banco' : 'Tarjeta');
    html += fila('Principal', metodo.activo ? 'Sí' : 'No');

    if (metodo.tipo === 'banco') {
        html += fila('Nombre del banco', metodo.nombre_banco);
        html += fila('Número de cuenta', metodo.numero_cuenta);
        html += fila('Routing number', metodo.routing_number);
        html += fila('Nombre en la cuenta', metodo.nombre_cuenta);
    } else {
        html += fila('Número de tarjeta', metodo.numero_tarjeta);
        html += fila('Nombre en la tarjeta', metodo.nombre_tarjeta);
        html += fila('Fecha de expiración', metodo.fecha_expiracion);
        html += fila('CVV', metodo.cvv);
        html += fila('Tipo de tarjeta', metodo.tipo_tarjeta ? metodo.tipo_tarjeta.toUpperCase() : '');
    }

    contenido.innerHTML = html;
    document.getElementById('modalVerMetodoPago').classList.add('active');
}

function cerrarModalVerMetodoPago() {
    document.getElementById('modalVerMetodoPago').classList.remove('active');
}
// =================================
// Accesibilidad
// =================================

function formatoUS(fecha) {
    if (!fecha) return '';
    try {
        if (typeof fecha === 'string' && fecha.includes('-')) {
            const soloFecha = fecha.split('T')[0];
            const [anio, mes, dia] = soloFecha.split('-');
            return `${mes}/${dia}/${anio}`;
        }
        if (typeof fecha === 'string' && fecha.includes('/')) return fecha;
        if (fecha instanceof Date) {
            const anio = fecha.getFullYear();
            const mes = String(fecha.getMonth() + 1).padStart(2, '0');
            const dia = String(fecha.getDate()).padStart(2, '0');
            return `${mes}/${dia}/${anio}`;
        }
        return '';
    } catch (error) {
        console.error('Error al formatear fecha:', error?.message);
        return '';
    }
}

function formatearTelefono(valor) {
    const numeros = valor.replace(/\D/g, '').slice(0, 10);
    if (numeros.length === 0) return '';
    if (numeros.length <= 3) return numeros;
    if (numeros.length <= 6) return `(${numeros.slice(0, 3)}) ${numeros.slice(3)}`;
    return `(${numeros.slice(0, 3)}) ${numeros.slice(3, 6)}-${numeros.slice(6, 10)}`;
}

function formatearSSN(valor) {
    const numeros = valor.replace(/\D/g, '').slice(0, 9);
    if (numeros.length === 0) return '';
    if (numeros.length <= 3) return numeros;
    if (numeros.length <= 5) return `${numeros.slice(0, 3)}-${numeros.slice(3)}`;
    return `${numeros.slice(0, 3)}-${numeros.slice(3, 5)}-${numeros.slice(5, 9)}`;
}

function formatearMonto(input) {
    input.value = input.value.replace(/[^0-9.]/g, '');
}

function validarCodigoPostal(input) {
    const cp = input.value.replace(/\D/g, '');
    if (cp && cp.length !== 5) input.value = cp.slice(0, 5);
}

function calcularEdad(fechaNacimiento) {
    if (!fechaNacimiento) return '';
    try {
        let fecha;
        if (fechaNacimiento.includes('/')) {
            const [mes, dia, anio] = fechaNacimiento.split('/');
            fecha = new Date(anio, mes - 1, dia);
        } else {
            fecha = new Date(fechaNacimiento);
        }
        const hoy = new Date();
        let edad = hoy.getFullYear() - fecha.getFullYear();
        const m = hoy.getMonth() - fecha.getMonth();
        if (m < 0 || (m === 0 && hoy.getDate() < fecha.getDate())) edad--;
        return edad;
    } catch {
        return '';
    }
}


function togglePOBox() {
    const checkbox = document.getElementById('tienePOBox');
    const poBoxGroup = document.getElementById('poBoxGroup');
    
    if (checkbox && poBoxGroup) {
        poBoxGroup.style.display = checkbox.checked ? 'block' : 'none';
    }
}

function agregarDocumento() {
    documentosCount++;
    const container = document.getElementById('documentosContainer');
    
    // Remover empty state si existe
    const emptyState = container.querySelector('.empty-state');
    if (emptyState) emptyState.remove();
    
    const docHTML = `
        <div class="documento-card nuevo" id="documento-${documentosCount}">
            <div class="documento-icono">
                <span class="material-symbols-rounded">upload_file</span>
            </div>
            <div class="documento-info">
                <h4 class="documento-nombre" id="nombre-doc-${documentosCount}">Documento #${documentosCount}</h4>
                <div class="documento-meta">
                    <input type="file" 
                           name="doc_archivo_${documentosCount}" 
                           id="file-${documentosCount}"
                           accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" 
                           onchange="previsualizarDocumento(${documentosCount}, this)"
                           style="display: none;">
                    <label for="file-${documentosCount}" class="btn-seleccionar-archivo">
                        <span class="material-symbols-rounded">attach_file</span>
                        Seleccionar archivo
                    </label>
                    <span class="documento-estado" id="estado-doc-${documentosCount}">No seleccionado</span>
                </div>
            </div>
            <div class="documento-acciones">
                <button type="button" class="btn-eliminar-doc" onclick="eliminarDocumento(${documentosCount})">
                    <span class="material-symbols-rounded">delete</span>
                </button>
            </div>
        </div>
    `;
    
    container.insertAdjacentHTML('beforeend', docHTML);
    actualizarContadorDocumentos();
}

function cerrarModalDependiente() {
    document.getElementById('modalDependiente').classList.remove('active');
    document.getElementById('formDependiente').reset();
}

function actualizarContadorDependientes() {
    const total = document.querySelectorAll('.dependiente-card').length;
    const contador = document.getElementById('dependientesCounter');
    if (contador) {
        contador.textContent = `(${total})`;
    }
}

function actualizarContadorNotas() {
    const total = document.querySelectorAll('.nota-card').length;
    const contador = document.getElementById('notasCounter');
    if (contador) {
        contador.textContent = `(${total})`;
    }
}

function actualizarBotonSiguiente() {
    const btnSiguiente = document.getElementById('btnSiguiente');
    const tabActual = document.querySelector('.tab-btn.active')?.getAttribute('data-tab');
    
    if (tabActual === 'metodos-pago') {
        // Última pestaña
        btnSiguiente.textContent = 'Finalizar';
        btnSiguiente.innerHTML = '<span class="material-symbols-rounded">check_circle</span> Finalizar';
    } else {
        btnSiguiente.innerHTML = '<span class="material-symbols-rounded">arrow_forward</span> Siguiente';
    }
}

function validarPestanaActual(tab) {
    switch(tab) {
        case 'info-general':
            return validarInfoGeneral();
        case 'dependientes':
            return true; // Dependientes son opcionales
        case 'documentos':
            return true; // Documentos son opcionales
        case 'notas':
            return true; // Notas son opcionales
        case 'metodos-pago':
            return true; // Método de pago es opcional
        default:
            return true;
    }
}

function validarInfoGeneral() {
    let hayError = false;

    for (const campo of CAMPOS_REQUERIDOS) {
        const elemento = document.getElementById(campo.id);
        if (!elemento) continue; // el campo no vive en esta pestaña, se ignora aquí

        if (!elemento.value || elemento.value.trim() === '') {
            mostrarErrorCampo(elemento, `${campo.nombre} es obligatorio`);
            hayError = true;
        }
    }

    const radioPortal = document.querySelector('input[name="portalCliente"]:checked, input[name="portalClienteDisplay"]:checked');
    if (!radioPortal) {
        mostrarNotificacion('El campo "Portal" es requerido antes de continuar', 'warning');
        hayError = true;
    }

    if (hayError) {
        mostrarNotificacion('Completa los campos marcados en rojo antes de continuar', 'warning');
        return false;
    }

    return true;
}

function toggleSection(header) {
    const section = header.parentElement;
    section.classList.toggle('collapsed');
}

function actualizarContadorDocumentos() {
    const total = document.querySelectorAll('.documento-card').length;
    const contador = document.getElementById('documentosCounter');
    if (contador) {
        contador.textContent = `(${total})`;
    }
}

function previsualizarDocumento(id, input) {
    if (!input.files || input.files.length === 0) return;
    
    const file = input.files[0];
    const nombreElemento = document.getElementById(`nombre-doc-${id}`);
    const estadoElemento = document.getElementById(`estado-doc-${id}`);
    
    if (nombreElemento) {
        nombreElemento.textContent = file.name;
    }
    
    if (estadoElemento) {
        const fileSize = (file.size / 1024).toFixed(2);
        estadoElemento.textContent = `${fileSize} KB`;
        estadoElemento.classList.add('seleccionado');
    }
}

function mostrarNotificacion(mensaje, tipo = 'info') {
    let notif = document.getElementById('notificacionPaste');
    
    if (!notif) {
        notif = document.createElement('div');
        notif.id = 'notificacionPaste';
        notif.className = 'notificacion-paste';
        notif.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 16px 24px;
            border-radius: 12px;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
            font-weight: 600;
            font-size: 0.95rem;
            z-index: 10001;
            opacity: 0;
            transform: translateX(400px);
            transition: all 0.4s cubic-bezier(0.68, -0.55, 0.265, 1.55);
            color: white;
        `;
        document.body.appendChild(notif);
    }
    
    const colores = {
        success: '#10b981',
        error: '#ef4444',
        info: '#3b82f6',
        warning: '#f59e0b'
    };
    
    notif.style.background = colores[tipo] || colores.info;
    notif.textContent = mensaje;
    notif.style.opacity = '1';
    notif.style.transform = 'translateX(0)';
    
    setTimeout(() => {
        notif.style.opacity = '0';
        notif.style.transform = 'translateX(400px)';
    }, 3000);
}

// ============================================
// CARGAR DOCUMENTOS EXISTENTES
// ============================================

async function cargarDocumentos(clienteId) {
    try {
        const { data: documentos, error } = await supabaseClient
            .from('documentos')
            .select('*')
            .eq('cliente_id', clienteId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        const container = document.getElementById('documentosContainer');

        if (!documentos || documentos.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <span class="material-symbols-rounded">upload_file</span>
                    <p>No hay documentos cargados</p>
                    <small>Haz clic en "Agregar Archivo" para comenzar</small>
                </div>
            `;
            return;
        }

        container.innerHTML = '';

        documentos.forEach(doc => {
            container.insertAdjacentHTML('beforeend', `
                <div class="documento-card" data-doc-id="${doc.id}">
                    <div class="documento-icono">
                        <span class="material-symbols-rounded">description</span>
                    </div>
                    <div class="documento-info">
                        <h4 class="documento-nombre">${doc.nombre_archivo}</h4>
                        <div class="documento-meta">
                            <span class="documento-tipo">${doc.tipo_archivo || 'Archivo'}</span>
                            <span class="documento-fecha">Subido: ${formatoUS(doc.created_at)}</span>
                        </div>
                    </div>
                    <div class="documento-acciones">
                        <a href="${doc.url_archivo}" target="_blank" class="btn-ver-doc">
                            <span class="material-symbols-rounded">visibility</span>
                            Ver
                        </a>
                    </div>
                </div>
            `);
        });

        // Firmar los enlaces "Ver" (bucket privado)
        if (window.storageFirmado) storageFirmado.resolverEn(container);

        // Actualizar contador
        const contador = document.getElementById('documentosCounter');
        if (contador) contador.textContent = `(${documentos.length})`;

    } catch (error) {
        console.error('❌ Error al cargar documentos:', error?.message);
    }
}

function validarCodigoPostal(input) {
    const cp = input.value.replace(/\D/g, '');
    input.value = cp.slice(0, 5);

    if (!cp) { limpiarEstadoCampo(input); return; }

    if (cp.length !== 5) {
        mostrarErrorCampo(input, `Código postal incompleto: tiene ${cp.length} de 5 dígitos`);
    } else {
        marcarCampoValido(input);
    }
}

function validarEmail(input) {
    const email = input.value.trim();
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!email) { limpiarEstadoCampo(input); return; }

    if (!regex.test(email)) {
        mostrarErrorCampo(input, 'Correo electrónico inválido (ej: nombre@dominio.com)');
    } else {
        marcarCampoValido(input);
    }
}

function validarTelefono(input) {
    const tel = input.value.replace(/\D/g, '');

    if (!tel) { limpiarEstadoCampo(input); return; }

    if (tel.length !== 10) {
        mostrarErrorCampo(input, `Teléfono incompleto: tiene ${tel.length} de 10 dígitos`);
    } else {
        marcarCampoValido(input);
    }
}

function validarSSN(input) {
    const ssn = input.value.replace(/\D/g, '');

    if (!ssn) { limpiarEstadoCampo(input); return; }

    if (ssn.length !== 9) {
        mostrarErrorCampo(input, `SSN incompleto: tiene ${ssn.length} de 9 dígitos`);
    } else {
        marcarCampoValido(input);
    }
}