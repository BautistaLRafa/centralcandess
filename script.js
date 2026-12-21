// =========================================================================
// IMPORTACIONES FIREBASE REALTIME DATABASE
// =========================================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  update,
  remove,
  onValue,
  runTransaction
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

// =========================================================================
// CONSTANTES Y ESTADO GLOBAL
// =========================================================================
const PRECIO_PASTEL_NORMAL = 22000;
const PRECIO_PASTEL_FAMILIAR = 18000;
const SABORES = ['pollo', 'cerdo', 'mixto'];
const REPARTIDORES = ['Mateo', 'Rafael'];
const LOW_STOCK_THRESHOLD = 5;
const STORAGE_KEY = 'pasteles_sistema_historial_v1';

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

const ESTILOS_VOZ = {
  natural: { rate: 1.0, pitch: 1.0 },
  clara: { rate: 0.88, pitch: 1.0 },
  dinamica: { rate: 1.15, pitch: 1.05 },
  grave: { rate: 0.94, pitch: 0.82 },
  aguda: { rate: 1.04, pitch: 1.18 }
};

const state = {
  inventario: { pollo: 40, cerdo: 35, mixto: 25 },
  costoBaseReferencia: 880000,
  costosDetallados: [],
  secuenciaCosto: 1,
  basesDomiciliarios: { Mateo: 50000, Rafael: 50000 },
  jornadaIniciada: false,
  avisoVentaTotalMostrado: false,
  pedidos: [],
  secuenciaOrden: 1,
  pedidoEnPantallaId: null,
  ultimoPedidoAnunciadoId: null,
  usuarioActivo: null,
  domiciliarioActivo: null,
  subVistaDomiActual: 'reparto',
  pedidoPendienteDevolverId: null,
  filtroHistorialModo: 'hoy',
  filtroHistorialFecha: '',
  vozSeleccionadaURI: '',
  estiloVoz: 'natural',
  audioHabilitado: false,
  audioCtx: null,
  vocesDisponibles: [],
  valoresJornadaPendientes: null,
  firebaseReady: false,
  suprimirSyncFirebase: false
};

const dom = {};
let db = null;
let pedidosRef = null;
let jornadaRef = null;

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

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setModalVisible(modalId, visible) {
  const el = document.getElementById(modalId);
  if (el) el.classList.toggle('hidden', !visible);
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
  if (dom.balanceDatePicker && !dom.balanceDatePicker.value) {
    dom.balanceDatePicker.value = hoyISO;
  }
  if (!state.filtroHistorialFecha) {
    state.filtroHistorialFecha = hoyISO;
  }
}

/**
 * Respaldo local por fecha: calcula el siguiente consecutivo DDMMYY-XXX
 * según los pedidos existentes de esa fecha en memoria.
 */
function generarIdPedido(fechaISO = null) {
  const { dd, mm, yy, iso } = extraerPartesFecha(fechaISO);
  const existentesFecha = state.pedidos.filter((p) => (p.fechaISO || iso) === iso);
  const maxNum = existentesFecha.reduce((max, p) => {
    const match = String(p.id || '').match(/-(\d+)$/);
    const n = match ? parseInt(match[1], 10) : 0;
    return Math.max(max, Number.isNaN(n) ? 0 : n);
  }, 0);
  const num = String(maxNum + 1).padStart(3, '0');
  return `${dd}${mm}${yy}-${num}`;
}

/**
 * Transacción atómica en Firebase Realtime Database para evitar duplicados
 * o sobrescrituras cuando varios dispositivos crean pedidos a la vez.
 */
async function generarIdPedidoAtomico(fechaISO = null) {
  const { dd, mm, yy, iso } = extraerPartesFecha(fechaISO);
  if (!state.firebaseReady || !db) {
    return generarIdPedido(iso);
  }
  const counterRef = ref(db, `contadores/pedidos/${iso}`);
  try {
    const result = await runTransaction(counterRef, (currentValue) => {
      const val = Number(currentValue);
      return Number.isFinite(val) && val >= 0 ? val + 1 : 1;
    });
    const consecutivo = Number(result.snapshot.val()) || 1;
    return `${dd}${mm}${yy}-${String(consecutivo).padStart(3, '0')}`;
  } catch (err) {
    console.warn('Error en transacción de ID en Firebase, usando respaldo local:', err);
    return generarIdPedido(iso);
  }
}

function guardarJornadaPorFechaFirebase(fechaISO, datosJornada) {
  if (!state.firebaseReady || !db || !fechaISO) return;
  update(ref(db, `jornadasPorFecha/${fechaISO}`), {
    ...datosJornada,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error guardando jornada por fecha:', err));
}

function normalizarCostoItem(item) {
  const categoria = item && item.categoria === 'operativo' ? 'operativo' : 'produccion';
  const concepto = String((item && item.concepto) || '').trim() || 'Costo sin concepto';
  const valor = nonNegInt(item && item.valor);
  const fechaISO = (item && item.fechaISO) || obtenerFechaHoyISO();
  return {
    id: String((item && item.id) || `COST-${Date.now()}`),
    categoria,
    concepto,
    valor,
    fechaISO,
    fecha: (item && item.fecha) || obtenerFechaFormateada(fechaISO)
  };
}

function normalizarPedido(p) {
  if (!p || !p.id) return null;
  const pollo = nonNegInt(p.pollo);
  const cerdo = nonNegInt(p.cerdo);
  const mixto = nonNegInt(p.mixto);
  const totalPasteles = nonNegInt(p.totalPasteles) || (pollo + cerdo + mixto);
  const precioUnitario = Number(p.precioUnitario) === PRECIO_PASTEL_FAMILIAR
    ? PRECIO_PASTEL_FAMILIAR
    : PRECIO_PASTEL_NORMAL;
  const domicilioValor = nonNegInt(p.domicilioValor);
  const fechaISO = p.fechaISO || obtenerFechaHoyISO();
  const estado = p.estado || 'Pendiente';
  const listoEnCocina = Boolean(p.listoEnCocina);
  const enCamino = estado === 'Entregado' ? false : Boolean(p.enCamino);

  return {
    ...p,
    id: String(p.id),
    fechaISO,
    fecha: p.fecha || obtenerFechaFormateada(fechaISO),
    cliente: String(p.cliente || ''),
    domi: String(p.domi || ''),
    domicilioValor,
    precioUnitario,
    descuentoFamiliar: Boolean(p.descuentoFamiliar) || precioUnitario === PRECIO_PASTEL_FAMILIAR,
    pollo,
    cerdo,
    mixto,
    totalPasteles,
    direccion: String(p.direccion || ''),
    telefono: String(p.telefono || ''),
    estado,
    listoEnCocina,
    enCamino,
    valor: nonNegInt(p.valor) || (totalPasteles * precioUnitario + domicilioValor),
    medioPago: p.medioPago || 'Efectivo',
    estadoCompra: p.estadoCompra || 'Debe',
    obs: String(p.obs || ''),
    motivoCancelacion: String(p.motivoCancelacion || ''),
    creadoEn: Number(p.creadoEn) || 0
  };
}

function guardarHistorialLocal() {
  try {
    const payload = {
      inventario: state.inventario,
      costoBaseReferencia: state.costoBaseReferencia,
      costosDetallados: state.costosDetallados,
      secuenciaCosto: state.secuenciaCosto,
      basesDomiciliarios: state.basesDomiciliarios,
      jornadaIniciada: state.jornadaIniciada,
      avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
      pedidos: state.pedidos,
      secuenciaOrden: state.secuenciaOrden,
      vozSeleccionadaURI: state.vozSeleccionadaURI,
      estiloVoz: state.estiloVoz
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('No se pudo guardar historial local:', err);
  }
}

function cargarHistorialLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.inventario) state.inventario = { ...state.inventario, ...saved.inventario };
    if (typeof saved.costoBaseReferencia === 'number') state.costoBaseReferencia = saved.costoBaseReferencia;
    if (Array.isArray(saved.costosDetallados)) {
      state.costosDetallados = saved.costosDetallados.map(normalizarCostoItem);
    }
    if (typeof saved.secuenciaCosto === 'number') state.secuenciaCosto = saved.secuenciaCosto;
    if (saved.basesDomiciliarios) state.basesDomiciliarios = { ...state.basesDomiciliarios, ...saved.basesDomiciliarios };
    if (typeof saved.jornadaIniciada === 'boolean') state.jornadaIniciada = saved.jornadaIniciada;
    if (typeof saved.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = saved.avisoVentaTotalMostrado;
    if (Array.isArray(saved.pedidos)) {
      state.pedidos = saved.pedidos.map(normalizarPedido).filter(Boolean);
    }
    if (typeof saved.secuenciaOrden === 'number') state.secuenciaOrden = saved.secuenciaOrden;
    if (typeof saved.vozSeleccionadaURI === 'string') state.vozSeleccionadaURI = saved.vozSeleccionadaURI;
    if (typeof saved.estiloVoz === 'string') state.estiloVoz = saved.estiloVoz;
  } catch (err) {
    console.warn('No se pudo leer historial local:', err);
  }
}

function inicializarFirebase() {
  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    pedidosRef = ref(db, 'pedidos');
    jornadaRef = ref(db, 'jornadaActual');
    state.firebaseReady = true;

    onValue(jornadaRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) return;

      state.suprimirSyncFirebase = true;
      if (data.inventario) {
        state.inventario = {
          pollo: nonNegInt(data.inventario.pollo),
          cerdo: nonNegInt(data.inventario.cerdo),
          mixto: nonNegInt(data.inventario.mixto)
        };
      }
      if (typeof data.costoBaseReferencia === 'number') {
        state.costoBaseReferencia = nonNegInt(data.costoBaseReferencia);
      }
      if (Array.isArray(data.costosDetallados)) {
        state.costosDetallados = data.costosDetallados.map(normalizarCostoItem);
      } else if (data.costosDetallados && typeof data.costosDetallados === 'object') {
        state.costosDetallados = Object.values(data.costosDetallados).map(normalizarCostoItem);
      }
      if (typeof data.secuenciaCosto === 'number') {
        state.secuenciaCosto = data.secuenciaCosto;
      }
      if (data.basesDomiciliarios) {
        state.basesDomiciliarios = {
          Mateo: nonNegInt(data.basesDomiciliarios.Mateo),
          Rafael: nonNegInt(data.basesDomiciliarios.Rafael)
        };
      }
      if (typeof data.jornadaIniciada === 'boolean') {
        state.jornadaIniciada = data.jornadaIniciada;
      }
      if (typeof data.avisoVentaTotalMostrado === 'boolean') {
        state.avisoVentaTotalMostrado = data.avisoVentaTotalMostrado;
      }
      if (typeof data.secuenciaOrden === 'number') {
        state.secuenciaOrden = Math.max(state.secuenciaOrden, data.secuenciaOrden);
      }
      guardarHistorialLocal();
      actualizarBarraInventario();
      actualizarTodasLasVistas();
      state.suprimirSyncFirebase = false;
    });

    onValue(pedidosRef, (snapshot) => {
      const data = snapshot.val();
      const lista = data
        ? Object.values(data).map(normalizarPedido).filter(Boolean)
        : [];
      lista.sort((a, b) => (a.creadoEn || 0) - (b.creadoEn || 0));
      state.pedidos = lista;
      guardarHistorialLocal();
      actualizarTodasLasVistas();
      verificarVentaTotal();
    });
  } catch (err) {
    console.warn('Firebase no disponible, operando en modo local:', err);
    state.firebaseReady = false;
  }
}

function sincronizarJornadaFirebase() {
  if (!state.firebaseReady || !jornadaRef || state.suprimirSyncFirebase) return;
  update(jornadaRef, {
    inventario: state.inventario,
    costoBaseReferencia: state.costoBaseReferencia,
    costosDetallados: state.costosDetallados,
    secuenciaCosto: state.secuenciaCosto,
    basesDomiciliarios: state.basesDomiciliarios,
    jornadaIniciada: state.jornadaIniciada,
    avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
    secuenciaOrden: state.secuenciaOrden,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error sincronizando jornada:', err));
}

function guardarPedidoFirebase(pedido) {
  if (!state.firebaseReady || !db || !pedido || !pedido.id) return;
  set(ref(db, `pedidos/${pedido.id}`), pedido)
    .catch((err) => console.warn('Error guardando pedido en Firebase:', err));
}

function actualizarPedidoFirebase(pedidoId, cambios) {
  if (!state.firebaseReady || !db || !pedidoId) return;
  update(ref(db, `pedidos/${pedidoId}`), cambios)
    .catch((err) => console.warn('Error actualizando pedido en Firebase:', err));
}

function eliminarPedidoFirebase(pedidoId) {
  if (!state.firebaseReady || !db || !pedidoId) return;
  remove(ref(db, `pedidos/${pedidoId}`))
    .catch((err) => console.warn('Error eliminando pedido en Firebase:', err));
}

function obtenerPedidosActivos(lista = state.pedidos) {
  return lista.filter((p) => p.estado !== 'Cancelado');
}

function obtenerPedidosFiltrados() {
  const hoyISO = obtenerFechaHoyISO();
  if (state.filtroHistorialModo === 'todo') {
    return state.pedidos;
  }
  if (state.filtroHistorialModo === 'fecha') {
    const objetivo = state.filtroHistorialFecha || hoyISO;
    return state.pedidos.filter((p) => (p.fechaISO || hoyISO) === objetivo);
  }
  return state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO);
}

function esPedidoEnRutaOAsignado(p) {
  return p.estado === 'En reparto' || (p.estado === 'Pendiente' && Boolean(p.domi));
}

function configurarLogosRepositorio() {
  const imgs = [
    { img: document.getElementById('loginLogoImg'), fallback: document.getElementById('loginLogoFallback') },
    { img: document.getElementById('headerLogoImg'), fallback: null }
  ];

  imgs.forEach(({ img, fallback }) => {
    if (!img) return;
    const onFail = () => {
      img.classList.add('hidden');
      if (fallback) fallback.classList.remove('hidden');
    };
    img.addEventListener('error', onFail);
    img.addEventListener('load', () => {
      img.classList.remove('hidden');
      if (fallback) fallback.classList.add('hidden');
    });
    if (img.complete && img.naturalWidth === 0) onFail();
  });
}

function cacheDomElements() {
  const ids = [
    'toastContainer', 'roleSelectModal', 'loginForm', 'loginUser', 'loginPass',
    'confirmLogoutRoleModal', 'confirmCurrentRoleLabel', 'soldOutModal', 'soldOutSummary',
    'btnSoldOutBanner', 'confirmDriverModal', 'confirmCurrentDriver', 'confirmReturnQueueModal',
    'confirmReturnOrderId', 'cancelOrderModal', 'cancelOrderIdLabel', 'cancelOrderReasonInput',
    'invModal', 'modalTitle', 'modalSubtitle', 'initPollo', 'initCerdo',
    'initMixto', 'initCostoBase', 'initBaseMateo', 'initBaseRafael',
    'confirmUpdateJornadaModal', 'confirmJornadaSummary',
    'pillPollo', 'pillCerdo', 'pillMixto', 'stockPollo', 'stockCerdo', 'stockMixto',
    'pillEquilibrio', 'iconEquilibrio', 'textoEquilibrio', 'btnAdminAjustar', 'mainNav',
    'countCola', 'countListos', 'countReparto', 'countEntregados', 'voiceSelector',
    'kitchenStage', 'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'descuentoFamiliarCheck', 'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs',
    'driverLogin', 'driverPanel', 'driverNameTitle', 'badgeMateo', 'badgeRafael',
    'tabDomiReparto', 'tabDomiDisponibles', 'countMisRepartos', 'countDisponiblesReparto',
    'driverSubViewReparto', 'driverActiveOrdersList', 'driverSubViewDisponibles',
    'driverAvailableOrdersList', 'historyFilterMode', 'historyFilterDate', 'sheetsTableBody',
    'balanceDatePicker', 'balScopeSubtitle', 'balVentasPasteles', 'balDetallePasteles',
    'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad', 'balUtilidadNeta',
    'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios', 'pgIngresosPasteles',
    'pgIngresosDomis', 'pgCostoProd', 'pgUtilidadBruta', 'pgGastosOp', 'pgUtilidadNeta',
    'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe', 'balDriversGrid',
    'costForm', 'costCategoria', 'costConcepto', 'costValor', 'costosListaBody',
    'totalCostosProduccionDet', 'totalGastosOperativosDet', 'totalCostosConsolidadoDet'
  ];

  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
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
// MOTOR DE AUDIO Y SÍNTESIS DE VOZ
// =========================================================================
function cargarVoces() {
  if (!('speechSynthesis' in window)) return;
  state.vocesDisponibles = window.speechSynthesis.getVoices() || [];

  if (dom.voiceSelector) {
    const previa = state.vozSeleccionadaURI || dom.voiceSelector.value;
    const ordenadas = [...state.vocesDisponibles].sort((a, b) => {
      const aEs = a.lang && a.lang.toLowerCase().startsWith('es') ? -1 : 1;
      const bEs = b.lang && b.lang.toLowerCase().startsWith('es') ? -1 : 1;
      if (aEs !== bEs) return aEs - bEs;
      return (a.name || '').localeCompare(b.name || '');
    });

    dom.voiceSelector.innerHTML = '<option value="">🔊 Voz automática en español</option>';
    ordenadas.forEach((voz) => {
      const opt = document.createElement('option');
      opt.value = voz.voiceURI || voz.name;
      opt.textContent = `${voz.name} (${voz.lang})`;
      dom.voiceSelector.appendChild(opt);
    });
    if (previa) dom.voiceSelector.value = previa;
  }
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

function reproducirCampanaDeBox() {
  return new Promise((resolve) => {
    if (!state.audioHabilitado) {
      resolve();
      return;
    }
    const formatos = ['mp3', 'wav', 'ogg'];
    let resuelto = false;

    const finalizar = () => {
      if (resuelto) return;
      resuelto = true;
      resolve();
    };

    const intentar = (idx) => {
      if (idx >= formatos.length) {
        tocarTimbre();
        setTimeout(finalizar, 700);
        return;
      }
      const audio = new Audio(`campana-de-box.${formatos[idx]}`);
      audio.volume = 0.9;
      audio.onended = finalizar;
      audio.onerror = () => intentar(idx + 1);
      audio.play().catch(() => intentar(idx + 1));
    };

    intentar(0);
  });
}

function hablar(texto, onDone = null) {
  if (!state.audioHabilitado || !('speechSynthesis' in window)) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(texto);
    if (state.vocesDisponibles.length === 0) {
      state.vocesDisponibles = window.speechSynthesis.getVoices();
    }

    const uri = dom.voiceSelector ? dom.voiceSelector.value : state.vozSeleccionadaURI;
    let voz = null;
    if (uri) {
      voz = state.vocesDisponibles.find((v) => v.voiceURI === uri || v.name === uri);
    }
    if (!voz) {
      voz = state.vocesDisponibles.find((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
    }
    if (voz) utterance.voice = voz;

    const cfg = ESTILOS_VOZ[state.estiloVoz] || ESTILOS_VOZ.natural;
    utterance.lang = (voz && voz.lang) || 'es-CO';
    utterance.rate = cfg.rate;
    utterance.pitch = cfg.pitch;
    utterance.volume = 1.0;

    if (typeof onDone === 'function') {
      let terminado = false;
      const finish = () => {
        if (terminado) return;
        terminado = true;
        onDone();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      setTimeout(finish, 6500);
    }

    window.speechSynthesis.speak(utterance);
  } catch (e) {
    console.warn('Error en síntesis de voz:', e);
    if (typeof onDone === 'function') onDone();
  }
}

function reproducirAperturaJornada() {
  desbloquearAudio();
  hablar('Encomienda tus obras al Señor, y tus propósitos se afianzarán.', async () => {
    await reproducirCampanaDeBox();
    hablar('Iniciamos la jornada de hoy.');
  });
}

function construirTextoAnuncioPedido(pedido) {
  const items = [];
  if (pedido.pollo > 0) items.push(`${pedido.pollo} ${pedido.pollo === 1 ? 'pastel de pollo' : 'pasteles de pollo'}`);
  if (pedido.cerdo > 0) items.push(`${pedido.cerdo} ${pedido.cerdo === 1 ? 'pastel de cerdo' : 'pasteles de cerdo'}`);
  if (pedido.mixto > 0) items.push(`${pedido.mixto} ${pedido.mixto === 1 ? 'pastel mixto' : 'pasteles mixtos'}`);

  let texto = `Atención cocina. ${items.join(', ')} para ${pedido.cliente}.`;
  if (pedido.descuentoFamiliar) {
    texto += ' Precio familiar.';
  }
  if (pedido.obs && pedido.obs.trim() !== '') {
    texto += ` Observación: ${pedido.obs}.`;
  }
  return texto;
}

function anunciarPedidoEnVozAlta(pedido, onDone = null) {
  tocarTimbre();
  const texto = construirTextoAnuncioPedido(pedido);
  setTimeout(() => hablar(texto, onDone), 450);
}

function repetirVozActual() {
  desbloquearAudio();
  const actual = state.pedidos.find((p) => p.id === state.pedidoEnPantallaId);
  if (actual) anunciarPedidoEnVozAlta(actual);
}

function esVistaCocinaActiva() {
  const el = document.getElementById('view-cocina');
  return Boolean(el && !el.classList.contains('hidden'));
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
    dom.modalTitle.textContent = 'Jornada del dia';
    dom.modalSubtitle.textContent = 'Configura el inventario inicial, costo base de referencia y base en efectivo de cada domiciliario.';
    setModalVisible('invModal', true);
  } else {
    cambiarVista(configUser.vistaInicial);
    mostrarToast(`✅ Bienvenido, ${configUser.nombre}`, 'success');
  }
}

function solicitarSalirRol() {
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
// INVENTARIO, COSTOS DETALLADOS, BASES, VENTA TOTAL Y EQUILIBRIO
// =========================================================================
function totalPastelesVendidos(lista = state.pedidos) {
  return obtenerPedidosActivos(lista).reduce((acc, p) => {
    const cant = nonNegInt(p.totalPasteles) || (nonNegInt(p.pollo) + nonNegInt(p.cerdo) + nonNegInt(p.mixto));
    return acc + cant;
  }, 0);
}

function obtenerCostosFiltradosPorFecha(fechaISO = null) {
  if (!fechaISO) return state.costosDetallados;
  return state.costosDetallados.filter((c) => (c.fechaISO || obtenerFechaHoyISO()) === fechaISO);
}

function sumarCostosPorCategoria(categoria, fechaISO = null) {
  return obtenerCostosFiltradosPorFecha(fechaISO)
    .filter((c) => c.categoria === categoria)
    .reduce((acc, c) => acc + nonNegInt(c.valor), 0);
}

function obtenerCostoTotalOperativo(fechaISO = null) {
  const prodDet = sumarCostosPorCategoria('produccion', fechaISO);
  const opDet = sumarCostosPorCategoria('operativo', fechaISO);
  const baseRef = (prodDet === 0 && opDet === 0) ? nonNegInt(state.costoBaseReferencia) : 0;
  return {
    produccion: prodDet + baseRef,
    operativo: opDet,
    total: prodDet + opDet + baseRef
  };
}

function minimoPastelesEquilibrio(fechaISO = null) {
  const costos = obtenerCostoTotalOperativo(fechaISO);
  return costos.total > 0 ? Math.ceil(costos.total / PRECIO_PASTEL_NORMAL) : 0;
}

function inventarioAgotado() {
  return (nonNegInt(state.inventario.pollo) + nonNegInt(state.inventario.cerdo) + nonNegInt(state.inventario.mixto)) <= 0;
}

function poblarResumenVentaTotal() {
  const hoyISO = obtenerFechaHoyISO();
  const pedidosHoy = obtenerPedidosActivos(state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO));
  const vendidos = totalPastelesVendidos(pedidosHoy);
  const recaudado = pedidosHoy.reduce((acc, p) => acc + nonNegInt(p.valor), 0);

  if (dom.soldOutSummary) {
    dom.soldOutSummary.innerHTML = `
      <div>
        <span class="text-xs text-[#d6dec8]/75 block">Pasteles Vendidos Hoy</span>
        <span class="text-lg font-black text-[#e5a93c]">${vendidos} unidades</span>
      </div>
      <div>
        <span class="text-xs text-[#d6dec8]/75 block">Total Ventas Hoy</span>
        <span class="text-lg font-black text-emerald-300">${formatMoney(recaudado)}</span>
      </div>
    `;
  }
}

function mostrarAvisoVentaTotalAhora() {
  poblarResumenVentaTotal();
  setModalVisible('soldOutModal', true);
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
    dom.btnSubmitOrder.textContent = agotado
      ? '🛑 Inventario Agotado — No se pueden crear más pedidos'
      : '✅ Guardar Pedido y Enviar a Cocina';
  }

  if (!agotado) {
    state.avisoVentaTotalMostrado = false;
    return;
  }

  poblarResumenVentaTotal();
}

function cerrarAvisoVentaTotal() {
  setModalVisible('soldOutModal', false);
  if (state.usuarioActivo === 'admin') {
    cambiarVista('balance');
  }
  mostrarToast('📊 Aviso cerrado. Puedes consultar Balance, P&G, Cuadres y Cocina libremente.', 'info');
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

function guardarInventarioYActivar() {
  const pollo = nonNegInt(dom.initPollo.value);
  const cerdo = nonNegInt(dom.initCerdo.value);
  const mixto = nonNegInt(dom.initMixto.value);
  const costoBaseReferencia = nonNegInt(dom.initCostoBase ? dom.initCostoBase.value : state.costoBaseReferencia);
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);

  if (pollo + cerdo + mixto === 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario para iniciar.', 'warning');
    return;
  }

  state.valoresJornadaPendientes = {
    pollo,
    cerdo,
    mixto,
    costoBaseReferencia,
    baseMateo,
    baseRafael
  };

  if (dom.confirmJornadaSummary) {
    dom.confirmJornadaSummary.innerHTML = `
      <div>• Inventario: <strong>${pollo} Pollo, ${cerdo} Cerdo, ${mixto} Mixto</strong></div>
      <div>• Costo base de referencia: <strong>${formatMoney(costoBaseReferencia)}</strong></div>
      <div>• Bases efectivo: <strong>Mateo ${formatMoney(baseMateo)} • Rafael ${formatMoney(baseRafael)}</strong></div>
    `;
  }

  setModalVisible('invModal', false);
  setModalVisible('confirmUpdateJornadaModal', true);
}

function cancelarConfirmacionJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('invModal', true);
}

function aplicarActualizacionJornada() {
  if (!state.valoresJornadaPendientes) return;
  const { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael } = state.valoresJornadaPendientes;
  const fuePrimeraApertura = !state.jornadaIniciada;
  const hoyISO = obtenerFechaHoyISO();

  state.inventario = { pollo, cerdo, mixto };
  state.costoBaseReferencia = costoBaseReferencia;
  state.basesDomiciliarios = { Mateo: baseMateo, Rafael: baseRafael };
  state.jornadaIniciada = true;
  state.avisoVentaTotalMostrado = false;
  state.valoresJornadaPendientes = null;
  desbloquearAudio();
  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  guardarJornadaPorFechaFirebase(hoyISO, {
    fechaISO: hoyISO,
    inventarioAsignado: { pollo, cerdo, mixto },
    costoBaseReferencia,
    basesDomiciliarios: { Mateo: baseMateo, Rafael: baseRafael }
  });

  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('soldOutModal', false);
  actualizarBarraInventario();
  verificarVentaTotal();
  cambiarVista('cocina');

  if (fuePrimeraApertura) {
    reproducirAperturaJornada();
  }
  mostrarToast('✅ Jornada actualizada y sincronizada. Listo en Alistamiento.', 'success');
}

function abrirAjusteInventario() {
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo el usuario Admin puede modificar inventario, costos y bases.', 'warning');
    return;
  }
  dom.modalTitle.textContent = 'Jornada del dia';
  dom.modalSubtitle.textContent = 'Actualiza el inventario disponible, costo base de referencia o base de domiciliarios.';
  dom.initPollo.value = state.inventario.pollo;
  dom.initCerdo.value = state.inventario.cerdo;
  dom.initMixto.value = state.inventario.mixto;
  if (dom.initCostoBase) dom.initCostoBase.value = state.costoBaseReferencia;
  dom.initBaseMateo.value = state.basesDomiciliarios.Mateo;
  dom.initBaseRafael.value = state.basesDomiciliarios.Rafael;
  setModalVisible('invModal', true);
}

function agregarCostoDetallado() {
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo Admin puede registrar costos.', 'warning');
    return;
  }
  const categoria = dom.costCategoria && dom.costCategoria.value === 'operativo' ? 'operativo' : 'produccion';
  const concepto = dom.costConcepto ? dom.costConcepto.value.trim() : '';
  const valor = nonNegInt(dom.costValor ? dom.costValor.value : 0);

  if (!concepto) {
    mostrarToast('⚠️ Escribe el concepto del costo o gasto.', 'warning');
    return;
  }
  if (valor <= 0) {
    mostrarToast('⚠️ Ingresa un valor mayor a $0.', 'warning');
    return;
  }

  const fechaISO = (dom.balanceDatePicker && dom.balanceDatePicker.value) || obtenerFechaHoyISO();
  const item = normalizarCostoItem({
    id: `COST-${String(state.secuenciaCosto++).padStart(3, '0')}-${Date.now().toString().slice(-4)}`,
    categoria,
    concepto,
    valor,
    fechaISO,
    fecha: obtenerFechaFormateada(fechaISO)
  });

  state.costosDetallados.push(item);
  if (dom.costConcepto) dom.costConcepto.value = '';
  if (dom.costValor) dom.costValor.value = '';

  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  actualizarBarraInventario();
  renderizarBalance();
  mostrarToast(`✅ ${categoria === 'produccion' ? 'Costo de producción' : 'Gasto operativo'} agregado.`, 'success');
}

function eliminarCostoDetallado(costoId) {
  if (state.usuarioActivo !== 'admin') return;
  state.costosDetallados = state.costosDetallados.filter((c) => c.id !== costoId);
  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  actualizarBarraInventario();
  renderizarBalance();
  mostrarToast('🗑️ Registro de costo eliminado.', 'info');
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

  const hoyISO = obtenerFechaHoyISO();
  const pedidosHoy = state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO);
  const vendidos = totalPastelesVendidos(pedidosHoy);
  const minimo = minimoPastelesEquilibrio(hoyISO);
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

  if (esActiva) {
    btn.className = 'nav-btn cc-gold-btn px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else if (vistaBtn === 'sheets') {
    btn.className = 'nav-btn bg-[#10320b] hover:bg-[#1a4712] text-emerald-300 border border-emerald-400/35 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else if (vistaBtn === 'balance') {
    btn.className = 'nav-btn bg-[#10320b] hover:bg-[#1a4712] text-[#e5a93c] border border-[#c88719]/35 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else {
    btn.className = 'nav-btn bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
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

  actualizarTodasLasVistas();
}

// =========================================================================
// REGISTRO DE PEDIDOS
// =========================================================================
function obtenerPrecioUnitarioActualFormulario() {
  return dom.descuentoFamiliarCheck && dom.descuentoFamiliarCheck.checked
    ? PRECIO_PASTEL_FAMILIAR
    : PRECIO_PASTEL_NORMAL;
}

function leerCantidadesFormulario() {
  return {
    pollo: nonNegInt(dom.cantPollo.value),
    cerdo: nonNegInt(dom.cantCerdo.value),
    mixto: nonNegInt(dom.cantMixto.value),
    domicilio: nonNegInt(dom.valorDomicilio.value),
    precioUnitario: obtenerPrecioUnitarioActualFormulario()
  };
}

function cambiarCantidad(inputId, delta) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.value = Math.max(0, nonNegInt(input.value) + delta);
  recalcularTotalForm();
}

function recalcularTotalForm() {
  const { pollo, cerdo, mixto, domicilio, precioUnitario } = leerCantidadesFormulario();
  const total = ((pollo + cerdo + mixto) * precioUnitario) + domicilio;
  if (dom.formTotalDisplay) dom.formTotalDisplay.textContent = formatMoney(total);
}

async function validarYCrearPedido(datos) {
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
  const precioUnitario = Number(datos.precioUnitario) || obtenerPrecioUnitarioActualFormulario();
  const descuentoFamiliar = precioUnitario === PRECIO_PASTEL_FAMILIAR;
  const fechaInfo = extraerPartesFecha(datos.fechaISO || obtenerFechaHoyISO());
  const quedaAgotadoConEstePedido = inventarioAgotado();
  const idUnico = await generarIdPedidoAtomico(fechaInfo.iso);

  const nuevoPedido = {
    id: idUnico,
    fecha: obtenerFechaFormateada(fechaInfo.iso),
    fechaISO: fechaInfo.iso,
    cliente: datos.cliente,
    domi: '',
    domicilioValor,
    precioUnitario,
    descuentoFamiliar,
    cerdo: nonNegInt(datos.cerdo),
    pollo: nonNegInt(datos.pollo),
    mixto: nonNegInt(datos.mixto),
    totalPasteles: nonNegInt(totalPasteles),
    direccion: datos.direccion,
    telefono: datos.telefono,
    estado: 'Pendiente',
    listoEnCocina: false,
    enCamino: false,
    valor: (nonNegInt(totalPasteles) * precioUnitario) + nonNegInt(domicilioValor),
    medioPago: datos.medioPago || 'Efectivo',
    estadoCompra: datos.estadoCompra || 'Debe',
    obs: datos.obs || '',
    motivoCancelacion: '',
    creadoEn: Date.now()
  };

  if (!state.pedidos.some((p) => p.id === nuevoPedido.id)) {
    state.pedidos.push(nuevoPedido);
  }
  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  guardarPedidoFirebase(nuevoPedido);
  actualizarTodasLasVistas();

  if (quedaAgotadoConEstePedido && !state.avisoVentaTotalMostrado) {
    state.avisoVentaTotalMostrado = true;
    sincronizarJornadaFirebase();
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

async function registrarPedidoManual() {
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
  const { pollo, cerdo, mixto, domicilio, precioUnitario } = leerCantidadesFormulario();

  if (!cliente || !telefono || !direccion) {
    mostrarToast('⚠️ Completa nombre, teléfono y dirección del cliente.', 'warning');
    return;
  }

  const creado = await validarYCrearPedido({
    fechaISO, cliente, telefono, direccion, medioPago, estadoCompra, domicilio, precioUnitario, pollo, cerdo, mixto, obs
  });

  if (creado) {
    dom.orderForm.reset();
    establecerFechaHoyPorDefecto();
    dom.cantPollo.value = 0;
    dom.cantCerdo.value = 0;
    dom.cantMixto.value = 0;
    dom.valorDomicilio.value = 0;
    if (dom.descuentoFamiliarCheck) dom.descuentoFamiliarCheck.checked = false;
    recalcularTotalForm();
    mostrarToast(`✅ Pedido ${creado.id} guardado (${creado.fecha}) y enviado a cola.`, 'success');
  }
}

// =========================================================================
// VISTA 1: COCINA / ALISTAMIENTO (COLA FIFO FILTRADA POR JORNADA DE HOY)
// =========================================================================
function renderizarCocina() {
  const hoyISO = obtenerFechaHoyISO();
  const pedidosHoy = state.pedidos.filter((p) => (p.fechaISO || hoyISO) === hoyISO);

  const enCola = pedidosHoy.filter((p) => p.estado === 'Pendiente' && !p.listoEnCocina);
  const listos = pedidosHoy.filter((p) => p.estado === 'Pendiente' && p.listoEnCocina);
  const enReparto = pedidosHoy.filter((p) => esPedidoEnRutaOAsignado(p));
  const entregados = pedidosHoy.filter((p) => p.estado === 'Entregado');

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
      <h2 class="text-2xl sm:text-3xl font-black text-[#f2f5e9]">Sin pedidos pendientes por alistar</h2>
      <p class="text-[#d6dec8]/80 mt-2 max-w-md text-sm sm:text-base">
        Cuando ingrese un nuevo pedido hoy, sonará el timbre y se dictará en voz alta automáticamente.
      </p>
    `;
    return;
  }

  const actual = enCola[0];
  stage.className = 'kitchen-stage kitchen-stage--active rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';

  const tarjetasSabores = [
    actual.pollo > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5a93c] block">${actual.pollo}</span><span class="text-sm font-extrabold text-[#f2f5e9] mt-1 block">🐔 Pollo</span></div>` : '',
    actual.cerdo > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5a93c] block">${actual.cerdo}</span><span class="text-sm font-extrabold text-[#f2f5e9] mt-1 block">🐷 Cerdo</span></div>` : '',
    actual.mixto > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-[#e5a93c] block">${actual.mixto}</span><span class="text-sm font-extrabold text-[#f2f5e9] mt-1 block">🍖🍗 Mixto</span></div>` : ''
  ].join('');

  stage.innerHTML = `
    <div class="flex flex-wrap items-center justify-center gap-2 mb-3">
      <span class="cc-gold-btn text-xs sm:text-sm px-3.5 py-1 rounded-full uppercase tracking-wide">
        Orden #${escapeHtml(actual.id)}
      </span>
      <span class="bg-[#10320b] text-[#d6dec8] text-xs font-bold px-3 py-1 rounded-full">
        🕒 ${escapeHtml(actual.fecha)}
      </span>
      ${actual.descuentoFamiliar ? '<span class="bg-amber-500/20 text-amber-200 border border-amber-400/40 text-xs font-extrabold px-3 py-1 rounded-full">👨‍👩‍👧‍👦 Precio Familiar ($18k)</span>' : ''}
      ${enCola.length > 1 ? `<span class="bg-[#26631d]/40 text-emerald-200 border border-emerald-400/40 text-xs font-bold px-3 py-1 rounded-full">+${enCola.length - 1} en espera</span>` : ''}
    </div>

    <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight">${escapeHtml(actual.cliente)}</h1>
    <p class="text-[#d6dec8]/80 text-sm sm:text-base mt-1">📍 ${escapeHtml(actual.direccion)} • 📞 ${escapeHtml(actual.telefono)}</p>

    <div class="flex flex-wrap justify-center gap-4 my-6">
      ${tarjetasSabores}
    </div>

    ${actual.obs ? `<div class="bg-[#c88719]/20 border border-[#c88719]/45 text-[#fde68a] px-4 py-2.5 rounded-xl text-sm font-bold mb-5 max-w-lg">⚠️ Nota: ${escapeHtml(actual.obs)}</div>` : ''}

    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-md">
      <button type="button" data-action="repeat-voice" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] border border-[#c88719]/35 font-bold py-4 px-5 rounded-2xl text-base transition cursor-pointer">
        🔊 Repetir Voz
      </button>
      <button type="button" data-action="mark-ready" data-order-id="${escapeHtml(actual.id)}" class="flex-1 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-[#071b06] font-black py-4 px-6 rounded-2xl text-lg transition shadow-lg cursor-pointer">
        ✅ LISTO (Espacio)
      </button>
    </div>
    <p class="text-xs text-[#d6dec8]/60 mt-3">Oprime la tecla <strong>Espacio</strong> o el botón verde para pasar al siguiente pedido</p>
  `;

  if (state.pedidoEnPantallaId !== actual.id) {
    state.pedidoEnPantallaId = actual.id;
    if (state.ultimoPedidoAnunciadoId !== actual.id) {
      state.ultimoPedidoAnunciadoId = actual.id;
      anunciarPedidoEnVozAlta(actual);
    }
  }
}

function marcarPedidoListo(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (pedido && !pedido.listoEnCocina) {
    pedido.listoEnCocina = true;
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, { listoEnCocina: true });
    mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO.`, 'success', 2500);
    actualizarTodasLasVistas();
  }
}

// =========================================================================
// VISTA 3: DOMICILIARIO
// =========================================================================
function seleccionarDomiciliario(nombre) {
  state.domiciliarioActivo = nombre;
  dom.driverLogin.classList.add('hidden');
  dom.driverPanel.classList.remove('hidden');
  dom.driverNameTitle.textContent = nombre;
  const misRepartos = state.pedidos.filter((p) => p.domi === nombre && p.estado !== 'Entregado' && p.estado !== 'Cancelado');
  cambiarSubVistaDomi(misRepartos.length > 0 ? 'reparto' : 'disponibles');
  renderizarDomiciliario();
}

function cambiarSubVistaDomi(subvista) {
  state.subVistaDomiActual = subvista;
  const esReparto = subvista === 'reparto';

  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', esReparto);

  dom.tabDomiReparto.className = esReparto
    ? 'bg-[#26631d] text-white border border-emerald-300/40 font-extrabold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-[#10320b] hover:bg-[#1a4712] text-[#d6dec8] font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';

  dom.tabDomiDisponibles.className = !esReparto
    ? 'cc-gold-btn py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-[#10320b] hover:bg-[#1a4712] text-[#d6dec8] font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';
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
    pedido.enCamino = false;
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, {
      domi: pedido.domi,
      estado: pedido.estado,
      enCamino: false
    });
    mostrarToast(`🛵 Pedido ${pedido.id} asignado a ${state.domiciliarioActivo}.`, 'success');
    actualizarTodasLasVistas();
  }
}

function alternarEnCamino(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Entregado' || pedido.estado === 'Cancelado') return;
  pedido.enCamino = !pedido.enCamino;
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, { enCamino: pedido.enCamino });
  mostrarToast(
    pedido.enCamino ? `🚦 Pedido ${pedido.id} marcado EN CAMINO.` : `⏸️ Pedido ${pedido.id} pausado en reparto.`,
    'info',
    2500
  );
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
    pedido.enCamino = false;
    pedido.listoEnCocina = false;
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, {
      domi: '',
      estado: 'Pendiente',
      enCamino: false,
      listoEnCocina: false
    });
    mostrarToast(`↩️ Pedido ${pedido.id} devuelto a la cola.`, 'warning');
  }
  cerrarModalDevolverCola();
  actualizarTodasLasVistas();
}

function marcarPedidoEntregado(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;
  const selectPago = document.getElementById(`pagoDomi-${id}`);
  if (selectPago && selectPago.value) {
    pedido.medioPago = selectPago.value;
  }
  pedido.estado = 'Entregado';
  pedido.enCamino = false;
  pedido.estadoCompra = 'Pagado';
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, {
    estado: 'Entregado',
    enCamino: false,
    estadoCompra: 'Pagado',
    medioPago: pedido.medioPago
  });
  mostrarToast(`✅ Pedido ${pedido.id} marcado como ENTREGADO (${pedido.medioPago}).`, 'success');
  actualizarTodasLasVistas();
}

function abrirModalCancelarPedido(id) {
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo Admin puede cancelar pedidos.', 'warning');
    return;
  }
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;
  state.pedidoPendienteDevolverId = id;
  if (dom.cancelOrderIdLabel) dom.cancelOrderIdLabel.textContent = `#${id}`;
  if (dom.cancelOrderReasonInput) dom.cancelOrderReasonInput.value = '';
  setModalVisible('cancelOrderModal', true);
}

function cerrarModalCancelarPedido() {
  state.pedidoPendienteDevolverId = null;
  setModalVisible('cancelOrderModal', false);
}

function confirmarCancelarPedido() {
  if (!state.pedidoPendienteDevolverId) return;
  const pedido = state.pedidos.find((p) => p.id === state.pedidoPendienteDevolverId);
  if (!pedido) return;

  const motivo = dom.cancelOrderReasonInput ? dom.cancelOrderReasonInput.value.trim() : '';
  if (!motivo) {
    mostrarToast('⚠️ Escribe el motivo de cancelación.', 'warning');
    return;
  }

  SABORES.forEach((sabor) => {
    state.inventario[sabor] = nonNegInt(state.inventario[sabor]) + nonNegInt(pedido[sabor]);
  });

  pedido.estado = 'Cancelado';
  pedido.enCamino = false;
  pedido.motivoCancelacion = motivo;

  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  actualizarPedidoFirebase(pedido.id, {
    estado: 'Cancelado',
    enCamino: false,
    motivoCancelacion: motivo
  });
  actualizarBarraInventario();
  verificarVentaTotal();
  cerrarModalCancelarPedido();
  actualizarTodasLasVistas();
  mostrarToast(`🛑 Pedido ${pedido.id} cancelado e inventario reintegrado.`, 'warning');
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
      <div class="cc-surface rounded-2xl p-8 text-center">
        <p class="text-[#f2f5e9] font-bold">No tienes pedidos asignados en reparto.</p>
        <p class="text-xs text-[#d6dec8]/75 mt-1">Ve a la pestaña <strong>Disponibles para Tomar</strong> para seleccionar domicilios.</p>
      </div>
    `;
  } else {
    dom.driverActiveOrdersList.innerHTML = misPedidos.map((p) => {
      const telLimpio = p.telefono.replace(/\D/g, '');
      const telWhatsApp = telLimpio.startsWith('57') ? telLimpio : `57${telLimpio}`;
      const msgWa = encodeURIComponent(`Hola ${p.cliente}, soy ${state.domiciliarioActivo} de los pasteles. Voy en camino con tu pedido #${p.id} hacia ${p.direccion}.`);

      return `
        <div class="cc-surface border-2 ${p.enCamino ? 'border-sky-400' : 'border-[#c88719]/60'} rounded-2xl p-5 shadow-lg space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="cc-gold-btn text-xs px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
                <span class="text-xs font-bold ${p.listoEnCocina ? 'text-emerald-300' : 'text-[#e5a93c]'}">
                  ${p.listoEnCocina ? '✅ Listo en cocina' : '⏳ Alistando en cocina'}
                </span>
                ${p.enCamino ? '<span class="bg-sky-500/20 text-sky-200 border border-sky-400/40 text-xs font-extrabold px-2.5 py-0.5 rounded-full">🚦 En camino</span>' : ''}
                ${p.descuentoFamiliar ? '<span class="bg-amber-500/20 text-amber-200 border border-amber-400/40 text-xs font-extrabold px-2 py-0.5 rounded-full">Familiar $18k</span>' : ''}
              </div>
              <h3 class="text-xl font-black text-white mt-1">${escapeHtml(p.cliente)}</h3>
              <p class="text-sm text-[#d6dec8]">📍 ${escapeHtml(p.direccion)}</p>
            </div>
            <div class="text-right">
              <span class="text-xs text-[#d6dec8]/75 block">Total a Cobrar</span>
              <span class="text-2xl font-black text-emerald-300">${formatMoney(p.valor)}</span>
              <span class="text-xs font-bold block ${p.estadoCompra === 'Pagado' ? 'text-emerald-300' : 'text-[#e5a93c]'}">${escapeHtml(p.estadoCompra)}</span>
            </div>
          </div>

          <div class="cc-subsurface rounded-xl p-3 text-sm flex flex-wrap gap-3 font-bold text-[#f2f5e9]">
            ${p.pollo > 0 ? `<span>🐔 ${p.pollo} Pollo</span>` : ''}
            ${p.cerdo > 0 ? `<span>🐷 ${p.cerdo} Cerdo</span>` : ''}
            ${p.mixto > 0 ? `<span>🍖🍗 ${p.mixto} Mixto</span>` : ''}
            ${p.domicilioValor > 0 ? `<span class="text-[#d6dec8]/75">(Domi: ${formatMoney(p.domicilioValor)})</span>` : ''}
          </div>

          ${p.obs ? `<p class="text-xs bg-[#c88719]/20 border border-[#c88719]/40 text-[#fde68a] px-3 py-2 rounded-lg">⚠️ ${escapeHtml(p.obs)}</p>` : ''}

          <div class="grid grid-cols-3 gap-2">
            <a href="tel:${escapeHtml(telLimpio)}" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] font-bold py-2.5 px-3 rounded-xl text-xs sm:text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>📞</span> <span>Llamar</span>
            </a>
            <a href="https://wa.me/${escapeHtml(telWhatsApp)}?text=${msgWa}" target="_blank" rel="noopener noreferrer" class="bg-[#26631d]/40 hover:bg-[#26631d]/60 border border-emerald-400/40 text-emerald-200 font-bold py-2.5 px-3 rounded-xl text-xs sm:text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>💬</span> <span>WhatsApp</span>
            </a>
            <button type="button" data-action="toggle-en-camino" data-order-id="${escapeHtml(p.id)}" class="${p.enCamino ? 'bg-sky-500 text-slate-950' : 'bg-[#10320b] hover:bg-[#1a4712] text-sky-300 border border-sky-400/35'} font-extrabold py-2.5 px-3 rounded-xl text-xs sm:text-sm transition cursor-pointer">
              ${p.enCamino ? '✅ En camino' : '🚦 En camino'}
            </button>
          </div>

          <div class="pt-3 border-t border-[#f2f5e9]/15 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button type="button" data-action="request-return-queue" data-order-id="${escapeHtml(p.id)}" class="bg-[#10320b] hover:bg-red-950/80 hover:text-red-200 border border-[#f2f5e9]/15 text-[#d6dec8] font-bold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
              ↩️ Quitar y poner en cola
            </button>

            <div class="flex items-center gap-2">
              <select id="pagoDomi-${escapeHtml(p.id)}" class="cc-field rounded-xl px-3 py-2.5 text-sm font-bold">
                <option value="Efectivo" ${p.medioPago === 'Efectivo' ? 'selected' : ''}>💵 Efectivo</option>
                <option value="Transferencia" ${p.medioPago === 'Transferencia' ? 'selected' : ''}>🏦 Transferencia</option>
              </select>
              <button type="button" data-action="mark-delivered" data-order-id="${escapeHtml(p.id)}" class="bg-emerald-500 hover:bg-emerald-400 text-[#071b06] font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer">
                ✅ Entregado
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  if (disponibles.length === 0) {
    dom.driverAvailableOrdersList.innerHTML = `
      <div class="cc-surface rounded-2xl p-8 text-center">
        <p class="text-[#f2f5e9] font-bold">No hay pedidos disponibles sin asignar en este momento.</p>
      </div>
    `;
  } else {
    dom.driverAvailableOrdersList.innerHTML = disponibles.map((p) => `
      <div class="cc-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="bg-[#c88719]/25 text-[#e5a93c] border border-[#c88719]/40 text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
            <span class="text-xs font-bold ${p.listoEnCocina ? 'text-emerald-300' : 'text-sky-300'}">
              ${p.listoEnCocina ? '✅ Listo para llevar' : '⏳ En cocina'}
            </span>
          </div>
          <h3 class="text-lg font-black text-white">${escapeHtml(p.cliente)}</h3>
          <p class="text-sm text-[#d6dec8]">📍 ${escapeHtml(p.direccion)}</p>
          <p class="text-xs font-bold text-[#d6dec8]/80">
            ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Total: <span class="text-emerald-300">${formatMoney(p.valor)}</span> (${escapeHtml(p.medioPago)})
          </p>
        </div>
        <button type="button" data-action="take-order" data-order-id="${escapeHtml(p.id)}" class="cc-gold-btn py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
          🛵 Tomar Pedido
        </button>
      </div>
    `).join('');
  }
}

// =========================================================================
// VISTA 4: HISTORIAL Y TABLA GOOGLE SHEETS
// =========================================================================
function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;

  dom.historyFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
  const pedidosVisibles = obtenerPedidosFiltrados();
  const esAdmin = state.usuarioActivo === 'admin';

  if (pedidosVisibles.length === 0) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="${esAdmin ? 16 : 15}" class="py-8 text-center text-[#d6dec8]/75 font-semibold">
          No hay registros para el filtro seleccionado. Crea un pedido para verlo aquí.
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = pedidosVisibles.map((p) => {
    const estadoClase =
      p.estado === 'Entregado' ? 'status-badge--entregado' :
      p.estado === 'Cancelado' ? 'buy-badge--debe' :
      p.estado === 'En reparto' ? 'status-badge--reparto' :
      'status-badge--pendiente';

    const compraClase = p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe';
    const obsTexto = p.estado === 'Cancelado' && p.motivoCancelacion
      ? `CANCELADO: ${p.motivoCancelacion}`
      : (p.obs || '-');

    const accionAdminHtml = esAdmin
      ? `<td class="py-2.5 px-3 text-center">
          ${p.estado !== 'Cancelado'
            ? `<button type="button" data-action="cancel-order" data-order-id="${escapeHtml(p.id)}" class="bg-red-950/80 hover:bg-red-800 text-red-200 border border-red-500/40 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer">Cancelar</button>`
            : '<span class="text-[11px] text-red-300/70 font-semibold">Anulado</span>'}
        </td>`
      : '';

    return `
      <tr class="hover:bg-[#10320b]/55 transition ${p.estado === 'Cancelado' ? 'opacity-65' : ''}">
        <td class="py-2.5 px-3 font-black text-[#e5a93c]">${escapeHtml(p.id)}</td>
        <td class="py-2.5 px-3 text-[#d6dec8]">${escapeHtml(p.fecha)}</td>
        <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(p.cliente)}</td>
        <td class="py-2.5 px-3 font-bold text-emerald-200">${escapeHtml(p.domi || '-')}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.cerdo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.pollo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.mixto}</td>
        <td class="py-2.5 px-3 text-center font-black text-[#e5a93c]">${p.totalPasteles}</td>
        <td class="py-2.5 px-3 text-[#d6dec8]">${escapeHtml(p.direccion)}</td>
        <td class="py-2.5 px-3 text-[#d6dec8]">${escapeHtml(p.telefono)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${estadoClase}">${escapeHtml(p.estado)}</span></td>
        <td class="py-2.5 px-3 font-black text-emerald-300">${formatMoney(p.valor)}</td>
        <td class="py-2.5 px-3 font-semibold text-[#f2f5e9]">${escapeHtml(p.medioPago)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${compraClase}">${escapeHtml(p.estadoCompra)}</span></td>
        <td class="py-2.5 px-3 text-[#d6dec8]/75">${escapeHtml(obsTexto)}</td>
        ${accionAdminHtml}
      </tr>
    `;
  }).join('');
}

// =========================================================================
// VISTA 5: BALANCE FINANCIERO, ESTADO DE RESULTADOS (P&G) Y CUADRE CAJA
// =========================================================================
function sumarRecaudo(listaPedidos, medioPago, estadoCompra) {
  return obtenerPedidosActivos(listaPedidos)
    .filter((p) => p.medioPago === medioPago && p.estadoCompra === estadoCompra)
    .reduce((acc, p) => acc + nonNegInt(p.valor), 0);
}

function calcularMetricasBalance(listaPedidos, fechaISO = null) {
  const activos = obtenerPedidosActivos(listaPedidos);
  const vendidos = totalPastelesVendidos(activos);
  const ventasPasteles = activos.reduce((acc, p) => {
    const cant = nonNegInt(p.totalPasteles) || (nonNegInt(p.pollo) + nonNegInt(p.cerdo) + nonNegInt(p.mixto));
    const precio = Number(p.precioUnitario) === PRECIO_PASTEL_FAMILIAR ? PRECIO_PASTEL_FAMILIAR : PRECIO_PASTEL_NORMAL;
    return acc + (cant * precio);
  }, 0);
  const totalDomicilios = activos.reduce((acc, p) => acc + nonNegInt(p.domicilioValor), 0);
  const totalGeneral = ventasPasteles + totalDomicilios;
  const costos = obtenerCostoTotalOperativo(fechaISO);
  const utilidadBruta = ventasPasteles - costos.produccion;
  const utilidadNeta = utilidadBruta - costos.operativo;
  const minimo = minimoPastelesEquilibrio(fechaISO);
  const totalEfectivo = sumarRecaudo(activos, 'Efectivo', 'Pagado');
  const totalTransferencia = sumarRecaudo(activos, 'Transferencia', 'Pagado');
  const totalDebe = activos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + nonNegInt(p.valor), 0);

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = nonNegInt(state.basesDomiciliarios[nombre]);
    const pedidosDomi = activos.filter((p) => p.domi === nombre);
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
    totalGeneral,
    costoProduccion: costos.produccion,
    gastosOperativos: costos.operativo,
    utilidadBruta,
    utilidadNeta,
    minimo,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    cuadresDomi
  };
}

function renderizarCostosDetallados(fechaConsulta) {
  const costosFecha = obtenerCostosFiltradosPorFecha(fechaConsulta);
  const prodDet = sumarCostosPorCategoria('produccion', fechaConsulta);
  const opDet = sumarCostosPorCategoria('operativo', fechaConsulta);
  const costos = obtenerCostoTotalOperativo(fechaConsulta);

  if (dom.totalCostosProduccionDet) dom.totalCostosProduccionDet.textContent = formatMoney(costos.produccion);
  if (dom.totalGastosOperativosDet) dom.totalGastosOperativosDet.textContent = formatMoney(costos.operativo);
  if (dom.totalCostosConsolidadoDet) dom.totalCostosConsolidadoDet.textContent = formatMoney(costos.total);

  if (!dom.costosListaBody) return;

  if (costosFecha.length === 0) {
    const baseRefHtml = state.costoBaseReferencia > 0
      ? `<tr class="bg-[#10320b]/40">
          <td class="py-2.5 px-3 text-amber-300 font-bold">Base Referencia</td>
          <td class="py-2.5 px-3 text-white font-semibold">Costo base de producción de la jornada</td>
          <td class="py-2.5 px-3 text-right font-black text-emerald-300">${formatMoney(state.costoBaseReferencia)}</td>
          <td class="py-2.5 px-3 text-center text-[#d6dec8]/60 text-xs">Config. Día</td>
        </tr>`
      : '';
    dom.costosListaBody.innerHTML = baseRefHtml || `
      <tr>
        <td colspan="4" class="py-5 text-center text-[#d6dec8]/70 text-xs">
          No hay costos detallados registrados para esta fecha.
        </td>
      </tr>
    `;
    return;
  }

  dom.costosListaBody.innerHTML = costosFecha.map((c) => `
    <tr class="hover:bg-[#10320b]/50 transition">
      <td class="py-2.5 px-3 font-bold ${c.categoria === 'produccion' ? 'text-red-300' : 'text-amber-300'}">
        ${c.categoria === 'produccion' ? '🏭 Producción' : '🧾 Operativo'}
      </td>
      <td class="py-2.5 px-3 text-white font-semibold">${escapeHtml(c.concepto)}</td>
      <td class="py-2.5 px-3 text-right font-black text-emerald-300">${formatMoney(c.valor)}</td>
      <td class="py-2.5 px-3 text-center">
        <button type="button" data-action="delete-cost" data-cost-id="${escapeHtml(c.id)}" class="bg-red-950/75 hover:bg-red-800 text-red-200 border border-red-500/35 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer">
          Eliminar
        </button>
      </td>
    </tr>
  `).join('');
}

function renderizarBalance() {
  if (!dom.balVentasPasteles) return;

  const fechaConsulta = dom.balanceDatePicker && dom.balanceDatePicker.value
    ? dom.balanceDatePicker.value
    : obtenerFechaHoyISO();

  const listaActiva = state.pedidos.filter(
    (p) => (p.fechaISO || obtenerFechaHoyISO()) === fechaConsulta
  );
  const m = calcularMetricasBalance(listaActiva, fechaConsulta);

  dom.balScopeSubtitle.textContent = `Fecha consultada: ${obtenerFechaFormateada(fechaConsulta)} • Estado de Resultados (P&G) y cuadre de caja.`;

  dom.balVentasPasteles.textContent = formatMoney(m.ventasPasteles);
  dom.balDetallePasteles.textContent = `${m.vendidos} pasteles vendidos`;

  dom.balCostoProduccion.textContent = formatMoney(m.costoProduccion);
  dom.balPuntoEquilibrioInfo.textContent = `Meta equilibrio: ${m.minimo} pasteles`;

  dom.balUtilidadNeta.textContent = `${m.utilidadNeta < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNeta))}`;
  if (m.utilidadNeta >= 0) {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-emerald-300 mt-1 block';
    dom.balCardUtilidad.className = 'cc-subsurface border-2 border-emerald-400/60 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-emerald-300 mt-1 block';
    dom.balEstadoUtilidad.textContent = '✅ Costos y gastos cubiertos • En ganancia';
  } else {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-[#e5a93c] mt-1 block';
    dom.balCardUtilidad.className = 'cc-subsurface border-2 border-[#c88719]/40 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-[#e5a93c] mt-1 block';
    dom.balEstadoUtilidad.textContent = `Faltan ${Math.max(0, m.minimo - m.vendidos)} pasteles para equilibrio`;
  }

  dom.balTotalGeneral.textContent = formatMoney(m.totalGeneral);
  dom.balTotalDomicilios.textContent = `Incluye ${formatMoney(m.totalDomicilios)} de domicilios`;

  if (dom.pgIngresosPasteles) dom.pgIngresosPasteles.textContent = formatMoney(m.ventasPasteles);
  if (dom.pgIngresosDomis) dom.pgIngresosDomis.textContent = formatMoney(m.totalDomicilios);
  if (dom.pgCostoProd) dom.pgCostoProd.textContent = `-${formatMoney(m.costoProduccion)}`;
  if (dom.pgUtilidadBruta) {
    dom.pgUtilidadBruta.textContent = `${m.utilidadBruta < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadBruta))}`;
  }
  if (dom.pgGastosOp) dom.pgGastosOp.textContent = `-${formatMoney(m.gastosOperativos)}`;
  if (dom.pgUtilidadNeta) {
    dom.pgUtilidadNeta.textContent = `${m.utilidadNeta < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNeta))}`;
    dom.pgUtilidadNeta.className = m.utilidadNeta >= 0 ? 'text-emerald-300 text-lg' : 'text-red-400 text-lg';
  }

  dom.balTotalEfectivo.textContent = formatMoney(m.totalEfectivo);
  dom.balTotalTransferencia.textContent = formatMoney(m.totalTransferencia);
  dom.balTotalDebe.textContent = formatMoney(m.totalDebe);

  dom.balDriversGrid.innerHTML = m.cuadresDomi.map((d) => `
    <div class="cc-subsurface rounded-2xl p-5 space-y-3">
      <div class="flex items-center justify-between border-b border-[#f2f5e9]/15 pb-3">
        <div class="flex items-center gap-2.5">
          <span class="text-2xl">${d.nombre === 'Mateo' ? '🧢' : '🪖'}</span>
          <div>
            <h4 class="text-lg font-black text-white">${escapeHtml(d.nombre)}</h4>
            <span class="text-xs text-[#d6dec8]/75">${d.entregadosCount} entregados • ${d.enRutaCount} en ruta</span>
          </div>
        </div>
        <span class="bg-[#10320b] border border-[#c88719]/40 text-[#e5a93c] text-xs font-bold px-3 py-1 rounded-full">
          Base: ${formatMoney(d.baseInicial)}
        </span>
      </div>

      <div class="space-y-2 text-sm">
        <div class="flex justify-between text-[#d6dec8]">
          <span>Base inicial entregada:</span>
          <span class="font-bold">${formatMoney(d.baseInicial)}</span>
        </div>
        <div class="flex justify-between text-emerald-300">
          <span>+ Cobrado en Efectivo:</span>
          <span class="font-bold">${formatMoney(d.efectivoCobrado)}</span>
        </div>
        <div class="flex justify-between text-sky-300">
          <span>Cobrado por Transferencia:</span>
          <span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span>
        </div>
        <div class="pt-2 border-t border-[#f2f5e9]/15 flex justify-between items-center">
          <span class="font-extrabold text-[#f2f5e9]">💵 Total Efectivo a Entregar en Caja:</span>
          <span class="text-lg font-black text-emerald-300">${formatMoney(d.totalEfectivoEntregar)}</span>
        </div>
      </div>
    </div>
  `).join('');

  renderizarCostosDetallados(fechaConsulta);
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
  const fechaRef = state.filtroHistorialModo === 'fecha'
    ? (state.filtroHistorialFecha || obtenerFechaHoyISO())
    : obtenerFechaHoyISO();
  const m = calcularMetricasBalance(lista, state.filtroHistorialModo === 'todo' ? null : fechaRef);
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
    'PRECIO UNITARIO': p.precioUnitario || PRECIO_PASTEL_NORMAL,
    'DESCUENTO FAMILIAR': p.descuentoFamiliar ? 'SI' : 'NO',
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
    { Concepto: 'Ventas Brutas (Pasteles)', Valor: m.ventasPasteles, Detalle: `${m.vendidos} pasteles vendidos` },
    { Concepto: 'Costo de Producción', Valor: m.costoProduccion, Detalle: `Meta equilibrio: ${m.minimo} pasteles` },
    { Concepto: 'Utilidad Bruta', Valor: m.utilidadBruta, Detalle: 'Ventas de pasteles menos costo de producción' },
    { Concepto: 'Gastos Operativos', Valor: m.gastosOperativos, Detalle: 'Gastos operativos registrados' },
    { Concepto: 'Utilidad Neta', Valor: m.utilidadNeta, Detalle: m.utilidadNeta >= 0 ? 'Costos y gastos cubiertos' : 'Pendiente cubrir costos/gastos' },
    { Concepto: 'Total Domicilios', Valor: m.totalDomicilios, Detalle: 'Suma de valores de envío' },
    { Concepto: 'Total Recaudado General', Valor: m.totalGeneral, Detalle: 'Pasteles + Domicilios' },
    { Concepto: 'Ventas en Efectivo (Pagado)', Valor: m.totalEfectivo, Detalle: 'Pagos confirmados en efectivo' },
    { Concepto: 'Ventas por Transferencia (Pagado)', Valor: m.totalTransferencia, Detalle: 'Pagos confirmados por transferencia' },
    { Concepto: 'Pendiente por Cobrar (Debe)', Valor: m.totalDebe, Detalle: 'Pedidos con estado Debe' }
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
  XLSX.utils.book_append_sheet(libro, hojaBalance, 'Balance y P&G');
  XLSX.utils.book_append_sheet(libro, hojaCuadre, 'Cuadre Domiciliarios');

  const fechaArchivo = extraerPartesFecha(fechaRef);
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `CentralCandess_Pasteles_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con Pedidos, Balance P&G y Cuadres.', 'success');
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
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

  if (dom.costForm) {
    dom.costForm.addEventListener('submit', (e) => {
      e.preventDefault();
      agregarCostoDetallado();
    });
  }

  document.querySelectorAll('.qty-input').forEach((input) => {
    input.addEventListener('input', recalcularTotalForm);
  });

  if (dom.descuentoFamiliarCheck) {
    dom.descuentoFamiliarCheck.addEventListener('change', recalcularTotalForm);
  }

  dom.valorDomicilio.addEventListener('input', recalcularTotalForm);

  dom.historyFilterMode.addEventListener('change', (e) => {
    state.filtroHistorialModo = e.target.value;
    actualizarTodasLasVistas();
  });

  dom.historyFilterDate.addEventListener('change', (e) => {
    state.filtroHistorialFecha = e.target.value || obtenerFechaHoyISO();
    actualizarTodasLasVistas();
  });

  if (dom.balanceDatePicker) {
    dom.balanceDatePicker.addEventListener('change', () => {
      renderizarBalance();
    });
  }

  if (dom.voiceSelector) {
    dom.voiceSelector.addEventListener('change', (e) => {
      state.vozSeleccionadaURI = e.target.value;
      guardarHistorialLocal();
      probarVozCocina();
    });
  }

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
    const costId = actionBtn.getAttribute('data-cost-id');

    switch (action) {
      case 'request-logout': solicitarSalirRol(); break;
      case 'cancel-logout': cerrarModalSalirRol(); break;
      case 'confirm-logout': confirmarSalirRol(); break;
      case 'dismiss-sold-out': cerrarAvisoVentaTotal(); break;
      case 'reopen-sold-out': reabrirAvisoVentaTotal(); break;
      case 'restart-production': reiniciarNuevaProduccion(); break;
      case 'open-config': abrirAjusteInventario(); break;
      case 'save-inventory': guardarInventarioYActivar(); break;
      case 'cancel-update-jornada': cancelarConfirmacionJornada(); break;
      case 'confirm-update-jornada': aplicarActualizacionJornada(); break;
      case 'export-excel': exportarReporteExcel(); break;
      case 'repeat-voice': repetirVozActual(); break;
      case 'mark-ready': marcarPedidoListo(orderId); break;
      case 'request-driver-change': solicitarCambioDomi(); break;
      case 'cancel-driver-change': cerrarModalConfirmacionDomi(); break;
      case 'confirm-driver-change': confirmarCambioDomi(); break;
      case 'take-order': tomarPedidoParaReparto(orderId); break;
      case 'toggle-en-camino': alternarEnCamino(orderId); break;
      case 'request-return-queue': solicitarDevolverACola(orderId); break;
      case 'cancel-return-queue': cerrarModalDevolverCola(); break;
      case 'confirm-return-queue': confirmarDevolverACola(); break;
      case 'mark-delivered': marcarPedidoEntregado(orderId); break;
      case 'cancel-order': abrirModalCancelarPedido(orderId); break;
      case 'close-cancel-order': cerrarModalCancelarPedido(); break;
      case 'confirm-cancel-order': confirmarCancelarPedido(); break;
      case 'delete-cost': eliminarCostoDetallado(costId); break;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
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
      'invModal',
      'confirmUpdateJornadaModal',
      'soldOutModal',
      'confirmDriverModal',
      'confirmReturnQueueModal',
      'cancelOrderModal'
    ].every((id) => {
      const el = document.getElementById(id);
      return !el || el.classList.contains('hidden');
    });

    if (cocinaVisible && modalesCerrados && state.pedidoEnPantallaId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
      marcarPedidoListo(state.pedidoEnPantallaId);
    }
  });
}

function probarVozCocina() {
  desbloquearAudio();
  tocarTimbre();
  setTimeout(() => {
    hablar('Atención cocina. 2 pasteles de pollo y 1 pastel mixto para María Fernanda.');
  }, 350);
}

window.addEventListener('DOMContentLoaded', () => {
  cacheDomElements();
  configurarLogosRepositorio();
  cargarHistorialLocal();
  inicializarFirebase();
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
