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
  pedidoSeleccionadoId: null,
  pedidoPendienteEditarId: null,
  pedidoPendienteCancelarId: null,
  pedidosExpandidosDomi: [],
  busquedaHistorial: '',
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
let jornadaRef = null;
let inventarioGlobalRef = null;
let pedidosRef = null;
let costosRef = null;
let jornadasFechaRef = null;
let suprimirSyncFirebase = false;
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

/**
 * Transacción atómica en Firebase Realtime Database para evitar duplicados
 * o colisiones con registros ya existentes en `pedidos/<ID>`.
 */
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

function guardarJornadaPorFechaFirebase(fechaISO, datosJornada) {
  if (!state.firebaseReady || !db || !fechaISO) return;
  const { iso } = extraerPartesFecha(fechaISO);
  const payload = {
    fechaISO: iso,
    fecha: obtenerFechaFormateada(iso),
    ...datosJornada,
    actualizadoEn: Date.now()
  };
  update(ref(db, `jornadasPorFecha/${iso}`), payload)
    .catch((err) => console.warn('Error guardando jornada por fecha:', err));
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
    if (!firebaseConfig || !firebaseConfig.databaseURL || firebaseConfig.databaseURL.includes('TU_PROYECTO')) {
      mostrarToast('⚠️ Configura firebase-config.js para sincronizar PC y teléfono en tiempo real.', 'warning', 5000);
      return;
    }

    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    pedidosRef = ref(db, 'pedidos');
    inventarioGlobalRef = ref(db, 'inventarioGlobal');
    jornadaRef = ref(db, 'jornadaActual');
    costosRef = ref(db, 'costos');
    jornadasFechaRef = ref(db, 'jornadasPorFecha');
    state.firebaseReady = true;

    // Fuente única de verdad para el stock en tiempo real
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

    // Metadatos de jornada (sin pisar inventarioGlobal cuando llega a 0)
    onValue(jornadaRef, (snapshot) => {
      const data = snapshot.val();
      if (!data) return;

      state.suprimirSyncFirebase = true;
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

    // Nodo normalizado de costos en Firebase: costos/<ID>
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
    }).catch((err) => console.warn('Error sincronizando jornadaActual:', err));
  }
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
  if (!state.firebaseReady || !db || state.suprimirSyncFirebase) return;

  const invPayload = {
    pollo: nonNegInt(state.inventario.pollo),
    cerdo: nonNegInt(state.inventario.cerdo),
    mixto: nonNegInt(state.inventario.mixto),
    actualizadoEn: Date.now()
  };

  update(ref(db, 'inventarioGlobal'), invPayload)
    .catch((err) => console.warn('Error sincronizando inventarioGlobal:', err));

  if (jornadaRef) {
    update(jornadaRef, {
      costoBaseReferencia: state.costoBaseReferencia,
      costosDetallados: state.costosDetallados,
      secuenciaCosto: state.secuenciaCosto,
      basesDomiciliarios: state.basesDomiciliarios,
      jornadaIniciada: state.jornadaIniciada,
      avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
      secuenciaOrden: state.secuenciaOrden,
      actualizadoEn: Date.now()
    }).catch((err) => console.warn('Error sincronizando jornadaActual:', err));
  }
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
  return p.estado === 'En reparto' || p.estado === 'Asignado' || (p.estado === 'Pendiente' && Boolean(p.domi));
}

function obtenerPrecioPastelPedido(pedido) {
  if (!pedido) return PRECIO_PASTEL_NORMAL;
  if (pedido.descuentoFamiliar || Number(pedido.precioUnitario) === PRECIO_PASTEL_FAMILIAR) {
    return PRECIO_PASTEL_FAMILIAR;
  }
  return PRECIO_PASTEL_NORMAL;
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
    fecha: obtenerFechaFormateada(hoyISO),
    inventarioAsignado: { pollo, cerdo, mixto },
    costoBaseReferencia,
    basesDomiciliarios: { Mateo: baseMateo, Rafael: baseRafael },
    jornadaIniciada: true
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
  guardarCostoFirebase(item);
  sincronizarJornadaFirebase();
  actualizarBarraInventario();
  renderizarBalance();
  mostrarToast(`✅ ${categoria === 'produccion' ? 'Costo de producción' : 'Gasto operativo'} agregado.`, 'success');
}

function eliminarCostoDetallado(costoId) {
  if (state.usuarioActivo !== 'admin') return;
  state.costosDetallados = state.costosDetallados.filter((c) => c.id !== costoId);
  guardarHistorialLocal();
  eliminarCostoFirebase(costoId);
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

  document.querySelectorAll('.nav-btn').forEach((btn) => estilizarBotonNav(btn, vista));
}

function marcarPedidoCanceladoLocal(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;
  pedido.estado = 'Cancelado';
}

// =========================================================================
// EDICIÓN DE PEDIDOS (AJUSTANDO INVENTARIO Y TOTALES)
// =========================================================================
function abrirModalEditarPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;

  state.pedidoPendienteEditarId = pedido.id;
  if (dom.editOrderIdLabel) dom.editOrderIdLabel.textContent = `#${pedido.id}`;
  if (dom.editCliNombre) dom.editCliNombre.value = pedido.cliente;
  if (dom.editCliTel) dom.editCliTel.value = pedido.telefono;
  if (dom.editCliDir) dom.editCliDir.value = pedido.direccion;
  if (dom.editCantPollo) dom.editCantPollo.value = pedido.pollo;
  if (dom.editCantCerdo) dom.editCantCerdo.value = pedido.cerdo;
  if (dom.editCantMixto) dom.editCantMixto.value = pedido.mixto;
  if (dom.editValorDomi) dom.editValorDomi.value = pedido.domicilioValor || 0;
  if (dom.editMedioPago) dom.editMedioPago.value = pedido.medioPago || 'Efectivo';
  if (dom.editEstadoCompra) dom.editEstadoCompra.value = pedido.estadoCompra || 'Debe';
  if (dom.editCliObs) dom.editCliObs.value = pedido.obs || '';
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

  const precioUnitario = obtenerPrecioPastelPedido(pedido);
  const cambios = {
    cliente,
    telefono,
    direccion,
    pollo: nuevoPollo,
    cerdo: nuevoCerdo,
    mixto: nuevoMixto,
    totalPasteles: nuevoPollo + nuevoCerdo + nuevoMixto,
    domicilioValor: nuevoDomi,
    precioUnitario,
    descuentoFamiliar: precioUnitario === PRECIO_PASTEL_FAMILIAR,
    valor: ((nuevoPollo + nuevoCerdo + nuevoMixto) * precioUnitario) + nuevoDomi,
    medioPago: nuevoMedioPago,
    estadoCompra: nuevoEstadoCompra,
    obs: nuevaObs
  };

  Object.assign(pedido, cambios);
  guardarHistorialLocal();
  sincronizarJornadaFirebase();
  actualizarPedidoFirebase(pedido.id, cambios);
  actualizarBarraInventario();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  cerrarModalEditarPedido();
  mostrarToast(`✅ Pedido ${pedido.id} actualizado y sincronizado.`, 'success');
}

// =========================================================================
// CANCELACIÓN DE PEDIDOS CON OBSERVACIÓN
// =========================================================================
function abrirModalCancelarPedido(id) {
  if (state.usuarioActivo && state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo Admin puede cancelar pedidos.', 'warning');
    return;
  }
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;

  state.pedidoPendienteCancelarId = pedido.id;
  if (dom.cancelOrderIdLabel) dom.cancelOrderIdLabel.textContent = `#${pedido.id}`;
  if (dom.cancelOrderClientLabel) {
    dom.cancelOrderClientLabel.textContent = `${pedido.cliente} • ${pedido.totalPasteles} pasteles (${formatMoney(pedido.valor)})`;
  }
  if (dom.cancelOrderReason) {
    dom.cancelOrderReason.value = '';
    setTimeout(() => dom.cancelOrderReason.focus(), 50);
  }
  setModalVisible('cancelOrderModal', true);
}

function cerrarModalCancelarPedido() {
  state.pedidoPendienteCancelarId = null;
  if (dom.cancelOrderReason) dom.cancelOrderReason.value = '';
  setModalVisible('cancelOrderModal', false);
}

function confirmarCancelacionPedido() {
  if (!state.pedidoPendienteCancelarId) return;
  const motivo = dom.cancelOrderReason ? dom.cancelOrderReason.value.trim() : '';
  if (!motivo) {
    mostrarToast('⚠️ Debes escribir una observación o motivo para cancelar el pedido.', 'warning');
    if (dom.cancelOrderReason) dom.cancelOrderReason.focus();
    return;
  }

  const pedido = state.pedidos.find((p) => p.id === state.pedidoPendienteCancelarId);
  if (pedido && pedido.estado !== 'Cancelado') {
    const cambios = {
      estado: 'Cancelado',
      listoEnCocina: false,
      enCamino: false,
      domi: '',
      motivoCancelacion: motivo
    };
    Object.assign(pedido, cambios);
    state.pedidosExpandidosDomi = state.pedidosExpandidosDomi.filter((item) => item !== pedido.id);

    SABORES.forEach((sabor) => {
      state.inventario[sabor] = nonNegInt(state.inventario[sabor]) + nonNegInt(pedido[sabor]);
    });

    guardarHistorialLocal();
    sincronizarJornadaFirebase();
    actualizarPedidoFirebase(pedido.id, cambios);
    actualizarBarraInventario();
    actualizarTodasLasVistas();
    verificarVentaTotal();
    mostrarToast(`🚫 Pedido ${pedido.id} cancelado. Pasteles devueltos al inventario.`, 'info');
  }

  cerrarModalCancelarPedido();
}

function obtenerClaseEstadoPedido(estado) {
  if (estado === 'Entregado') return 'status-badge--entregado';
  if (estado === 'En reparto' || estado === 'Asignado') return 'status-badge--reparto';
  if (estado === 'Cancelado') return 'status-badge--cancelado';
  return 'status-badge--pendiente';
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
        Cuando ingrese un nuevo registro en Pedidos, al entrar a Alistamiento sonará el timbre e inmediatamente se dictará en voz alta.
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

    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-xl">
      <button type="button" data-action="repeat-voice" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] border border-[#c88719]/35 font-bold py-4 px-4 rounded-2xl text-sm sm:text-base transition cursor-pointer">
        🔊 Repetir Voz
      </button>
      <button type="button" data-action="print-ticket" data-order-id="${escapeHtml(actual.id)}" class="bg-[#10320b] hover:bg-[#1a4712] text-[#e5a93c] border border-[#c88719]/35 font-extrabold py-4 px-4 rounded-2xl text-sm sm:text-base transition cursor-pointer">
        🖨️ Ticket
      </button>
      <button type="button" data-action="mark-ready" data-order-id="${escapeHtml(actual.id)}" class="flex-1 min-w-[160px] bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-[#071b06] font-black py-4 px-6 rounded-2xl text-lg transition shadow-lg cursor-pointer">
        ✅ LISTO (Espacio)
      </button>
    </div>
    <p class="text-xs text-[#d6dec8]/60 mt-3">Ticket habilitado desde que está pendiente por alistar • Oprime <strong>Espacio</strong> para marcar LISTO</p>
  `;

  state.pedidoEnPantallaId = actual.id;
  const soldOutEl = document.getElementById('soldOutModal');
  const esVentaTotalPendientePorAnunciar = inventarioAgotado() && state.avisoVentaTotalMostrado && !(soldOutEl && !soldOutEl.classList.contains('hidden'));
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
    actualizarPedidoFirebase(pedido.id, { listoEnCocina: true });
    mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO para reparto.`, 'success', 2500);
    actualizarTodasLasVistas();
  }
}

// =========================================================================
// VISTA 3: DOMICILIARIO (ACORDEÓN Y ESTADO "VOY" / "AÚN NO")
// =========================================================================
function alternarExpansionPedidoDomi(id) {
  const idx = state.pedidosExpandidosDomi.indexOf(id);
  if (idx >= 0) {
    state.pedidosExpandidosDomi.splice(idx, 1);
  } else {
    state.pedidosExpandidosDomi.push(id);
  }
  renderizarDomiciliario();
}

function alternarEstadoVoyPedidoDomi(id) {
  const pedido = state.pedidos.find((p) => p.id === id && esPedidoEnRutaOAsignado(p));
  if (!pedido) return;

  if (!pedido.enCamino) {
    const cambios = { enCamino: true, estado: 'En reparto' };
    Object.assign(pedido, cambios);
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, cambios);
    mostrarToast(`🛵 Pedido ${pedido.id} en estado En reparto.`, 'success', 2200);
  } else {
    const cambios = { enCamino: false, estado: 'Asignado' };
    Object.assign(pedido, cambios);
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, cambios);
    mostrarToast(`↩️ Pedido ${pedido.id} devuelto a Asignado.`, 'info', 2200);
  }
  renderizarDomiciliario();
}

function renderizarItemAcordeonDomi(p, esEnReparto) {
  const expandido = state.pedidosExpandidosDomi.includes(p.id);
  const telLimpio = p.telefono.replace(/\D/g, '');
  const telWhatsApp = telLimpio.startsWith('57') ? telLimpio : `57${telLimpio}`;
  const msgTexto = `Hola ${p.cliente}👋🏻

Soy el domiciliario de CentralCandess. Ya voy en camino con tu pedido de pasteles hacia:

${p.direccion}

Agradecemos tu espera 🙏🏻`;
  const msgWa = encodeURIComponent(msgTexto);

  const botonVoyOUnNo = esEnReparto
    ? `<button type="button" data-action="toggle-voy-domi" data-order-id="${escapeHtml(p.id)}" class="bg-slate-700 hover:bg-slate-600 text-white font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer shrink-0">
         Aún no
       </button>`
    : `<button type="button" data-action="toggle-voy-domi" data-order-id="${escapeHtml(p.id)}" class="bg-blue-600 hover:bg-blue-500 text-white font-black py-2.5 px-5 rounded-xl text-sm transition cursor-pointer shrink-0 shadow">
         Voy
       </button>`;

  const bloqueEntrega = esEnReparto
    ? `<div class="flex flex-wrap items-center gap-2">
         <select id="pagoDomi-${escapeHtml(p.id)}" aria-label="Medio de pago al entregar" class="cc-field rounded-xl px-3 py-2.5 text-sm font-bold">
           <option value="Efectivo" ${p.medioPago === 'Efectivo' ? 'selected' : ''}>💵 Efectivo</option>
           <option value="Transferencia" ${p.medioPago === 'Transferencia' ? 'selected' : ''}>🏦 Transferencia</option>
         </select>

         <select id="estadoCompraDomi-${escapeHtml(p.id)}" aria-label="Estado de pago al entregar" class="cc-field rounded-xl px-3 py-2.5 text-sm font-bold">
           <option value="Pagado" ${p.estadoCompra === 'Pagado' ? 'selected' : ''}>✅ Pagado</option>
           <option value="Debe" ${p.estadoCompra === 'Debe' ? 'selected' : ''}>⏳ Debe</option>
         </select>

         <button type="button" data-action="mark-delivered" data-order-id="${escapeHtml(p.id)}" class="bg-emerald-500 hover:bg-emerald-400 text-[#071b06] font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer">
           ✅ Entregado
         </button>
       </div>`
    : `<span class="text-xs font-bold text-blue-300 bg-blue-500/15 border border-blue-400/35 px-3 py-2 rounded-xl">
         Estado: Asignado • Pulsa "Voy" para pasar a En reparto
       </span>`;

  return `
    <div class="cc-surface border-2 ${esEnReparto ? 'border-blue-500/65' : 'border-[#c88719]/40'} rounded-2xl overflow-hidden shadow-lg">
      <div class="p-4 flex items-center justify-between gap-3">
        <div
          data-toggle-domi-order="${escapeHtml(p.id)}"
          class="flex-1 min-w-0 cursor-pointer select-none"
          title="Clic para expandir o contraer detalles"
        >
          <div class="flex items-center gap-2 mb-1">
            <span class="cc-gold-btn text-[11px] px-2 py-0.5 rounded">#${escapeHtml(p.id)}</span>
            <span class="status-badge ${obtenerClaseEstadoPedido(p.estado)}">${escapeHtml(p.estado)}</span>
          </div>
          <div class="text-base sm:text-lg font-extrabold text-[#f2f5e9] truncate">${escapeHtml(p.cliente)}</div>
          <div class="text-lg sm:text-2xl font-black text-white leading-snug mt-1 break-words">📍 ${escapeHtml(p.direccion)}</div>
        </div>

        <div class="shrink-0 flex flex-col items-end gap-2">
          <div class="text-right">
            <span class="block text-[10px] font-extrabold uppercase tracking-wider text-[#d6dec8]/75">A cobrar</span>
            <span class="text-xl sm:text-2xl font-black text-emerald-300 tabular-nums">${formatMoney(p.valor)}</span>
          </div>
          ${botonVoyOUnNo}
        </div>
      </div>

      ${expandido ? `
        <div class="px-4 pb-4 pt-2 border-t border-[#f2f5e9]/15 space-y-3.5 bg-[#051404]/60">
          <div class="cc-subsurface rounded-xl p-3 text-sm flex flex-wrap items-center justify-between gap-2 font-bold text-[#f2f5e9]">
            <div class="flex flex-wrap gap-3">
              ${p.pollo > 0 ? `<span>🐔 ${p.pollo} Pollo</span>` : ''}
              ${p.cerdo > 0 ? `<span>🐷 ${p.cerdo} Cerdo</span>` : ''}
              ${p.mixto > 0 ? `<span>🍖🍗 ${p.mixto} Mixto</span>` : ''}
              ${p.domicilioValor > 0 ? `<span class="text-[#d6dec8]/75">(Domi: ${formatMoney(p.domicilioValor)})</span>` : ''}
            </div>
            <span class="text-xs font-extrabold ${p.estadoCompra === 'Pagado' ? 'text-emerald-300' : 'text-[#e5a93c]'}">
              ${escapeHtml(p.estadoCompra)} • ${escapeHtml(p.medioPago)}
            </span>
          </div>

          ${p.obs ? `<p class="text-xs bg-[#c88719]/20 border border-[#c88719]/40 text-[#fde68a] px-3 py-2 rounded-lg">⚠️ ${escapeHtml(p.obs)}</p>` : ''}

          <div class="grid grid-cols-2 gap-2.5">
            <a href="tel:${escapeHtml(telLimpio)}" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] border border-[#c88719]/35 font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>📞</span> <span>Llamar (${escapeHtml(p.telefono)})</span>
            </a>
            <a href="https://wa.me/${escapeHtml(telWhatsApp)}?text=${msgWa}" target="_blank" rel="noopener noreferrer" class="bg-[#26631d]/40 hover:bg-[#26631d]/60 border border-emerald-400/40 text-emerald-200 font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>💬</span> <span>WhatsApp</span>
            </a>
          </div>

          <div class="pt-3 border-t border-[#f2f5e9]/15 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <button type="button" data-action="request-return-queue" data-order-id="${escapeHtml(p.id)}" class="bg-[#10320b] hover:bg-red-950/70 hover:text-red-300 border border-[#f2f5e9]/15 text-[#d6dec8] font-bold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
              ↩️ Quitar y poner en cola
            </button>

            ${bloqueEntrega}
          </div>
        </div>
      ` : ''}
    </div>
  `;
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
  const esDisponibles = subvista === 'disponibles';

  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', !esDisponibles);

  dom.tabDomiReparto.className = esReparto
    ? 'bg-[#26631d] text-white border border-emerald-300/40 font-extrabold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-[#10320b] hover:bg-[#1a4712] text-[#d6dec8] font-bold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2';

  dom.tabDomiDisponibles.className = esDisponibles
    ? 'cc-gold-btn font-extrabold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-[#10320b] hover:bg-[#1a4712] text-[#d6dec8] font-bold py-3 px-4 rounded-xl text-sm transition cursor-pointer flex items-center justify-center gap-2';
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
  state.pedidosExpandidosDomi = [];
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

  const cambios = {
    domi: state.domiciliarioActivo,
    estado: 'Asignado',
    enCamino: false
  };
  Object.assign(pedido, cambios);
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, cambios);
  mostrarToast(`✅ Pedido ${pedido.id} tomado y guardado como Asignado.`, 'success');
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
    const cambios = {
      domi: '',
      estado: 'Pendiente',
      enCamino: false,
      listoEnCocina: true
    };
    Object.assign(pedido, cambios);
    state.pedidosExpandidosDomi = state.pedidosExpandidosDomi.filter((item) => item !== pedido.id);
    guardarHistorialLocal();
    actualizarPedidoFirebase(pedido.id, cambios);
    mostrarToast(`↩️ Pedido ${pedido.id} quitado de reparto y disponible para tomar como LISTO.`, 'info');
  }
  cerrarModalDevolverCola();
  actualizarTodasLasVistas();
}

function marcarPedidoEntregado(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado !== 'En reparto' || !pedido.enCamino) {
    mostrarToast('⚠️ Primero marca "Voy" para pasar el pedido a En reparto.', 'warning');
    return;
  }

  const selectPago = document.getElementById(`pagoDomi-${id}`);
  const selectEstadoCompra = document.getElementById(`estadoCompraDomi-${id}`);

  const medioPago = (selectPago && selectPago.value) ? selectPago.value : pedido.medioPago;
  const estadoCompra = (selectEstadoCompra && selectEstadoCompra.value) ? selectEstadoCompra.value : pedido.estadoCompra;

  const cambios = {
    medioPago,
    estadoCompra,
    estado: 'Entregado',
    enCamino: false
  };
  Object.assign(pedido, cambios);
  state.pedidosExpandidosDomi = state.pedidosExpandidosDomi.filter((item) => item !== pedido.id);
  guardarHistorialLocal();
  actualizarPedidoFirebase(pedido.id, cambios);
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
           <button type="button" data-driver="${escapeHtml(rep)}" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] border border-[#c88719]/35 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
             Ver ${escapeHtml(rep)}
           </button>
         `).join('')}
       </div>`
    : `<span class="bg-[#10320b] border border-[#c88719]/35 text-[#e5a93c] text-xs font-bold px-3 py-1.5 rounded-full">
         ${d.entregadosCount} entregados • ${d.enRutaCount} en reparto • ${d.asignadosCount} asignados
       </span>`;

  dom.driverCashSummaryCard.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[#f2f5e9]/15 pb-3">
      <div>
        <span class="text-xs uppercase font-bold text-[#d6dec8]/75 block">Cuadre de Caja en Tiempo Real</span>
        <h3 class="text-2xl font-black text-[#e5a93c]">${escapeHtml(d.nombre)}</h3>
      </div>
      ${selectorBotones}
    </div>

    <div class="space-y-2.5 text-sm">
      <div class="flex justify-between text-[#d6dec8]">
        <span>Base inicial recibida:</span>
        <span class="font-bold">${formatMoney(d.baseInicial)}</span>
      </div>
      <div class="flex justify-between text-emerald-300">
        <span>(+) Efectivo cobrado en entregas:</span>
        <span class="font-bold">${formatMoney(d.efectivoCobrado)}</span>
      </div>
      <div class="flex justify-between text-sky-300">
        <span>Transferencias cobradas (no van en efectivo):</span>
        <span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span>
      </div>
      <div class="flex justify-between text-[#e5a93c]">
        <span>Pendiente por cobrar (Debe) en entregas:</span>
        <span class="font-bold">${formatMoney(d.debeEntregado)}</span>
      </div>
      <div class="pt-3 border-t border-[#f2f5e9]/15 flex justify-between items-center">
        <span class="text-base font-black text-white">💵 Efectivo Total en Mano / a Entregar:</span>
        <span class="text-2xl font-black text-emerald-300">${formatMoney(d.totalEfectivoEntregar)}</span>
      </div>
    </div>
  `;
}

function renderizarDomiciliario() {
  REPARTIDORES.forEach((nombre) => {
    const badge = document.getElementById(`badge${nombre}`);
    if (badge) {
      const asignadosTotal = state.pedidos.filter((p) => p.domi === nombre && esPedidoEnRutaOAsignado(p)).length;
      badge.textContent = `${asignadosTotal} asignados`;
    }
  });

  renderizarCuadreDomiciliarioActivo();

  if (!state.domiciliarioActivo) return;

  const misPedidos = state.pedidos.filter((p) => p.domi === state.domiciliarioActivo && esPedidoEnRutaOAsignado(p));
  const pedidosEnReparto = misPedidos.filter((p) => p.estado === 'En reparto' || Boolean(p.enCamino));
  const pedidosAsignados = misPedidos.filter((p) => !(p.estado === 'En reparto' || Boolean(p.enCamino)));

  const disponibles = state.pedidos.filter((p) => p.estado === 'Pendiente' && !p.domi);
  const disponiblesListos = disponibles.filter((p) => p.listoEnCocina);

  dom.countMisRepartos.textContent = misPedidos.length;
  dom.countDisponiblesReparto.textContent = disponiblesListos.length;

  if (dom.driverEnRepartoSection) {
    dom.driverEnRepartoSection.innerHTML = `
      <div class="flex items-center justify-between border-b border-blue-500/35 pb-2">
        <h3 class="text-base sm:text-lg font-black text-blue-300 flex items-center gap-2">
          <span>🚀 En reparto</span>
        </h3>
        <span class="bg-blue-500/20 text-blue-200 border border-blue-400/40 text-xs font-extrabold px-2.5 py-0.5 rounded-full">
          ${pedidosEnReparto.length}
        </span>
      </div>
      ${pedidosEnReparto.length > 0
        ? `<div class="space-y-3">${pedidosEnReparto.map((p) => renderizarItemAcordeonDomi(p, true)).join('')}</div>`
        : `<div class="cc-surface rounded-xl p-4 text-xs text-[#d6dec8]/75 text-center">No tienes pedidos marcados como "Voy" en reparto.</div>`
      }
    `;
  }

  if (dom.driverAsignadosSection) {
    dom.driverAsignadosSection.innerHTML = `
      <div class="flex items-center justify-between border-b border-[#c88719]/35 pb-2">
        <h3 class="text-base sm:text-lg font-black text-[#e5a93c] flex items-center gap-2">
          <span>📋 Asignados</span>
        </h3>
        <span class="bg-[#c88719]/15 text-[#e5a93c] border border-[#c88719]/40 text-xs font-extrabold px-2.5 py-0.5 rounded-full">
          ${pedidosAsignados.length}
        </span>
      </div>
      ${pedidosAsignados.length > 0
        ? `<div class="space-y-3">${pedidosAsignados.map((p) => renderizarItemAcordeonDomi(p, false)).join('')}</div>`
        : `<div class="cc-surface rounded-xl p-4 text-xs text-[#d6dec8]/75 text-center">No hay pedidos pendientes en Asignados. Revisa <strong>Disponibles para Tomar</strong>.</div>`
      }
    `;
  }

  if (disponibles.length === 0) {
    dom.driverAvailableOrdersList.innerHTML = `
      <div class="cc-surface rounded-2xl p-8 text-center">
        <p class="text-[#f2f5e9] font-bold">No hay pedidos pendientes ni listos en este momento.</p>
      </div>
    `;
  } else {
    dom.driverAvailableOrdersList.innerHTML = disponibles.map((p) => {
      const estaListo = Boolean(p.listoEnCocina);
      return `
        <div class="cc-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${estaListo ? '' : 'opacity-80'}">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="bg-[#c88719]/15 text-[#e5a93c] border border-[#c88719]/40 text-xs font-black px-2.5 py-0.5 rounded-md">#${escapeHtml(p.id)}</span>
              <span class="text-xs font-bold ${estaListo ? 'text-emerald-300' : 'text-sky-300'}">
                ${estaListo ? '✅ Listo para tomar' : '⏳ En espera / Alistando en cocina'}
              </span>
            </div>
            <h3 class="text-lg font-black text-white">${escapeHtml(p.cliente)}</h3>
            <p class="text-base sm:text-lg font-black text-[#f2f5e9]">📍 ${escapeHtml(p.direccion)}</p>
            <p class="text-xs font-bold text-[#d6dec8]/80">
              ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Cobrar: <span class="text-base font-black text-emerald-300">${formatMoney(p.valor)}</span> (${escapeHtml(p.medioPago)} • ${escapeHtml(p.estadoCompra)})
            </p>
          </div>
          ${estaListo
            ? `<button type="button" data-action="take-order" data-order-id="${escapeHtml(p.id)}" class="cc-gold-btn font-black py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
                🛵 Tomar Pedido
              </button>`
            : `<button type="button" disabled class="bg-[#10320b] text-[#d6dec8]/60 opacity-60 cursor-not-allowed font-bold py-3 px-4 rounded-xl text-xs shrink-0">
                ⏳ En espera (Cocina)
              </button>`
          }
        </div>
      `;
    }).join('');
  }
}

// =========================================================================
// EXPORTACIÓN A EXCEL (.XLSX) CON FECHA DE PEDIDO / JORNADA EN TODAS LAS HOJAS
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
  const costos = obtenerCostosFiltradosPorFecha(state.filtroHistorialModo === 'todo' ? null : fechaRef);
  const m = calcularMetricasBalance(lista, state.filtroHistorialModo === 'todo' ? null : fechaRef);
  const libro = XLSX.utils.book_new();

  const fechaJornadaFiltro = state.filtroHistorialModo === 'fecha'
    ? obtenerFechaFormateada(state.filtroHistorialFecha)
    : (state.filtroHistorialModo === 'todo'
      ? 'Todo el historial'
      : obtenerFechaFormateada(obtenerFechaHoyISO()));

  const filasPedidos = lista.map((p) => ({
    'FECHA DE PEDIDO': p.fecha,
    ID: p.id,
    CLIENTE: p.cliente,
    'ESTADO PEDIDO': p.estado,
    DOMICILIARIO: p.domi || '-',
    CERDO: p.cerdo,
    POLLO: p.pollo,
    MIXTO: p.mixto,
    'TOTAL PASTELES': p.totalPasteles,
    'PRECIO UNITARIO': obtenerPrecioPastelPedido(p),
    DIRECCION: p.direccion,
    TELEFONO: p.telefono,
    'VALOR TOTAL': p.valor,
    'VALOR DOMICILIO': p.domicilioValor || 0,
    'MEDIO DE PAGO': p.medioPago,
    'ESTADO COMPRA': p.estadoCompra,
    OBSERVACION: p.obs || '-',
    'MOTIVO CANCELACION': p.motivoCancelacion || '-'
  }));

  const filasCostos = costos.map((c) => ({
    'FECHA DE PEDIDO / JORNADA': c.fecha,
    CATEGORIA: c.categoria,
    CONCEPTO: c.concepto,
    VALOR: c.valor
  }));

  const filasBalance = [
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Costo Base de Referencia (Jornada)', Valor: state.costoBaseReferencia },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Ventas (Efectivo / Transferencias Pagadas)', Valor: m.ventasCobradasSinDomi },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: '(+) Domicilios (Pagados)', Valor: m.domiciliosCobrados },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: '(-) Costos de Producción y Operación', Valor: -m.costoTotal },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: '(=) Utilidad Neta (Sin contar Debe)', Valor: m.utilidadNetaCobrada },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Pendientes por Cobrar (Debe)', Valor: m.totalDebe },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: '(=) Utilidad Neta Proyectada (Contando Todo)', Valor: m.utilidadNetaTotal },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Ventas en Efectivo (Pagado)', Valor: m.totalEfectivo },
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Ventas por Transferencia (Pagado)', Valor: m.totalTransferencia }
  ];

  const filasCuadre = m.cuadresDomi.map((d) => ({
    'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro,
    DOMICILIARIO: d.nombre,
    'BASE INICIAL': d.baseInicial,
    'ENTREGADOS': d.entregadosCount,
    'EN RUTA': d.enRutaCount,
    'ASIGNADOS': d.asignadosCount,
    'COBRADO EFECTIVO': d.efectivoCobrado,
    'COBRADO TRANSFERENCIA': d.transferenciaCobrada,
    'TOTAL EFECTIVO A ENTREGAR EN CAJA': d.totalEfectivoEntregar
  }));

  XLSX.utils.book_append_sheet(
    libro,
    XLSX.utils.json_to_sheet(filasPedidos.length ? filasPedidos : [{ 'FECHA DE PEDIDO': fechaJornadaFiltro, ID: 'Sin registros' }]),
    'Pedidos'
  );
  XLSX.utils.book_append_sheet(
    libro,
    XLSX.utils.json_to_sheet(filasCostos.length ? filasCostos : [{ 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, CONCEPTO: 'Sin costos registrados' }]),
    'Costos y Gastos'
  );
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasBalance), 'Estado y Balance');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasCuadre), 'Cuadre Domiciliarios');

  const fechaArchivo = extraerPartesFecha(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `CentralCandess_Reporte_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con fecha de pedido en todas las hojas.', 'success');
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
  renderizarTablaSheets();
  renderizarBalance();
  renderizarDomiciliario();
}

// =========================================================================
// HISTORIAL (SHEETS), BALANCE (P&G) Y CÁLCULOS DEL FORMULARIO
// =========================================================================
function sincronizarControlesFiltroJornada() {
  if (dom.historyFilterMode) {
    dom.historyFilterMode.value = state.filtroHistorialModo || 'hoy';
  }
  if (dom.historyFilterDate) {
    const esFecha = state.filtroHistorialModo === 'fecha';
    dom.historyFilterDate.classList.toggle('hidden', !esFecha);
    if (state.filtroHistorialFecha) {
      dom.historyFilterDate.value = state.filtroHistorialFecha;
    }
  }
}

function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;
  const lista = obtenerPedidosFiltrados();

  if (!lista.length) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="15" class="py-8 px-4 text-center text-[#d6dec8]/75 font-semibold">
          No hay pedidos registrados para el filtro seleccionado.
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = lista.map((p) => {
    const isSelected = state.pedidoSeleccionadoId === p.id;
    const compraBadge = p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe';
    return `
      <tr data-select-order-id="${escapeHtml(p.id)}" class="${isSelected ? 'bg-[#1a4712]/70' : 'hover:bg-[#10320b]/60'} cursor-pointer transition">
        <td class="py-2.5 px-3 font-extrabold text-[#e5a93c]">${escapeHtml(p.id)}</td>
        <td class="py-2.5 px-3 text-[#d6dec8]">${escapeHtml(p.fecha)}</td>
        <td class="py-2.5 px-3 font-bold text-white">${escapeHtml(p.cliente)}</td>
        <td class="py-2.5 px-3">${escapeHtml(p.domi || '-')}</td>
        <td class="py-2.5 px-3 text-center">${p.cerdo}</td>
        <td class="py-2.5 px-3 text-center">${p.pollo}</td>
        <td class="py-2.5 px-3 text-center">${p.mixto}</td>
        <td class="py-2.5 px-3 text-center font-black text-[#e5a93c]">${p.totalPasteles}</td>
        <td class="py-2.5 px-3 max-w-[240px] truncate" title="${escapeHtml(p.direccion)}">${escapeHtml(p.direccion)}</td>
        <td class="py-2.5 px-3">${escapeHtml(p.telefono)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${obtenerClaseEstadoPedido(p.estado)}">${escapeHtml(p.estado)}</span></td>
        <td class="py-2.5 px-3 font-black text-emerald-300">${formatMoney(p.valor)}</td>
        <td class="py-2.5 px-3">${escapeHtml(p.medioPago)}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${compraBadge}">${escapeHtml(p.estadoCompra)}</span></td>
        <td class="py-2.5 px-3 max-w-[200px] truncate" title="${escapeHtml(p.obs || p.motivoCancelacion || '-')}">${escapeHtml(p.obs || p.motivoCancelacion || '-')}</td>
      </tr>
    `;
  }).join('');
}

function calcularMetricasBalance(lista = state.pedidos, fechaISO = null) {
  const activos = obtenerPedidosActivos(lista);
  const ingresosPasteles = activos.reduce((acc, p) => acc + (nonNegInt(p.totalPasteles) * obtenerPrecioPastelPedido(p)), 0);
  const ingresosDomis = activos.reduce((acc, p) => acc + nonNegInt(p.domicilioValor), 0);
  const totalGeneral = activos.reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const vendidosPasteles = totalPastelesVendidos(activos);

  const pagados = activos.filter((p) => p.estadoCompra === 'Pagado');
  const debes = activos.filter((p) => p.estadoCompra !== 'Pagado');

  const ventasCobradasSinDomi = pagados.reduce((acc, p) => acc + (nonNegInt(p.totalPasteles) * obtenerPrecioPastelPedido(p)), 0);
  const domiciliosCobrados = pagados.reduce((acc, p) => acc + nonNegInt(p.domicilioValor), 0);
  const totalEfectivo = pagados.filter((p) => p.medioPago === 'Efectivo').reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const totalTransferencia = pagados.filter((p) => p.medioPago !== 'Efectivo').reduce((acc, p) => acc + nonNegInt(p.valor), 0);
  const totalDebe = debes.reduce((acc, p) => acc + nonNegInt(p.valor), 0);

  const costos = obtenerCostoTotalOperativo(fechaISO);
  const utilidadBruta = ingresosPasteles - costos.produccion;
  const utilidadNetaTotal = (ingresosPasteles + ingresosDomis) - costos.total;
  const utilidadNetaCobrada = (ventasCobradasSinDomi + domiciliosCobrados) - costos.total;

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = nonNegInt(state.basesDomiciliarios[nombre]);
    const pedidosRep = activos.filter((p) => p.domi === nombre);
    const entregados = pedidosRep.filter((p) => p.estado === 'Entregado');
    const enRutaCount = pedidosRep.filter((p) => p.estado === 'En reparto' || Boolean(p.enCamino)).length;
    const asignadosCount = pedidosRep.filter((p) => p.estado === 'Asignado' && !p.enCamino).length;

    const efectivoCobrado = entregados
      .filter((p) => p.estadoCompra === 'Pagado' && p.medioPago === 'Efectivo')
      .reduce((acc, p) => acc + nonNegInt(p.valor), 0);
    const transferenciaCobrada = entregados
      .filter((p) => p.estadoCompra === 'Pagado' && p.medioPago !== 'Efectivo')
      .reduce((acc, p) => acc + nonNegInt(p.valor), 0);
    const debeEntregado = entregados
      .filter((p) => p.estadoCompra !== 'Pagado')
      .reduce((acc, p) => acc + nonNegInt(p.valor), 0);

    return {
      nombre,
      baseInicial,
      entregadosCount: entregados.length,
      enRutaCount,
      asignadosCount,
      efectivoCobrado,
      transferenciaCobrada,
      debeEntregado,
      totalEfectivoEntregar: baseInicial + efectivoCobrado
    };
  });

  return {
    ingresosPasteles,
    ingresosDomis,
    totalGeneral,
    vendidosPasteles,
    ventasCobradasSinDomi,
    domiciliosCobrados,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    costoProduccion: costos.produccion,
    gastosOperativos: costos.operativo,
    costoTotal: costos.total,
    utilidadBruta,
    utilidadNetaCobrada,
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
  dom.balTotalDomicilios.textContent = `Domicilios: ${formatMoney(m.domiciliosCobrados)}`;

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

function recalcularTotalForm() {
  if (!dom.formTotalDisplay) return;
  const pollo = nonNegInt(dom.cantPollo && dom.cantPollo.value);
  const cerdo = nonNegInt(dom.cantCerdo && dom.cantCerdo.value);
  const mixto = nonNegInt(dom.cantMixto && dom.cantMixto.value);
  const domi = nonNegInt(dom.valorDomicilio && dom.valorDomicilio.value);
  const precio = (dom.descuentoFamiliarCheck && dom.descuentoFamiliarCheck.checked)
    ? PRECIO_PASTEL_FAMILIAR
    : PRECIO_PASTEL_NORMAL;
  const total = ((pollo + cerdo + mixto) * precio) + domi;
  dom.formTotalDisplay.textContent = formatMoney(total);
}

// =========================================================================
// DELEGACIÓN DE EVENTOS Y ATAJOS DE TECLADO
// =========================================================================
function aplicarModoFiltroJornada(nuevoModo, nuevaFecha = null) {
  state.filtroHistorialModo = nuevoModo;
  if (nuevaFecha) {
    state.filtroHistorialFecha = nuevaFecha;
  } else if (nuevoModo === 'fecha' && !state.filtroHistorialFecha) {
    state.filtroHistorialFecha = obtenerFechaHoyISO();
  }
  sincronizarControlesFiltroJornada();
  actualizarBarraInventario();
  actualizarTodasLasVistas();
}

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
      agregarCostoDetallado();
    });
  }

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

  if (dom.descuentoFamiliarCheck) {
    dom.descuentoFamiliarCheck.addEventListener('change', recalcularTotalForm);
  }

  dom.valorDomicilio.addEventListener('input', recalcularTotalForm);

  if (dom.historyFilterMode) {
    dom.historyFilterMode.addEventListener('change', (e) => {
      aplicarModoFiltroJornada(e.target.value);
    });
  }

  if (dom.historyFilterDate) {
    dom.historyFilterDate.addEventListener('change', (e) => {
      aplicarModoFiltroJornada('fecha', e.target.value || obtenerFechaHoyISO());
    });
  }

  if (dom.balanceDatePicker) {
    dom.balanceDatePicker.addEventListener('change', () => {
      renderizarBalance();
    });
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
        case 'request-logout': solicitarSalirRol(); break;
        case 'cancel-logout': cerrarModalSalirRol(); break;
        case 'confirm-logout': confirmarSalirRol(); break;
        case 'save-inventory': guardarInventarioYActivar(); break;
        case 'cancel-update-jornada': cancelarConfirmacionJornada(); break;
        case 'confirm-update-jornada': aplicarActualizacionJornada(); break;
        case 'open-config': abrirAjusteInventario(); break;
        case 'deselect-order': state.pedidoSeleccionadoId = null; renderizarTablaSheets(); break;
        case 'edit-order': abrirModalEditarPedido(orderId); break;
        case 'close-edit-order': cerrarModalEditarPedido(); break;
        case 'save-edit-order': guardarEdicionPedido(); break;
        case 'cancel-order': abrirModalCancelarPedido(orderId); break;
        case 'close-cancel-order': cerrarModalCancelarPedido(); break;
        case 'confirm-cancel-order': confirmarCancelacionPedido(); break;
        case 'delete-cost': eliminarCostoDetallado(costId); break;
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
        case 'toggle-voy-domi': alternarEstadoVoyPedidoDomi(orderId); break;
        case 'request-return-queue': solicitarDevolverACola(orderId); break;
        case 'cancel-return-queue': cerrarModalDevolverCola(); break;
        case 'confirm-return-queue': confirmarDevolverACola(); break;
        case 'mark-delivered': marcarPedidoEntregado(orderId); break;
      }
      return;
    }

    const domiToggleEl = e.target.closest('[data-toggle-domi-order]');
    if (domiToggleEl) {
      alternarExpansionPedidoDomi(domiToggleEl.getAttribute('data-toggle-domi-order'));
      return;
    }

    const rowEl = e.target.closest('[data-select-order-id]');
    if (rowEl) {
      state.pedidoSeleccionadoId = rowEl.getAttribute('data-select-order-id');
      renderizarTablaSheets();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      const editModal = document.getElementById('editOrderModal');
      if (editModal && !editModal.classList.contains('hidden')) {
        cerrarModalEditarPedido();
        return;
      }
      const cancelModal = document.getElementById('cancelOrderModal');
      if (cancelModal && !cancelModal.classList.contains('hidden')) {
        cerrarModalCancelarPedido();
        return;
      }
      const updateJornadaModal = document.getElementById('confirmUpdateJornadaModal');
      if (updateJornadaModal && !updateJornadaModal.classList.contains('hidden')) {
        cancelarConfirmacionJornada();
        return;
      }
      const soldOutModal = document.getElementById('soldOutModal');
      if (soldOutModal && !soldOutModal.classList.contains('hidden')) {
        cerrarAvisoVentaTotal();
      }
      return;
    }

    if (e.code !== 'Space') return;
    const tag = document.activeElement ? document.activeElement.tagName : '';
    const modalesCerrados = [
      'roleSelectModal',
      'confirmLogoutRoleModal',
      'invModal',
      'confirmUpdateJornadaModal',
      'cancelOrderModal',
      'editOrderModal',
      'soldOutModal',
      'confirmDriverModal',
      'confirmReturnQueueModal'
    ].every((id) => {
      const el = document.getElementById(id);
      return !el || el.classList.contains('hidden');
    });

    if (esVistaCocinaActiva() && modalesCerrados && state.pedidoEnPantallaId && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
      marcarPedidoListo(state.pedidoEnPantallaId);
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
  registrarEventos();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
});
