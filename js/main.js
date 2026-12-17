(function () {
  try {
    if (document.querySelector('script[data-sentry-init]')) return;
    var actual = document.currentScript && document.currentScript.src;
    var s = document.createElement('script');
    s.src = actual ? actual.replace(/main\.js(\?.*)?$/, 'sentry_init.js') : '../js/sentry_init.js';
    s.async = true;
    s.setAttribute('data-sentry-init', '');
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();

// Manejo de errores de Cloudflare Turnstile (evita excepciones no manejadas)
(function () {
  var fallos = 0;
  var avisado = false;
  window.onTurnstileError = function (codigo) {
    try {
      if (window.dbg && window.dbg.warn) window.dbg.warn('[turnstile]', codigo);
      fallos++;
      if (!avisado) {
        avisado = true;
        var msg = 'No se pudo completar la verificación. Desactiva bloqueadores o recarga la página.';
        if (window.notyf && window.notyf.error) {
          window.notyf.error(msg);
        } else {
          var w = document.querySelector('.cf-turnstile');
          if (w && w.parentNode) {
            var p = document.createElement('p');
            p.className = 'turnstile-aviso';
            p.style.cssText = 'color:#b45309;font-size:0.85rem;margin:6px 0 0;';
            p.textContent = msg;
            w.parentNode.insertBefore(p, w.nextSibling);
          }
        }
      }
      if (fallos >= 3) {
        fallos = 0;
        if (window.turnstile && window.turnstile.reset) window.turnstile.reset();
      }
    } catch (e) {}
    return true; // true: Turnstile no lanza la excepción
  };
})();

document.addEventListener('DOMContentLoaded', function() {
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', handleLogin);

        // Estado de carga de Turnstile: solo en login
        const contTurnstile = loginForm.querySelector('.cf-turnstile');
        const estadoTurnstile = document.getElementById('turnstileEstado');
        if (contTurnstile && estadoTurnstile) {
            let resuelto = false;
            const observador = new MutationObserver(function() {
                if (contTurnstile.querySelector('iframe')) {
                    resuelto = true;
                    estadoTurnstile.style.display = 'none';
                    observador.disconnect();
                }
            });
            observador.observe(contTurnstile, { childList: true, subtree: true });
            setTimeout(function() {
                if (!resuelto && !contTurnstile.querySelector('iframe')) {
                    estadoTurnstile.textContent = 'No se pudo cargar la verificación. Desactiva bloqueadores o recarga la página.';
                }
            }, 10000);
        }
    }

    // Verificar autenticación en páginas protegida
    verificarAutenticacion();
});

async function handleLogin(event) {
    event.preventDefault();
    
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const btnLogin = event.target.querySelector('button[type="submit"]');
    
    if (!email || !password) {
        alert('Por favor, completa todos los campos');
        return;
    }
    
    if (!validarFormatoEmailLogin(email)) {
        alert('Por favor, ingresa un correo electrónico válido');
        return;
    }
    
    // Token de Cloudflare Turnstile
    const captchaToken = window.turnstile?.getResponse();
    if (!captchaToken) {
        alert('Por favor, completa la verificación de seguridad');
        return;
    }

    // Deshabilitar botón mientras procesa
    btnLogin.disabled = true;
    btnLogin.textContent = 'Iniciando sesión...';
    
    try {
        // ;
        
        // ==========================================
        // AUTENTICACIÓN REAL CON SUPABASE
        // ==========================================
        const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
            email: email,
            password: password,
            options: { captchaToken }
        });
        
        if (authError) {
            // console.error('❌ Error de autenticación:', authError?.message);
            throw new Error('Credenciales incorrectas');
        }
        
        ;
        
        // ==========================================
        // OBTENER DATOS DEL USUARIO DE LA BD
        // ==========================================
        const { data: userData, error: userError } = await supabaseClient
            .from('usuarios')
            .select('*')
            .eq('email', email)
            .single();
        
        if (userError || !userData) {
            // console.error('❌ Usuario no encontrado en BD:', userError?.message);
            throw new Error('Usuario no encontrado en el sistema');
        }

        if (!userData.activo) {
            await supabaseClient.auth.signOut();
            throw new Error('Tu cuenta está desactivada. Contacta a tu supervisor.');
        }
        
        // ;
        
        // ==========================================
        // GUARDAR SESIÓN EN LOCALSTORAGE
        // ==========================================
        const sessionData = {
            id: userData.id,
            nombre: userData.nombre,
            email: userData.email,
            activo: userData.activo,
            loginTime: new Date().toISOString(),
            accessToken: authData.session.access_token,
            refreshToken: authData.session.refresh_token,
            expiresAt: authData.session.expires_at
        };
        
        localStorage.setItem('usuario', JSON.stringify(sessionData));
        localStorage.setItem('supabase.auth.token', JSON.stringify(authData.session));
        
        // ==========================================
        // REDIRIGIR AL HOME
        // ==========================================
        setTimeout(() => {
            window.location.href = '../pages/home.html';
        }, 500);
        
    } catch (error) {
        // console.error('❌ Error en login:', error?.message);
        alert(`Error al iniciar sesión: ${error.message}`);
        // El token es de un solo uso
        window.turnstile?.reset();
        
        // Rehabilitar botón
        btnLogin.disabled = false;
        btnLogin.textContent = 'Iniciar Sesión';
    }
}

function validarFormatoEmailLogin(email) {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(email);
}

// ============================================
// VERIFICAR AUTENTICACIÓN
// ============================================

async function verificarAutenticacion() {
    const paginasProtegidas = [
        'polizas.html', 
        'home.html', 
        'para-revisar.html',
        'cliente.html',
        'control_calidad.html',
        'historial_evaluacion.html',
        'psm.html',
        'psm_polizas.html',
        'cig.html',
        'cig_aplicaciones.html',
        'cig_aplicacion.html',
        'cig_venta.html',
        'psm_poliza.html',
        'psm_venta.html'
    ];
    
    const paginaActual = window.location.pathname.split('/').pop();
    
    // Si no es una página protegida, no hacer nada
    if (!paginasProtegidas.includes(paginaActual)) {
        return;
    }
    
    try {
        // Verificar sesión en localStorage
        const usuarioData = localStorage.getItem('usuario');
        
        if (!usuarioData) {
            // ;
            redirigirALogin();
            return;
        }
        
        const usuario = JSON.parse(usuarioData);
        
        // Verificar sesión en Supabase
        const { data: { session }, error } = await supabaseClient.auth.getSession();
        
        if (error || !session) {
            // ;
            redirigirALogin();
            return;
        }
        
        // Verificar si el token está por expirar (menos de 5 minutos)
        const ahora = Math.floor(Date.now() / 1000);
        const expiraEn = session.expires_at - ahora;
        
        if (expiraEn < 300) { // 5 minutos
            ;
            await refrescarToken();
        }
        
        
    } catch (error) {
        // console.error('❌ Error al verificar autenticación:', error?.message);
        redirigirALogin();
    }
}

function redirigirALogin() {
    localStorage.removeItem('usuario');
    localStorage.removeItem('supabase.auth.token');
    window.location.href = './login.html';
}

// ============================================
// REFRESCAR TOKEN
// ============================================

async function refrescarToken() {
    try {
        const { data, error } = await supabaseClient.auth.refreshSession();
        
        if (error) throw error;
        
        if (data.session) {
            // Actualizar localStorage con nuevo token
            const usuarioActual = JSON.parse(localStorage.getItem('usuario'));
            usuarioActual.accessToken = data.session.access_token;
            usuarioActual.refreshToken = data.session.refresh_token;
            usuarioActual.expiresAt = data.session.expires_at;
            
            localStorage.setItem('usuario', JSON.stringify(usuarioActual));
            localStorage.setItem('supabase.auth.token', JSON.stringify(data.session));
            
            // ;
        }
        
    } catch (error) {
        // console.error('❌ Error al refrescar token:', error?.message);
        redirigirALogin();
    }
}

// ============================================
// OBTENER USUARIO ACTUAL
// ============================================

function obtenerUsuario() {
    return datosUsuario || null;
}

function esEvaluador() {
    const rol = obtenerRolUsuario();
    return rol === 'evaluador' || rol === 'admin' || rol === 'administrador';
}


function mostrarNombreUsuario() {
    const usuario = obtenerUsuario();
    const nombreElements = document.querySelectorAll('.nombre-usuario');
    
    if (usuario && nombreElements.length > 0) {
        nombreElements.forEach(element => {
            element.textContent = usuario.nombre;
        });
    }
}

if (typeof datosUsuario !== 'undefined') {
    mostrarNombreUsuario();
}

// ============================================
// SIDEBAR
// ============================================

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (sidebar) {
        sidebar.classList.toggle('collapsed');
        localStorage.setItem('sidebarCollapsed', sidebar.classList.contains('collapsed'));
    }
}

function toggleDarkMode() {
    const darkModeSwitch = document.getElementById('darkModeSwitch');
    if (darkModeSwitch) {
        darkModeSwitch.classList.toggle('active');
        const isDark = darkModeSwitch.classList.contains('active');
        localStorage.setItem('darkMode', isDark);
        
        if (isDark) {
            document.body.classList.add('dark-mode');
        } else {
            document.body.classList.remove('dark-mode');
        }
    }
}

window.addEventListener('DOMContentLoaded', function() {
    const sidebar = document.getElementById('sidebar');
    const darkModeSwitch = document.getElementById('darkModeSwitch');
    
    if (sidebar) {
        const sidebarCollapsed = localStorage.getItem('sidebarCollapsed') === 'true';
        if (sidebarCollapsed) {
            sidebar.classList.add('collapsed');
        }
    }
    
    if (darkModeSwitch) {
        const isDarkMode = localStorage.getItem('darkMode') === 'true';
        if (isDarkMode) {
            darkModeSwitch.classList.add('active');
            document.body.classList.add('dark-mode');
        }
    }
});

// ============================================
// NAVEGACIÓN
// ============================================

function navigateTo(url) {
    window.location.href = url;
}

// ============================================
// BÚSQUEDA EN TABLAS
// ============================================

function buscarEnTabla() {
    const input = document.getElementById('searchInput');
    const filter = input.value.toUpperCase();
    const table = document.getElementById('tabla-polizas');
    const tr = table.getElementsByTagName('tr');
    
    for (let i = 0; i < tr.length; i++) {
        let found = false;
        const td = tr[i].getElementsByTagName('td');
        
        for (let j = 0; j < td.length; j++) {
            if (td[j]) {
                const txtValue = td[j].textContent || td[j].innerText;
                if (txtValue.toUpperCase().indexOf(filter) > -1) {
                    found = true;
                    break;
                }
            }
        }
        
        if (found) {
            tr[i].style.display = '';
        } else {
            tr[i].style.display = 'none';
        }
    }
}

function buscarEnTablaRevisar() {
    const input = document.getElementById('searchInputRevisar');
    const filter = input.value.toUpperCase();
    const table = document.getElementById('tabla-polizas-revisar');
    const tr = table.getElementsByTagName('tr');
    
    for (let i = 0; i < tr.length; i++) {
        let found = false;
        const td = tr[i].getElementsByTagName('td');
        
        for (let j = 0; j < td.length; j++) {
            if (td[j]) {
                const txtValue = td[j].textContent || td[j].innerText;
                if (txtValue.toUpperCase().indexOf(filter) > -1) {
                    found = true;
                    break;
                }
            }
        }
        
        if (found) {
            tr[i].style.display = '';
        } else {
            tr[i].style.display = 'none';
        }
    }
}

// ============================================
// FILTROS
// ============================================

function aplicarFiltros() {
    const year2025 = document.getElementById('2025');
    const year2026 = document.getElementById('2026');
    

    
    // Aquí irá la lógica de filtrado por año
    alert('Filtros aplicados correctamente');
}

function filtrarPorEstado(estado) {
    const table = document.getElementById('tabla-polizas');
    if (!table) return;
    
    const tr = table.getElementsByTagName('tr');
    
    for (let i = 0; i < tr.length; i++) {
        const td = tr[i].getElementsByTagName('td')[4]; // Columna de Estado
        if (td) {
            const badge = td.querySelector('.badge-estado');
            if (badge) {
                const estadoRow = badge.className.includes('activo') ? 'activas' : 
                                 badge.className.includes('cancelado') ? 'canceladas' : 'proximas';
                
                if (estado === estadoRow) {
                    tr[i].style.display = '';
                } else {
                    tr[i].style.display = 'none';
                }
            }
        }
    }
}

function filtrarPorTipo(tipo) {
    // Lógica específica para para-revisar.html
    alert(`Mostrando pólizas: ${tipo}`);
}

function applyFilters() {
    const filterType = document.getElementById('filterType');
    if (filterType) {
        alert(`Filtro aplicado: ${filterType.value}`);
    }
}

function openDatePicker() {
    alert('Selector de fecha - En desarrollo');
}

// ============================================
// CREAR NUEVA PÓLIZA
// ============================================

function crearNuevaPoliza() {
    window.location.href = './cliente_crear.html';
}

// ============================================
// UTILIDADES
// ============================================

function formatearFecha(fecha) {
    const opciones = { year: 'numeric', month: '2-digit', day: '2-digit' };
    return new Date(fecha).toLocaleDateString('es-ES', opciones);
}

function formatearMoneda(cantidad) {
    return new Intl.NumberFormat('es-US', {
        style: 'currency',
        currency: 'USD'
    }).format(cantidad);
}

// ============================================
// NOTIFICACIONES (Para futura implementación)
// ============================================

function mostrarNotificacion(mensaje, tipo = 'info') {
    // tipo puede ser: 'success', 'error', 'warning', 'info'
    
    // Por ahora usamos alert, luego se implementará un sistema de notificaciones propio
    if (tipo === 'error') {
        alert('❌ ' + mensaje);
    } else if (tipo === 'success') {
        alert('✅ ' + mensaje);
    } else if (tipo === 'warning') {
        alert('⚠️ ' + mensaje);
    } else {
        alert('ℹ️ ' + mensaje);
    }
}

// ============================================
// ESTADÍSTICAS DEL DASHBOARD
// ============================================

function actualizarEstadisticas() {
    // Esta función se llamará cuando se conecte con la base de datos
    // Por ahora solo actualiza los valores de ejemplo
    
    const totalPolizas = document.getElementById('totalPolizas');
    const totalAplicantes = document.getElementById('totalAplicantes');
    
    if (totalPolizas) {
        totalPolizas.textContent = '1 Póliza';
    }
    
    if (totalAplicantes) {
        totalAplicantes.textContent = '1 Aplicante';
    }
}

// Llamar al cargar la página
if (window.location.pathname.includes('home.html')) {
    actualizarEstadisticas();
}


// ============================================
// MENÚ DE USUARIO
// ============================================

function toggleUserMenu() {
    const dropdown = document.getElementById('userDropdown');
    dropdown.classList.toggle('active');
}

// Cerrar menú al hacer click fuera
document.addEventListener('click', function(event) {
    const userMenu = document.querySelector('.user-menu');
    const dropdown = document.getElementById('userDropdown');
    
    if (dropdown && userMenu && !userMenu.contains(event.target)) {
        dropdown.classList.remove('active');
    }
});

async function inicializarMenuAdmin() {
    if (typeof cargarRolUsuario !== 'function') return;
    await cargarRolUsuario();
    const menuArchivados = document.getElementById('menuArchivados');
    if (menuArchivados && tienePermiso('acceso_clientes_archivados')) {
        menuArchivados.style.display = 'flex';
    }

    const menuMonitoreo = document.getElementById('menuMonitoreo');
    if (menuMonitoreo && tienePermiso('ver_monitoreo') ) {
        menuMonitoreo.style.display = 'flex';
    }

    const menuMovimientos = document.getElementById('menuMovimientos');
    if (menuMovimientos && puedeVerMovimientos()) {
        menuMovimientos.style.display = 'flex';
    }

    if (tienePermiso('ver_agente35')) {
        let menuAgente35 = document.getElementById('menuAgente35');
        if (!menuAgente35) {
            menuAgente35 = document.createElement('a');
            menuAgente35.href = './agente35.html';
            menuAgente35.className = 'menu-item';
            menuAgente35.id = 'menuAgente35';
            menuAgente35.innerHTML = '<span class="material-symbols-rounded">smart_toy</span><span>Agente 3.5</span>';
            const ref = document.getElementById('menuMovimientos');
            const nav = document.querySelector('.sidebar-nav');
            if (ref && ref.parentElement) ref.insertAdjacentElement('afterend', menuAgente35);
            else if (nav) nav.appendChild(menuAgente35);
        }
        menuAgente35.style.display = 'flex';
    } else {
        const menuAgente35 = document.getElementById('menuAgente35');
        if (menuAgente35) menuAgente35.style.display = 'none';
    }

    inicializarMenuPsm();
    inicializarMenuCig();

    if (typeof verificarNotificacionesCalidad === 'function') {
        try { await verificarNotificacionesCalidad(); } catch (e) { dbg.warn('[calidad] notificaciones:', e); }
    }
}
document.addEventListener('DOMContentLoaded', inicializarMenuAdmin);

// ============================================
// MENÚ PSM MAXGUARD (debajo de Pólizas, con el subítem Pólizas)
// Solo se muestra con el permiso psm_ver.
// ============================================
const PSM_PAGINAS = ['psm.html', 'psm_polizas.html', 'psm_poliza.html', 'psm_venta.html'];

function inyectarEstilosMenuPsm() {
    if (document.getElementById('psmMenuEstilos')) return;
    const st = document.createElement('style');
    st.id = 'psmMenuEstilos';
    st.textContent = `
        .menu-item.psm-menu.active { background: #0f766e; color: #fff; }
        .menu-item.psm-menu.active:hover { background: #0b5f58; }
        .menu-item.psm-menu.abierto:not(.active) { color: #0f766e; }
        .psm-menu-texto { display: flex; align-items: center; justify-content: space-between; flex: 1; gap: 8px; }
        .menu-item .psm-menu-flecha { font-size: 20px; border-radius: 6px; transition: transform .2s; }
        .menu-item .psm-menu-flecha:hover { background: rgba(15, 118, 110, .14); }
        .menu-item.psm-menu.abierto .psm-menu-flecha { transform: rotate(180deg); }
        .psm-submenu { display: none; margin: -2px 0 6px 26px; padding-left: 14px; border-left: 2px solid #99f6e4; }
        .psm-submenu.abierto { display: block; }
        .psm-subitem { display: flex; align-items: center; gap: 10px; padding: 9px 12px; margin-bottom: 2px;
                       border-radius: 8px; color: #374151; text-decoration: none; font-size: .9rem; font-weight: 500; }
        .psm-subitem .material-symbols-rounded { font-size: 20px; }
        .psm-subitem:hover { background: #f0fdfa; color: #0f766e; }
        .psm-subitem.active { background: #ccfbf1; color: #0f766e; font-weight: 600; }
        .sidebar-unified.collapsed .psm-submenu { display: none !important; }
        .sidebar-unified.collapsed .psm-menu-flecha { display: none; }
        [data-theme="dark"] .menu-item.psm-menu.abierto:not(.active) { color: #2dd4bf; }
        [data-theme="dark"] .psm-submenu { border-left-color: #134e4a; }
        [data-theme="dark"] .psm-subitem { color: #e2e4e9; }
        [data-theme="dark"] .psm-subitem:hover { background: #10262a; color: #2dd4bf; }
        [data-theme="dark"] .psm-subitem.active { background: #134e4a; color: #ccfbf1; }
    `;
    document.head.appendChild(st);
}

function inicializarMenuPsm() {
    const nav = document.querySelector('.sidebar-nav');
    if (!nav) return;
    const existente = document.getElementById('menuPsm');

    if (typeof tienePermiso !== 'function' || !tienePermiso('psm_ver')) {
        if (existente) existente.remove();
        const subViejo = document.getElementById('menuPsmSub');
        if (subViejo) subViejo.remove();
        return;
    }
    if (existente) return;

    inyectarEstilosMenuPsm();
    const pagina = window.location.pathname.split('/').pop();
    const enPsm = PSM_PAGINAS.includes(pagina);
    const abierto = enPsm || localStorage.getItem('psm_menu_abierto') === '1';

    const a = document.createElement('a');
    a.href = './psm.html';
    a.id = 'menuPsm';
    a.className = 'menu-item psm-menu' + (pagina === 'psm.html' ? ' active' : '') + (abierto ? ' abierto' : '');
    a.innerHTML = '<span class="material-symbols-rounded">verified_user</span>'
        + '<span class="psm-menu-texto">PSM Maxguard'
        + '<span class="material-symbols-rounded psm-menu-flecha" role="button" aria-label="Mostrar u ocultar opciones de PSM Maxguard">expand_more</span>'
        + '</span>';

    const sub = document.createElement('div');
    sub.id = 'menuPsmSub';
    sub.className = 'psm-submenu' + (abierto ? ' abierto' : '');
    sub.innerHTML = '<a href="./psm_polizas.html" class="psm-subitem' + (enPsm && pagina !== 'psm.html' ? ' active' : '') + '">'
        + '<span class="material-symbols-rounded">description</span><span>Pólizas</span></a>';

    // La flecha abre o cierra el subítem sin navegar
    a.querySelector('.psm-menu-flecha').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const abrir = !sub.classList.contains('abierto');
        sub.classList.toggle('abierto', abrir);
        a.classList.toggle('abierto', abrir);
        localStorage.setItem('psm_menu_abierto', abrir ? '1' : '0');
    });

    // Debajo de Pólizas (o al final si no está)
    const polizas = Array.from(nav.children).find((el) =>
        el.matches('a.menu-item') && /(^|\/)polizas\.html$/.test((el.getAttribute('href') || '').split('?')[0]));
    if (polizas) polizas.insertAdjacentElement('afterend', a);
    else nav.appendChild(a);
    a.insertAdjacentElement('afterend', sub);

    // Si el menú se reordena (orden personalizado), el subítem vuelve a quedar debajo de PSM
    new MutationObserver(() => {
        if (a.isConnected && a.nextElementSibling !== sub) a.insertAdjacentElement('afterend', sub);
    }).observe(nav, { childList: true });
}

// ============================================
// MENÚ COMPLEMENTARIO CIGNA (debajo de PSM Maxguard, con el subítem Aplicaciones)
// Solo se muestra con el permiso cig_ver.
// ============================================
const CIG_PAGINAS = ['cig.html', 'cig_aplicaciones.html', 'cig_aplicacion.html', 'cig_venta.html'];

function inyectarEstilosMenuCig() {
    if (document.getElementById('cigMenuEstilos')) return;
    const st = document.createElement('style');
    st.id = 'cigMenuEstilos';
    st.textContent = `
        .menu-item.cig-menu.active { background: #0369a1; color: #fff; }
        .menu-item.cig-menu.active:hover { background: #075985; }
        .menu-item.cig-menu.abierto:not(.active) { color: #0369a1; }
        .cig-menu-texto { display: flex; align-items: center; justify-content: space-between; flex: 1; gap: 4px; font-size: .9rem; white-space: nowrap; }
        .menu-item .cig-menu-flecha { font-size: 20px; border-radius: 6px; transition: transform .2s; }
        .menu-item .cig-menu-flecha:hover { background: rgba(3, 105, 161, .14); }
        .menu-item.cig-menu.abierto .cig-menu-flecha { transform: rotate(180deg); }
        .cig-submenu { display: none; margin: -2px 0 6px 26px; padding-left: 14px; border-left: 2px solid #bae6fd; }
        .cig-submenu.abierto { display: block; }
        .cig-subitem { display: flex; align-items: center; gap: 10px; padding: 9px 12px; margin-bottom: 2px;
                       border-radius: 8px; color: #374151; text-decoration: none; font-size: .9rem; font-weight: 500; }
        .cig-subitem .material-symbols-rounded { font-size: 20px; }
        .cig-subitem:hover { background: #f0f9ff; color: #0369a1; }
        .cig-subitem.active { background: #e0f2fe; color: #0369a1; font-weight: 600; }
        .sidebar-unified.collapsed .cig-submenu { display: none !important; }
        .sidebar-unified.collapsed .cig-menu-flecha { display: none; }
        [data-theme="dark"] .menu-item.cig-menu.abierto:not(.active) { color: #38bdf8; }
        [data-theme="dark"] .cig-submenu { border-left-color: #0c4a6e; }
        [data-theme="dark"] .cig-subitem { color: #e2e4e9; }
        [data-theme="dark"] .cig-subitem:hover { background: #0d2233; color: #38bdf8; }
        [data-theme="dark"] .cig-subitem.active { background: #0c4a6e; color: #e0f2fe; }
    `;
    document.head.appendChild(st);
}

function inicializarMenuCig() {
    const nav = document.querySelector('.sidebar-nav');
    if (!nav) return;
    const existente = document.getElementById('menuCig');

    if (typeof tienePermiso !== 'function' || !tienePermiso('cig_ver')) {
        if (existente) existente.remove();
        const subViejo = document.getElementById('menuCigSub');
        if (subViejo) subViejo.remove();
        return;
    }
    if (existente) return;

    inyectarEstilosMenuCig();
    const pagina = window.location.pathname.split('/').pop();
    const enCig = CIG_PAGINAS.includes(pagina);
    const abierto = enCig || localStorage.getItem('cig_menu_abierto') === '1';

    const a = document.createElement('a');
    // El ítem principal abre el dashboard; el subítem abre el listado de aplicaciones
    a.href = './cig.html';
    a.id = 'menuCig';
    a.className = 'menu-item cig-menu' + (pagina === 'cig.html' ? ' active' : '') + (abierto ? ' abierto' : '');
    a.innerHTML = '<span class="material-symbols-rounded">health_and_safety</span>'
        + '<span class="cig-menu-texto">Complementario Cigna'
        + '<span class="material-symbols-rounded cig-menu-flecha" role="button" aria-label="Mostrar u ocultar opciones de Complementario Cigna">expand_more</span>'
        + '</span>';

    const sub = document.createElement('div');
    sub.id = 'menuCigSub';
    sub.className = 'cig-submenu' + (abierto ? ' abierto' : '');
    sub.innerHTML = '<a href="./cig_aplicaciones.html" class="cig-subitem' + (enCig && pagina !== 'cig.html' ? ' active' : '') + '">'
        + '<span class="material-symbols-rounded">description</span><span>Aplicaciones</span></a>';

    a.querySelector('.cig-menu-flecha').addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const abrir = !sub.classList.contains('abierto');
        sub.classList.toggle('abierto', abrir);
        a.classList.toggle('abierto', abrir);
        localStorage.setItem('cig_menu_abierto', abrir ? '1' : '0');
    });

    // Debajo del submenú PSM; si no está, debajo de Pólizas; si no, al final
    const subPsm = document.getElementById('menuPsmSub');
    const polizas = Array.from(nav.children).find((el) =>
        el.matches('a.menu-item') && /(^|\/)polizas\.html$/.test((el.getAttribute('href') || '').split('?')[0]));
    if (subPsm && subPsm.parentElement === nav) subPsm.insertAdjacentElement('afterend', a);
    else if (polizas) polizas.insertAdjacentElement('afterend', a);
    else nav.appendChild(a);
    a.insertAdjacentElement('afterend', sub);

    new MutationObserver(() => {
        if (a.isConnected && a.nextElementSibling !== sub) a.insertAdjacentElement('afterend', sub);
    }).observe(nav, { childList: true });
}

async function cerrarSesion() {
    const confirmacion = confirm('¿Estás seguro de que deseas cerrar sesión?');
    
    if (!confirmacion) return;
    
    try {
        // Cerrar sesión en Supabase
        const { error } = await supabaseClient.auth.signOut();
        
        if (error) throw error;
        
        // Limpiar localStorage
        localStorage.clear();
        
        // Redirigir al login
        window.location.href = '../index.html';
        
    } catch (error) {
        // console.error('Error al cerrar sesión:', error?.message);
        alert('Error al cerrar sesión: ' + error.message);
    }
}

// Cargar información del usuario
async function cargarInfoUsuario() {
    try {
        // Obtener usuario autenticado
        const { data: { user }, error } = await supabaseClient.auth.getUser();
        
        if (error) throw error;
        
        if (!user) {
            // dbg.warn('⚠️ No hay usuario autenticado');
            // Redirigir al login si no hay usuario
            window.location.href = '../index.html';
            return;
        }
        
        // ;
        
        // Extraer información del usuario
        const email = user.email || 'usuario@ejemplo.com';
        const metadata = user.user_metadata || {};
        
        // Intentar obtener el nombre de diferentes fuentes
        let nombreCompleto = metadata.full_name || 
                            metadata.name || 
                            metadata.display_name ||
                            email.split('@')[0];
        
        // Si el nombre tiene formato "nombre apellido", tomar solo el primer nombre
        const primerNombre = nombreCompleto.split(' ')[0];
        
        // Actualizar elementos del DOM
        const userName = document.getElementById('userName');
        const userEmail = document.getElementById('userEmail');
        const userAvatar = document.querySelector('.user-avatar');
        
        if (userName) {
            userName.textContent = primerNombre;
        }
        
        if (userEmail) {
            userEmail.textContent = email;
        }
        
        // Actualizar avatar
        if (userAvatar) {
            // Si el usuario tiene foto de perfil en metadata
            if (metadata.avatar_url || metadata.picture) {
                userAvatar.src = metadata.avatar_url || metadata.picture;
            } else {
                // Generar avatar con iniciales
                const iniciales = obtenerIniciales(nombreCompleto);
                const colorFondo = generarColorDesdeTexto(email);
                userAvatar.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(iniciales)}&background=${colorFondo}&color=fff&size=80&bold=true`;
            }
            
            userAvatar.alt = nombreCompleto;
        }
        
        // ;
        
    } catch (error) {
        // console.error('❌ Error al cargar info de usuario:', error?.message);
        // No redirigir si es solo un error de carga
    }
}

// Obtener iniciales del nombre
function obtenerIniciales(nombre) {
    if (!nombre) return 'U';
    
    const palabras = nombre.trim().split(' ').filter(p => p.length > 0);
    
    if (palabras.length === 0) return 'U';
    if (palabras.length === 1) return palabras[0].substring(0, 2).toUpperCase();
    
    // Tomar primera letra de primer y último nombre
    return (palabras[0][0] + palabras[palabras.length - 1][0]).toUpperCase();
}

// Generar color consistente desde un texto (para el avatar)
function generarColorDesdeTexto(texto) {
    if (!texto) return '667eea';
    
    // Lista de colores agradables
    const colores = [
        '667eea', // Morado
        '764ba2', // Morado oscuro
        'f093fb', // Rosa
        '4facfe', // Azul claro
        '43e97b', // Verde
        'fa709a', // Rosa fuerte
        'fee140', // Amarillo
        '30cfd0', // Turquesa
        'a8edea', // Menta
        'ff6b6b'  // Rojo suave
    ];
    
    // Generar hash simple del texto
    let hash = 0;
    for (let i = 0; i < texto.length; i++) {
        hash = texto.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    // Seleccionar color basado en el hash
    const index = Math.abs(hash) % colores.length;
    return colores[index];
}

// Llamar al cargar la página
document.addEventListener('DOMContentLoaded', function() {
    cargarInfoUsuario();
});

// ============================================
// MODO OSCURO — S&S Asesorías
// Incluir en todas las páginas
// ============================================

(function() {
    // Aplicar tema guardado ANTES de que se pinte la página
    const temaGuardado = localStorage.getItem('ss_theme') || 'light';
    document.documentElement.setAttribute('data-theme', temaGuardado);
})();

function toggleDarkMode() {
    const temaActual = document.documentElement.getAttribute('data-theme');
    const nuevoTema = temaActual === 'dark' ? 'light' : 'dark';
    
    document.documentElement.setAttribute('data-theme', nuevoTema);
    localStorage.setItem('ss_theme', nuevoTema);
    
    // Actualizar icono del botón
    const btn = document.getElementById('btnDarkMode');
    if (btn) {
        btn.innerHTML = nuevoTema === 'dark' 
            ? '<span class="material-symbols-rounded">light_mode</span>' 
            : '<span class="material-symbols-rounded">dark_mode</span>';
    }
}

// Actualizar icono al cargar la página
document.addEventListener('DOMContentLoaded', function() {
    const tema = document.documentElement.getAttribute('data-theme');
    const btn = document.getElementById('btnDarkMode');
    if (btn) {
        btn.innerHTML = tema === 'dark'
            ? '<span class="material-symbols-rounded">light_mode</span>'
            : '<span class="material-symbols-rounded">dark_mode</span>';
    }
});

supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED') return;
    
    if (event === 'SIGNED_OUT' || event === 'USER_DELETED') {
        alert('⚠️ Tu sesión fue cerrada porque el usuario fue abierto en otro dispositivo.');
        window.location.href = '../index.html';
    }
});

// Bloqueo de multi-click
function bloquearBoton(boton, textoCargando = 'Procesando') {
    if (!boton || boton.disabled ) return null;
    const textoOriginal = boton.innerHTML;
    boton.disabled = true;
    boton.innerHTML = `<span class="material-symbols-rounded">hourglass_empty</span> ${textoCargando}`
    return textoOriginal;
}

// Restarurar boton

function desbloquearBoton(boton, textoOriginal) {
    if (!boton) return;
    boton.disabled = false;
    if (textoOriginal !== null && textoOriginal !== undefined) {
        boton.innerHTML = textoOriginal;
    }
}

function mostrarErrorCampo(input, mensaje) {
    input.classList.add('campo-invalido');
    input.classList.remove('campo-valido');

    let errorDiv = input.parentElement.querySelector('.campo-error');
    if (!errorDiv) {
        errorDiv = document.createElement('div');
        errorDiv.className = 'campo-error';
        input.parentElement.appendChild(errorDiv);
    }
    errorDiv.textContent = mensaje;
    errorDiv.style.display = 'block';
}

function marcarCampoValido(input) {
    input.classList.add('campo-valido');
    input.classList.remove('campo-invalido');
    ocultarErrorCampo(input);
}

function limpiarEstadoCampo(input) {
    input.classList.remove('campo-invalido', 'campo-valido');
    ocultarErrorCampo(input);
}

function ocultarErrorCampo(input) {
    const errorDiv = input.parentElement.querySelector('.campo-error');
    if (errorDiv) errorDiv.style.display = 'none';
}

const CAMPOS_CON_VALIDACION_PROPIA = ['email', 'telefono1', 'telefono2', 'ssn', 'codigoPostal', 'prima', 'creditoFiscal'];

function validarCampoRequerido(input, nombreCampo) {
    const valor = input.value ? input.value.trim() : '';

    if(!valor) {
        mostrarErrorCampo(input, `${nombreCampo} es obligatorio`);
        return;
    }

    if (CAMPOS_CON_VALIDACION_PROPIA.includes(input.id)) {
        return;
    }

    marcarCampoValido(input);
}

function restringirFormatoDecimalComa(event) {
    const input = event.target;
    const tecla = event.key;

    const teclasControl = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (teclasControl.includes(tecla) || event.ctrlKey || event.metaKey) {
        return
    }

    if (tecla === '.') {
        event.preventDefault();
        mostrarErrorCampo(input, 'Solo se acepta la coma (,) como separador decimal. El punto no está permitido.');
        return;
    }

    if (!/^[0-9,]$/.test(tecla)) {
        event.preventDefault();
        return
    }

    const valorActual = input.value;
    const posicionComa = valorActual.indexOf(',');
    const yaTieneComa = posicionComa != -1;

    if (tecla === ',' && yaTieneComa) {
        event.preventDefault();
        mostrarErrorCampo(input, 'Ya hay una coma decimal, no se permite otra.')
        return;
    }

    if (yaTieneComa && /[0-9]/.test(tecla)) {
        const cursor = input.selectionStart;
        const decimalesActuales = valorActual.length - posicionComa - 1;
        if (cursor > posicionComa & decimalesActuales >= 2) {
            event.preventDefault();
            mostrarErrorCampo(input, 'Solo se aceptan dos decmiales despues de la coma');
            return;
        }
    }

    ocultarErrorCampo(input);
    input.classList.remove('campo-invalido');
}

function validarFormatoDecimalComaPegado(input) {
    const regexValido = /^\d*(,\d{0,2})?$/;

    if (regexValido.test(input.value)) {
        ocultarErrorCampo(input);
        input.classList.remove('campo-invalido');
        return;
    }

    let limpio = input.value.replace(/[^0-9,]/g, '');
    const partes = limpio.split(',');
    if (partes.length > 1) {
        limpio = partes[0] + ',' + partes.slice(1).join('').slice(0, 2);
    }
    input.value = limpio;
    mostrarErrorCampo(input, 'Formato corregido. Usa solo números y coma decimal, máx. 2 decimales (ej: 1500,50)');
}

(function () {
    try {
        const u = JSON.parse(localStorage.getItem('usuario') || 'null');
        const orden = u?.id ? JSON.parse(localStorage.getItem('menu_orden_' + u.id) || '[]') : [];
        const nav = document.querySelector('#sidebar .sidebar-nav, .sidebar-nav');
        if (nav && orden.length) {
            const lista = Array.from(nav.querySelectorAll(':scope > a.menu-item'));
            const clave = (a) => {
                const href = (a.getAttribute('href') || '').trim();
                const k = (href && href !== '#') ? href.split('?')[0].replace(/^\.\//, '').split('/').pop()
                                                 : (a.id || a.textContent.trim().toLowerCase().replace(/\s+/g, '_'));
                a.dataset.menuKey = k;
                return k;
            };
            const pos = new Map(orden.map((k, i) => [k, i]));
            lista.map((a, i) => ({ a, p: pos.has(clave(a)) ? pos.get(a.dataset.menuKey) : 1000 + i }))
                 .sort((x, y) => x.p - y.p)
                 .forEach(({ a }) => nav.appendChild(a));
        }
    } catch (e) { /* si falla, el menú queda como siempre */ }
 
    if (document.querySelector('script[data-menu-orden]')) return;
    const s = document.createElement('script');
    s.src = '../js/menu_orden.js';
    s.dataset.menuOrden = '1';
    document.head.appendChild(s);
})();