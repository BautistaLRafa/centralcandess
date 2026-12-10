// =========================================================================
// CONSTANTES Y ESTADO GLOBAL
// =========================================================================
const PRECIO_PASTEL = 22000;
const SABORES = ['pollo', 'cerdo', 'mixto'];
const REPARTIDORES = ['Mateo', 'Rafael'];
const LOW_STOCK_THRESHOLD = 5;
const STORAGE_KEY = 'pasteles_sistema_historial_v2';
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
    vistasPermitidas: ['jornada', 'cocina', 'pedidos', 'costos', 'balance', 'domiciliario', 'cuadre-domi'],
    vistaInicial: 'balance'
  },
  operacion: {
    clave: 'Pastel',
    nombre: 'Cocina y Pedidos',
    vistasPermitidas: ['cocina', 'pedidos', 'jornada'],
    vistaInicial: 'cocina'
  },
  domiciliario: {
    clave: 'Moto',
    nombre: 'Domicilio',
    vistasPermitidas: ['domiciliario', 'cuadre-domi'],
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
  costoBaseReferencia: 0,
  basesDomiciliarios: { Mateo: 50000, Rafael: 50000 },
  jornadaIniciada: false,
  avisoVentaTotalMostrado: false,
  pedidos: [],
  costos: [],
  secuenciaOrden: 1,
  secuenciaCosto: 1,
  pedidoEnPantallaId: null,
  ultimoPedidoAnunciadoId: null,
  pedidoSeleccionadoId: null,
  pedidoPrioritarioDomiId: null,
  pedidoSeleccionadoDomiId: null,
  pedidoPendienteEditarId: null,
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
// UTILIDADES DE FORMATO, RELOJ, FECHA, HISTORIAL Y DOM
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

function esVistaCocinaActiva() {
  const sec = document.getElementById('view-cocina');
  return Boolean(sec && !sec.classList.contains('hidden'));
}

function actualizarRelojBarraSuperior() {
  const ahora = new Date();
  const dd = String(ahora.getDate()).padStart(2, '0');
  const mm = String(ahora.getMonth() + 1).padStart(2, '0');
  const yyyy = String(ahora.getFullYear());
  const hh = String(ahora.getHours()).padStart(2, '0');
  const min = String(ahora.getMinutes()).padStart(2, '0');
  const seg = String(ahora.getSeconds()).padStart(2, '0');

  if (dom.headerDateDisplay) dom.headerDateDisplay.textContent = `${dd}/${mm}/${yyyy}`;
  if (dom.headerTimeDisplay) dom.headerTimeDisplay.textContent = `${hh}:${min}:${seg}`;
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
  if (dom.costFecha && !dom.costFecha.value) dom.costFecha.value = hoyISO;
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
      costoBaseReferencia: state.costoBaseReferencia,
      basesDomiciliarios: state.basesDomiciliarios,
      jornadaIniciada: state.jornadaIniciada,
      avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
      pedidos: state.pedidos,
      costos: state.costos,
      secuenciaOrden: state.secuenciaOrden,
      secuenciaCosto: state.secuenciaCosto,
      pedidoPrioritarioDomiId: state.pedidoPrioritarioDomiId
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
      if (typeof saved.costoBaseReferencia === 'number') state.costoBaseReferencia = saved.costoBaseReferencia;
      if (saved.basesDomiciliarios) state.basesDomiciliarios = { ...state.basesDomiciliarios, ...saved.basesDomiciliarios };
      if (typeof saved.jornadaIniciada === 'boolean') state.jornadaIniciada = saved.jornadaIniciada;
      if (typeof saved.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = saved.avisoVentaTotalMostrado;
      if (Array.isArray(saved.pedidos)) state.pedidos = saved.pedidos;
      if (Array.isArray(saved.costos)) state.costos = saved.costos;
      if (typeof saved.secuenciaOrden === 'number') state.secuenciaOrden = saved.secuenciaOrden;
      if (typeof saved.secuenciaCosto === 'number') state.secuenciaCosto = saved.secuenciaCosto;
      if (typeof saved.pedidoPrioritarioDomiId === 'string') state.pedidoPrioritarioDomiId = saved.pedidoPrioritarioDomiId;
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
  if (state.filtroHistorialModo === 'todo') return state.pedidos;
  if (state.filtroHistorialModo === 'fecha') {
    const objetivo = state.filtroHistorialFecha || hoyISO;
    return state.pedidos.filter((p) => (p.fechaISO || hoyISO) === objetivo);
  }
  return state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO);
}

function obtenerCostosFiltrados() {
  const hoyISO = obtenerFechaHoyISO();
  if (state.filtroHistorialModo === 'todo') return state.costos;
  if (state.filtroHistorialModo === 'fecha') {
    const objetivo = state.filtroHistorialFecha || hoyISO;
    return state.costos.filter((c) => (c.fechaISO || hoyISO) === objetivo);
  }
  return state.costos.filter((c) => (c.fechaISO || hoyISO) === hoyISO);
}

function obtenerCostoTotalOperativo(listaCostos = obtenerCostosFiltrados()) {
  const costosDetallados = listaCostos.reduce((acc, c) => acc + nonNegInt(c.valor), 0);
  return nonNegInt(state.costoBaseReferencia) + costosDetallados;
}

function cacheDomElements() {
  const ids = [
    'toastContainer', 'sidebarBackdrop', 'appSidebar', 'sidebarToggleImg', 'btnToggleSidebar',
    'headerDateDisplay', 'headerTimeDisplay',
    'voiceSelect', 'voiceSpeedSelect', 'ticketPrintArea',
    'roleSelectModal', 'loginForm', 'loginUser', 'loginPass',
    'confirmLogoutRoleModal', 'confirmCurrentRoleLabel',
    'confirmResetSystemModal',
    'confirmUpdateJornadaModal', 'confirmUpdateJornadaText',
    'cancelOrderModal', 'cancelOrderIdLabel', 'cancelOrderClientLabel', 'cancelOrderReason',
    'editOrderModal', 'editOrderForm', 'editOrderIdLabel', 'editCliNombre', 'editCliTel',
    'editCliDir', 'editCantPollo', 'editCantCerdo', 'editCantMixto', 'editValorDomi',
    'editMedioPago', 'editEstadoCompra', 'editCliObs',
    'soldOutModal', 'soldOutSummary', 'btnSoldOutBanner',
    'confirmDriverModal', 'confirmCurrentDriver', 'confirmReturnQueueModal',
    'confirmReturnOrderId', 'modalTitle', 'modalSubtitle', 'initPollo', 'initCerdo',
    'initMixto', 'initCostoProduccion', 'initBaseMateo', 'initBaseRafael', 'pillPollo', 'pillCerdo',
    'pillMixto', 'stockPollo', 'stockCerdo', 'stockMixto', 'pillEquilibrio', 'iconEquilibrio',
    'textoEquilibrio', 'btnAdminAjustar', 'btnAdminReiniciar', 'mainNav',
    'countCola', 'countListos', 'countReparto', 'countEntregados', 'kitchenStage',
    'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs',
    'selectedOrderCard', 'historyFilterMode', 'historyFilterDate', 'sheetsSearchInput', 'sheetsTableBody',
    'costForm', 'costFecha', 'costCategoria', 'costItem', 'costValor', 'costDescripcion',
    'costosTotalDisplay', 'costsTableBody',
    'balScopeSubtitle', 'balVentasPasteles', 'balDetallePasteles',
    'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad', 'balUtilidadNeta',
    'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios', 'estadoResultadosBody',
    'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe', 'balDriversGrid',
    'driverLogin', 'driverPanel', 'driverNameTitle', 'badgeMateo', 'badgeRafael',
    'tabDomiReparto', 'tabDomiDisponibles', 'countMisRepartos', 'countDisponiblesReparto',
    'driverSubViewReparto', 'driverPriorityOrderBox', 'driverSelectedAssignedBox', 'driverActiveOrdersList',
    'driverSubViewDisponibles', 'driverAvailableOrdersList', 'driverCashSummaryCard'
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
// MOTOR DE AUDIO Y SÍNTESIS DE VOZ (SOLO ESPAÑOL + ORDEN EN VENTA TOTAL)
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
  if (dom.voiceSpeedSelect) dom.voiceSpeedSelect.value = state.velocidadVoz;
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
  mostrarToast(`🔊 Voz en español: ${voz ? voz.name : 'Español (Automática)'}`, 'success', 2500);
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
  hablar(voz ? `Probando voz ${voz.name} a velocidad ${vel.label}.` : `Probando voz en español a velocidad ${vel.label}.`);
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

    const estimacionMs = Math.max(3500, ((texto.length * 95) / vel.rate) + 1200);
    const respaldoTimer = setTimeout(finalizar, estimacionMs);

    utterance.onend = () => {
      clearTimeout(respaldoTimer);
      setTimeout(finalizar, 180);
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
    }, 6000);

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

function construirTextoAnuncioPedido(pedido) {
  const items = [];
  if (pedido.pollo > 0) items.push(`${pedido.pollo} ${pedido.pollo === 1 ? 'pastel de pollo' : 'pasteles de pollo'}`);
  if (pedido.cerdo > 0) items.push(`${pedido.cerdo} ${pedido.cerdo === 1 ? 'pastel de cerdo' : 'pasteles de cerdo'}`);
  if (pedido.mixto > 0) items.push(`${pedido.mixto} ${pedido.mixto === 1 ? 'pastel mixto' : 'pasteles mixtos'}`);
  return `Atención cocina. Pedido para ${pedido.cliente}. Lleva: ${items.join(', ')}.`;
}

function anunciarPedidoEnVozAlta(pedido, alTerminar = null) {
  if (!esVistaCocinaActiva()) {
    if (typeof alTerminar === 'function') alTerminar();
    return;
  }
  tocarTimbre();
  const texto = construirTextoAnuncioPedido(pedido);
  setTimeout(() => {
    if (!esVistaCocinaActiva()) {
      if (typeof alTerminar === 'function') alTerminar();
      return;
    }
    hablar(texto, alTerminar);
  }, 450);
}

function repetirVozActual() {
  if (!esVistaCocinaActiva()) return;
  const actual = state.pedidos.find((p) => p.id === state.pedidoEnPantallaId);
  if (actual) anunciarPedidoEnVozAlta(actual);
}

// =========================================================================
// IMPRESIÓN DE TICKET DE COMANDA Y REPORTE DE CIERRE DE BALANCE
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

function cerrarCuadreEImprimirBalance() {
  const listaActiva = obtenerPedidosFiltrados();
  const m = calcularMetricasBalance(listaActiva);
  const fechaTexto = obtenerFechaFormateada(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );

  const filasCuadreHtml = m.cuadresDomi.map((d) => `
    <div class="balance-print-row">
      <span><strong>${escapeHtml(d.nombre)}</strong> (Base ${formatMoney(d.baseInicial)} + Efectivo ${formatMoney(d.efectivoCobrado)} | Transf. ${formatMoney(d.transferenciaCobrada)})</span>
      <span><strong>Entrega Caja: ${formatMoney(d.totalEfectivoEntregar)}</strong></span>
    </div>
  `).join('');

  dom.ticketPrintArea.innerHTML = `
    <div class="balance-print-card">
      <div style="text-align:center; margin-bottom:12px;">
        <img src="images/Logocande1.webp" alt="Logo Candelaria" class="ticket-logo" />
        <div style="font-size:18px; font-weight:900;">CANDELARIA SABOR Y SAZÓN</div>
        <div style="font-size:12px; font-weight:700;">CIERRE DE CUADRE DE CAJA Y ESTADO DE RESULTADOS • ${escapeHtml(fechaTexto)}</div>
      </div>

      <div style="font-size:13px; font-weight:900; margin-top:10px; border-bottom:2px solid #000; padding-bottom:4px;">ESTADO DE RESULTADOS</div>
      <div class="balance-print-row">
        <span>Ventas (Efectivo / Transferencias Pagadas)</span>
        <span>${formatMoney(m.ventasCobradasSinDomi)}</span>
      </div>
      <div class="balance-print-row">
        <span>(+) Domicilios (Pagados)</span>
        <span>+ ${formatMoney(m.domiciliosCobrados)}</span>
      </div>
      <div class="balance-print-row">
        <span>(-) Costos de Producción y Operación</span>
        <span>- ${formatMoney(m.costoTotal)}</span>
      </div>
      <div class="balance-print-row balance-print-row--total">
        <span>(=) UTILIDAD NETA (EFECTIVO + TRANSFERENCIAS)</span>
        <span>${m.utilidadNetaCobrada < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNetaCobrada))}</span>
      </div>
      <div class="balance-print-row">
        <span>Pendiente por Cobrar (Debe — ${m.pastelesDebe} pasteles)</span>
        <span>${formatMoney(m.totalDebe)}</span>
      </div>
      <div class="balance-print-row">
        <span>Utilidad Neta Proyectada (Contando Todo / Inc. Debe)</span>
        <span><strong>${m.utilidadNetaTotal < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNetaTotal))}</strong></span>
      </div>

      <div style="font-size:13px; font-weight:900; margin-top:16px; border-bottom:2px solid #000; padding-bottom:4px;">RESUMEN DE RECAUDO</div>
      <div class="balance-print-row"><span>Ventas en Efectivo (Pagado)</span><span>${formatMoney(m.totalEfectivo)}</span></div>
      <div class="balance-print-row"><span>Ventas en Transferencia (Pagado)</span><span>${formatMoney(m.totalTransferencia)}</span></div>
      <div class="balance-print-row"><span>Pendientes por Cobrar (Debe)</span><span>${formatMoney(m.totalDebe)}</span></div>

      <div style="font-size:13px; font-weight:900; margin-top:16px; border-bottom:2px solid #000; padding-bottom:4px;">CUADRE DE CAJA POR DOMICILIARIO</div>
      ${filasCuadreHtml}

      <div style="margin-top:24px; display:flex; justify-content:space-between; font-size:11px;">
        <div>___________________________<br/>Firma Administración</div>
        <div>___________________________<br/>Firma Cuadre Caja</div>
      </div>
    </div>
  `;

  mostrarToast('🖨️ Cuadre de caja cerrado. Generando impresión del balance del día...', 'success');
  window.print();
}

// =========================================================================
// SESIÓN, CONTROL DE ACCESO POR ROL Y REINICIO DEL SISTEMA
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

  const esAdmin = state.usuarioActivo === 'admin';
  if (dom.btnAdminAjustar) dom.btnAdminAjustar.classList.toggle('hidden', !configUser.vistasPermitidas.includes('jornada'));
  if (dom.btnAdminReiniciar) dom.btnAdminReiniciar.classList.toggle('hidden', !esAdmin);

  document.querySelectorAll('#mainNav .nav-btn').forEach((btn) => {
    const vistaBtn = btn.getAttribute('data-view');
    btn.classList.toggle('hidden', !configUser.vistasPermitidas.includes(vistaBtn));
  });

  if (!state.jornadaIniciada && configUser.vistasPermitidas.includes('jornada')) {
    precargarFormularioJornada();
    cambiarVista('jornada');
    mostrarToast('👋 Configura la Jornada del día para iniciar en Alistamiento.', 'info');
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
  state.pedidoSeleccionadoDomiId = null;
  dom.driverPanel.classList.add('hidden');
  dom.driverLogin.classList.remove('hidden');
  setModalVisible('roleSelectModal', true);
  renderizarDomiciliario();
}

function solicitarReinicioSistema() {
  cerrarSidebarMovil();
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo Admin puede reiniciar el sistema.', 'warning');
    return;
  }
  setModalVisible('confirmResetSystemModal', true);
}

function cerrarModalReinicioSistema() {
  setModalVisible('confirmResetSystemModal', false);
}

function confirmarReinicioSistema() {
  cerrarModalReinicioSistema();
  localStorage.removeItem(STORAGE_KEY);

  state.inventario = { pollo: 40, cerdo: 35, mixto: 25 };
  state.costoBaseReferencia = 0;
  state.basesDomiciliarios = { Mateo: 50000, Rafael: 50000 };
  state.jornadaIniciada = false;
  state.avisoVentaTotalMostrado = false;
  state.pedidos = [];
  state.costos = [];
  state.secuenciaOrden = 1;
  state.secuenciaCosto = 1;
  state.pedidoEnPantallaId = null;
  state.ultimoPedidoAnunciadoId = null;
  state.pedidoSeleccionadoId = null;
  state.pedidoPrioritarioDomiId = null;
  state.pedidoSeleccionadoDomiId = null;
  state.domiciliarioActivo = null;
  state.busquedaHistorial = '';
  if (dom.sheetsSearchInput) dom.sheetsSearchInput.value = '';

  precargarFormularioJornada();
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  cambiarVista('jornada');
  mostrarToast('🔄 Sistema reiniciado por completo. Listo para nueva simulación.', 'success');
}

// =========================================================================
// JORNADA DEL DÍA, INVENTARIO, VENTA TOTAL Y PUNTO DE EQUILIBRIO
// =========================================================================
function totalPastelesVendidos(lista = state.pedidos) {
  return pedidosValidos(lista).reduce((acc, p) => acc + p.totalPasteles, 0);
}

function minimoPastelesEquilibrio() {
  const costoTotal = obtenerCostoTotalOperativo();
  return costoTotal > 0 ? Math.ceil(costoTotal / PRECIO_PASTEL) : 0;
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
        <span class="text-xs text-[#b8c4ab] block">Total Facturado</span>
        <span class="text-lg font-black text-[#a7e068]">${formatMoney(recaudado)}</span>
      </div>
    `;
  }
}

function mostrarAvisoVentaTotalAhora() {
  poblarResumenVentaTotal();
  state.avisoVentaTotalMostrado = true;
  guardarHistorialLocal();
  setModalVisible('soldOutModal', true);
  tocarTimbre();
  setTimeout(() => {
    hablar('Venta total, la gloria es para Dios. Ya puedes cerrar el aviso y revisar el balance.');
  }, 450);
}

function verificarVentaTotal(esperarAnuncioPedido = false) {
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

  if (!state.avisoVentaTotalMostrado && !esperarAnuncioPedido) {
    mostrarAvisoVentaTotalAhora();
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
  if (state.usuarioActivo === 'admin' || state.usuarioActivo === 'operacion') {
    cambiarVista('jornada');
  } else {
    mostrarToast('🔒 Inicia sesión para cargar nueva producción.', 'warning');
    confirmarSalirRol();
  }
}

function precargarFormularioJornada() {
  if (!dom.initPollo) return;
  dom.initPollo.value = state.inventario.pollo;
  dom.initCerdo.value = state.inventario.cerdo;
  dom.initMixto.value = state.inventario.mixto;
  if (dom.initCostoProduccion) dom.initCostoProduccion.value = state.costoBaseReferencia;
  dom.initBaseMateo.value = state.basesDomiciliarios.Mateo;
  dom.initBaseRafael.value = state.basesDomiciliarios.Rafael;
}

function solicitarConfirmacionJornada() {
  const pollo = nonNegInt(dom.initPollo.value);
  const cerdo = nonNegInt(dom.initCerdo.value);
  const mixto = nonNegInt(dom.initMixto.value);
  const costoBaseReferencia = dom.initCostoProduccion ? nonNegInt(dom.initCostoProduccion.value) : 0;
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);

  if (pollo + cerdo + mixto === 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario.', 'warning');
    return;
  }

  state.valoresJornadaPendientes = { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael };
  dom.confirmUpdateJornadaText.textContent =
    `Inventario: ${pollo} Pollo, ${cerdo} Cerdo, ${mixto} Mixto • Costo base: ${formatMoney(costoBaseReferencia)} • Bases: ${formatMoney(baseMateo)} / ${formatMoney(baseRafael)}.`;
  setModalVisible('confirmUpdateJornadaModal', true);
}

function cancelarConfirmacionJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
}

function aplicarActualizacionJornada() {
  if (!state.valoresJornadaPendientes) return;
  const { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael } = state.valoresJornadaPendientes;
  const fuePrimeraApertura = !state.jornadaIniciada;

  state.inventario = { pollo, cerdo, mixto };
  state.costoBaseReferencia = costoBaseReferencia;
  state.basesDomiciliarios = { Mateo: baseMateo, Rafael: baseRafael };
  state.jornadaIniciada = true;
  state.avisoVentaTotalMostrado = false;
  state.valoresJornadaPendientes = null;
  desbloquearAudio();
  guardarHistorialLocal();

  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('soldOutModal', false);
  actualizarBarraInventario();
  verificarVentaTotal();
  cambiarVista('cocina');

  if (fuePrimeraApertura) {
    reproducirAperturaJornada();
  }
  mostrarToast('✅ Jornada actualizada. Inventario cargado y listo en Alistamiento.', 'success');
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
  } else if (vistaBtn === 'costos') {
    btn.className = `${base} candelaria-btn-secondary text-[#a7e068] border-[#6f9b32]/40 font-bold`;
  } else if (vistaBtn === 'balance' || vistaBtn === 'cuadre-domi') {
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

  if (vista === 'jornada') {
    precargarFormularioJornada();
  }

  document.querySelectorAll('.app-view').forEach((el) => el.classList.add('hidden'));
  const target = document.getElementById(`view-${vista}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('#mainNav .nav-btn, #btnAdminAjustar').forEach((btn) => {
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
// REGISTRO DE PEDIDOS, SELECCIÓN EN TABLA, EDICIÓN Y CANCELACIÓN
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
  const quedaAgotadoConEstePedido = inventarioAgotado();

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

  // Si se cumple la venta total con este pedido: primero anuncia el pedido y luego el aviso de venta total
  if (quedaAgotadoConEstePedido && !state.avisoVentaTotalMostrado) {
    state.avisoVentaTotalMostrado = true;
    poblarResumenVentaTotal();
    if (esVistaCocinaActiva() && state.pedidoEnPantallaId === nuevoPedido.id) {
      state.ultimoPedidoAnunciadoId = nuevoPedido.id;
      anunciarPedidoEnVozAlta(nuevoPedido, () => {
        mostrarAvisoVentaTotalAhora();
      });
    } else {
      hablar(construirTextoAnuncioPedido(nuevoPedido), () => {
        mostrarAvisoVentaTotalAhora();
      });
    }
  } else {
    verificarVentaTotal();
  }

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
    mostrarToast(`📊 Pedido simulado: ${creado.id} (${creado.cliente})`, 'info');
  }
}

function seleccionarPedidoEnTabla(id) {
  state.pedidoSeleccionadoId = state.pedidoSeleccionadoId === id ? null : id;
  renderizarDetallePedidoSeleccionado();
  renderizarTablaSheets();
}

function renderizarDetallePedidoSeleccionado() {
  if (!dom.selectedOrderCard) return;

  const pedido = state.pedidoSeleccionadoId
    ? state.pedidos.find((p) => p.id === state.pedidoSeleccionadoId)
    : null;

  if (!pedido) {
    dom.selectedOrderCard.classList.add('hidden');
    dom.selectedOrderCard.innerHTML = '';
    return;
  }

  const puedeEditarOCancelar = pedido.estado !== 'Cancelado';
  const saboresTexto = [
    pedido.pollo > 0 ? `${pedido.pollo} Pollo` : '',
    pedido.cerdo > 0 ? `${pedido.cerdo} Cerdo` : '',
    pedido.mixto > 0 ? `${pedido.mixto} Mixto` : ''
  ].filter(Boolean).join(' • ');

  dom.selectedOrderCard.classList.remove('hidden');
  dom.selectedOrderCard.innerHTML = `
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="candelaria-btn-primary text-xs font-black px-2.5 py-0.5 rounded-md">SELECCIONADO #${escapeHtml(pedido.id)}</span>
          <span class="text-xs font-bold text-[#c4d0b8]">📅 ${escapeHtml(pedido.fecha)}</span>
          <span class="status-badge ${obtenerClaseEstadoPedido(pedido.estado)}">${escapeHtml(pedido.estado)}</span>
          <span class="status-badge ${pedido.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe'}">${escapeHtml(pedido.estadoCompra)} (${escapeHtml(pedido.medioPago)})</span>
        </div>
        <h4 class="text-lg sm:text-xl font-black text-white">${escapeHtml(pedido.cliente)} <span class="text-sm font-semibold text-[#c4d0b8]">• 📞 ${escapeHtml(pedido.telefono)}</span></h4>
        <p class="text-xs sm:text-sm text-[#d7decb]">📍 ${escapeHtml(pedido.direccion)} • 🍽️ ${escapeHtml(saboresTexto)} • 💰 Total: <strong class="text-[#a7e068]">${formatMoney(pedido.valor)}</strong></p>
        ${pedido.obs ? `<p class="text-xs text-[#fef08a]">📌 Obs: ${escapeHtml(pedido.obs)}</p>` : ''}
        ${pedido.motivoCancelacion ? `<p class="text-xs text-red-300 font-bold">🚫 Motivo cancelación: ${escapeHtml(pedido.motivoCancelacion)}</p>` : ''}
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <button type="button" data-action="print-ticket" data-order-id="${pedido.id}" class="candelaria-btn-secondary hover:border-[#e5c100] font-extrabold px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5">
          <i class="bi bi-printer-fill text-[#e5c100]"></i>
          <span>Imprimir Ticket</span>
        </button>

        ${puedeEditarOCancelar ? `
          <button type="button" data-action="open-edit-order" data-order-id="${pedido.id}" class="candelaria-btn-primary font-extrabold px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5">
            <i class="bi bi-pencil-square"></i>
            <span>Editar Pedido</span>
          </button>

          <button type="button" data-action="open-cancel-order" data-order-id="${pedido.id}" class="bg-red-600 hover:bg-red-500 text-white font-extrabold px-3.5 py-2.5 rounded-xl text-xs transition cursor-pointer flex items-center gap-1.5">
            <i class="bi bi-x-circle-fill"></i>
            <span>Cancelar Pedido</span>
          </button>
        ` : ''}

        <button type="button" data-action="deselect-order" class="candelaria-btn-secondary px-3 py-2.5 rounded-xl text-xs font-bold cursor-pointer" title="Cerrar detalle">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
    </div>
  `;
}

// =========================================================================
// EDICIÓN DE PEDIDOS (AJUSTANDO INVENTARIO Y TOTALES)
// =========================================================================
function abrirModalEditarPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;

  state.pedidoPendienteEditarId = pedido.id;
  dom.editOrderIdLabel.textContent = `#${pedido.id}`;
  dom.editCliNombre.value = pedido.cliente;
  dom.editCliTel.value = pedido.telefono;
  dom.editCliDir.value = pedido.direccion;
  dom.editCantPollo.value = pedido.pollo;
  dom.editCantCerdo.value = pedido.cerdo;
  dom.editCantMixto.value = pedido.mixto;
  dom.editValorDomi.value = pedido.domicilioValor || 0;
  dom.editMedioPago.value = pedido.medioPago || 'Efectivo';
  dom.editEstadoCompra.value = pedido.estadoCompra || 'Debe';
  dom.editCliObs.value = pedido.obs || '';
  setModalVisible('editOrderModal', true);
}

function cerrarModalEditarPedido() {
  state.pedidoPendienteEditarId = null;
  setModalVisible('editOrderModal', false);
}

function guardarEdicionPedido() {
  if (!state.pedidoPendienteEditarId) return;
  const pedido = state.pedidos.find((p) => p.id === state.pedidoPendienteEditarId);
  if (!pedido || pedido.estado === 'Cancelado') return;

  const cliente = dom.editCliNombre.value.trim();
  const telefono = dom.editCliTel.value.trim();
  const direccion = dom.editCliDir.value.trim();
  const nuevoPollo = nonNegInt(dom.editCantPollo.value);
  const nuevoCerdo = nonNegInt(dom.editCantCerdo.value);
  const nuevoMixto = nonNegInt(dom.editCantMixto.value);
  const nuevoDomi = nonNegInt(dom.editValorDomi.value);
  const nuevoMedioPago = dom.editMedioPago.value;
  const nuevoEstadoCompra = dom.editEstadoCompra.value;
  const nuevaObs = dom.editCliObs.value.trim();

  if (!cliente || !telefono || !direccion) {
    mostrarToast('⚠️ Completa nombre, teléfono y dirección.', 'warning');
    return;
  }
  if (nuevoPollo + nuevoCerdo + nuevoMixto <= 0) {
    mostrarToast('⚠️ El pedido debe tener al menos 1 pastel.', 'warning');
    return;
  }

  const nuevasCant = { pollo: nuevoPollo, cerdo: nuevoCerdo, mixto: nuevoMixto };
  for (const sabor of SABORES) {
    const disponibleReal = state.inventario[sabor] + nonNegInt(pedido[sabor]);
    if (nuevasCant[sabor] > disponibleReal) {
      mostrarToast(`❌ Stock insuficiente de ${sabor.toUpperCase()} (máximo ${disponibleReal}).`, 'error');
      return;
    }
  }

  SABORES.forEach((sabor) => {
    state.inventario[sabor] = state.inventario[sabor] + nonNegInt(pedido[sabor]) - nuevasCant[sabor];
  });

  pedido.cliente = cliente;
  pedido.telefono = telefono;
  pedido.direccion = direccion;
  pedido.pollo = nuevoPollo;
  pedido.cerdo = nuevoCerdo;
  pedido.mixto = nuevoMixto;
  pedido.totalPasteles = nuevoPollo + nuevoCerdo + nuevoMixto;
  pedido.domicilioValor = nuevoDomi;
  pedido.valor = (pedido.totalPasteles * PRECIO_PASTEL) + nuevoDomi;
  pedido.medioPago = nuevoMedioPago;
  pedido.estadoCompra = nuevoEstadoCompra;
  pedido.obs = nuevaObs;

  guardarHistorialLocal();
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  cerrarModalEditarPedido();
  mostrarToast(`✅ Pedido ${pedido.id} actualizado correctamente.`, 'success');
}

// =========================================================================
// CANCELACIÓN DE PEDIDOS CON OBSERVACIÓN
// =========================================================================
function abrirModalCancelarPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;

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
  if (pedido && pedido.estado !== 'Cancelado') {
    pedido.estado = 'Cancelado';
    pedido.listoEnCocina = false;
    pedido.domi = '';
    pedido.motivoCancelacion = motivo;
    if (state.pedidoPrioritarioDomiId === pedido.id) state.pedidoPrioritarioDomiId = null;
    if (state.pedidoSeleccionadoDomiId === pedido.id) state.pedidoSeleccionadoDomiId = null;

    SABORES.forEach((sabor) => {
      state.inventario[sabor] += nonNegInt(pedido[sabor]);
    });

    guardarHistorialLocal();
    actualizarBarraInventario();
    actualizarTodasLasVistas();
    verificarVentaTotal();
    mostrarToast(`🚫 Pedido ${pedido.id} cancelado. Pasteles devueltos al inventario.`, 'info');
  }

  cerrarModalCancelarPedido();
}

function obtenerClaseEstadoPedido(estado) {
  if (estado === 'Entregado') return 'status-badge--entregado';
  if (estado === 'En reparto') return 'status-badge--reparto';
  if (estado === 'Cancelado') return 'status-badge--cancelado';
  return 'status-badge--pendiente';
}

// =========================================================================
// VISTA 1: COCINA / ALISTAMIENTO (COLA FIFO + TICKET DESDE PENDIENTE)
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

  if (enCola.length === 0) {
    state.pedidoEnPantallaId = null;
    stage.className = 'kitchen-stage kitchen-stage--idle rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';
    stage.innerHTML = `
      <span class="text-5xl mb-3">✅</span>
      <h2 class="text-2xl sm:text-3xl font-black text-[#f4f4e6]">Sin pedidos pendientes por alistar</h2>
      <p class="text-[#c4d0b8] mt-2 max-w-md text-sm sm:text-base">
        Cuando ingrese un nuevo registro en Pedidos, al entrar a Alistamiento sonará el timbre y se dictará en voz alta.
      </p>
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

    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-xl">
      <button type="button" data-action="repeat-voice" class="candelaria-btn-secondary font-bold py-4 px-4 rounded-2xl text-sm sm:text-base transition cursor-pointer">
        <i class="bi bi-volume-up-fill mr-1"></i> Repetir Voz
      </button>
      <button type="button" data-action="print-ticket" data-order-id="${actual.id}" class="candelaria-btn-secondary hover:border-[#e5c100] font-extrabold py-4 px-4 rounded-2xl text-sm sm:text-base transition cursor-pointer">
        <i class="bi bi-printer-fill text-[#e5c100] mr-1"></i> Ticket
      </button>
      <button type="button" data-action="mark-ready" data-order-id="${actual.id}" class="flex-1 min-w-[160px] bg-[#5b8c2a] hover:bg-[#6ba333] active:scale-[0.98] text-[#f4f4e6] font-black py-4 px-6 rounded-2xl text-lg transition shadow-lg cursor-pointer">
        <i class="bi bi-check-lg mr-1"></i> LISTO (Espacio)
      </button>
    </div>
    <p class="text-xs text-[#9cb08c] mt-3">Ticket habilitado desde que está pendiente por alistar • Oprime <strong>Espacio</strong> para marcar LISTO</p>
  `;

  state.pedidoEnPantallaId = actual.id;
  const esVentaTotalPendientePorAnunciar = inventarioAgotado() && state.avisoVentaTotalMostrado && !(document.getElementById('soldOutModal') && !document.getElementById('soldOutModal').classList.contains('hidden'));
  if (esVistaCocinaActiva() && state.ultimoPedidoAnunciadoId !== actual.id && !esVentaTotalPendientePorAnunciar) {
    state.ultimoPedidoAnunciadoId = actual.id;
    anunciarPedidoEnVozAlta(actual);
  }
}

function marcarPedidoListo(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (pedido && pedido.estado !== 'Cancelado' && !pedido.listoEnCocina) {
    pedido.listoEnCocina = true;
    if (state.ultimoPedidoAnunciadoId === pedido.id) {
      state.ultimoPedidoAnunciadoId = null;
    }
    guardarHistorialLocal();
    mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO para reparto.`, 'success', 2500);
    actualizarTodasLasVistas();
  }
}

// =========================================================================
// TABLA COMPACTA DE PEDIDOS (EN RUTA PRIMERO + DIRECCIÓN FIJA + DETALLE AL CLIC)
// =========================================================================
function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;

  dom.historyFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
  const termino = (state.busquedaHistorial || '').trim().toLowerCase();

  const pedidosVisibles = obtenerPedidosFiltrados()
    .filter((p) => {
      if (!termino) return true;
      const textoBuscable = [
        p.id, p.fecha, p.cliente, p.domi, p.direccion, p.telefono,
        p.estado, p.medioPago, p.estadoCompra, p.obs, p.motivoCancelacion
      ].join(' ').toLowerCase();
      return textoBuscable.includes(termino);
    })
    .sort((a, b) => {
      const peso = (pedido) => (pedido.estado === 'En reparto' ? 0 : 1);
      return peso(a) - peso(b);
    });

  renderizarDetallePedidoSeleccionado();

  if (pedidosVisibles.length === 0) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="10" class="py-8 text-center text-[#b8c4ab] font-semibold">
          No hay registros que coincidan con el filtro o la búsqueda.
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = pedidosVisibles.map((p) => {
    const estadoClase = obtenerClaseEstadoPedido(p.estado);
    const esSeleccionado = state.pedidoSeleccionadoId === p.id;
    const esEnReparto = p.estado === 'En reparto';

    return `
      <tr data-select-order-id="${p.id}" class="cursor-pointer hover:bg-[#1c3b13]/65 transition ${esSeleccionado ? 'order-row--selected' : ''} ${esEnReparto ? 'bg-[#e5c100]/10' : ''} ${p.estado === 'Cancelado' ? 'opacity-70' : ''}">
        <td class="py-2.5 px-3 font-black text-[#e5c100]">${escapeHtml(p.id)}</td>
        <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(p.cliente)}</td>
        <td class="py-2.5 px-3 font-bold text-[#fde047]">${escapeHtml(p.domi || '-')}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.cerdo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.pollo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.mixto}</td>
        <td class="py-2.5 px-3 text-center font-black text-[#e5c100]">${p.totalPasteles}</td>
        <td class="py-2.5 px-3 text-[#d7decb] table-dir-cell" title="${escapeHtml(p.direccion)}">${escapeHtml(p.direccion)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${estadoClase}">${escapeHtml(p.estado)}</span></td>
        <td class="py-2.5 px-3 font-black text-[#a7e068]">${formatMoney(p.valor)}</td>
      </tr>
    `;
  }).join('');
}

// =========================================================================
// VISTA 3: COSTOS OPERATIVOS Y GASTOS OPERACIONALES
// =========================================================================
function registrarCostoOperativo() {
  const fechaISO = dom.costFecha.value || obtenerFechaHoyISO();
  const categoria = dom.costCategoria.value;
  const item = dom.costItem.value.trim();
  const valor = nonNegInt(dom.costValor.value);
  const descripcion = dom.costDescripcion.value.trim();

  if (!item || valor <= 0) {
    mostrarToast('⚠️ Ingresa el ítem y un valor mayor a $0.', 'warning');
    return;
  }

  state.costos.push({
    id: `CST-${String(state.secuenciaCosto++).padStart(3, '0')}`,
    fechaISO,
    fecha: obtenerFechaFormateada(fechaISO),
    categoria,
    item,
    valor,
    descripcion
  });

  guardarHistorialLocal();
  dom.costItem.value = '';
  dom.costValor.value = '';
  dom.costDescripcion.value = '';
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  mostrarToast(`✅ Costo registrado: ${item} (${formatMoney(valor)}).`, 'success');
}

function eliminarCostoOperativo(costId) {
  state.costos = state.costos.filter((c) => c.id !== costId);
  guardarHistorialLocal();
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  mostrarToast('🗑️ Registro de costo eliminado.', 'info');
}

function renderizarCostos() {
  if (!dom.costsTableBody) return;
  const lista = obtenerCostosFiltrados();
  const total = obtenerCostoTotalOperativo(lista);

  if (dom.costosTotalDisplay) {
    dom.costosTotalDisplay.textContent = formatMoney(total);
  }

  if (lista.length === 0) {
    dom.costsTableBody.innerHTML = `
      <tr>
        <td colspan="6" class="py-8 text-center text-[#b8c4ab] font-semibold">
          No hay costos ni gastos registrados en el período seleccionado${state.costoBaseReferencia > 0 ? ` (Costo base referencia: ${formatMoney(state.costoBaseReferencia)})` : ''}.
        </td>
      </tr>
    `;
    return;
  }

  dom.costsTableBody.innerHTML = lista.map((c) => `
    <tr class="hover:bg-[#1c3b13]/55 transition">
      <td class="py-2.5 px-3 text-[#d7decb] font-semibold">${escapeHtml(c.fecha)}</td>
      <td class="py-2.5 px-3 font-bold text-[#e5c100]">${escapeHtml(c.categoria)}</td>
      <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(c.item)}</td>
      <td class="py-2.5 px-3 font-black text-red-300">${formatMoney(c.valor)}</td>
      <td class="py-2.5 px-3 text-[#b8c4ab]">${escapeHtml(c.descripcion || '-')}</td>
      <td class="py-2.5 px-3 text-center">
        <button type="button" data-action="delete-cost" data-cost-id="${c.id}" class="bg-red-950/80 hover:bg-red-800 text-red-200 border border-red-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer">
          Eliminar
        </button>
      </td>
    </tr>
  `).join('');
}

// =========================================================================
// VISTA 4: BALANCE FINANCIERO, ESTADO DE RESULTADOS Y CUADRE DE CAJA
// =========================================================================
function sumarRecaudo(listaPedidos, medioPago, estadoCompra) {
  return pedidosValidos(listaPedidos)
    .filter((p) => p.medioPago === medioPago && p.estadoCompra === estadoCompra)
    .reduce((acc, p) => acc + p.valor, 0);
}

function calcularMetricasBalance(listaPedidos) {
  const validos = pedidosValidos(listaPedidos);
  const costoTotal = obtenerCostoTotalOperativo(obtenerCostosFiltrados());
  const vendidos = totalPastelesVendidos(validos);
  const ventasPasteles = vendidos * PRECIO_PASTEL;
  const totalDomicilios = validos.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const totalGeneral = ventasPasteles + totalDomicilios;

  const totalEfectivo = sumarRecaudo(validos, 'Efectivo', 'Pagado');
  const totalTransferencia = sumarRecaudo(validos, 'Transferencia', 'Pagado');
  const totalDebe = validos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.valor, 0);

  const pagados = validos.filter((p) => p.estadoCompra === 'Pagado');
  const domiciliosCobrados = pagados.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const ventasCobradasSinDomi = pagados.reduce((acc, p) => acc + (p.totalPasteles * PRECIO_PASTEL), 0);
  const pastelesDebe = validos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.totalPasteles, 0);

  const utilidadNetaCobrada = (ventasCobradasSinDomi + domiciliosCobrados) - costoTotal;
  const utilidadNetaTotal = totalGeneral - costoTotal;
  const minimo = minimoPastelesEquilibrio();

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = state.basesDomiciliarios[nombre] || 0;
    const pedidosDomi = validos.filter((p) => p.domi === nombre);
    const entregadosDomi = pedidosDomi.filter((p) => p.estado === 'Entregado');
    const enRutaDomi = pedidosDomi.filter((p) => p.estado === 'En reparto');
    const efectivoCobrado = sumarRecaudo(entregadosDomi, 'Efectivo', 'Pagado');
    const transferenciaCobrada = sumarRecaudo(entregadosDomi, 'Transferencia', 'Pagado');
    const debeEntregado = entregadosDomi
      .filter((p) => p.estadoCompra === 'Debe')
      .reduce((acc, p) => acc + p.valor, 0);
    return {
      nombre,
      baseInicial,
      entregadosCount: entregadosDomi.length,
      enRutaCount: enRutaDomi.length,
      efectivoCobrado,
      transferenciaCobrada,
      debeEntregado,
      totalEfectivoEntregar: baseInicial + efectivoCobrado
    };
  });

  return {
    vendidos,
    ventasPasteles,
    totalDomicilios,
    totalGeneral,
    costoTotal,
    ventasCobradasSinDomi,
    domiciliosCobrados,
    pastelesDebe,
    utilidadNetaCobrada,
    utilidadNetaTotal,
    minimo,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    cuadresDomi
  };
}

function renderizarEstadoResultados(m) {
  if (!dom.estadoResultadosBody) return;

  const formatoConSigno = (monto) => {
    const absFmt = formatMoney(Math.abs(monto));
    return monto < 0 ? `- ${absFmt}` : absFmt;
  };

  dom.estadoResultadosBody.innerHTML = `
    <div class="flex justify-between items-center py-1 text-[#f4f4e6]">
      <span>Ventas (Efectivo / Transferencias Pagadas)</span>
      <span class="font-extrabold">${formatMoney(m.ventasCobradasSinDomi)}</span>
    </div>

    <div class="flex justify-between items-center py-1 text-[#c4d0b8]">
      <span>(+) Domicilios (Pagados)</span>
      <span class="font-extrabold text-[#f4f4e6]">+ ${formatMoney(m.domiciliosCobrados)}</span>
    </div>

    <div class="flex justify-between items-center py-1 text-red-300">
      <span>(-) Costos de Producción y Operación</span>
      <span class="font-extrabold">- ${formatMoney(m.costoTotal)}</span>
    </div>

    <div class="flex justify-between items-center py-2.5 px-3.5 rounded-xl bg-[#12260d] border border-[#284715]">
      <span class="text-base font-black text-white">(=) Utilidad Neta (Sin contar Debe)</span>
      <span class="text-lg font-black ${m.utilidadNetaCobrada >= 0 ? 'text-[#a7e068]' : 'text-red-300'}">${formatoConSigno(m.utilidadNetaCobrada)}</span>
    </div>

    <div class="flex justify-between items-center pt-2 text-xs sm:text-sm text-[#e5c100]">
      <span>(=) Utilidad Neta Proyectada (Contando Todo / Inc. ${formatMoney(m.totalDebe)} en Debe)</span>
      <span class="font-black">${formatoConSigno(m.utilidadNetaTotal)}</span>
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

  dom.balScopeSubtitle.textContent = `${etiquetaScope} • Cruce en tiempo real de ventas, costos operativos, efectivo y transferencias.`;

  dom.balVentasPasteles.textContent = formatMoney(m.ventasPasteles);
  dom.balDetallePasteles.textContent = `${m.vendidos} pasteles × ${formatMoney(PRECIO_PASTEL)}`;

  dom.balCostoProduccion.textContent = formatMoney(m.costoTotal);
  dom.balPuntoEquilibrioInfo.textContent = `Meta equilibrio: ${m.minimo} pasteles`;

  dom.balUtilidadNeta.textContent = `${m.utilidadNetaCobrada < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNetaCobrada))}`;
  if (m.utilidadNetaCobrada >= 0) {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-[#a7e068] mt-1 block';
    dom.balCardUtilidad.className = 'candelaria-surface border-2 border-[#a7e068]/70 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-[#c7f08c] mt-1 block';
    dom.balEstadoUtilidad.textContent = '✅ Costos cubiertos con recaudo';
  } else {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-[#e5c100] mt-1 block';
    dom.balCardUtilidad.className = 'candelaria-surface border-2 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-[#e5c100] mt-1 block';
    dom.balEstadoUtilidad.textContent = `Faltan ${Math.max(0, m.minimo - m.vendidos)} pasteles para cubrir costos`;
  }

  dom.balTotalGeneral.textContent = formatMoney(m.totalGeneral);
  dom.balTotalDomicilios.textContent = `Domicilios: ${formatMoney(m.totalDomicilios)} | Debe: ${formatMoney(m.totalDebe)}`;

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
// VISTA 5 Y 6: DOMICILIARIO (PRIORIDAD EN RUTA + LISTA COMPACTA + CUADRE)
// =========================================================================
function obtenerPedidoPrioritarioDomi(misPedidos) {
  if (!misPedidos.length) return null;
  if (state.pedidoPrioritarioDomiId) {
    const encontrado = misPedidos.find((p) => p.id === state.pedidoPrioritarioDomiId);
    if (encontrado) return encontrado;
  }
  state.pedidoPrioritarioDomiId = misPedidos[0].id;
  return misPedidos[0];
}

function seleccionarPedidoEnListaDomi(id) {
  state.pedidoSeleccionadoDomiId = state.pedidoSeleccionadoDomiId === id ? null : id;
  renderizarDomiciliario();
}

function marcarPedidoComoEnRutaActual(id) {
  const pedido = state.pedidos.find((p) => p.id === id && p.estado === 'En reparto');
  if (!pedido) return;
  state.pedidoPrioritarioDomiId = pedido.id;
  state.pedidoSeleccionadoDomiId = pedido.id;
  guardarHistorialLocal();
  mostrarToast(`🛵 Pedido ${pedido.id} (${pedido.cliente}) marcado como el próximo a entregar.`, 'success', 2500);
  renderizarDomiciliario();
}

function renderizarTarjetaCompletaPedidoDomi(p, esPrioritario = false) {
  const telLimpio = p.telefono.replace(/\D/g, '');
  const telWhatsApp = telLimpio.startsWith('57') ? telLimpio : `57${telLimpio}`;
  const msgWa = encodeURIComponent(`Hola ${p.cliente}, soy ${state.domiciliarioActivo} de Candelaria Sabor y Sazón. Voy en camino con tu pedido #${p.id} hacia ${p.direccion}.`);
  const esYaPrioritario = state.pedidoPrioritarioDomiId === p.id;

  return `
    <div class="candelaria-card border-2 ${esPrioritario ? 'border-[#e5c100] shadow-2xl' : 'border-[#6f9b32]/70 shadow-lg'} rounded-2xl p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="candelaria-btn-primary text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
            ${esPrioritario
              ? `<span class="bg-[#e5c100]/20 text-[#e5c100] border border-[#e5c100]/50 text-xs font-black px-2.5 py-0.5 rounded-full">🛵 EN RUTA AHORA</span>`
              : `<span class="candelaria-btn-secondary text-xs font-bold px-2.5 py-0.5 rounded-full">Detalle seleccionado</span>`
            }
          </div>
          <h3 class="text-xl font-black text-white mt-1.5">${escapeHtml(p.cliente)}</h3>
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
        <div class="flex flex-wrap items-center gap-2">
          ${!esYaPrioritario ? `
            <button type="button" data-action="set-priority-domi" data-order-id="${p.id}" class="candelaria-btn-primary font-extrabold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
              <i class="bi bi-geo-alt-fill mr-1"></i> Ir a entregar este pedido
            </button>
          ` : ''}
          <button type="button" data-action="request-return-queue" data-order-id="${p.id}" class="candelaria-btn-secondary hover:bg-red-950/70 hover:text-red-300 font-bold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
            <i class="bi bi-arrow-counterclockwise mr-1"></i> Quitar y poner en cola
          </button>
        </div>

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
}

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
  const esDisponibles = subvista === 'disponibles';

  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', !esDisponibles);

  dom.tabDomiReparto.className = esReparto
    ? 'bg-[#5b8c2a] text-[#f4f4e6] font-extrabold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'candelaria-btn-secondary font-bold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2';

  dom.tabDomiDisponibles.className = esDisponibles
    ? 'candelaria-btn-primary font-extrabold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'candelaria-btn-secondary font-bold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2';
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
  state.pedidoSeleccionadoDomiId = null;
  dom.driverPanel.classList.add('hidden');
  dom.driverLogin.classList.remove('hidden');
  renderizarDomiciliario();
}

function tomarPedidoParaReparto(id) {
  if (!state.domiciliarioActivo) return;
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado !== 'Pendiente' || pedido.domi) return;

  if (!pedido.listoEnCocina) {
    mostrarToast('⏳ Este pedido aún está en cola de alistamiento. Solo puedes tomar pedidos LISTOS.', 'warning');
    return;
  }

  pedido.domi = state.domiciliarioActivo;
  pedido.estado = 'En reparto';
  if (!state.pedidoPrioritarioDomiId) {
    state.pedidoPrioritarioDomiId = pedido.id;
  }
  guardarHistorialLocal();
  mostrarToast(`🛵 Pedido ${pedido.id} asignado a ${state.domiciliarioActivo}.`, 'success');
  actualizarTodasLasVistas();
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
    pedido.listoEnCocina = true;
    if (state.pedidoPrioritarioDomiId === pedido.id) state.pedidoPrioritarioDomiId = null;
    if (state.pedidoSeleccionadoDomiId === pedido.id) state.pedidoSeleccionadoDomiId = null;
    guardarHistorialLocal();
    mostrarToast(`↩️ Pedido ${pedido.id} quitado de reparto y disponible para tomar como LISTO.`, 'info');
  }
  cerrarModalDevolverCola();
  actualizarTodasLasVistas();
}

function marcarPedidoEntregado(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;

  const selectPago = document.getElementById(`pagoDomi-${id}`);
  const selectEstadoCompra = document.getElementById(`estadoCompraDomi-${id}`);

  if (selectPago && selectPago.value) pedido.medioPago = selectPago.value;
  if (selectEstadoCompra && selectEstadoCompra.value) pedido.estadoCompra = selectEstadoCompra.value;

  pedido.estado = 'Entregado';
  if (state.pedidoPrioritarioDomiId === pedido.id) state.pedidoPrioritarioDomiId = null;
  if (state.pedidoSeleccionadoDomiId === pedido.id) state.pedidoSeleccionadoDomiId = null;
  guardarHistorialLocal();
  mostrarToast(`✅ Pedido ${pedido.id} ENTREGADO • ${pedido.estadoCompra} (${pedido.medioPago}).`, 'success');
  actualizarTodasLasVistas();
}

function renderizarCuadreDomiciliarioActivo() {
  if (!dom.driverCashSummaryCard) return;

  const m = calcularMetricasBalance(obtenerPedidosFiltrados());
  const nombreObjetivo = state.domiciliarioActivo || 'Mateo';
  const d = m.cuadresDomi.find((item) => item.nombre === nombreObjetivo) || m.cuadresDomi[0];
  if (!d) return;

  const selectorBotones = !state.domiciliarioActivo
    ? `<div class="flex items-center gap-2">
         ${REPARTIDORES.map((rep) => `
           <button type="button" data-driver="${rep}" class="candelaria-btn-secondary px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
             Ver ${rep}
           </button>
         `).join('')}
       </div>`
    : `<span class="candelaria-btn-secondary text-xs font-bold px-3 py-1.5 rounded-full">
         ${d.entregadosCount} entregados • ${d.enRutaCount} en ruta
       </span>`;

  dom.driverCashSummaryCard.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b4d16]/80 pb-3">
      <div>
        <span class="text-xs uppercase font-bold text-[#b8c4ab] block">Cuadre de Caja en Tiempo Real</span>
        <h3 class="text-2xl font-black text-[#e5c100]">${d.nombre}</h3>
      </div>
      ${selectorBotones}
    </div>

    <div class="space-y-2.5 text-sm">
      <div class="flex justify-between text-[#d7decb]">
        <span>Base inicial recibida:</span>
        <span class="font-bold">${formatMoney(d.baseInicial)}</span>
      </div>
      <div class="flex justify-between text-[#c7f08c]">
        <span>(+) Efectivo cobrado en entregas:</span>
        <span class="font-bold">${formatMoney(d.efectivoCobrado)}</span>
      </div>
      <div class="flex justify-between text-sky-300">
        <span>Transferencias cobradas (no van en efectivo):</span>
        <span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span>
      </div>
      <div class="flex justify-between text-[#fde047]">
        <span>Pendiente por cobrar (Debe) en entregas:</span>
        <span class="font-bold">${formatMoney(d.debeEntregado)}</span>
      </div>
      <div class="pt-3 border-t border-[#2b4d16]/80 flex justify-between items-center">
        <span class="text-base font-black text-white">💵 Efectivo Total en Mano / a Entregar:</span>
        <span class="text-2xl font-black text-[#a7e068]">${formatMoney(d.totalEfectivoEntregar)}</span>
      </div>
    </div>
  `;
}

function renderizarDomiciliario() {
  REPARTIDORES.forEach((nombre) => {
    const badge = document.getElementById(`badge${nombre}`);
    if (badge) {
      const enReparto = state.pedidos.filter((p) => p.domi === nombre && p.estado === 'En reparto').length;
      badge.textContent = `${enReparto} en reparto`;
    }
  });

  renderizarCuadreDomiciliarioActivo();

  if (!state.domiciliarioActivo) return;

  const misPedidos = state.pedidos.filter((p) => p.domi === state.domiciliarioActivo && p.estado === 'En reparto');
  const disponibles = state.pedidos.filter((p) => p.estado === 'Pendiente' && !p.domi);
  const disponiblesListos = disponibles.filter((p) => p.listoEnCocina);

  dom.countMisRepartos.textContent = misPedidos.length;
  dom.countDisponiblesReparto.textContent = disponiblesListos.length;

  if (misPedidos.length === 0) {
    if (dom.driverPriorityOrderBox) dom.driverPriorityOrderBox.innerHTML = '';
    if (dom.driverSelectedAssignedBox) dom.driverSelectedAssignedBox.innerHTML = '';
    dom.driverActiveOrdersList.innerHTML = `
      <div class="candelaria-surface rounded-2xl p-8 text-center">
        <p class="text-[#f4f4e6] font-bold">No tienes pedidos asignados en reparto.</p>
        <p class="text-xs text-[#b8c4ab] mt-1">Ve a <strong>Disponibles para Tomar</strong> para tomar pedidos que ya estén listos.</p>
      </div>
    `;
  } else {
    const prioritario = obtenerPedidoPrioritarioDomi(misPedidos);
    if (dom.driverPriorityOrderBox) {
      dom.driverPriorityOrderBox.innerHTML = `
        <div class="space-y-2">
          <div class="text-xs font-black uppercase tracking-wider text-[#e5c100]">📍 Pedido que vas a entregar ahorita</div>
          ${renderizarTarjetaCompletaPedidoDomi(prioritario, true)}
        </div>
      `;
    }

    const seleccionadoSecundario =
      state.pedidoSeleccionadoDomiId && state.pedidoSeleccionadoDomiId !== prioritario.id
        ? misPedidos.find((p) => p.id === state.pedidoSeleccionadoDomiId)
        : null;

    if (dom.driverSelectedAssignedBox) {
      dom.driverSelectedAssignedBox.innerHTML = seleccionadoSecundario
        ? `
          <div class="space-y-2 pt-1">
            <div class="text-xs font-black uppercase tracking-wider text-[#a7e068]">🔎 Detalle del pedido seleccionado</div>
            ${renderizarTarjetaCompletaPedidoDomi(seleccionadoSecundario, false)}
          </div>
        `
        : '';
    }

    const restoLista = misPedidos.filter((p) => p.id !== prioritario.id);
    dom.driverActiveOrdersList.innerHTML = restoLista.length > 0
      ? `
        <div class="space-y-2 pt-2 border-t border-[#2b4d16]/70">
          <div class="text-xs font-black uppercase tracking-wider text-[#c4d0b8]">
            Resto de tus pedidos asignados (toca uno para ver detalles o elegirlo para entregar)
          </div>
          ${restoLista.map((p) => {
            const estaMarcado = state.pedidoSeleccionadoDomiId === p.id;
            return `
              <div
                data-select-domi-order-id="${p.id}"
                class="candelaria-card rounded-xl px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:border-[#e5c100] transition ${estaMarcado ? 'order-row--selected' : ''}"
              >
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="candelaria-btn-secondary text-[#e5c100] text-[11px] font-black px-2 py-0.5 rounded">#${escapeHtml(p.id)}</span>
                    <span class="font-extrabold text-white text-sm truncate">${escapeHtml(p.cliente)}</span>
                  </div>
                  <div class="text-xs text-[#c4d0b8] truncate mt-0.5">📍 ${escapeHtml(p.direccion)}</div>
                </div>
                <div class="text-right shrink-0">
                  <span class="text-base font-black text-[#a7e068] block">${formatMoney(p.valor)}</span>
                  <span class="text-[11px] text-[#e5c100] font-bold">Tocar para ver</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `
      : '';
  }

  if (disponibles.length === 0) {
    dom.driverAvailableOrdersList.innerHTML = `
      <div class="candelaria-surface rounded-2xl p-8 text-center">
        <p class="text-[#f4f4e6] font-bold">No hay pedidos pendientes ni listos en este momento.</p>
      </div>
    `;
  } else {
    dom.driverAvailableOrdersList.innerHTML = disponibles.map((p) => {
      const estaListo = Boolean(p.listoEnCocina);
      return `
        <div class="candelaria-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${estaListo ? '' : 'opacity-80'}">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="bg-[#e5c100]/15 text-[#e5c100] border border-[#e5c100]/40 text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
              <span class="text-xs font-bold ${estaListo ? 'text-[#a7e068]' : 'text-sky-300'}">
                ${estaListo ? '✅ Listo para tomar' : '⏳ En cola (Aún no listo)'}
              </span>
            </div>
            <h3 class="text-lg font-black text-white">${escapeHtml(p.cliente)}</h3>
            <p class="text-sm text-[#d7decb]">📍 ${escapeHtml(p.direccion)}</p>
            <p class="text-xs font-bold text-[#b8c4ab]">
              ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Total: <span class="text-[#a7e068]">${formatMoney(p.valor)}</span> (${escapeHtml(p.medioPago)} • ${escapeHtml(p.estadoCompra)})
            </p>
          </div>
          ${estaListo
            ? `<button type="button" data-action="take-order" data-order-id="${p.id}" class="candelaria-btn-primary font-black py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
                <i class="bi bi-truck mr-1"></i> Tomar Pedido
              </button>`
            : `<button type="button" disabled class="candelaria-btn-secondary opacity-50 cursor-not-allowed font-bold py-3 px-4 rounded-xl text-xs shrink-0">
                Esperando Alistamiento
              </button>`
          }
        </div>
      `;
    }).join('');
  }
}

// =========================================================================
// EXPORTACIÓN A EXCEL (.XLSX) CON PEDIDOS, COSTOS, BALANCE Y CUADRE DE CAJA
// =========================================================================
function exportarReporteExcel() {
  if (typeof XLSX === 'undefined') {
    mostrarToast('❌ No se pudo cargar la librería de Excel. Verifica tu conexión.', 'error');
    return;
  }

  const lista = obtenerPedidosFiltrados();
  const costos = obtenerCostosFiltrados();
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

  const filasCostos = costos.map((c) => ({
    FECHA: c.fecha,
    CATEGORIA: c.categoria,
    ITEM: c.item,
    VALOR: c.valor,
    DESCRIPCION: c.descripcion || '-'
  }));

  const filasBalance = [
    { Concepto: 'Costo Base de Referencia (Jornada)', Valor: state.costoBaseReferencia },
    { Concepto: 'Ventas (Efectivo / Transferencias Pagadas)', Valor: m.ventasCobradasSinDomi },
    { Concepto: '(+) Domicilios (Pagados)', Valor: m.domiciliosCobrados },
    { Concepto: '(-) Costos de Producción y Operación', Valor: -m.costoTotal },
    { Concepto: '(=) Utilidad Neta (Sin contar Debe)', Valor: m.utilidadNetaCobrada },
    { Concepto: 'Pendientes por Cobrar (Debe)', Valor: m.totalDebe },
    { Concepto: '(=) Utilidad Neta Proyectada (Contando Todo)', Valor: m.utilidadNetaTotal },
    { Concepto: 'Ventas en Efectivo (Pagado)', Valor: m.totalEfectivo },
    { Concepto: 'Ventas por Transferencia (Pagado)', Valor: m.totalTransferencia }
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

  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasPedidos.length ? filasPedidos : [{ ID: 'Sin registros' }]), 'Pedidos');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasCostos.length ? filasCostos : [{ ITEM: 'Sin costos registrados' }]), 'Costos y Gastos');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasBalance), 'Estado y Balance');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasCuadre), 'Cuadre Domiciliarios');

  const fechaArchivo = extraerPartesFecha(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `CentralCandess_Reporte_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con Pedidos, Costos, Estado de Resultados y Cuadres.', 'success');
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
  renderizarTablaSheets();
  renderizarCostos();
  renderizarBalance();
  renderizarDomiciliario();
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

  if (dom.editOrderForm) {
    dom.editOrderForm.addEventListener('submit', (e) => {
      e.preventDefault();
      guardarEdicionPedido();
    });
  }

  if (dom.costForm) {
    dom.costForm.addEventListener('submit', (e) => {
      e.preventDefault();
      registrarCostoOperativo();
    });
  }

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
    actualizarBarraInventario();
    actualizarTodasLasVistas();
  });

  dom.historyFilterDate.addEventListener('change', (e) => {
    state.filtroHistorialFecha = e.target.value || obtenerFechaHoyISO();
    actualizarBarraInventario();
    actualizarTodasLasVistas();
  });

  document.querySelectorAll('[data-view]').forEach((btn) => {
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
      const nombreRep = driverBtn.getAttribute('data-driver');
      seleccionarDomiciliario(nombreRep);
      if (state.usuarioActivo === 'domiciliario') {
        cambiarVista('domiciliario');
      }
      return;
    }

    const domiTabBtn = e.target.closest('[data-domi-tab]');
    if (domiTabBtn) {
      cambiarSubVistaDomi(domiTabBtn.getAttribute('data-domi-tab'));
      return;
    }

    const actionBtn = e.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.getAttribute('data-action');
      const orderId = actionBtn.getAttribute('data-order-id');
      const costId = actionBtn.getAttribute('data-cost-id');

      switch (action) {
        case 'toggle-sidebar': alternarSidebar(); break;
        case 'preview-voice': probarVozActual(); break;
        case 'request-logout': solicitarSalirRol(); break;
        case 'cancel-logout': cerrarModalSalirRol(); break;
        case 'confirm-logout': confirmarSalirRol(); break;
        case 'request-reset-system': solicitarReinicioSistema(); break;
        case 'cancel-reset-system': cerrarModalReinicioSistema(); break;
        case 'confirm-reset-system': confirmarReinicioSistema(); break;
        case 'save-inventory': solicitarConfirmacionJornada(); break;
        case 'cancel-update-jornada': cancelarConfirmacionJornada(); break;
        case 'confirm-update-jornada': aplicarActualizacionJornada(); break;
        case 'deselect-order': state.pedidoSeleccionadoId = null; renderizarTablaSheets(); break;
        case 'open-edit-order': abrirModalEditarPedido(orderId); break;
        case 'close-edit-order-modal': cerrarModalEditarPedido(); break;
        case 'open-cancel-order': abrirModalCancelarPedido(orderId); break;
        case 'close-cancel-order-modal': cerrarModalCancelarPedido(); break;
        case 'confirm-cancel-order': confirmarCancelacionPedido(); break;
        case 'delete-cost': eliminarCostoOperativo(costId); break;
        case 'close-cash-and-print': cerrarCuadreEImprimirBalance(); break;
        case 'dismiss-sold-out': cerrarAvisoVentaTotal(); break;
        case 'reopen-sold-out': reabrirAvisoVentaTotal(); break;
        case 'restart-production': reiniciarNuevaProduccion(); break;
        case 'simulate-sheets': simularRegistroDesdeSheets(); break;
        case 'export-excel': exportarReporteExcel(); break;
        case 'repeat-voice': repetirVozActual(); break;
        case 'print-ticket': imprimirTicketPedido(orderId); break;
        case 'mark-ready': marcarPedidoListo(orderId); break;
        case 'request-driver-change': solicitarCambioDomi(); break;
        case 'cancel-driver-change': cerrarModalConfirmacionDomi(); break;
        case 'confirm-driver-change': confirmarCambioDomi(); break;
        case 'take-order': tomarPedidoParaReparto(orderId); break;
        case 'set-priority-domi': marcarPedidoComoEnRutaActual(orderId); break;
        case 'request-return-queue': solicitarDevolverACola(orderId); break;
        case 'cancel-return-queue': cerrarModalDevolverCola(); break;
        case 'confirm-return-queue': confirmarDevolverACola(); break;
        case 'mark-delivered': marcarPedidoEntregado(orderId); break;
      }
      return;
    }

    const domiRowEl = e.target.closest('[data-select-domi-order-id]');
    if (domiRowEl) {
      seleccionarPedidoEnListaDomi(domiRowEl.getAttribute('data-select-domi-order-id'));
      return;
    }

    const rowEl = e.target.closest('[data-select-order-id]');
    if (rowEl) {
      seleccionarPedidoEnTabla(rowEl.getAttribute('data-select-order-id'));
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!document.getElementById('editOrderModal').classList.contains('hidden')) {
        cerrarModalEditarPedido();
        return;
      }
      if (!document.getElementById('cancelOrderModal').classList.contains('hidden')) {
        cerrarModalCancelarPedido();
        return;
      }
      if (!document.getElementById('confirmResetSystemModal').classList.contains('hidden')) {
        cerrarModalReinicioSistema();
        return;
      }
      if (!document.getElementById('confirmUpdateJornadaModal').classList.contains('hidden')) {
        cancelarConfirmacionJornada();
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
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const modalesCerrados = [
      'roleSelectModal',
      'confirmLogoutRoleModal',
      'confirmResetSystemModal',
      'confirmUpdateJornadaModal',
      'cancelOrderModal',
      'editOrderModal',
      'soldOutModal',
      'confirmDriverModal',
      'confirmReturnQueueModal'
    ].every((id) => document.getElementById(id).classList.contains('hidden'));

    if (esVistaCocinaActiva() && modalesCerrados && state.pedidoEnPantallaId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
      marcarPedidoListo(state.pedidoEnPantallaId);
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  cacheDomElements();
  cargarHistorialLocal();
  aplicarEstadoSidebar();
  actualizarRelojBarraSuperior();
  setInterval(actualizarRelojBarraSuperior, 1000);
  if ('speechSynthesis' in window) {
    cargarVoces();
    window.speechSynthesis.onvoiceschanged = cargarVoces;
  }
  establecerFechaHoyPorDefecto();
  precargarFormularioJornada();
  registrarEventos();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
});
