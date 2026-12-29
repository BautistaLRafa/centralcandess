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

const TIPOS_DESCUENTO = {
  cliente_fiel: {
    key: 'cliente_fiel',
    label: 'Cliente fiel',
    monto: 2000,
    btnId: 'btnDescClienteFiel',
    activeRing: 'ring-2 ring-purple-400 border-purple-400 bg-purple-950/70',
    totalText: 'text-purple-300',
    totalBorder: 'border-purple-400/70'
  },
  familiar: {
    key: 'familiar',
    label: 'Familiar',
    monto: 3000,
    btnId: 'btnDescFamiliar',
    activeRing: 'ring-2 ring-blue-400 border-blue-400 bg-blue-950/70',
    totalText: 'text-blue-300',
    totalBorder: 'border-blue-400/70'
  },
  especial: {
    key: 'especial',
    label: 'Especial',
    monto: 4000,
    btnId: 'btnDescEspecial',
    activeRing: 'ring-2 ring-orange-400 border-orange-400 bg-orange-950/70',
    totalText: 'text-orange-300',
    totalBorder: 'border-orange-400/70'
  },
  promo: {
    key: 'promo',
    label: 'Promo',
    monto: 6000,
    btnId: 'btnDescPromo',
    activeRing: 'ring-2 ring-amber-400 border-amber-400 bg-amber-950/70',
    totalText: 'text-amber-300',
    totalBorder: 'border-amber-400/70'
  }
};

const state = {
  inventario: { pollo: 40, cerdo: 35, mixto: 25 },
  costoBaseReferencia: 490000,
  costosDetallados: [],
  secuenciaCosto: 55,
  basesDomiciliarios: { Mateo: 50000, Rafael: 50000 },
  jornadaIniciada: false,
  avisoVentaTotalMostrado: false,
  pedidos: [],
  secuenciaOrden: 1,
  pedidoEnPantallaId: null,
  ultimoPedidoAnunciadoId: null,
  pedidoSeleccionadoId: null,
  pedidoPendienteEditarId: null,
  pedidoPendienteCancelarId: null,
  pedidosExpandidosDomi: [],
  busquedaHistorial: '',
  usuarioActivo: null,
  domiciliarioActivo: null,
  subVistaDomiActual: 'reparto',
  pedidoPendienteDevolverId: null,
  descuentoActivoKey: null,
  descuentoFamiliarActivo: false,
  precioPersonalizadoActivo: false,
  precioPersonalizadoValor: null,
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
let jornadaRef = null;
let inventarioGlobalRef = null;
let pedidosRef = null;
let costosRef = null;
let jornadasFechaRef = null;

// =========================================================================
// UTILIDADES DE FORMATO, FECHA, HISTORIAL Y DOM
// =========================================================================
function formatMoney(value) {
  return '$' + nonNegInt(value).toLocaleString('es-CO');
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

function obtenerMaxConsecutivoPedidosFecha(fechaISO) {
  const { iso } = extraerPartesFecha(fechaISO);
  return state.pedidos
    .filter((p) => (p.fechaISO || iso) === iso)
    .reduce((max, p) => {
      const match = String(p.id || '').match(/-(\d+)$/);
      const n = match ? parseInt(match[1], 10) : 0;
      return Math.max(max, Number.isNaN(n) ? 0 : n);
    }, 0);
}

function generarIdPedido(fechaISO = null) {
  const { dd, mm, yy, iso } = extraerPartesFecha(fechaISO);
  const maxExistente = obtenerMaxConsecutivoPedidosFecha(iso);
  const num = String(maxExistente + 1).padStart(3, '0');
  return `${dd}${mm}${yy}-${num}`;
}

async function generarIdPedidoAtomico(fechaISO = null) {
  const { dd, mm, yy, iso } = extraerPartesFecha(fechaISO);
  const maxExistente = obtenerMaxConsecutivoPedidosFecha(iso);

  if (!state.firebaseReady || !db) {
    return generarIdPedido(iso);
  }

  const counterRef = ref(db, `contadores/pedidos/${iso}`);
  try {
    const result = await runTransaction(counterRef, (currentValue) => {
      const actual = Number(currentValue);
      const base = Number.isFinite(actual) && actual >= 0 ? actual : 0;
      return Math.max(base, maxExistente) + 1;
    });
    const consecutivo = Math.max(Number(result.snapshot.val()) || 1, maxExistente + 1);
    state.secuenciaOrden = Math.max(state.secuenciaOrden, consecutivo);
    return `${dd}${mm}${yy}-${String(consecutivo).padStart(3, '0')}`;
  } catch (err) {
    console.warn('Error en transacción de ID en Firebase, usando respaldo local:', err);
    return generarIdPedido(iso);
  }
}

function normalizarCostoItem(item) {
  const categoriaRaw = String((item && item.categoria) || 'produccion').toLowerCase();
  const categoria = categoriaRaw.includes('operat') ? 'operativo' : 'produccion';
  const concepto = String((item && (item.concepto || item.item || item.descripcion)) || '').trim() || 'Costo sin concepto';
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
  const precioUnitario = Number(p.precioUnitario) > 0
    ? Number(p.precioUnitario)
    : (p.descuentoFamiliar ? PRECIO_PASTEL_FAMILIAR : PRECIO_PASTEL_NORMAL);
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
    descuentoTipo: p.descuentoTipo || null,
    descuentoMonto: nonNegInt(p.descuentoMonto),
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

// =========================================================================
// SINCRONIZACIÓN FIREBASE (SIN DUPLICACIONES)
// =========================================================================
function inicializarFirebase() {
  try {
    if (!firebaseConfig || !firebaseConfig.databaseURL || firebaseConfig.databaseURL.includes('TU_PROYECTO')) {
      mostrarToast('⚠️ Configura firebase-config.js para sincronizar PC y teléfono en tiempo real.', 'warning', 5000);
      return;
    }

    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    pedidosRef = ref(db, 'pedidos');
    inventarioGlobalRef = ref(db, 'inventarioGlobal');
    jornadaRef = ref(db, 'jornada');
    costosRef = ref(db, 'costos');
    jornadasFechaRef = ref(db, 'jornadasPorFecha');
    state.firebaseReady = true;

    onValue(inventarioGlobalRef, (snapshot) => {
      const invData = snapshot.val();
      if (!invData) return;

      state.suprimirSyncFirebase = true;
      state.inventario = {
        pollo: nonNegInt(invData.pollo),
        cerdo: nonNegInt(invData.cerdo),
        mixto: nonNegInt(invData.mixto)
      };
      guardarHistorialLocal();
      actualizarBarraInventario();
      verificarVentaTotal();
      state.suprimirSyncFirebase = false;
    });

    onValue(jornadaRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) return;

      state.suprimirSyncFirebase = true;
      if (data.inventario && (!state.inventario || (
        state.inventario.pollo === 0 &&
        state.inventario.cerdo === 0 &&
        state.inventario.mixto === 0
      ))) {
        state.inventario = {
          pollo: nonNegInt(data.inventario.pollo),
          cerdo: nonNegInt(data.inventario.cerdo),
          mixto: nonNegInt(data.inventario.mixto)
        };
      }
      if (typeof data.costoBaseReferencia === 'number') {
        state.costoBaseReferencia = nonNegInt(data.costoBaseReferencia);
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

    onValue(costosRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) return;
      state.suprimirSyncFirebase = true;
      state.costosDetallados = Object.values(data).map(normalizarCostoItem);
      guardarHistorialLocal();
      actualizarBarraInventario();
      renderizarBalance();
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
  if (!state.firebaseReady || !db || state.suprimirSyncFirebase) return;

  const ahora = Date.now();
  const invPayload = {
    pollo: nonNegInt(state.inventario.pollo),
    cerdo: nonNegInt(state.inventario.cerdo),
    mixto: nonNegInt(state.inventario.mixto),
    actualizadoEn: ahora
  };

  set(ref(db, 'inventarioGlobal'), invPayload)
    .catch((err) => console.warn('Error sincronizando inventarioGlobal:', err));

  if (jornadaRef) {
    update(jornadaRef, {
      inventario: invPayload,
      costoBaseReferencia: nonNegInt(state.costoBaseReferencia),
      secuenciaCosto: nonNegInt(state.secuenciaCosto),
      basesDomiciliarios: {
        Mateo: nonNegInt(state.basesDomiciliarios.Mateo),
        Rafael: nonNegInt(state.basesDomiciliarios.Rafael)
      },
      jornadaIniciada: Boolean(state.jornadaIniciada),
      avisoVentaTotalMostrado: Boolean(state.avisoVentaTotalMostrado),
      secuenciaOrden: nonNegInt(state.secuenciaOrden),
      actualizadoEn: ahora
    }).catch((err) => console.warn('Error sincronizando jornada:', err));
  }
}

function guardarJornadaPorFechaFirebase(fechaISO, datosJornada) {
  if (!state.firebaseReady || !db || !fechaISO) return;
  const { iso } = extraerPartesFecha(fechaISO);
  update(ref(db, `jornadasPorFecha/${iso}`), {
    fechaISO: iso,
    fecha: obtenerFechaFormateada(iso),
    ...datosJornada,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error guardando jornada por fecha:', err));
}

function guardarCostoFirebase(costo) {
  if (!state.firebaseReady || !db || !costo || !costo.id) return;
  set(ref(db, `costos/${costo.id}`), {
    ...normalizarCostoItem(costo),
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error guardando costo en Firebase:', err));
}

function eliminarCostoFirebase(costoId) {
  if (!state.firebaseReady || !db || !costoId) return;
  remove(ref(db, `costos/${costoId}`))
    .catch((err) => console.warn('Error eliminando costo en Firebase:', err));
}

function guardarPedidoFirebase(pedido) {
  if (!state.firebaseReady || !db || !pedido || !pedido.id) return;
  const normalizado = normalizarPedido(pedido);
  if (!normalizado) return;
  set(ref(db, `pedidos/${normalizado.id}`), {
    ...normalizado,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error guardando pedido en Firebase:', err));
}

function actualizarPedidoFirebase(pedidoId, cambios) {
  if (!state.firebaseReady || !db || !pedidoId) return;
  update(ref(db, `pedidos/${pedidoId}`), {
    ...cambios,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error actualizando pedido en Firebase:', err));
}

// =========================================================================
// LOGOS, DOM Y TOASTS
// =========================================================================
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
    'confirmReturnOrderId', 'cancelOrderModal', 'cancelOrderIdLabel', 'cancelOrderClientLabel',
    'cancelOrderReason', 'editOrderModal', 'editOrderForm', 'editOrderIdLabel', 'editCliNombre',
    'editCliTel', 'editCliDir', 'editCantPollo', 'editCantCerdo', 'editCantMixto', 'editValorDomi',
    'editMedioPago', 'editEstadoCompra', 'editCliObs', 'invModal', 'modalTitle', 'modalSubtitle',
    'initPollo', 'initCerdo', 'initMixto', 'initCostoBase', 'initCostoProduccion',
    'initGastosOperativos', 'initBaseMateo', 'initBaseRafael', 'confirmUpdateJornadaModal',
    'confirmJornadaSummary', 'pillPollo', 'pillCerdo', 'pillMixto', 'stockPollo', 'stockCerdo',
    'stockMixto', 'pillEquilibrio', 'iconEquilibrio', 'textoEquilibrio', 'btnAdminAjustar',
    'mainNav', 'countCola', 'countListos', 'countReparto', 'countEntregados', 'voiceSelector',
    'kitchenStage', 'orderPricingInfo', 'btnDescClienteFiel', 'btnDescFamiliar', 'btnDescEspecial',
    'btnDescPromo', 'formTotalBox', 'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs', 'driverLogin', 'driverPanel',
    'driverNameTitle', 'badgeMateo', 'badgeRafael', 'tabDomiReparto', 'tabDomiDisponibles',
    'countMisRepartos', 'countDisponiblesReparto', 'driverSubViewReparto', 'driverActiveOrdersList',
    'driverSubViewDisponibles', 'driverAvailableOrdersList', 'driverCashSummaryCard',
    'driverEnRepartoSection', 'driverAsignadosSection', 'historyFilterMode', 'historyFilterDate',
    'sheetsTableBody', 'balanceDatePicker', 'balScopeSubtitle', 'balVentasPasteles',
    'balDetallePasteles', 'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad',
    'balUtilidadNeta', 'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios',
    'pgIngresosPasteles', 'pgIngresosDomis', 'pgCostoProd', 'pgUtilidadBruta', 'pgGastosOp',
    'pgUtilidadNeta', 'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe',
    'balDriversGrid', 'costForm', 'costCategoria', 'costConcepto', 'costValor'
  ];

  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
}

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

function construirTextoAnuncioPedido(pedido) {
  const items = [];
  if (pedido.pollo > 0) items.push(`${pedido.pollo} ${pedido.pollo === 1 ? 'pastel de pollo' : 'pasteles de pollo'}`);
  if (pedido.cerdo > 0) items.push(`${pedido.cerdo} ${pedido.cerdo === 1 ? 'pastel de cerdo' : 'pasteles de cerdo'}`);
  if (pedido.mixto > 0) items.push(`${pedido.mixto} ${pedido.mixto === 1 ? 'pastel mixto' : 'pasteles mixtos'}`);

  let texto = `Atención cocina. ${items.join(', ')} para ${pedido.cliente}.`;
  if (pedido.descuentoFamiliar) texto += ' Precio familiar.';
  if (pedido.obs && pedido.obs.trim() !== '') texto += ` Observación: ${pedido.obs}.`;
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

function probarVozCocina() {
  desbloquearAudio();
  hablar('Prueba de voz de cocina.');
}

function esVistaCocinaActiva() {
  const el = document.getElementById('view-cocina');
  return Boolean(el && !el.classList.contains('hidden'));
}

// =========================================================================
// SESIÓN Y CONTROL DE ACCESO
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
  if (dom.driverPanel) dom.driverPanel.classList.add('hidden');
  if (dom.driverLogin) dom.driverLogin.classList.remove('hidden');
  setModalVisible('roleSelectModal', true);
  renderizarDomiciliario();
}

// =========================================================================
// DESCUENTOS Y CÁLCULO DE PRECIOS
// =========================================================================
function obtenerConfigDescuentoActivo() {
  return state.descuentoActivoKey ? (TIPOS_DESCUENTO[state.descuentoActivoKey] || null) : null;
}

function obtenerPrecioPastelPedido(pedido) {
  if (pedido && Number(pedido.precioUnitario) > 0) return Number(pedido.precioUnitario);
  if (pedido && pedido.descuentoFamiliar) return PRECIO_PASTEL_FAMILIAR;
  return PRECIO_PASTEL_NORMAL;
}

function obtenerPrecioUnitarioActualFormulario() {
  const cfg = obtenerConfigDescuentoActivo();
  if (cfg) return Math.max(0, PRECIO_PASTEL_NORMAL - cfg.monto);
  return PRECIO_PASTEL_NORMAL;
}

function sincronizarBotonesDescuento() {
  const cfgActivo = obtenerConfigDescuentoActivo();
  const precioActual = obtenerPrecioUnitarioActualFormulario();

  Object.values(TIPOS_DESCUENTO).forEach((cfg) => {
    const btn = dom[cfg.btnId] || document.getElementById(cfg.btnId);
    if (!btn) return;
    const activo = Boolean(cfgActivo && cfgActivo.key === cfg.key);
    btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
    cfg.activeRing.split(' ').forEach((cls) => btn.classList.toggle(cls, activo));
  });

  if (dom.formTotalDisplay) {
    const allText = ['text-[#a7e068]', 'text-emerald-300', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalText)];
    allText.forEach((cls) => dom.formTotalDisplay.classList.remove(cls));
    dom.formTotalDisplay.classList.add(cfgActivo ? cfgActivo.totalText : 'text-emerald-300');
  }

  if (dom.formTotalBox) {
    const allBorder = ['border-[#6f9b32]/60', 'border-emerald-400/40', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalBorder)];
    allBorder.forEach((cls) => dom.formTotalBox.classList.remove(cls));
    dom.formTotalBox.classList.add(cfgActivo ? cfgActivo.totalBorder : 'border-emerald-400/40');
  }

  if (dom.orderPricingInfo) {
    if (cfgActivo) {
      dom.orderPricingInfo.innerHTML = `Descuento <strong>${cfgActivo.label} (-${formatMoney(cfgActivo.monto)})</strong> activo • Precio unitario: <strong>${formatMoney(precioActual)} c/u</strong>.`;
    } else {
      dom.orderPricingInfo.innerHTML = 'Precio unitario normal: <strong>$22.000</strong> • Selecciona un chip de descuento si aplica.';
    }
  }
}

function alternarDescuentoChip(key) {
  if (!TIPOS_DESCUENTO[key]) return;
  const esMismo = state.descuentoActivoKey === key;
  state.descuentoActivoKey = esMismo ? null : key;
  state.descuentoFamiliarActivo = state.descuentoActivoKey === 'familiar';
  state.precioPersonalizadoActivo = Boolean(state.descuentoActivoKey);
  state.precioPersonalizadoValor = state.descuentoActivoKey ? obtenerPrecioUnitarioActualFormulario() : null;

  sincronizarBotonesDescuento();
  recalcularTotalForm();

  if (esMismo) {
    mostrarToast('🏷️ Descuento quitado. Precio normal restaurado ($22.000 c/u).', 'info', 2200);
  } else {
    const cfg = TIPOS_DESCUENTO[key];
    mostrarToast(`🏷️ ${cfg.label} activado (-${formatMoney(cfg.monto)} c/u → ${formatMoney(obtenerPrecioUnitarioActualFormulario())}).`, 'success', 2400);
  }
}

function recalcularTotalForm() {
  if (!dom.formTotalDisplay) return;
  const pollo = nonNegInt(dom.cantPollo && dom.cantPollo.value);
  const cerdo = nonNegInt(dom.cantCerdo && dom.cantCerdo.value);
  const mixto = nonNegInt(dom.cantMixto && dom.cantMixto.value);
  const domi = nonNegInt(dom.valorDomicilio && dom.valorDomicilio.value);
  const precio = obtenerPrecioUnitarioActualFormulario();
  dom.formTotalDisplay.textContent = formatMoney(((pollo + cerdo + mixto) * precio) + domi);
}

function cambiarCantidad(targetId, delta) {
  const input = document.getElementById(targetId);
  if (!input) return;
  input.value = String(nonNegInt(input.value) + delta);
  recalcularTotalForm();
}

// =========================================================================
// REGISTRO DE PEDIDOS
// =========================================================================
async function registrarPedidoManual() {
  if (inventarioAgotado()) {
    mostrarAvisoVentaTotalAhora();
    return;
  }

  const fechaISO = (dom.cliFechaPedido && dom.cliFechaPedido.value) || obtenerFechaHoyISO();
  const cliente = dom.cliNombre.value.trim();
  const telefono = dom.cliTel.value.trim();
  const direccion = dom.cliDir.value.trim();
  const pollo = nonNegInt(dom.cantPollo.value);
  const cerdo = nonNegInt(dom.cantCerdo.value);
  const mixto = nonNegInt(dom.cantMixto.value);
  const domicilioValor = nonNegInt(dom.valorDomicilio.value);
  const medioPago = dom.cliPago.value;
  const estadoCompra = dom.cliEstadoCompra.value;
  const obs = dom.cliObs.value.trim();
  const totalPasteles = pollo + cerdo + mixto;

  if (!cliente || !telefono || !direccion) {
    mostrarToast('⚠️ Completa nombre, teléfono y dirección.', 'warning');
    return;
  }
  if (totalPasteles <= 0) {
    mostrarToast('⚠️ Selecciona al menos 1 pastel.', 'warning');
    return;
  }
  if (pollo > state.inventario.pollo || cerdo > state.inventario.cerdo || mixto > state.inventario.mixto) {
    mostrarToast('❌ Stock insuficiente para alguno de los sabores seleccionados.', 'error');
    return;
  }

  const cfgDesc = obtenerConfigDescuentoActivo();
  const precioUnitario = obtenerPrecioUnitarioActualFormulario();
  const id = await generarIdPedidoAtomico(fechaISO);

  const nuevoPedido = normalizarPedido({
    id,
    fechaISO,
    fecha: obtenerFechaFormateada(fechaISO),
    cliente,
    telefono,
    direccion,
    pollo,
    cerdo,
    mixto,
    totalPasteles,
    domicilioValor,
    precioUnitario,
    descuentoFamiliar: cfgDesc ? cfgDesc.key === 'familiar' : false,
    descuentoTipo: cfgDesc ? cfgDesc.key : null,
    descuentoMonto: cfgDesc ? cfgDesc.monto : 0,
    valor: (totalPasteles * precioUnitario) + domicilioValor,
    medioPago,
    estadoCompra,
    obs,
    estado: 'Pendiente',
    listoEnCocina: false,
    enCamino: false,
    domi: '',
    creadoEn: Date.now()
  });

  state.inventario.pollo -= pollo;
  state.inventario.cerdo -= cerdo;
  state.inventario.mixto -= mixto;
  state.pedidos.push(nuevoPedido);

  // Reset de descuento por pedido para evitar cobros accidentales en el siguiente
  state.descuentoActivoKey = null;
  state.descuentoFamiliarActivo = false;
  state.precioPersonalizadoActivo = false;
  state.precioPersonalizadoValor = null;

  dom.orderForm.reset();
  establecerFechaHoyPorDefecto();
  sincronizarBotonesDescuento();
  recalcularTotalForm();

  guardarHistorialLocal();
  guardarPedidoFirebase(nuevoPedido);
  sincronizarJornadaFirebase();
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  mostrarToast(`✅ Pedido ${nuevoPedido.id} guardado y enviado a cocina.`, 'success');
}

// =========================================================================
// INVENTARIO, COSTOS, JORNADA, EQUILIBRIO Y VENTA TOTAL
// =========================================================================
function obtenerPedidosActivos(lista = state.pedidos) {
  return lista.filter((p) => p.estado !== 'Cancelado');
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
  return { produccion: prodDet + baseRef, operativo: opDet, total: prodDet + opDet + baseRef };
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
      <div><span class="text-xs text-[#d6dec8]/75 block">Pasteles Vendidos Hoy</span><span class="text-lg font-black text-[#e5a93c]">${vendidos} unidades</span></div>
      <div><span class="text-xs text-[#d6dec8]/75 block">Total Ventas Hoy</span><span class="text-lg font-black text-emerald-300">${formatMoney(recaudado)}</span></div>
    `;
  }
}

function mostrarAvisoVentaTotalAhora() {
  poblarResumenVentaTotal();
  setModalVisible('soldOutModal', true);
}

function verificarVentaTotal() {
  const agotado = inventarioAgotado();
  if (dom.btnSoldOutBanner) dom.btnSoldOutBanner.classList.toggle('hidden', !agotado);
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
  if (state.usuarioActivo === 'admin') cambiarVista('balance');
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
  const costoBaseReferencia = nonNegInt(
    (dom.initCostoBase && dom.initCostoBase.value) ||
    (dom.initCostoProduccion && dom.initCostoProduccion.value) ||
    state.costoBaseReferencia
  );
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);

  if (pollo + cerdo + mixto === 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario para iniciar.', 'warning');
    return;
  }

  state.valoresJornadaPendientes = { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael };

  if (dom.confirmJornadaSummary) {
    dom.confirmJornadaSummary.innerHTML = `
      <div>• Inventario: <strong>${pollo} Pollo, ${cerdo} Cerdo, ${mixto} Mixto</strong></div>
      <div>• Costo base de referencia: <strong>${formatMoney(costoBaseReferencia)}</strong></div>
      <div>• Bases efectivo: <strong>Mateo ${formatMoney(baseMateo)} • Rafael ${formatMoney(baseRafael)}</strong></div>
    `;
    setModalVisible('invModal', false);
    setModalVisible('confirmUpdateJornadaModal', true);
  } else {
    aplicarActualizacionJornada();
  }
}

function cancelarConfirmacionJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('invModal', true);
}

function aplicarActualizacionJornada() {
  if (!state.valoresJornadaPendientes) return;
  const { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael } = state.valoresJornadaPendientes;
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
    fecha: obtenerFechaFormateada(hoyISO),
    inventarioAsignado: { pollo, cerdo, mixto },
    costoBaseReferencia,
    basesDomiciliarios: { Mateo: baseMateo, Rafael: baseRafael },
    jornadaIniciada: true
  });

  setModalVisible('confirmUpdateJornadaModal', false);
  setModalVisible('invModal', false);
  setModalVisible('soldOutModal', false);
  actualizarBarraInventario();
  verificarVentaTotal();
  cambiarVista('cocina');
  mostrarToast('✅ Jornada actualizada y sincronizada.', 'success');
}

function abrirAjusteInventario() {
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo el usuario Admin puede modificar inventario, costos y bases.', 'warning');
    return;
  }
  dom.modalTitle.textContent = 'Jornada del dia';
  dom.initPollo.value = state.inventario.pollo;
  dom.initCerdo.value = state.inventario.cerdo;
  dom.initMixto.value = state.inventario.mixto;
  if (dom.initCostoBase) dom.initCostoBase.value = state.costoBaseReferencia;
  if (dom.initCostoProduccion) dom.initCostoProduccion.value = state.costoBaseReferencia;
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
// NAVEGACIÓN, COCINA, DOMICILIARIO, SHEETS, BALANCE Y EXCEL
// =========================================================================
function estilizarBotonNav(btn, vistaActiva) {
  const vistaBtn = btn.getAttribute('data-view');
  if (vistaBtn === vistaActiva) {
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
  document.querySelectorAll('.nav-btn').forEach((btn) => estilizarBotonNav(btn, vista));
}

function obtenerClaseEstadoPedido(estado) {
  if (estado === 'Entregado') return 'status-badge--entregado';
  if (estado === 'En reparto' || estado === 'Asignado') return 'status-badge--reparto';
  return 'status-badge--pendiente';
}

function esPedidoEnRutaOAsignado(p) {
  return p.estado === 'En reparto' || p.estado === 'Asignado' || (p.estado === 'Pendiente' && Boolean(p.domi));
}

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
    stage.innerHTML = `<span class="text-5xl mb-3">✅</span><h2 class="text-2xl sm:text-3xl font-black text-[#f2f5e9]">Sin pedidos pendientes por alistar</h2>`;
    return;
  }

  const actual = enCola[0];
  state.pedidoEnPantallaId = actual.id;
  stage.className = 'kitchen-stage kitchen-stage--active rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';
  stage.innerHTML = `
    <div class="flex flex-wrap items-center justify-center gap-2 mb-3">
      <span class="cc-gold-btn text-xs sm:text-sm px-3.5 py-1 rounded-full uppercase tracking-wide">Orden #${escapeHtml(actual.id)}</span>
      <span class="bg-[#10320b] text-[#d6dec8] text-xs font-bold px-3 py-1 rounded-full">🕒 ${escapeHtml(actual.fecha)}</span>
    </div>
    <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight">${escapeHtml(actual.cliente)}</h1>
    <p class="text-[#d6dec8]/80 text-sm sm:text-base mt-1">📍 ${escapeHtml(actual.direccion)} • 📞 ${escapeHtml(actual.telefono)}</p>
    <div class="flex flex-wrap justify-center gap-4 my-6">
      ${actual.pollo > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4"><span class="text-4xl font-black text-[#e5a93c] block">${actual.pollo}</span><span class="text-sm font-bold">🐔 Pollo</span></div>` : ''}
      ${actual.cerdo > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4"><span class="text-4xl font-black text-[#e5a93c] block">${actual.cerdo}</span><span class="text-sm font-bold">🐷 Cerdo</span></div>` : ''}
      ${actual.mixto > 0 ? `<div class="cc-subsurface border-2 border-[#c88719]/50 rounded-2xl px-6 py-4"><span class="text-4xl font-black text-[#e5a93c] block">${actual.mixto}</span><span class="text-sm font-bold">🍖🍗 Mixto</span></div>` : ''}
    </div>
    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-xl">
      <button type="button" data-action="repeat-voice" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] border border-[#c88719]/35 font-bold py-4 px-4 rounded-2xl text-sm cursor-pointer">🔊 Repetir Voz</button>
      <button type="button" data-action="mark-ready" data-order-id="${escapeHtml(actual.id)}" class="flex-1 bg-emerald-500 hover:bg-emerald-400 text-[#071b06] font-black py-4 px-6 rounded-2xl text-lg cursor-pointer">✅ LISTO (Espacio)</button>
    </div>
  `;

  if (esVistaCocinaActiva() && state.ultimoPedidoAnunciadoId !== actual.id) {
    state.ultimoPedidoAnunciadoId = actual.id;
    anunciarPedidoEnVozAlta(actual);
  }
}

function marcarPedidoListo(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado' || pedido.listoEnCocina) return;
  pedido.listoEnCocina = true;
  if (state.ultimoPedidoAnunciadoId === pedido.id) state.ultimoPedidoAnunciadoId = null;
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, { listoEnCocina: true });
  mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO.`, 'success', 2200);
  actualizarTodasLasVistas();
}

function seleccionarDomiciliario(nombre) {
  state.domiciliarioActivo = nombre;
  dom.driverLogin.classList.add('hidden');
  dom.driverPanel.classList.remove('hidden');
  dom.driverNameTitle.textContent = nombre;
  cambiarSubVistaDomi('disponibles');
  renderizarDomiciliario();
}

function cambiarSubVistaDomi(subvista) {
  state.subVistaDomiActual = subvista;
  const esReparto = subvista === 'reparto';
  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', esReparto);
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
  if (!pedido || pedido.estado !== 'Pendiente' || !pedido.listoEnCocina) return;
  const cambios = { domi: state.domiciliarioActivo, estado: 'Asignado', enCamino: false };
  Object.assign(pedido, cambios);
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, cambios);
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
    const cambios = { domi: '', estado: 'Pendiente', enCamino: false, listoEnCocina: true };
    Object.assign(pedido, cambios);
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, cambios);
  }
  cerrarModalDevolverCola();
  actualizarTodasLasVistas();
}

function marcarPedidoEntregado(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido) return;
  const cambios = { estado: 'Entregado', enCamino: false };
  Object.assign(pedido, cambios);
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, cambios);
  actualizarTodasLasVistas();
}

function renderizarDomiciliario() {
  REPARTIDORES.forEach((nombre) => {
    const badge = document.getElementById(`badge${nombre}`);
    if (badge) {
      const n = state.pedidos.filter((p) => p.domi === nombre && esPedidoEnRutaOAsignado(p)).length;
      badge.textContent = `${n} en reparto`;
    }
  });
  if (!state.domiciliarioActivo) return;

  const misPedidos = state.pedidos.filter((p) => p.domi === state.domiciliarioActivo && esPedidoEnRutaOAsignado(p));
  const disponibles = state.pedidos.filter((p) => p.estado === 'Pendiente' && !p.domi);
  dom.countMisRepartos.textContent = misPedidos.length;
  dom.countDisponiblesReparto.textContent = disponibles.filter((p) => p.listoEnCocina).length;

  dom.driverActiveOrdersList.innerHTML = misPedidos.length
    ? misPedidos.map((p) => `
      <div class="cc-surface rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <span class="text-xs font-bold text-[#e5a93c]">#${escapeHtml(p.id)}</span>
          <div class="font-black text-white">${escapeHtml(p.cliente)}</div>
          <div class="text-xs text-[#d6dec8]">📍 ${escapeHtml(p.direccion)} • ${formatMoney(p.valor)}</div>
        </div>
        <div class="flex gap-2">
          <button type="button" data-action="request-return-queue" data-order-id="${escapeHtml(p.id)}" class="bg-[#10320b] px-3 py-2 rounded-xl text-xs font-bold cursor-pointer">↩️</button>
          <button type="button" data-action="mark-delivered" data-order-id="${escapeHtml(p.id)}" class="bg-emerald-500 text-[#071b06] px-3 py-2 rounded-xl text-xs font-black cursor-pointer">✅ Entregado</button>
        </div>
      </div>
    `).join('')
    : '<div class="cc-surface rounded-2xl p-6 text-center text-sm text-[#d6dec8]/75">No tienes pedidos en reparto.</div>';

  dom.driverAvailableOrdersList.innerHTML = disponibles.length
    ? disponibles.map((p) => `
      <div class="cc-surface rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <span class="text-xs font-bold text-[#e5a93c]">#${escapeHtml(p.id)}</span>
          <div class="font-black text-white">${escapeHtml(p.cliente)}</div>
          <div class="text-xs text-[#d6dec8]">📍 ${escapeHtml(p.direccion)} • ${formatMoney(p.valor)}</div>
        </div>
        ${p.listoEnCocina
          ? `<button type="button" data-action="take-order" data-order-id="${escapeHtml(p.id)}" class="cc-gold-btn px-4 py-2 rounded-xl text-xs cursor-pointer">🛵 Tomar</button>`
          : '<span class="text-xs text-[#d6dec8]/60">⏳ Cocina</span>'}
      </div>
    `).join('')
    : '<div class="cc-surface rounded-2xl p-6 text-center text-sm text-[#d6dec8]/75">No hay pedidos disponibles.</div>';
}

function sincronizarControlesFiltroJornada() {
  if (dom.historyFilterMode) dom.historyFilterMode.value = state.filtroHistorialModo || 'hoy';
  if (dom.historyFilterDate) {
    dom.historyFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
    if (state.filtroHistorialFecha) dom.historyFilterDate.value = state.filtroHistorialFecha;
  }
}

function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;
  const lista = obtenerPedidosFiltrados();
  if (!lista.length) {
    dom.sheetsTableBody.innerHTML = '<tr><td colspan="15" class="py-8 px-4 text-center text-[#d6dec8]/75">Sin registros para el filtro.</td></tr>';
    return;
  }
  dom.sheetsTableBody.innerHTML = lista.map((p) => `
    <tr class="hover:bg-[#10320b]/60">
      <td class="py-2.5 px-3 font-extrabold text-[#e5a93c]">${escapeHtml(p.id)}</td>
      <td class="py-2.5 px-3">${escapeHtml(p.fecha)}</td>
      <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(p.cliente)}</td>
      <td class="py-2.5 px-3">${escapeHtml(p.domi || '-')}</td>
      <td class="py-2.5 px-3 text-center">${p.cerdo}</td>
      <td class="py-2.5 px-3 text-center">${p.pollo}</td>
      <td class="py-2.5 px-3 text-center">${p.mixto}</td>
      <td class="py-2.5 px-3 text-center font-black text-[#e5a93c]">${p.totalPasteles}</td>
      <td class="py-2.5 px-3">${escapeHtml(p.direccion)}</td>
      <td class="py-2.5 px-3">${escapeHtml(p.telefono)}</td>
      <td class="py-2.5 px-3"><span class="status-badge ${obtenerClaseEstadoPedido(p.estado)}">${escapeHtml(p.estado)}</span></td>
      <td class="py-2.5 px-3 font-black text-emerald-300">${formatMoney(p.valor)}</td>
      <td class="py-2.5 px-3">${escapeHtml(p.medioPago)}</td>
      <td class="py-2.5 px-3"><span class="status-badge ${p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe'}">${escapeHtml(p.estadoCompra)}</span></td>
      <td class="py-2.5 px-3">${escapeHtml(p.obs || p.motivoCancelacion || '-')}</td>
    </tr>
  `).join('');
}

function calcularMetricasBalance(lista = state.pedidos, fechaISO = null) {
  const activos = obtenerPedidosActivos(lista);
  const ingresosPasteles = activos.reduce((acc, p) => acc + (nonNegInt(p.totalPasteles) * obtenerPrecioPastelPedido(p)), 0);
  const ingresosDomis = activos.reduce((acc, p) => acc + nonNegInt(p.domicilioValor), 0);
  const totalGeneral = activos.reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const vendidosPasteles = totalPastelesVendidos(activos);

  const pagados = activos.filter((p) => p.estadoCompra === 'Pagado');
  const debes = activos.filter((p) => p.estadoCompra !== 'Pagado');

  const totalEfectivo = pagados.filter((p) => p.medioPago === 'Efectivo').reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const totalTransferencia = pagados.filter((p) => p.medioPago !== 'Efectivo').reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const totalDebe = debes.reduce((acc, p) => acc + nonNegInt(p.valor), 0);

  const costos = obtenerCostoTotalOperativo(fechaISO);
  const utilidadBruta = ingresosPasteles - costos.produccion;
  const utilidadNetaTotal = (ingresosPasteles + ingresosDomis) - costos.total;

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = nonNegInt(state.basesDomiciliarios[nombre]);
    const pedidosRep = activos.filter((p) => p.domi === nombre);
    const entregados = pedidosRep.filter((p) => p.estado === 'Entregado');
    const efectivoCobrado = entregados
      .filter((p) => p.estadoCompra === 'Pagado' && p.medioPago === 'Efectivo')
      .reduce((acc, p) => acc + nonNegInt(p.valor), 0);
    const transferenciaCobrada = entregados
      .filter((p) => p.estadoCompra === 'Pagado' && p.medioPago !== 'Efectivo')
      .reduce((acc, p) => acc + nonNegInt(p.valor), 0);

    return {
      nombre,
      baseInicial,
      entregadosCount: entregados.length,
      efectivoCobrado,
      transferenciaCobrada,
      totalEfectivoEntregar: baseInicial + efectivoCobrado
    };
  });

  return {
    ingresosPasteles,
    ingresosDomis,
    totalGeneral,
    vendidosPasteles,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    costoProduccion: costos.produccion,
    gastosOperativos: costos.operativo,
    costoTotal: costos.total,
    utilidadBruta,
    utilidadNetaTotal,
    cuadresDomi
  };
}

function renderizarBalance() {
  if (!dom.balVentasPasteles) return;
  const fechaISO = (dom.balanceDatePicker && dom.balanceDatePicker.value) || obtenerFechaHoyISO();
  const pedidosFecha = state.pedidos.filter((p) => (p.fechaISO || obtenerFechaHoyISO()) === fechaISO);
  const m = calcularMetricasBalance(pedidosFecha, fechaISO);
  const meta = minimoPastelesEquilibrio(fechaISO);

  if (dom.balScopeSubtitle) {
    dom.balScopeSubtitle.textContent = `Jornada ${obtenerFechaFormateada(fechaISO)} • ${pedidosFecha.length} pedidos registrados.`;
  }
  dom.balVentasPasteles.textContent = formatMoney(m.ingresosPasteles);
  dom.balDetallePasteles.textContent = `${m.vendidosPasteles} pasteles vendidos`;
  dom.balCostoProduccion.textContent = formatMoney(m.costoProduccion);
  dom.balPuntoEquilibrioInfo.textContent = `Meta: ${meta} pasteles`;
  dom.balUtilidadNeta.textContent = formatMoney(m.utilidadNetaTotal);
  dom.balEstadoUtilidad.textContent = m.utilidadNetaTotal >= 0 ? '✅ Utilidad positiva' : '⚠️ Pendiente cubrir costo';
  dom.balTotalGeneral.textContent = formatMoney(m.totalGeneral);
  dom.balTotalDomicilios.textContent = `Domicilios: ${formatMoney(m.ingresosDomis)}`;

  if (dom.pgIngresosPasteles) dom.pgIngresosPasteles.textContent = formatMoney(m.ingresosPasteles);
  if (dom.pgIngresosDomis) dom.pgIngresosDomis.textContent = formatMoney(m.ingresosDomis);
  if (dom.pgCostoProd) dom.pgCostoProd.textContent = formatMoney(m.costoProduccion);
  if (dom.pgUtilidadBruta) dom.pgUtilidadBruta.textContent = formatMoney(m.utilidadBruta);
  if (dom.pgGastosOp) dom.pgGastosOp.textContent = formatMoney(m.gastosOperativos);
  if (dom.pgUtilidadNeta) dom.pgUtilidadNeta.textContent = formatMoney(m.utilidadNetaTotal);

  if (dom.balTotalEfectivo) dom.balTotalEfectivo.textContent = formatMoney(m.totalEfectivo);
  if (dom.balTotalTransferencia) dom.balTotalTransferencia.textContent = formatMoney(m.totalTransferencia);
  if (dom.balTotalDebe) dom.balTotalDebe.textContent = formatMoney(m.totalDebe);

  if (dom.balDriversGrid) {
    dom.balDriversGrid.innerHTML = m.cuadresDomi.map((d) => `
      <div class="cc-subsurface rounded-2xl p-4 space-y-2 text-sm">
        <div class="flex items-center justify-between border-b border-[#f2f5e9]/10 pb-2">
          <span class="font-black text-[#e5a93c] text-base">${escapeHtml(d.nombre)}</span>
          <span class="text-xs text-[#d6dec8]/80">${d.entregadosCount} entregados</span>
        </div>
        <div class="flex justify-between"><span>Base inicial:</span><span class="font-bold">${formatMoney(d.baseInicial)}</span></div>
        <div class="flex justify-between text-emerald-300"><span>Efectivo cobrado:</span><span class="font-bold">${formatMoney(d.efectivoCobrado)}</span></div>
        <div class="flex justify-between text-sky-300"><span>Transferencias:</span><span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span></div>
        <div class="flex justify-between pt-2 border-t border-[#f2f5e9]/10 font-black">
          <span>Efectivo a entregar:</span>
          <span class="text-emerald-300">${formatMoney(d.totalEfectivoEntregar)}</span>
        </div>
      </div>
    `).join('');
  }
}

function exportarReporteExcel() {
  if (typeof XLSX === 'undefined') {
    mostrarToast('❌ No se pudo cargar la librería de Excel.', 'error');
    return;
  }
  const lista = obtenerPedidosFiltrados();
  const libro = XLSX.utils.book_new();
  const filas = lista.map((p) => ({
    ID: p.id,
    FECHA: p.fecha,
    CLIENTE: p.cliente,
    DOMICILIARIO: p.domi || '-',
    CERDO: p.cerdo,
    POLLO: p.pollo,
    MIXTO: p.mixto,
    TOTAL_PASTELES: p.totalPasteles,
    VALOR: p.valor,
    MEDIO_PAGO: p.medioPago,
    ESTADO_COMPRA: p.estadoCompra,
    ESTADO: p.estado
  }));
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filas.length ? filas : [{ ID: 'Sin registros' }]), 'Pedidos');
  XLSX.writeFile(libro, `CentralCandess_Reporte_${obtenerFechaHoyISO()}.xlsx`);
  mostrarToast('📥 Excel (.xlsx) descargado.', 'success');
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
  renderizarTablaSheets();
  renderizarBalance();
  renderizarDomiciliario();
}

// =========================================================================
// EVENTOS Y ARRANQUE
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

  if (dom.voiceSelector) {
    dom.voiceSelector.addEventListener('change', (e) => {
      state.vozSeleccionadaURI = e.target.value;
      guardarHistorialLocal();
      probarVozCocina();
    });
  }

  document.querySelectorAll('.qty-input').forEach((input) => {
    input.addEventListener('input', recalcularTotalForm);
  });
  if (dom.valorDomicilio) dom.valorDomicilio.addEventListener('input', recalcularTotalForm);

  if (dom.historyFilterMode) {
    dom.historyFilterMode.addEventListener('change', (e) => {
      state.filtroHistorialModo = e.target.value;
      if (state.filtroHistorialModo === 'fecha' && !state.filtroHistorialFecha) {
        state.filtroHistorialFecha = obtenerFechaHoyISO();
      }
      sincronizarControlesFiltroJornada();
      actualizarTodasLasVistas();
    });
  }

  if (dom.historyFilterDate) {
    dom.historyFilterDate.addEventListener('change', (e) => {
      state.filtroHistorialModo = 'fecha';
      state.filtroHistorialFecha = e.target.value || obtenerFechaHoyISO();
      sincronizarControlesFiltroJornada();
      actualizarTodasLasVistas();
    });
  }

  if (dom.balanceDatePicker) {
    dom.balanceDatePicker.addEventListener('change', renderizarBalance);
  }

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
      seleccionarDomiciliario(driverBtn.getAttribute('data-driver'));
      if (state.usuarioActivo === 'domiciliario') cambiarVista('domiciliario');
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
      case 'toggle-discount': alternarDescuentoChip(actionBtn.getAttribute('data-discount-key')); break;
      case 'request-logout': solicitarSalirRol(); break;
      case 'cancel-logout': cerrarModalSalirRol(); break;
      case 'confirm-logout': confirmarSalirRol(); break;
      case 'save-inventory': guardarInventarioYActivar(); break;
      case 'cancel-update-jornada': cancelarConfirmacionJornada(); break;
      case 'confirm-update-jornada': aplicarActualizacionJornada(); break;
      case 'open-config': abrirAjusteInventario(); break;
      case 'dismiss-sold-out': cerrarAvisoVentaTotal(); break;
      case 'reopen-sold-out': reabrirAvisoVentaTotal(); break;
      case 'restart-production': reiniciarNuevaProduccion(); break;
      case 'export-excel': exportarReporteExcel(); break;
      case 'repeat-voice': repetirVozActual(); break;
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
    if (e.code === 'Space') {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (esVistaCocinaActiva() && state.pedidoEnPantallaId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        marcarPedidoListo(state.pedidoEnPantallaId);
      }
    }
  });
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
  sincronizarControlesFiltroJornada();
  sincronizarBotonesDescuento();
  registrarEventos();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
});
