// =========================================================================
// CONSTANTES Y ESTADO GLOBAL
// =========================================================================
const PRECIO_PASTEL = 22000;
const SABORES = ['pollo', 'cerdo', 'mixto'];
const REPARTIDORES = ['Mateo', 'Rafael'];
const LOW_STOCK_THRESHOLD = 5;
const STORAGE_KEY = 'pasteles_sistema_historial_v1';
const VOICE_PREF_KEY = 'centralcandess_voz_seleccionada';
const VOICE_SPEED_KEY = 'centralcandess_voz_velocidad';
const SIDEBAR_PREF_KEY = 'centralcandess_sidebar_colapsado';
const RUTA_CAMPANA = 'sounds/campana-de-box.mp3';

const VELOCIDADES_VOZ = {
  lenta: { rate: 0.82, label: 'Lenta' },
  normal: { rate: 1.02, label: 'Normal' },
  rapida: { rate: 1.25, label: 'Rápida' }
};

const CREDENCIALES_USUARIOS = {
  admin: {
    clave: 'Candess',
    nombre: 'Admin',
    vistasPermitidas: ['cocina', 'pedidos', 'domiciliario', 'balance', 'sheets'],
    vistaInicial: 'balance'
  },
  cocina: {
    clave: 'Pastel',
    nombre: 'Cocina',
    vistasPermitidas: ['cocina'],
    vistaInicial: 'cocina'
  },
  pedidos: {
    clave: 'Whatsapp',
    nombre: 'Pedidos',
    vistasPermitidas: ['pedidos'],
    vistaInicial: 'pedidos'
  },
  domiciliario: {
    clave: 'Moto',
    nombre: 'Domicilio',
    vistasPermitidas: ['domiciliario'],
    vistaInicial: 'domiciliario'
  }
};

const MUESTRAS_SHEETS = [
  { cliente: 'Andrés Mendoza', telefono: '3015551234', direccion: 'Cra 19 # 15-40, El Jardín', pollo: 2, cerdo: 1, mixto: 0, domicilio: 4000, medioPago: 'Transferencia', estadoCompra: 'Pagado', obs: 'Con bastante ají' },
  { cliente: 'Camila Torres', telefono: '3104449876', direccion: 'Calle 14 # 4-20, Centro Histórico', pollo: 0, cerdo: 2, mixto: 2, domicilio: 3000, medioPago: 'Efectivo', estadoCompra: 'Debe', obs: 'Lleva cambio de $100.000' },
  { cliente: 'Jorge Eliecer Ruiz', telefono: '3208887766', direccion: 'Av. Libertador # 26-15, Mamatoco', pollo: 1, cerdo: 1, mixto: 1, domicilio: 5000, medioPago: 'Efectivo', estadoCompra: 'Debe', obs: 'Tocar timbre apartamento 302' },
  { cliente: 'Valentina Barros', telefono: '3152223344', direccion: 'Calle 29 # 12-08, Los Ángeles', pollo: 3, cerdo: 0, mixto: 1, domicilio: 4000, medioPago: 'Transferencia', estadoCompra: 'Pagado', obs: '' }
];

const state = {
  inventario: { pollo: 40, cerdo: 35, mixto: 25 },
  costoProduccionDia: 880000,
  basesDomiciliarios: { Mateo: 50000, Rafael: 50000 },
  jornadaIniciada: false,
  avisoVentaTotalMostrado: false,
  pedidos: [],
  secuenciaOrden: 1,
  pedidoEnPantallaId: null,
  ultimoPedidoListoId: null,
  usuarioActivo: null,
  domiciliarioActivo: null,
  subVistaDomiActual: 'reparto',
  pedidoPendienteDevolverId: null,
  pedidoPendienteCancelarId: null,
  valoresJornadaPendientes: null,
  filtroHistorialModo: 'hoy',
  filtroHistorialFecha: '',
  busquedaHistorial: '',
  sidebarColapsado: false,
  mobileSidebarAbierto: false,
  vozSeleccionadaURI: '',
  velocidadVoz: 'normal',
  audioHabilitado: false,
  audioCtx: null,
  vocesDisponibles: []
};

const dom = {};

// =========================================================================
// UTILIDADES DE FORMATO, FECHA, HISTORIAL Y DOM
// =========================================================================
function formatMoney(amount) {
  return `$${Math.round(Number(amount) || 0).toLocaleString('es-CO')}`;
}

function nonNegInt(value, fallback = 0) {
  const parsed = parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : Math.max(0, parsed);
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setModalVisible(modalId, visible) {
  const el = document.getElementById(modalId);
  if (el) el.classList.toggle('hidden', !visible);
}

function pedidosValidos(lista = state.pedidos) {
  return lista.filter((p) => p.estado !== 'Cancelado');
}

function extraerPartesFecha(fechaISO = null) {
  if (fechaISO && /^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) {
    const [yyyy, mm, dd] = fechaISO.split('-');
    return { dd, mm, yyyy, yy: yyyy.slice(-2), iso: fechaISO };
  }
  const hoy = new Date();
  const dd = String(hoy.getDate()).padStart(2, '0');
  const mm = String(hoy.getMonth() + 1).padStart(2, '0');
  const yyyy = String(hoy.getFullYear());
  return { dd, mm, yyyy, yy: yyyy.slice(-2), iso: `${yyyy}-${mm}-${dd}` };
}

function obtenerFechaFormateada(fechaISO = null) {
  const { dd, mm, yyyy } = extraerPartesFecha(fechaISO);
  return `${dd}/${mm}/${yyyy}`;
}

function obtenerFechaHoyISO() {
  return extraerPartesFecha(null).iso;
}

function establecerFechaHoyPorDefecto() {
  const hoyISO = obtenerFechaHoyISO();
  if (dom.cliFechaPedido) dom.cliFechaPedido.value = hoyISO;
  if (dom.historyFilterDate && !dom.historyFilterDate.value) {
    dom.historyFilterDate.value = hoyISO;
  }
  if (!state.filtroHistorialFecha) {
    state.filtroHistorialFecha = hoyISO;
  }
}

function generarIdPedido(fechaISO = null) {
  const { dd, mm, yy } = extraerPartesFecha(fechaISO);
  const num = String(state.secuenciaOrden++).padStart(3, '0');
  return `${dd}${mm}${yy}-${num}`;
}

function guardarHistorialLocal() {
  try {
    const payload = {
      inventario: state.inventario,
      costoProduccionDia: state.costoProduccionDia,
      basesDomiciliarios: state.basesDomiciliarios,
      jornadaIniciada: state.jornadaIniciada,
      avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
      pedidos: state.pedidos,
      secuenciaOrden: state.secuenciaOrden
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('No se pudo guardar historial local:', err);
  }
}

function cargarHistorialLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.inventario) state.inventario = { ...state.inventario, ...saved.inventario };
      if (typeof saved.costoProduccionDia === 'number') state.costoProduccionDia = saved.costoProduccionDia;
      if (saved.basesDomiciliarios) state.basesDomiciliarios = { ...state.basesDomiciliarios, ...saved.basesDomiciliarios };
      if (typeof saved.jornadaIniciada === 'boolean') state.jornadaIniciada = saved.jornadaIniciada;
      if (typeof saved.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = saved.avisoVentaTotalMostrado;
      if (Array.isArray(saved.pedidos)) state.pedidos = saved.pedidos;
      if (typeof saved.secuenciaOrden === 'number') state.secuenciaOrden = saved.secuenciaOrden;
    }
    state.vozSeleccionadaURI = localStorage.getItem(VOICE_PREF_KEY) || '';
    const velGuardada = localStorage.getItem(VOICE_SPEED_KEY);
    if (velGuardada && VELOCIDADES_VOZ[velGuardada]) {
      state.velocidadVoz = velGuardada;
    }
    state.sidebarColapsado = localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
  } catch (err) {
    console.warn('No se pudo leer historial local:', err);
  }
}

function obtenerPedidosFiltrados() {
  const hoyISO = obtenerFechaHoyISO();
  if (state.filtroHistorialModo === 'todo') {
    return state.pedidos;
  }
  if (state.filtroHistorialModo === 'fecha') {
    const objetivo = state.filtroHistorialFecha || hoyISO;
    return state.pedidos.filter((p) => (p.fechaISO || extraerPartesFecha(null).iso) === objetivo);
  }
  return state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO);
}

function cacheDomElements() {
  const ids = [
    'toastContainer', 'sidebarBackdrop', 'appSidebar', 'sidebarToggleImg', 'btnToggleSidebar',
    'voiceSelect', 'voiceSpeedSelect', 'ticketPrintArea',
    'roleSelectModal', 'loginForm', 'loginUser', 'loginPass',
    'confirmLogoutRoleModal', 'confirmCurrentRoleLabel',
    'confirmUpdateJornadaModal', 'confirmUpdateJornadaText',
    'cancelOrderModal', 'cancelOrderIdLabel', 'cancelOrderClientLabel', 'cancelOrderReason',
    'soldOutModal', 'soldOutSummary', 'btnSoldOutBanner',
    'confirmDriverModal', 'confirmCurrentDriver', 'confirmReturnQueueModal',
    'confirmReturnOrderId', 'invModal', 'modalTitle', 'modalSubtitle', 'initPollo', 'initCerdo',
    'initMixto', 'initCostoProduccion', 'initBaseMateo', 'initBaseRafael', 'pillPollo', 'pillCerdo',
    'pillMixto', 'stockPollo', 'stockCerdo', 'stockMixto', 'pillEquilibrio', 'iconEquilibrio',
    'textoEquilibrio', 'btnAdminAjustar', 'mainNav', 'countCola', 'countListos', 'countReparto',
    'countEntregados', 'kitchenStage', 'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs', 'pedidosQuickCount', 'pedidosQuickList',
    'driverLogin', 'driverPanel', 'driverNameTitle', 'badgeMateo', 'badgeRafael',
    'tabDomiReparto', 'tabDomiDisponibles', 'countMisRepartos', 'countDisponiblesReparto',
    'driverSubViewReparto', 'driverActiveOrdersList', 'driverSubViewDisponibles',
    'driverAvailableOrdersList', 'historyFilterMode', 'historyFilterDate', 'sheetsSearchInput',
    'sheetsTableBody', 'balScopeSubtitle', 'balVentasPasteles', 'balDetallePasteles',
    'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad', 'balUtilidadNeta',
    'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios', 'estadoResultadosBody',
    'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe', 'balDriversGrid'
  ];

  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
}

// =========================================================================
// MENÚ LATERAL FIJO + LOGO SEGÚN ESTADO EXPANDIDO / CONTRAÍDO
// =========================================================================
function sincronizarImagenToggleSidebar() {
  if (!dom.sidebarToggleImg) return;
  const esEscritorioColapsado = window.innerWidth >= 1024 && state.sidebarColapsado;
  const imgExpandida = dom.sidebarToggleImg.getAttribute('data-img-expanded') || 'images/Logocande2.webp';
  const imgContraida = dom.sidebarToggleImg.getAttribute('data-img-collapsed') || 'images/Logocande3.webp';
  const rutaObjetivo = esEscritorioColapsado ? imgContraida : imgExpandida;

  if (dom.sidebarToggleImg.getAttribute('src') !== rutaObjetivo) {
    dom.sidebarToggleImg.setAttribute('src', rutaObjetivo);
  }
}

function aplicarEstadoSidebar() {
  const shell = document.querySelector('.app-shell');
  if (!shell) return;

  shell.classList.toggle('is-sidebar-collapsed', state.sidebarColapsado);
  shell.classList.toggle('is-mobile-sidebar-open', state.mobileSidebarAbierto);
  if (dom.sidebarBackdrop) {
    dom.sidebarBackdrop.classList.toggle('hidden', !state.mobileSidebarAbierto);
  }
  sincronizarImagenToggleSidebar();
}

function alternarSidebar() {
  if (window.innerWidth < 1024) {
    state.mobileSidebarAbierto = !state.mobileSidebarAbierto;
  } else {
    state.sidebarColapsado = !state.sidebarColapsado;
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, state.sidebarColapsado ? '1' : '0');
    } catch (err) {
      console.warn('No se pudo guardar estado del menú lateral:', err);
    }
  }
  aplicarEstadoSidebar();
}

function cerrarSidebarMovil() {
  if (state.mobileSidebarAbierto) {
    state.mobileSidebarAbierto = false;
    aplicarEstadoSidebar();
  }
}

// =========================================================================
// NOTIFICACIONES TOAST
// =========================================================================
function mostrarToast(mensaje, tipo = 'info', duracion = 3500) {
  if (!dom.toastContainer) return;

  const toast = document.createElement('div');
  toast.className = `toast-item toast--${tipo}`;
  toast.textContent = mensaje;
  dom.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('is-hiding');
    setTimeout(() => toast.remove(), 250);
  }, duracion);
}

// =========================================================================
// MOTOR DE AUDIO Y SÍNTESIS DE VOZ (SOLO ESPAÑOL + 3 VELOCIDADES)
// =========================================================================
function obtenerVocesEspanol() {
  return state.vocesDisponibles.filter((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
}

function obtenerVozElegida() {
  const vocesEs = obtenerVocesEspanol();
  if (!vocesEs.length) return null;
  if (state.vozSeleccionadaURI) {
    const exacta = vocesEs.find((v) => v.voiceURI === state.vozSeleccionadaURI || v.name === state.vozSeleccionadaURI);
    if (exacta) return exacta;
  }
  return vocesEs[0];
}

function poblarSelectorVoces() {
  if (!dom.voiceSelect) return;

  const vocesEs = obtenerVocesEspanol().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const opciones = ['<option value="">Español (Automática)</option>'];

  vocesEs.forEach((voz) => {
    const etiqueta = `${voz.name} (${voz.lang})`;
    const valor = voz.voiceURI || voz.name;
    const seleccionada = valor === state.vozSeleccionadaURI ? 'selected' : '';
    opciones.push(`<option value="${valor.replace(/"/g, '&quot;')}" ${seleccionada}>${escapeHtml(etiqueta)}</option>`);
  });

  dom.voiceSelect.innerHTML = opciones.join('');

  if (dom.voiceSpeedSelect) {
    dom.voiceSpeedSelect.value = state.velocidadVoz;
  }
}

function cargarVoces() {
  if ('speechSynthesis' in window) {
    state.vocesDisponibles = window.speechSynthesis.getVoices();
    poblarSelectorVoces();
  }
}

function cambiarVozSeleccionada(valorURI) {
  state.vozSeleccionadaURI = valorURI || '';
  try {
    localStorage.setItem(VOICE_PREF_KEY, state.vozSeleccionadaURI);
  } catch (err) {
    console.warn('No se pudo guardar la voz seleccionada:', err);
  }
  desbloquearAudio();
  const voz = obtenerVozElegida();
  const nombreVoz = voz ? voz.name : 'Español (Automática)';
  mostrarToast(`🔊 Voz en español: ${nombreVoz}`, 'success', 2500);
  hablar('Voz en español configurada.');
}

function cambiarVelocidadVoz(nivel) {
  if (!VELOCIDADES_VOZ[nivel]) return;
  state.velocidadVoz = nivel;
  try {
    localStorage.setItem(VOICE_SPEED_KEY, state.velocidadVoz);
  } catch (err) {
    console.warn('No se pudo guardar velocidad de voz:', err);
  }
  desbloquearAudio();
  mostrarToast(`⚡ Velocidad de voz: ${VELOCIDADES_VOZ[nivel].label}`, 'info', 2200);
}

function probarVozActual() {
  desbloquearAudio();
  const voz = obtenerVozElegida();
  const vel = VELOCIDADES_VOZ[state.velocidadVoz] || VELOCIDADES_VOZ.normal;
  const mensaje = voz
    ? `Probando voz ${voz.name} a velocidad ${vel.label}.`
    : `Probando voz en español a velocidad ${vel.label}.`;
  hablar(mensaje);
}

function desbloquearAudio() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      if (!state.audioCtx) state.audioCtx = new AudioContextClass();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    }
    state.audioHabilitado = true;
  } catch (err) {
    console.warn('AudioContext no disponible:', err);
  }
}

function reproducirNota(frecuencia, inicio, duracion, volumen = 0.35) {
  const osc = state.audioCtx.createOscillator();
  const gain = state.audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frecuencia, inicio);
  gain.gain.setValueAtTime(volumen, inicio);
  gain.gain.exponentialRampToValueAtTime(0.001, inicio + duracion);
  osc.connect(gain);
  gain.connect(state.audioCtx.destination);
  osc.start(inicio);
  osc.stop(inicio + duracion);
}

function tocarTimbre() {
  if (!state.audioHabilitado) return;
  try {
    desbloquearAudio();
    if (!state.audioCtx) return;
    const now = state.audioCtx.currentTime;
    reproducirNota(880, now, 0.35);
    reproducirNota(659.25, now + 0.25, 0.5);
  } catch (e) {
    console.warn('Error reproduciendo timbre:', e);
  }
}

function hablar(texto, onDone = null) {
  if (!state.audioHabilitado || !('speechSynthesis' in window)) {
    if (typeof onDone === 'function') onDone();
    return;
  }

  let terminado = false;
  const finalizar = () => {
    if (terminado) return;
    terminado = true;
    if (typeof onDone === 'function') onDone();
  };

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(texto);
    if (state.vocesDisponibles.length === 0) {
      state.vocesDisponibles = window.speechSynthesis.getVoices();
    }
    const vozElegida = obtenerVozElegida();
    if (vozElegida) {
      utterance.voice = vozElegida;
      utterance.lang = vozElegida.lang;
    } else {
      utterance.lang = 'es-CO';
    }

    const vel = VELOCIDADES_VOZ[state.velocidadVoz] || VELOCIDADES_VOZ.normal;
    utterance.rate = vel.rate;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    const estimacionMs = Math.max(2000, (texto.length * 70) / vel.rate);
    const respaldoTimer = setTimeout(finalizar, estimacionMs);
    utterance.onend = () => {
      clearTimeout(respaldoTimer);
      finalizar();
    };
    utterance.onerror = () => {
      clearTimeout(respaldoTimer);
      finalizar();
    };

    window.speechSynthesis.speak(utterance);
  } catch (e) {
    console.warn('Error en síntesis de voz:', e);
    finalizar();
  }
}

function reproducirCampanaJornada(onDone) {
  let completado = false;
  const continuar = () => {
    if (completado) return;
    completado = true;
    if (typeof onDone === 'function') onDone();
  };

  if (!state.audioHabilitado) {
    continuar();
    return;
  }

  try {
    const audio = new Audio(RUTA_CAMPANA);
    const timeoutId = setTimeout(() => {
      tocarTimbre();
      continuar();
    }, 2500);

    audio.addEventListener('ended', () => {
      clearTimeout(timeoutId);
      continuar();
    });

    audio.addEventListener('error', () => {
      clearTimeout(timeoutId);
      tocarTimbre();
      setTimeout(continuar, 850);
    });

    const promesa = audio.play();
    if (promesa && typeof promesa.catch === 'function') {
      promesa.catch(() => {
        clearTimeout(timeoutId);
        tocarTimbre();
        setTimeout(continuar, 850);
      });
    }
  } catch (err) {
    console.warn('Error reproduciendo campana de jornada:', err);
    tocarTimbre();
    setTimeout(continuar, 850);
  }
}

function reproducirAperturaJornada() {
  hablar('Encomienda tus obras al Señor, y tus propósitos se afianzarán.', () => {
    reproducirCampanaJornada(() => {
      hablar('Iniciamos la jornada de hoy.');
    });
  });
}

function anunciarPedidoEnVozAlta(pedido) {
  tocarTimbre();
  const items = [];
  if (pedido.pollo > 0) items.push(`${pedido.pollo} ${pedido.pollo === 1 ? 'pastel de pollo' : 'pasteles de pollo'}`);
  if (pedido.cerdo > 0) items.push(`${pedido.cerdo} ${pedido.cerdo === 1 ? 'pastel de cerdo' : 'pasteles de cerdo'}`);
  if (pedido.mixto > 0) items.push(`${pedido.mixto} ${pedido.mixto === 1 ? 'pastel mixto' : 'pasteles mixtos'}`);

  const texto = `Atención cocina. Pedido para ${pedido.cliente}. Lleva: ${items.join(', ')}.`;
  setTimeout(() => hablar(texto), 450);
}

function repetirVozActual() {
  const actual = state.pedidos.find((p) => p.id === state.pedidoEnPantallaId);
  if (actual) anunciarPedidoEnVozAlta(actual);
}

// =========================================================================
// IMPRESIÓN DE TICKET DE COMANDA (2 COLUMNAS, SIN NÚMERO DE ORDEN)
// =========================================================================
function prepararEImprimirTicket(pedido) {
  if (!pedido || !dom.ticketPrintArea) return;

  const lineasPedido = [];
  if (pedido.pollo > 0) lineasPedido.push(`${pedido.pollo}x Pollo`);
  if (pedido.cerdo > 0) lineasPedido.push(`${pedido.cerdo}x Cerdo`);
  if (pedido.mixto > 0) lineasPedido.push(`${pedido.mixto}x Mixto`);

  dom.ticketPrintArea.innerHTML = `
    <div class="ticket-card">
      <img src="images/Logocande1.webp" alt="Logo Candelaria" class="ticket-logo" />
      <div class="ticket-divider"></div>

      <div>
        <div class="ticket-label">NOMBRE</div>
        <div class="ticket-value-main">${escapeHtml(pedido.cliente)}</div>
      </div>

      <div class="ticket-divider"></div>

      <div>
        <div class="ticket-label">DIRECCIÓN</div>
        <div class="ticket-value-dir">${escapeHtml(pedido.direccion)}</div>
      </div>

      <div class="ticket-divider"></div>

      <div class="ticket-two-cols">
        <div class="ticket-col ticket-col--left">
          <div class="ticket-label">PEDIDO</div>
          <div class="ticket-items-list">${lineasPedido.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}</div>
        </div>
        <div class="ticket-col">
          <div class="ticket-label">TOTAL $</div>
          <div class="ticket-total-amount">${formatMoney(pedido.valor)}</div>
        </div>
      </div>

      <div class="ticket-divider"></div>
      <div class="ticket-thanks">¡Gracias por preferirnos!</div>
    </div>
  `;

  window.print();
}

function imprimirTicketPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;
  prepararEImprimirTicket(pedido);
}

// =========================================================================
// SESIÓN Y CONTROL DE ACCESO POR ROL
// =========================================================================
function iniciarSesionUsuario() {
  const userKey = dom.loginUser.value;
  const passInput = dom.loginPass.value.trim();
  const configUser = CREDENCIALES_USUARIOS[userKey];

  if (!configUser || passInput !== configUser.clave) {
    mostrarToast('❌ Usuario o clave incorrecta. Verifica e intenta de nuevo.', 'error');
    return;
  }

  state.usuarioActivo = userKey;
  dom.loginPass.value = '';
  setModalVisible('roleSelectModal', false);
  desbloquearAudio();

  if (dom.btnAdminAjustar) {
    dom.btnAdminAjustar.classList.toggle('hidden', state.usuarioActivo !== 'admin');
  }

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const vistaBtn = btn.getAttribute('data-view');
    btn.classList.toggle('hidden', !configUser.vistasPermitidas.includes(vistaBtn));
  });

  if (state.usuarioActivo === 'admin' && !state.jornadaIniciada) {
    cambiarVista('balance');
    dom.modalTitle.textContent = 'Jornada del día';
    dom.modalSubtitle.textContent = 'Configura el inventario inicial, el costo de producción del día y la base en efectivo de cada domiciliario.';
    setModalVisible('invModal', true);
  } else {
    cambiarVista(configUser.vistaInicial);
    mostrarToast(`✅ Bienvenido a CentralCandess, ${configUser.nombre}`, 'success');
  }
}

function solicitarSalirRol() {
  cerrarSidebarMovil();
  const nombreUsuario = state.usuarioActivo ? CREDENCIALES_USUARIOS[state.usuarioActivo].nombre : '';
  dom.confirmCurrentRoleLabel.textContent = nombreUsuario;
  setModalVisible('confirmLogoutRoleModal', true);
}

function cerrarModalSalirRol() {
  setModalVisible('confirmLogoutRoleModal', false);
}

function confirmarSalirRol() {
  cerrarModalSalirRol();
  state.usuarioActivo = null;
  state.domiciliarioActivo = null;
  dom.driverPanel.classList.add('hidden');
  dom.driverLogin.classList.remove('hidden');
  setModalVisible('roleSelectModal', true);
  renderizarDomiciliario();
}

// =========================================================================
// INVENTARIO, COSTOS, BASES, VENTA TOTAL Y PUNTO DE EQUILIBRIO
// =========================================================================
function totalPastelesVendidos(lista = state.pedidos) {
  return pedidosValidos(lista).reduce((acc, p) => acc + p.totalPasteles, 0);
}

function minimoPastelesEquilibrio() {
  return state.costoProduccionDia > 0 ? Math.ceil(state.costoProduccionDia / PRECIO_PASTEL) : 0;
}

function inventarioAgotado() {
  return (state.inventario.pollo + state.inventario.cerdo + state.inventario.mixto) <= 0;
}

function poblarResumenVentaTotal() {
  const validos = pedidosValidos(obtenerPedidosFiltrados());
  const vendidos = totalPastelesVendidos(validos);
  const recaudado = validos.reduce((acc, p) => acc + p.valor, 0);

  if (dom.soldOutSummary) {
    dom.soldOutSummary.innerHTML = `
      <div>
        <span class="text-xs text-[#b8c4ab] block">Pasteles Vendidos</span>
        <span class="text-lg font-black text-[#e5c100]">${vendidos} unidades</span>
      </div>
      <div>
        <span class="text-xs text-[#b8c4ab] block">Total Ventas</span>
        <span class="text-lg font-black text-[#a7e068]">${formatMoney(recaudado)}</span>
      </div>
    `;
  }
}

function verificarVentaTotal() {
  const agotado = inventarioAgotado();
  if (dom.btnSoldOutBanner) {
    dom.btnSoldOutBanner.classList.toggle('hidden', !agotado);
  }
  if (dom.btnSubmitOrder) {
    dom.btnSubmitOrder.disabled = agotado;
    dom.btnSubmitOrder.classList.toggle('opacity-50', agotado);
    dom.btnSubmitOrder.classList.toggle('cursor-not-allowed', agotado);
    dom.btnSubmitOrder.innerHTML = agotado
      ? '<i class="bi bi-slash-circle mr-1"></i> Inventario Agotado — No se pueden crear más pedidos'
      : '<i class="bi bi-check-circle-fill mr-1"></i> Guardar Pedido y Enviar a Cocina';
  }

  if (!agotado) {
    state.avisoVentaTotalMostrado = false;
    return;
  }

  poblarResumenVentaTotal();

  if (!state.avisoVentaTotalMostrado) {
    state.avisoVentaTotalMostrado = true;
    guardarHistorialLocal();
    setModalVisible('soldOutModal', true);
    tocarTimbre();
    hablar('Venta total, la gloria es para Dios. Ya puedes cerrar el aviso y revisar el balance.');
  }
}

function cerrarAvisoVentaTotal() {
  setModalVisible('soldOutModal', false);
  if (state.usuarioActivo === 'admin') {
    cambiarVista('balance');
  }
  mostrarToast('📊 Aviso cerrado. Puedes consultar Balance, Cuadres y Cocina libremente.', 'info');
}

function reabrirAvisoVentaTotal() {
  poblarResumenVentaTotal();
  setModalVisible('soldOutModal', true);
}

function reiniciarNuevaProduccion() {
  setModalVisible('soldOutModal', false);
  if (state.usuarioActivo === 'admin') {
    abrirAjusteInventario();
  } else {
    mostrarToast('🔒 Inicia sesión como Admin para cargar nueva producción.', 'warning');
    confirmarSalirRol();
  }
}

function cerrarModalJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('invModal', false);
}

function solicitarConfirmacionJornada() {
  const pollo = nonNegInt(dom.initPollo.value);
  const cerdo = nonNegInt(dom.initCerdo.value);
  const mixto = nonNegInt(dom.initMixto.value);
  const costoProd = nonNegInt(dom.initCostoProduccion.value);
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);

  if (pollo + cerdo + mixto === 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario.', 'warning');
    return;
  }

  state.valoresJornadaPendientes = { pollo, cerdo, mixto, costoProd, baseMateo, baseRafael };
  dom.confirmUpdateJornadaText.textContent =
    `Inventario: ${pollo + cerdo + mixto} pasteles • Costo: ${formatMoney(costoProd)} • Bases: ${formatMoney(baseMateo)} / ${formatMoney(baseRafael)}.`;
  setModalVisible('confirmUpdateJornadaModal', true);
}

function cancelarConfirmacionJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
}

function aplicarActualizacionJornada() {
  if (!state.valoresJornadaPendientes) return;
  const { pollo, cerdo, mixto, costoProd, baseMateo, baseRafael } = state.valoresJornadaPendientes;
  const fuePrimeraApertura = !state.jornadaIniciada;

  state.inventario = { pollo, cerdo, mixto };
  state.costoProduccionDia = costoProd;
  state.basesDomiciliarios = { Mateo: baseMateo, Rafael: baseRafael };
  state.jornadaIniciada = true;
  state.avisoVentaTotalMostrado = false;
  state.valoresJornadaPendientes = null;
  desbloquearAudio();
  guardarHistorialLocal();

  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('invModal', false);
  setModalVisible('soldOutModal', false);
  actualizarBarraInventario();
  actualizarTodasLasVistas();

  if (fuePrimeraApertura) {
    reproducirAperturaJornada();
  }
  mostrarToast('✅ Jornada actualizada correctamente.', 'success');
}

function abrirAjusteInventario() {
  cerrarSidebarMovil();
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo el usuario Admin puede modificar inventario, costos y bases.', 'warning');
    return;
  }
  dom.modalTitle.textContent = 'Jornada del día';
  dom.modalSubtitle.textContent = 'Actualiza el inventario disponible, costos de producción o base de domiciliarios.';
  dom.initPollo.value = state.inventario.pollo;
  dom.initCerdo.value = state.inventario.cerdo;
  dom.initMixto.value = state.inventario.mixto;
  dom.initCostoProduccion.value = state.costoProduccionDia;
  dom.initBaseMateo.value = state.basesDomiciliarios.Mateo;
  dom.initBaseRafael.value = state.basesDomiciliarios.Rafael;
  setModalVisible('invModal', true);
}

function actualizarBarraInventario() {
  dom.stockPollo.textContent = state.inventario.pollo;
  dom.stockCerdo.textContent = state.inventario.cerdo;
  dom.stockMixto.textContent = state.inventario.mixto;

  dom.pillPollo.classList.toggle('is-low', state.inventario.pollo <= LOW_STOCK_THRESHOLD);
  dom.pillCerdo.classList.toggle('is-low', state.inventario.cerdo <= LOW_STOCK_THRESHOLD);
  dom.pillMixto.classList.toggle('is-low', state.inventario.mixto <= LOW_STOCK_THRESHOLD);

  actualizarIndicadorEquilibrio();
}

function actualizarIndicadorEquilibrio() {
  if (!dom.pillEquilibrio || !dom.textoEquilibrio) return;

  const vendidos = totalPastelesVendidos(obtenerPedidosFiltrados());
  const minimo = minimoPastelesEquilibrio();
  const metaCubierta = minimo > 0 && vendidos >= minimo;

  dom.textoEquilibrio.textContent = `${vendidos} / ${minimo} pasteles`;
  dom.iconEquilibrio.textContent = metaCubierta ? '✅' : '🎯';
  dom.pillEquilibrio.classList.toggle('eq-pill--reached', metaCubierta);
  dom.pillEquilibrio.classList.toggle('eq-pill--pending', !metaCubierta);
}

// =========================================================================
// NAVEGACIÓN ENTRE VISTAS
// =========================================================================
function estilizarBotonNav(btn, vistaActiva) {
  const vistaBtn = btn.getAttribute('data-view');
  const esActiva = vistaBtn === vistaActiva;
  const base = 'nav-btn w-full px-3 py-2.5 rounded-xl text-sm transition cursor-pointer flex items-center gap-2.5';

  if (esActiva) {
    btn.className = `${base} candelaria-btn-primary font-extrabold`;
  } else if (vistaBtn === 'sheets') {
    btn.className = `${base} candelaria-btn-secondary text-[#a7e068] border-[#6f9b32]/40 font-bold`;
  } else if (vistaBtn === 'balance') {
    btn.className = `${base} candelaria-btn-secondary text-[#e5c100] border-[#e5c100]/35 font-bold`;
  } else {
    btn.className = `${base} candelaria-btn-secondary font-bold`;
  }
}

function cambiarVista(vista) {
  const configUser = state.usuarioActivo ? CREDENCIALES_USUARIOS[state.usuarioActivo] : null;
  if (configUser && !configUser.vistasPermitidas.includes(vista)) {
    mostrarToast('🔒 No tienes permiso para acceder a esta pantalla.', 'warning');
    return;
  }

  document.querySelectorAll('.app-view').forEach((el) => el.classList.add('hidden'));
  const target = document.getElementById(`view-${vista}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const vistaBtn = btn.getAttribute('data-view');
    if (configUser && !configUser.vistasPermitidas.includes(vistaBtn)) {
      btn.classList.add('hidden');
      return;
    }
    estilizarBotonNav(btn, vista);
  });

  cerrarSidebarMovil();
  actualizarTodasLasVistas();
}

// =========================================================================
// REGISTRO DE PEDIDOS, LISTA RÁPIDA Y SIMULACIÓN DESDE SHEETS
// =========================================================================
function leerCantidadesFormulario() {
  return {
    pollo: nonNegInt(dom.cantPollo.value),
    cerdo: nonNegInt(dom.cantCerdo.value),
    mixto: nonNegInt(dom.cantMixto.value),
    domicilio: nonNegInt(dom.valorDomicilio.value)
  };
}

function cambiarCantidad(inputId, delta) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.value = Math.max(0, nonNegInt(input.value) + delta);
  recalcularTotalForm();
}

function recalcularTotalForm() {
  const { pollo, cerdo, mixto, domicilio } = leerCantidadesFormulario();
  const total = ((pollo + cerdo + mixto) * PRECIO_PASTEL) + domicilio;
  dom.formTotalDisplay.textContent = formatMoney(total);
}

function validarYCrearPedido(datos) {
  if (inventarioAgotado()) {
    verificarVentaTotal();
    return false;
  }

  const totalPasteles = datos.pollo + datos.cerdo + datos.mixto;
  if (totalPasteles <= 0) {
    mostrarToast('⚠️ Debes seleccionar al menos 1 pastel.', 'warning');
    return false;
  }

  const etiquetas = { pollo: 'Pollo', cerdo: 'Cerdo', mixto: 'Mixto' };
  const faltantes = SABORES.reduce((acc, sabor) => {
    const pedidoCant = datos[sabor];
    const stockDisp = state.inventario[sabor];
    if (pedidoCant > stockDisp) {
      acc.push(
        stockDisp === 0
          ? `${etiquetas[sabor]} está AGOTADO (pediste ${pedidoCant})`
          : `${etiquetas[sabor]} solo quedan ${stockDisp} unidades (pediste ${pedidoCant})`
      );
    }
    return acc;
  }, []);

  if (faltantes.length > 0) {
    mostrarToast(`❌ Inventario insuficiente: ${faltantes.join(' | ')}`, 'error', 6500);
    return false;
  }

  SABORES.forEach((sabor) => {
    state.inventario[sabor] -= datos[sabor];
  });
  actualizarBarraInventario();

  const domicilioValor = datos.domicilio || 0;
  const fechaInfo = extraerPartesFecha(datos.fechaISO || obtenerFechaHoyISO());

  const nuevoPedido = {
    id: generarIdPedido(fechaInfo.iso),
    fecha: obtenerFechaFormateada(fechaInfo.iso),
    fechaISO: fechaInfo.iso,
    cliente: datos.cliente,
    domi: '',
    domicilioValor,
    cerdo: datos.cerdo,
    pollo: datos.pollo,
    mixto: datos.mixto,
    totalPasteles,
    direccion: datos.direccion,
    telefono: datos.telefono,
    estado: 'Pendiente',
    listoEnCocina: false,
    valor: (totalPasteles * PRECIO_PASTEL) + domicilioValor,
    medioPago: datos.medioPago || 'Efectivo',
    estadoCompra: datos.estadoCompra || 'Debe',
    obs: datos.obs || '',
    motivoCancelacion: ''
  };

  state.pedidos.push(nuevoPedido);
  guardarHistorialLocal();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  return nuevoPedido;
}

function registrarPedidoManual() {
  if (inventarioAgotado()) {
    verificarVentaTotal();
    return;
  }

  const fechaISO = dom.cliFechaPedido.value || obtenerFechaHoyISO();
  const cliente = dom.cliNombre.value.trim();
  const telefono = dom.cliTel.value.trim();
  const direccion = dom.cliDir.value.trim();
  const medioPago = dom.cliPago.value;
  const estadoCompra = dom.cliEstadoCompra.value;
  const obs = dom.cliObs.value.trim();
  const { pollo, cerdo, mixto, domicilio } = leerCantidadesFormulario();

  if (!cliente || !telefono || !direccion) {
    mostrarToast('⚠️ Completa nombre, teléfono y dirección del cliente.', 'warning');
    return;
  }

  const creado = validarYCrearPedido({
    fechaISO, cliente, telefono, direccion, medioPago, estadoCompra, domicilio, pollo, cerdo, mixto, obs
  });

  if (creado) {
    dom.orderForm.reset();
    establecerFechaHoyPorDefecto();
    dom.cantPollo.value = 0;
    dom.cantCerdo.value = 0;
    dom.cantMixto.value = 0;
    dom.valorDomicilio.value = 0;
    recalcularTotalForm();
    mostrarToast(`✅ Pedido ${creado.id} guardado (${creado.fecha}) y enviado a cola.`, 'success');
  }
}

function simularRegistroDesdeSheets() {
  if (inventarioAgotado()) {
    verificarVentaTotal();
    return;
  }

  const base = MUESTRAS_SHEETS[Math.floor(Math.random() * MUESTRAS_SHEETS.length)];
  let pollo = Math.min(base.pollo, state.inventario.pollo);
  let cerdo = Math.min(base.cerdo, state.inventario.cerdo);
  let mixto = Math.min(base.mixto, state.inventario.mixto);

  if (pollo + cerdo + mixto === 0) {
    if (state.inventario.pollo > 0) pollo = 1;
    else if (state.inventario.cerdo > 0) cerdo = 1;
    else if (state.inventario.mixto > 0) mixto = 1;
  }

  const creado = validarYCrearPedido({ ...base, pollo, cerdo, mixto });
  if (creado) {
    mostrarToast(`📊 Nuevo registro detectado en Sheets: ${creado.id} (${creado.cliente})`, 'info');
  }
}

function obtenerClaseEstadoPedido(estado) {
  if (estado === 'Entregado') return 'status-badge--entregado';
  if (estado === 'En reparto') return 'status-badge--reparto';
  if (estado === 'Cancelado') return 'status-badge--cancelado';
  return 'status-badge--pendiente';
}

function renderizarListaRapidaPedidos() {
  if (!dom.pedidosQuickList || !dom.pedidosQuickCount) return;

  const filtrados = obtenerPedidosFiltrados();
  dom.pedidosQuickCount.textContent = `${filtrados.length} ${filtrados.length === 1 ? 'pedido' : 'pedidos'}`;

  if (filtrados.length === 0) {
    dom.pedidosQuickList.innerHTML = `
      <div class="candelaria-surface rounded-2xl p-5 text-center text-xs sm:text-sm text-[#b8c4ab]">
        No hay pedidos registrados para el filtro actual.
      </div>
    `;
    return;
  }

  const recientes = [...filtrados].reverse().slice(0, 12);
  dom.pedidosQuickList.innerHTML = recientes.map((p) => {
    const detalleSabores = [
      p.pollo > 0 ? `${p.pollo} Pollo` : '',
      p.cerdo > 0 ? `${p.cerdo} Cerdo` : '',
      p.mixto > 0 ? `${p.mixto} Mixto` : ''
    ].filter(Boolean).join(' • ');

    return `
      <div class="candelaria-surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div class="space-y-0.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-black text-[#e5c100]">#${escapeHtml(p.id)}</span>
            <span class="font-extrabold text-white">${escapeHtml(p.cliente)}</span>
            <span class="status-badge ${obtenerClaseEstadoPedido(p.estado)}">${escapeHtml(p.estado)}</span>
            <span class="status-badge ${p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe'}">${escapeHtml(p.estadoCompra)}</span>
          </div>
          <p class="text-xs text-[#b8c4ab]">
            ${escapeHtml(detalleSabores)} • 📍 ${escapeHtml(p.direccion)}${p.domi ? ` • 🛵 ${escapeHtml(p.domi)}` : ''}
          </p>
        </div>
        <div class="font-black text-[#a7e068] text-sm sm:text-base">${formatMoney(p.valor)}</div>
      </div>
    `;
  }).join('');
}

// =========================================================================
// CANCELACIÓN DE PEDIDOS CON OBSERVACIÓN
// =========================================================================
function abrirModalCancelarPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;
  if (pedido.estado === 'Entregado' || pedido.estado === 'Cancelado') {
    mostrarToast('⚠️ Solo puedes cancelar pedidos pendientes o en reparto.', 'warning');
    return;
  }

  state.pedidoPendienteCancelarId = pedido.id;
  dom.cancelOrderIdLabel.textContent = `#${pedido.id}`;
  dom.cancelOrderClientLabel.textContent = `${pedido.cliente} • ${pedido.totalPasteles} pasteles (${formatMoney(pedido.valor)})`;
  dom.cancelOrderReason.value = '';
  setModalVisible('cancelOrderModal', true);
  setTimeout(() => dom.cancelOrderReason.focus(), 50);
}

function cerrarModalCancelarPedido() {
  state.pedidoPendienteCancelarId = null;
  if (dom.cancelOrderReason) dom.cancelOrderReason.value = '';
  setModalVisible('cancelOrderModal', false);
}

function confirmarCancelacionPedido() {
  if (!state.pedidoPendienteCancelarId) return;
  const motivo = dom.cancelOrderReason.value.trim();
  if (!motivo) {
    mostrarToast('⚠️ Debes escribir una observación o motivo para cancelar el pedido.', 'warning');
    dom.cancelOrderReason.focus();
    return;
  }

  const pedido = state.pedidos.find((p) => p.id === state.pedidoPendienteCancelarId);
  if (pedido && pedido.estado !== 'Entregado' && pedido.estado !== 'Cancelado') {
    pedido.estado = 'Cancelado';
    pedido.listoEnCocina = false;
    pedido.domi = '';
    pedido.motivoCancelacion = motivo;

    SABORES.forEach((sabor) => {
      state.inventario[sabor] += nonNegInt(pedido[sabor]);
    });

    if (state.ultimoPedidoListoId === pedido.id) {
      state.ultimoPedidoListoId = null;
    }

    guardarHistorialLocal();
    actualizarBarraInventario();
    actualizarTodasLasVistas();
    verificarVentaTotal();
    mostrarToast(`🚫 Pedido ${pedido.id} cancelado. Pasteles devueltos al inventario.`, 'info');
  }

  cerrarModalCancelarPedido();
}

// =========================================================================
// VISTA 1: COCINA / ALISTAMIENTO (COLA FIFO + BOTÓN IMPRIMIR TICKET)
// =========================================================================
function renderizarCocina() {
  const enCola = state.pedidos.filter((p) => p.estado === 'Pendiente' && !p.listoEnCocina);
  const listos = state.pedidos.filter((p) => p.estado === 'Pendiente' && p.listoEnCocina);
  const enReparto = state.pedidos.filter((p) => p.estado === 'En reparto');
  const entregados = state.pedidos.filter((p) => p.estado === 'Entregado');

  dom.countCola.textContent = enCola.length;
  dom.countListos.textContent = listos.length;
  dom.countReparto.textContent = enReparto.length;
  dom.countEntregados.textContent = entregados.length;

  const stage = dom.kitchenStage;
  if (!stage) return;

  const ultimoListo = state.ultimoPedidoListoId
    ? state.pedidos.find((p) => p.id === state.ultimoPedidoListoId && p.estado !== 'Cancelado')
    : null;

  const botonImprimirUltimo = ultimoListo
    ? `
      <div class="mt-5 pt-4 border-t border-[#284715]/80 flex flex-col items-center gap-2">
        <span class="text-xs text-[#b8c4ab]">Último pedido listo: <strong class="text-[#e5c100]">${escapeHtml(ultimoListo.cliente)}</strong></span>
        <button type="button" data-action="print-ticket" data-order-id="${ultimoListo.id}" class="candelaria-btn-secondary hover:border-[#e5c100] font-extrabold py-2.5 px-4 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-2">
          <i class="bi bi-printer-fill text-[#e5c100]"></i>
          <span>Imprimir Ticket de Comanda</span>
        </button>
      </div>
    `
    : '';

  if (enCola.length === 0) {
    state.pedidoEnPantallaId = null;
    stage.className = 'kitchen-stage kitchen-stage--idle rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';
    stage.innerHTML = `
      <span class="text-5xl mb-3">✅</span>
      <h2 class="text-2xl sm:text-3xl font-black text-[#f4f4e6]">Sin pedidos pendientes por alistar</h2>
      <p class="text-[#c4d0b8] mt-2 max-w-md text-sm sm:text-base">
        Cuando ingrese un nuevo registro en la tabla de Sheets o en Nuevo Pedido, sonará el timbre y se dictará en voz alta automáticamente.
      </p>
      ${botonImprimirUltimo}
    `;
    return;
  }

  const actual = enCola[0];
  stage.className = 'kitchen-stage kitchen-stage--active rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';

  const tarjetasSabores = [
    actual.pollo > 0 ? `<div class="candelaria-surface border-2 border-[#e5c100]/55 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5c100] block">${actual.pollo}</span><span class="text-sm font-extrabold text-[#f4f4e6] mt-1 block">🐔 Pollo</span></div>` : '',
    actual.cerdo > 0 ? `<div class="candelaria-surface border-2 border-[#e5c100]/55 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5c100] block">${actual.cerdo}</span><span class="text-sm font-extrabold text-[#f4f4e6] mt-1 block">🐷 Cerdo</span></div>` : '',
    actual.mixto > 0 ? `<div class="candelaria-surface border-2 border-[#e5c100]/55 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5c100] block">${actual.mixto}</span><span class="text-sm font-extrabold text-[#f4f4e6] mt-1 block">🍖🍗 Mixto</span></div>` : ''
  ].join('');

  stage.innerHTML = `
    <div class="flex flex-wrap items-center justify-center gap-2 mb-3">
      <span class="candelaria-btn-primary text-xs sm:text-sm font-black px-3.5 py-1 rounded-full uppercase tracking-wide">
        Orden #${escapeHtml(actual.id)}
      </span>
      <span class="candelaria-btn-secondary text-xs font-bold px-3 py-1 rounded-full">
        🕒 ${escapeHtml(actual.fecha)}
      </span>
      ${enCola.length > 1 ? `<span class="bg-sky-500/20 text-sky-200 border border-sky-400/40 text-xs font-bold px-3 py-1 rounded-full">+${enCola.length - 1} en espera</span>` : ''}
    </div>

    <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight">${escapeHtml(actual.cliente)}</h1>
    <p class="text-[#c4d0b8] text-sm sm:text-base mt-1">📍 ${escapeHtml(actual.direccion)} • 📞 ${escapeHtml(actual.telefono)}</p>

    <div class="flex flex-wrap justify-center gap-4 my-6">
      ${tarjetasSabores}
    </div>

    ${actual.obs ? `<div class="bg-[#e5c100]/15 border border-[#e5c100]/45 text-[#fef08a] px-4 py-2.5 rounded-xl text-sm font-bold mb-5 max-w-lg">⚠️ Nota: ${escapeHtml(actual.obs)}</div>` : ''}

    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-md">
      <button type="button" data-action="repeat-voice" class="candelaria-btn-secondary font-bold py-4 px-5 rounded-2xl text-base transition cursor-pointer">
        <i class="bi bi-volume-up-fill mr-1"></i> Repetir Voz
      </button>
      <button type="button" data-action="mark-ready" data-order-id="${actual.id}" class="flex-1 bg-[#5b8c2a] hover:bg-[#6ba333] active:scale-[0.98] text-[#f4f4e6] font-black py-4 px-6 rounded-2xl text-lg transition shadow-lg cursor-pointer">
        <i class="bi bi-check-lg mr-1"></i> LISTO (Espacio)
      </button>
    </div>
    <p class="text-xs text-[#9cb08c] mt-3">Oprime la tecla <strong>Espacio</strong> o el botón verde para marcar LISTO y habilitar el ticket</p>
    ${botonImprimirUltimo}
  `;

  if (state.pedidoEnPantallaId !== actual.id) {
    state.pedidoEnPantallaId = actual.id;
    anunciarPedidoEnVozAlta(actual);
  }
}

function marcarPedidoListo(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (pedido && pedido.estado !== 'Cancelado' && !pedido.listoEnCocina) {
    pedido.listoEnCocina = true;
    state.ultimoPedidoListoId = pedido.id;
    guardarHistorialLocal();
    mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO.`, 'success', 2500);
    actualizarTodasLasVistas();
  }
}

// =========================================================================
// VISTA 3: DOMICILIARIO (CON SELECTOR PAGADO / DEBE AL ENTREGAR)
// =========================================================================
function seleccionarDomiciliario(nombre) {
  state.domiciliarioActivo = nombre;
  dom.driverLogin.classList.add('hidden');
  dom.driverPanel.classList.remove('hidden');
  dom.driverNameTitle.textContent = nombre;
  const misRepartos = state.pedidos.filter((p) => p.domi === nombre && p.estado === 'En reparto');
  cambiarSubVistaDomi(misRepartos.length > 0 ? 'reparto' : 'disponibles');
  renderizarDomiciliario();
}

function cambiarSubVistaDomi(subvista) {
  state.subVistaDomiActual = subvista;
  const esReparto = subvista === 'reparto';

  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', esReparto);

  dom.tabDomiReparto.className = esReparto
    ? 'bg-[#5b8c2a] text-[#f4f4e6] font-extrabold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'candelaria-btn-secondary font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';

  dom.tabDomiDisponibles.className = !esReparto
    ? 'candelaria-btn-primary font-extrabold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'candelaria-btn-secondary font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';
}

function solicitarCambioDomi() {
  dom.confirmCurrentDriver.textContent = state.domiciliarioActivo || '';
  setModalVisible('confirmDriverModal', true);
}

function cerrarModalConfirmacionDomi() {
  setModalVisible('confirmDriverModal', false);
}

function confirmarCambioDomi() {
  cerrarModalConfirmacionDomi();
  state.domiciliarioActivo = null;
  dom.driverPanel.classList.add('hidden');
  dom.driverLogin.classList.remove('hidden');
  renderizarDomiciliario();
}

function tomarPedidoParaReparto(id) {
  if (!state.domiciliarioActivo) return;
  const pedido = state.pedidos.find((p) => p.id === id);
  if (pedido && pedido.estado === 'Pendiente' && !pedido.domi) {
    pedido.domi = state.domiciliarioActivo;
    pedido.estado = 'En reparto';
    guardarHistorialLocal();
    mostrarToast(`🛵 Pedido ${pedido.id} asignado a ${state.domiciliarioActivo}.`, 'success');
    actualizarTodasLasVistas();
  }
}

function solicitarDevolverACola(id) {
  state.pedidoPendienteDevolverId = id;
  dom.confirmReturnOrderId.textContent = `#${id}`;
  setModalVisible('confirmReturnQueueModal', true);
}

function cerrarModalDevolverCola() {
  state.pedidoPendienteDevolverId = null;
  setModalVisible('confirmReturnQueueModal', false);
}

function confirmarDevolverACola() {
  if (!state.pedidoPendienteDevolverId) return;
  const pedido = state.pedidos.find((p) => p.id === state.pedidoPendienteDevolverId);
  if (pedido) {
    pedido.domi = '';
    pedido.estado = 'Pendiente';
    pedido.listoEnCocina = false;
    guardarHistorialLocal();
    mostrarToast(`↩️ Pedido ${pedido.id} devuelto a la cola.`, 'warning');
  }
  cerrarModalDevolverCola();
  actualizarTodasLasVistas();
}

function marcarPedidoEntregado(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;

  const selectPago = document.getElementById(`pagoDomi-${id}`);
  const selectEstadoCompra = document.getElementById(`estadoCompraDomi-${id}`);

  if (selectPago && selectPago.value) {
    pedido.medioPago = selectPago.value;
  }
  if (selectEstadoCompra && selectEstadoCompra.value) {
    pedido.estadoCompra = selectEstadoCompra.value;
  }

  pedido.estado = 'Entregado';
  guardarHistorialLocal();
  mostrarToast(`✅ Pedido ${pedido.id} ENTREGADO • ${pedido.estadoCompra} (${pedido.medioPago}).`, 'success');
  actualizarTodasLasVistas();
}

function renderizarDomiciliario() {
  REPARTIDORES.forEach((nombre) => {
    const badge = document.getElementById(`badge${nombre}`);
    if (badge) {
      const enReparto = state.pedidos.filter((p) => p.domi === nombre && p.estado === 'En reparto').length;
      badge.textContent = `${enReparto} en reparto`;
    }
  });

  if (!state.domiciliarioActivo) return;

  const misPedidos = state.pedidos.filter((p) => p.domi === state.domiciliarioActivo && p.estado === 'En reparto');
  const disponibles = state.pedidos.filter((p) => p.estado === 'Pendiente' && !p.domi);

  dom.countMisRepartos.textContent = misPedidos.length;
  dom.countDisponiblesReparto.textContent = disponibles.length;

  if (misPedidos.length === 0) {
    dom.driverActiveOrdersList.innerHTML = `
      <div class="candelaria-surface rounded-2xl p-8 text-center">
        <p class="text-[#f4f4e6] font-bold">No tienes pedidos asignados en reparto.</p>
        <p class="text-xs text-[#b8c4ab] mt-1">Ve a la pestaña <strong>Disponibles para Tomar</strong> para seleccionar domicilios.</p>
      </div>
    `;
  } else {
    dom.driverActiveOrdersList.innerHTML = misPedidos.map((p) => {
      const telLimpio = p.telefono.replace(/\D/g, '');
      const telWhatsApp = telLimpio.startsWith('57') ? telLimpio : `57${telLimpio}`;
      const msgWa = encodeURIComponent(`Hola ${p.cliente}, soy ${state.domiciliarioActivo} de Candelaria Sabor y Sazón. Voy en camino con tu pedido #${p.id} hacia ${p.direccion}.`);

      return `
        <div class="candelaria-card border-2 border-[#e5c100]/55 rounded-2xl p-5 shadow-lg space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2">
                <span class="candelaria-btn-primary text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
                <span class="text-xs font-bold ${p.listoEnCocina ? 'text-[#a7e068]' : 'text-[#e5c100]'}">
                  ${p.listoEnCocina ? '✅ Listo en cocina' : '⏳ Alistando en cocina'}
                </span>
              </div>
              <h3 class="text-xl font-black text-white mt-1">${escapeHtml(p.cliente)}</h3>
              <p class="text-sm text-[#d7decb]">📍 ${escapeHtml(p.direccion)}</p>
            </div>
            <div class="text-right">
              <span class="text-xs text-[#b8c4ab] block">Valor Pedido</span>
              <span class="text-2xl font-black text-[#a7e068]">${formatMoney(p.valor)}</span>
              <span class="text-xs font-bold block ${p.estadoCompra === 'Pagado' ? 'text-[#a7e068]' : 'text-[#e5c100]'}">${escapeHtml(p.estadoCompra)}</span>
            </div>
          </div>

          <div class="candelaria-surface rounded-xl p-3 text-sm flex flex-wrap gap-3 font-bold text-[#f4f4e6]">
            ${p.pollo > 0 ? `<span>🐔 ${p.pollo} Pollo</span>` : ''}
            ${p.cerdo > 0 ? `<span>🐷 ${p.cerdo} Cerdo</span>` : ''}
            ${p.mixto > 0 ? `<span>🍖🍗 ${p.mixto} Mixto</span>` : ''}
            ${p.domicilioValor > 0 ? `<span class="text-[#b8c4ab]">(Domi: ${formatMoney(p.domicilioValor)})</span>` : ''}
          </div>

          ${p.obs ? `<p class="text-xs bg-[#e5c100]/15 border border-[#e5c100]/40 text-[#fef08a] px-3 py-2 rounded-lg">⚠️ ${escapeHtml(p.obs)}</p>` : ''}

          <div class="grid grid-cols-2 gap-2.5">
            <a href="tel:${telLimpio}" class="candelaria-btn-secondary font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <i class="bi bi-telephone-fill"></i> <span>Llamar (${escapeHtml(p.telefono)})</span>
            </a>
            <a href="https://wa.me/${telWhatsApp}?text=${msgWa}" target="_blank" rel="noopener noreferrer" class="bg-[#4e7a27]/35 hover:bg-[#4e7a27]/50 border border-[#6f9b32]/60 text-[#dff5c7] font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <i class="bi bi-whatsapp"></i> <span>WhatsApp</span>
            </a>
          </div>

          <div class="pt-3 border-t border-[#2b4d16]/80 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <button type="button" data-action="request-return-queue" data-order-id="${p.id}" class="candelaria-btn-secondary hover:bg-red-950/70 hover:text-red-300 font-bold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
              <i class="bi bi-arrow-counterclockwise mr-1"></i> Quitar y poner en cola
            </button>

            <div class="flex flex-wrap items-center gap-2">
              <select id="pagoDomi-${p.id}" aria-label="Medio de pago al entregar" class="candelaria-input rounded-xl px-3 py-2.5 text-sm font-bold focus:outline-none">
                <option value="Efectivo" ${p.medioPago === 'Efectivo' ? 'selected' : ''}>💵 Efectivo</option>
                <option value="Transferencia" ${p.medioPago === 'Transferencia' ? 'selected' : ''}>🏦 Transferencia</option>
              </select>

              <select id="estadoCompraDomi-${p.id}" aria-label="Estado de pago al entregar" class="candelaria-input rounded-xl px-3 py-2.5 text-sm font-bold focus:outline-none">
                <option value="Pagado" ${p.estadoCompra === 'Pagado' ? 'selected' : ''}>✅ Pagado</option>
                <option value="Debe" ${p.estadoCompra === 'Debe' ? 'selected' : ''}>⏳ Debe</option>
              </select>

              <button type="button" data-action="mark-delivered" data-order-id="${p.id}" class="bg-[#5b8c2a] hover:bg-[#6ba333] text-[#f4f4e6] font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer">
                <i class="bi bi-check-lg mr-1"></i> Entregado
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  if (disponibles.length === 0) {
    dom.driverAvailableOrdersList.innerHTML = `
      <div class="candelaria-surface rounded-2xl p-8 text-center">
        <p class="text-[#f4f4e6] font-bold">No hay pedidos disponibles sin asignar en este momento.</p>
      </div>
    `;
  } else {
    dom.driverAvailableOrdersList.innerHTML = disponibles.map((p) => `
      <div class="candelaria-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="bg-[#e5c100]/15 text-[#e5c100] border border-[#e5c100]/40 text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
            <span class="text-xs font-bold ${p.listoEnCocina ? 'text-[#a7e068]' : 'text-sky-300'}">
              ${p.listoEnCocina ? '✅ Listo para llevar' : '⏳ En cocina'}
            </span>
          </div>
          <h3 class="text-lg font-black text-white">${escapeHtml(p.cliente)}</h3>
          <p class="text-sm text-[#d7decb]">📍 ${escapeHtml(p.direccion)}</p>
          <p class="text-xs font-bold text-[#b8c4ab]">
            ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Total: <span class="text-[#a7e068]">${formatMoney(p.valor)}</span> (${escapeHtml(p.medioPago)} • ${escapeHtml(p.estadoCompra)})
          </p>
        </div>
        <button type="button" data-action="take-order" data-order-id="${p.id}" class="candelaria-btn-primary font-black py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
          <i class="bi bi-truck mr-1"></i> Tomar Pedido
        </button>
      </div>
    `).join('');
  }
}

// =========================================================================
// VISTA 4: HISTORIAL Y TABLA GOOGLE SHEETS (BUSCADOR + CANCELACIÓN)
// =========================================================================
function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;

  dom.historyFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
  const termino = (state.busquedaHistorial || '').trim().toLowerCase();

  const pedidosVisibles = obtenerPedidosFiltrados().filter((p) => {
    if (!termino) return true;
    const textoBuscable = [
      p.id, p.fecha, p.cliente, p.domi, p.direccion, p.telefono,
      p.estado, p.medioPago, p.estadoCompra, p.obs, p.motivoCancelacion
    ].join(' ').toLowerCase();
    return textoBuscable.includes(termino);
  });

  if (pedidosVisibles.length === 0) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="16" class="py-8 text-center text-[#b8c4ab] font-semibold">
          No hay registros que coincidan con el filtro o la búsqueda.
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = pedidosVisibles.map((p) => {
    const estadoClase = obtenerClaseEstadoPedido(p.estado);
    const compraClase = p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe';

    const textoObs = p.estado === 'Cancelado'
      ? `Cancelado: ${p.motivoCancelacion || '-'}`
      : (p.obs || '-');

    const puedeCancelar = p.estado !== 'Entregado' && p.estado !== 'Cancelado';
    const botonCancelar = puedeCancelar
      ? `<button type="button" data-action="open-cancel-order" data-order-id="${p.id}" class="bg-red-950/85 hover:bg-red-800 text-red-200 border border-red-500/40 font-bold px-2.5 py-1 rounded-lg text-[11px] transition cursor-pointer">
           Cancelar
         </button>`
      : `<span class="text-[#7c8c6e]">-</span>`;

    return `
      <tr class="hover:bg-[#1c3b13]/55 transition ${p.estado === 'Cancelado' ? 'opacity-70' : ''}">
        <td class="py-2.5 px-3 font-black text-[#e5c100]">${escapeHtml(p.id)}</td>
        <td class="py-2.5 px-3 text-[#d7decb]">${escapeHtml(p.fecha)}</td>
        <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(p.cliente)}</td>
        <td class="py-2.5 px-3 font-bold text-[#fde047]">${escapeHtml(p.domi || '-')}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.cerdo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.pollo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.mixto}</td>
        <td class="py-2.5 px-3 text-center font-black text-[#e5c100]">${p.totalPasteles}</td>
        <td class="py-2.5 px-3 text-[#d7decb]">${escapeHtml(p.direccion)}</td>
        <td class="py-2.5 px-3 text-[#d7decb]">${escapeHtml(p.telefono)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${estadoClase}">${escapeHtml(p.estado)}</span></td>
        <td class="py-2.5 px-3 font-black text-[#a7e068]">${formatMoney(p.valor)}</td>
        <td class="py-2.5 px-3 font-semibold text-[#f4f4e6]">${escapeHtml(p.medioPago)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${compraClase}">${escapeHtml(p.estadoCompra)}</span></td>
        <td class="py-2.5 px-3 ${p.estado === 'Cancelado' ? 'text-red-300 font-semibold' : 'text-[#b8c4ab]'}">${escapeHtml(textoObs)}</td>
        <td class="py-2.5 px-3 text-center">${botonCancelar}</td>
      </tr>
    `;
  }).join('');
}

// =========================================================================
// VISTA 5: BALANCE FINANCIERO, ESTADO DE RESULTADOS Y CUADRE DE CAJA
// =========================================================================
function sumarRecaudo(listaPedidos, medioPago, estadoCompra) {
  return pedidosValidos(listaPedidos)
    .filter((p) => p.medioPago === medioPago && p.estadoCompra === estadoCompra)
    .reduce((acc, p) => acc + p.valor, 0);
}

function calcularMetricasBalance(listaPedidos) {
  const validos = pedidosValidos(listaPedidos);
  const vendidos = totalPastelesVendidos(validos);
  const ventasPasteles = vendidos * PRECIO_PASTEL;
  const totalDomicilios = validos.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const utilidadBrutaPasteles = ventasPasteles - state.costoProduccionDia;
  const resultadoNetoOperativo = utilidadBrutaPasteles + totalDomicilios;
  const totalGeneral = ventasPasteles + totalDomicilios;
  const minimo = minimoPastelesEquilibrio();
  const totalEfectivo = sumarRecaudo(validos, 'Efectivo', 'Pagado');
  const totalTransferencia = sumarRecaudo(validos, 'Transferencia', 'Pagado');
  const totalDebe = validos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.valor, 0);

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = state.basesDomiciliarios[nombre] || 0;
    const pedidosDomi = validos.filter((p) => p.domi === nombre);
    const entregadosDomi = pedidosDomi.filter((p) => p.estado === 'Entregado');
    const enRutaDomi = pedidosDomi.filter((p) => p.estado === 'En reparto');
    const efectivoCobrado = sumarRecaudo(entregadosDomi, 'Efectivo', 'Pagado');
    const transferenciaCobrada = sumarRecaudo(entregadosDomi, 'Transferencia', 'Pagado');
    return {
      nombre,
      baseInicial,
      entregadosCount: entregadosDomi.length,
      enRutaCount: enRutaDomi.length,
      efectivoCobrado,
      transferenciaCobrada,
      totalEfectivoEntregar: baseInicial + efectivoCobrado
    };
  });

  return {
    vendidos,
    ventasPasteles,
    totalDomicilios,
    utilidadBrutaPasteles,
    resultadoNetoOperativo,
    totalGeneral,
    minimo,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    cuadresDomi
  };
}

function renderizarEstadoResultados(m) {
  if (!dom.estadoResultadosBody) return;

  const formatoConSigno = (monto, esNegativo = false) => {
    const absFmt = formatMoney(Math.abs(monto));
    if (esNegativo) return `- ${absFmt}`;
    return monto < 0 ? `- ${absFmt}` : absFmt;
  };

  dom.estadoResultadosBody.innerHTML = `
    <div class="flex justify-between items-center py-1 text-[#f4f4e6]">
      <span>Ingresos por Ventas de Pasteles (${m.vendidos} × ${formatMoney(PRECIO_PASTEL)})</span>
      <span class="font-extrabold">${formatMoney(m.ventasPasteles)}</span>
    </div>

    <div class="flex justify-between items-center py-1 text-red-300">
      <span>(-) Costo Total de Producción del Día</span>
      <span class="font-extrabold">${formatoConSigno(state.costoProduccionDia, true)}</span>
    </div>

    <div class="flex justify-between items-center py-2 px-3 rounded-xl bg-[#12260d] border border-[#284715]">
      <span class="font-extrabold text-[#e5c100]">(=) Utilidad / Pérdida Bruta en Pasteles</span>
      <span class="font-black ${m.utilidadBrutaPasteles >= 0 ? 'text-[#a7e068]' : 'text-red-300'}">${formatoConSigno(m.utilidadBrutaPasteles)}</span>
    </div>

    <div class="flex justify-between items-center py-1 text-[#c4d0b8]">
      <span>(+) Ingresos por Domicilios</span>
      <span class="font-extrabold text-[#f4f4e6]">+ ${formatMoney(m.totalDomicilios)}</span>
    </div>

    <div class="flex justify-between items-center pt-2.5 border-t border-[#2b4d16]">
      <span class="text-base font-black text-white">(=) Resultado Neto Operativo</span>
      <span class="text-lg font-black ${m.resultadoNetoOperativo >= 0 ? 'text-[#a7e068]' : 'text-red-300'}">${formatoConSigno(m.resultadoNetoOperativo)}</span>
    </div>
  `;
}

function renderizarBalance() {
  if (!dom.balVentasPasteles) return;

  const listaActiva = obtenerPedidosFiltrados();
  const m = calcularMetricasBalance(listaActiva);

  const etiquetaScope =
    state.filtroHistorialModo === 'todo' ? 'Todo el historial acumulado' :
    state.filtroHistorialModo === 'fecha' ? `Fecha filtrada: ${obtenerFechaFormateada(state.filtroHistorialFecha)}` :
    `Jornada de hoy (${obtenerFechaFormateada(obtenerFechaHoyISO())})`;

  dom.balScopeSubtitle.textContent = `${etiquetaScope} • Cruce en tiempo real de ventas, costos, efectivo y transferencias.`;

  dom.balVentasPasteles.textContent = formatMoney(m.ventasPasteles);
  dom.balDetallePasteles.textContent = `${m.vendidos} pasteles × ${formatMoney(PRECIO_PASTEL)}`;

  dom.balCostoProduccion.textContent = formatMoney(state.costoProduccionDia);
  dom.balPuntoEquilibrioInfo.textContent = `Meta equilibrio: ${m.minimo} pasteles`;

  dom.balUtilidadNeta.textContent = `${m.utilidadBrutaPasteles < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadBrutaPasteles))}`;
  if (m.utilidadBrutaPasteles >= 0) {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-[#a7e068] mt-1 block';
    dom.balCardUtilidad.className = 'candelaria-surface border-2 border-[#a7e068]/70 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-[#c7f08c] mt-1 block';
    dom.balEstadoUtilidad.textContent = '✅ Costos cubiertos • En ganancia';
  } else {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-[#e5c100] mt-1 block';
    dom.balCardUtilidad.className = 'candelaria-surface border-2 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-[#e5c100] mt-1 block';
    dom.balEstadoUtilidad.textContent = `Faltan ${Math.max(0, m.minimo - m.vendidos)} pasteles para cubrir costo`;
  }

  dom.balTotalGeneral.textContent = formatMoney(m.totalGeneral);
  dom.balTotalDomicilios.textContent = `Incluye ${formatMoney(m.totalDomicilios)} de domicilios`;

  renderizarEstadoResultados(m);

  dom.balTotalEfectivo.textContent = formatMoney(m.totalEfectivo);
  dom.balTotalTransferencia.textContent = formatMoney(m.totalTransferencia);
  dom.balTotalDebe.textContent = formatMoney(m.totalDebe);

  dom.balDriversGrid.innerHTML = m.cuadresDomi.map((d) => `
    <div class="candelaria-surface rounded-2xl p-5 space-y-3">
      <div class="flex items-center justify-between border-b border-[#2b4d16]/80 pb-3">
        <div class="flex items-center gap-2.5">
          <span class="text-2xl">${d.nombre === 'Mateo' ? '🧢' : '🪖'}</span>
          <div>
            <h4 class="text-lg font-black text-white">${d.nombre}</h4>
            <span class="text-xs text-[#b8c4ab]">${d.entregadosCount} entregados • ${d.enRutaCount} en ruta</span>
          </div>
        </div>
        <span class="candelaria-btn-secondary text-[#e5c100] text-xs font-bold px-3 py-1 rounded-full">
          Base: ${formatMoney(d.baseInicial)}
        </span>
      </div>

      <div class="space-y-2 text-sm">
        <div class="flex justify-between text-[#d7decb]">
          <span>Base inicial entregada:</span>
          <span class="font-bold">${formatMoney(d.baseInicial)}</span>
        </div>
        <div class="flex justify-between text-[#c7f08c]">
          <span>+ Cobrado en Efectivo:</span>
          <span class="font-bold">${formatMoney(d.efectivoCobrado)}</span>
        </div>
        <div class="flex justify-between text-sky-300">
          <span>Cobrado por Transferencia:</span>
          <span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span>
        </div>
        <div class="pt-2 border-t border-[#2b4d16]/80 flex justify-between items-center">
          <span class="font-extrabold text-[#f4f4e6]">💵 Total Efectivo a Entregar en Caja:</span>
          <span class="text-lg font-black text-[#a7e068]">${formatMoney(d.totalEfectivoEntregar)}</span>
        </div>
      </div>
    </div>
  `).join('');
}

// =========================================================================
// EXPORTACIÓN A EXCEL (.XLSX) CON PEDIDOS, BALANCE Y CUADRE DE CAJA
// =========================================================================
function exportarReporteExcel() {
  if (typeof XLSX === 'undefined') {
    mostrarToast('❌ No se pudo cargar la librería de Excel. Verifica tu conexión.', 'error');
    return;
  }

  const lista = obtenerPedidosFiltrados();
  const m = calcularMetricasBalance(lista);
  const libro = XLSX.utils.book_new();

  const filasPedidos = lista.map((p) => ({
    ID: p.id,
    'FECHA PEDIDO': p.fecha,
    CLIENTE: p.cliente,
    DOMICILIARIO: p.domi || '-',
    CERDO: p.cerdo,
    POLLO: p.pollo,
    MIXTO: p.mixto,
    'TOTAL PASTELES': p.totalPasteles,
    DIRECCION: p.direccion,
    TELEFONO: p.telefono,
    'ESTADO PEDIDO': p.estado,
    'VALOR TOTAL': p.valor,
    'VALOR DOMICILIO': p.domicilioValor || 0,
    'MEDIO DE PAGO': p.medioPago,
    'ESTADO COMPRA': p.estadoCompra,
    OBSERVACION: p.obs || '-',
    'MOTIVO CANCELACION': p.motivoCancelacion || '-'
  }));

  const filasBalance = [
    { Concepto: 'Ingresos por Ventas de Pasteles', Valor: m.ventasPasteles, Detalle: `${m.vendidos} pasteles a ${formatMoney(PRECIO_PASTEL)}` },
    { Concepto: 'Costo de Producción', Valor: -state.costoProduccionDia, Detalle: `Meta equilibrio: ${m.minimo} pasteles` },
    { Concepto: 'Utilidad / Pérdida Bruta en Pasteles', Valor: m.utilidadBrutaPasteles, Detalle: m.utilidadBrutaPasteles >= 0 ? 'Costos cubiertos' : 'Pendiente cubrir costo' },
    { Concepto: 'Ingresos por Domicilios', Valor: m.totalDomicilios, Detalle: 'Suma de valores de envío' },
    { Concepto: 'Resultado Neto Operativo', Valor: m.resultadoNetoOperativo, Detalle: 'Utilidad bruta pasteles + domicilios' },
    { Concepto: 'Total Recaudado General', Valor: m.totalGeneral, Detalle: 'Pasteles + Domicilios (excluye cancelados)' },
    { Concepto: 'Ventas en Efectivo (Pagado)', Valor: m.totalEfectivo, Detalle: 'Pagos confirmados en efectivo' },
    { Concepto: 'Ventas por Transferencia (Pagado)', Valor: m.totalTransferencia, Detalle: 'Pagos confirmados por transferencia' },
    { Concepto: 'Pendiente por Cobrar (Debe)', Valor: m.totalDebe, Detalle: 'Pedidos entregados/activos con estado Debe' }
  ];

  const filasCuadre = m.cuadresDomi.map((d) => ({
    DOMICILIARIO: d.nombre,
    'BASE INICIAL': d.baseInicial,
    'ENTREGADOS': d.entregadosCount,
    'EN RUTA': d.enRutaCount,
    'COBRADO EFECTIVO': d.efectivoCobrado,
    'COBRADO TRANSFERENCIA': d.transferenciaCobrada,
    'TOTAL EFECTIVO A ENTREGAR EN CAJA': d.totalEfectivoEntregar
  }));

  const hojaPedidos = XLSX.utils.json_to_sheet(
    filasPedidos.length > 0 ? filasPedidos : [{ ID: '', CLIENTE: 'Sin registros en el filtro seleccionado' }]
  );
  const hojaBalance = XLSX.utils.json_to_sheet(filasBalance);
  const hojaCuadre = XLSX.utils.json_to_sheet(filasCuadre);

  XLSX.utils.book_append_sheet(libro, hojaPedidos, 'Pedidos');
  XLSX.utils.book_append_sheet(libro, hojaBalance, 'Estado y Balance');
  XLSX.utils.book_append_sheet(libro, hojaCuadre, 'Cuadre Domiciliarios');

  const fechaArchivo = extraerPartesFecha(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `CentralCandess_Reporte_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con Pedidos, Estado de Resultados y Cuadres.', 'success');
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
  renderizarListaRapidaPedidos();
  renderizarDomiciliario();
  renderizarTablaSheets();
  renderizarBalance();
}

// =========================================================================
// DELEGACIÓN DE EVENTOS Y ATAJOS DE TECLADO
// =========================================================================
function registrarEventos() {
  dom.loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    iniciarSesionUsuario();
  });

  dom.orderForm.addEventListener('submit', (e) => {
    e.preventDefault();
    registrarPedidoManual();
  });

  if (dom.voiceSelect) {
    dom.voiceSelect.addEventListener('change', (e) => cambiarVozSeleccionada(e.target.value));
  }

  if (dom.voiceSpeedSelect) {
    dom.voiceSpeedSelect.addEventListener('change', (e) => cambiarVelocidadVoz(e.target.value));
  }

  if (dom.sidebarBackdrop) {
    dom.sidebarBackdrop.addEventListener('click', cerrarSidebarMovil);
  }

  if (dom.sheetsSearchInput) {
    dom.sheetsSearchInput.addEventListener('input', (e) => {
      state.busquedaHistorial = e.target.value;
      renderizarTablaSheets();
    });
  }

  window.addEventListener('resize', () => {
    sincronizarImagenToggleSidebar();
    if (window.innerWidth >= 1024 && state.mobileSidebarAbierto) {
      state.mobileSidebarAbierto = false;
      aplicarEstadoSidebar();
    }
  });

  document.querySelectorAll('.qty-input').forEach((input) => {
    input.addEventListener('input', recalcularTotalForm);
  });

  dom.valorDomicilio.addEventListener('input', recalcularTotalForm);

  dom.historyFilterMode.addEventListener('change', (e) => {
    state.filtroHistorialModo = e.target.value;
    actualizarTodasLasVistas();
  });

  dom.historyFilterDate.addEventListener('change', (e) => {
    state.filtroHistorialFecha = e.target.value || obtenerFechaHoyISO();
    actualizarTodasLasVistas();
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => cambiarVista(btn.getAttribute('data-view')));
  });

  document.addEventListener('click', (e) => {
    const qtyBtn = e.target.closest('[data-qty-target]');
    if (qtyBtn) {
      cambiarCantidad(qtyBtn.getAttribute('data-qty-target'), Number(qtyBtn.getAttribute('data-qty-delta')));
      return;
    }

    const driverBtn = e.target.closest('[data-driver]');
    if (driverBtn) {
      seleccionarDomiciliario(driverBtn.getAttribute('data-driver'));
      return;
    }

    const domiTabBtn = e.target.closest('[data-domi-tab]');
    if (domiTabBtn) {
      cambiarSubVistaDomi(domiTabBtn.getAttribute('data-domi-tab'));
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.getAttribute('data-action');
    const orderId = actionBtn.getAttribute('data-order-id');

    switch (action) {
      case 'toggle-sidebar': alternarSidebar(); break;
      case 'preview-voice': probarVozActual(); break;
      case 'request-logout': solicitarSalirRol(); break;
      case 'cancel-logout': cerrarModalSalirRol(); break;
      case 'confirm-logout': confirmarSalirRol(); break;
      case 'close-jornada-modal': cerrarModalJornada(); break;
      case 'save-inventory': solicitarConfirmacionJornada(); break;
      case 'cancel-update-jornada': cancelarConfirmacionJornada(); break;
      case 'confirm-update-jornada': aplicarActualizacionJornada(); break;
      case 'open-cancel-order': abrirModalCancelarPedido(orderId); break;
      case 'close-cancel-order-modal': cerrarModalCancelarPedido(); break;
      case 'confirm-cancel-order': confirmarCancelacionPedido(); break;
      case 'dismiss-sold-out': cerrarAvisoVentaTotal(); break;
      case 'reopen-sold-out': reabrirAvisoVentaTotal(); break;
      case 'restart-production': reiniciarNuevaProduccion(); break;
      case 'open-config': abrirAjusteInventario(); break;
      case 'simulate-sheets': simularRegistroDesdeSheets(); break;
      case 'export-excel': exportarReporteExcel(); break;
      case 'repeat-voice': repetirVozActual(); break;
      case 'print-ticket': imprimirTicketPedido(orderId); break;
      case 'mark-ready': marcarPedidoListo(orderId); break;
      case 'request-driver-change': solicitarCambioDomi(); break;
      case 'cancel-driver-change': cerrarModalConfirmacionDomi(); break;
      case 'confirm-driver-change': confirmarCambioDomi(); break;
      case 'take-order': tomarPedidoParaReparto(orderId); break;
      case 'request-return-queue': solicitarDevolverACola(orderId); break;
      case 'cancel-return-queue': cerrarModalDevolverCola(); break;
      case 'confirm-return-queue': confirmarDevolverACola(); break;
      case 'mark-delivered': marcarPedidoEntregado(orderId); break;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!document.getElementById('cancelOrderModal').classList.contains('hidden')) {
        cerrarModalCancelarPedido();
        return;
      }
      if (!document.getElementById('confirmUpdateJornadaModal').classList.contains('hidden')) {
        cancelarConfirmacionJornada();
        return;
      }
      if (!document.getElementById('invModal').classList.contains('hidden')) {
        cerrarModalJornada();
        return;
      }
      if (state.mobileSidebarAbierto) {
        cerrarSidebarMovil();
        return;
      }
      const soldOutVisible = !document.getElementById('soldOutModal').classList.contains('hidden');
      if (soldOutVisible) {
        cerrarAvisoVentaTotal();
        return;
      }
    }

    if (e.code !== 'Space') return;
    const cocinaVisible = !document.getElementById('view-cocina').classList.contains('hidden');
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const modalesCerrados = [
      'roleSelectModal',
      'confirmLogoutRoleModal',
      'confirmUpdateJornadaModal',
      'cancelOrderModal',
      'invModal',
      'soldOutModal',
      'confirmDriverModal',
      'confirmReturnQueueModal'
    ].every((id) => document.getElementById(id).classList.contains('hidden'));

    if (cocinaVisible && modalesCerrados && state.pedidoEnPantallaId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
      marcarPedidoListo(state.pedidoEnPantallaId);
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  cacheDomElements();
  cargarHistorialLocal();
  aplicarEstadoSidebar();
  if ('speechSynthesis' in window) {
    cargarVoces();
    window.speechSynthesis.onvoiceschanged = cargarVoces;
  }
  establecerFechaHoyPorDefecto();
  registrarEventos();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
});
