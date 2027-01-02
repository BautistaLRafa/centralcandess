import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  update,
  remove,
  onValue,
  runTransaction,
  increment
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

// =========================================================================
// CONSTANTES Y ESTADO GLOBAL
// =========================================================================
const PRECIO_PASTEL_NORMAL = 22000;
const SABORES = ['pollo', 'cerdo', 'mixto'];
const REPARTIDORES = ['Mateo', 'Rafael'];
const LOW_STOCK_THRESHOLD = 5;
const STORAGE_KEY = 'pasteles_sistema_historial_v2';
const VOICE_PREF_KEY = 'centralcandess_voz_seleccionada';
const VOICE_SPEED_KEY = 'centralcandess_voz_velocidad';
const SIDEBAR_PREF_KEY = 'centralcandess_sidebar_colapsado';
const RUTA_CAMPANA = 'sounds/campana-de-box.mp3';
const RUTA_ALERTA = 'sounds/alerta.mp3';
const MINUTOS_ALERTA = 40;
const MENSAJE_TICKET_DEFECTO = '¡Gracias por preferirnos!';

const VELOCIDADES_VOZ = {
  lenta: { rate: 0.82, label: 'Lenta' },
  normal: { rate: 1.02, label: 'Normal' },
  rapida: { rate: 1.25, label: 'Rápida' }
};

const CREDENCIALES_USUARIOS = {
  admin: {
    clave: 'Candess',
    nombre: 'Admin',
    vistasPermitidas: ['jornada', 'cocina', 'pedidos', 'clientes', 'costos', 'balance', 'domiciliario'],
    vistaInicial: 'balance'
  },
  operacion: {
    clave: 'Pastel',
    nombre: 'Cocina y Pedidos',
    vistasPermitidas: ['cocina', 'pedidos', 'clientes', 'jornada'],
    vistaInicial: 'cocina'
  },
  domiciliario: {
    clave: 'Moto',
    nombre: 'Domicilio',
    vistasPermitidas: ['domiciliario', 'cuadre-domi'],
    vistaInicial: 'domiciliario'
  }
};

const state = {
  inventario: { pollo: 0, cerdo: 0, mixto: 0 },
  mensajeTicket: MENSAJE_TICKET_DEFECTO,
  mensajeAlineacion: 'center',
  horaReparto: '',
  pedidoCocinaElegidoId: null,
  pedidosAlertados: new Set(),
  claveAlertas: '',
  costoBaseReferencia: 0,
  historial: {},
  clientes: {},
  clienteAbiertoId: null,
  clienteElegidoId: null,
  clienteEditandoId: null,
  guardandoCliente: false,
  ultimoPedidoConfirmado: null,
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
  pedidosExpandidosDomi: [],
  pedidoPendienteEditarId: null,
  editDescuentoActivoKey: null,
  usuarioActivo: null,
  domiciliarioActivo: null,
  subVistaDomiActual: 'disponibles',
  pedidoPendienteDevolverId: null,
  pedidoPendienteCancelarId: null,
  valoresJornadaPendientes: null,
  descuentoActivoKey: null,
  filtroHistorialModo: 'hoy',
  filtroHistorialFecha: '',
  busquedaHistorial: '',
  sidebarColapsado: false,
  mobileSidebarAbierto: false,
  vozSeleccionadaURI: '',
  velocidadVoz: 'normal',
  audioHabilitado: false,
  audioCtx: null,
  vocesDisponibles: [],
  firebaseReady: false,
  firebaseConectado: false,
  fechaHoyAplicada: '',
  guardandoEdicion: false,
  guardandoPedido: false,
  guardandoCosto: false
};

const dom = {};
let db = null;
let jornadaRef = null;
let pedidosRef = null;
let costosRef = null;

function normalizarEstadoPedido(pedido) {
  const base = {
    ...pedido,
    enCamino: Boolean(pedido.enCamino),
    listoEnCocina: Boolean(pedido.listoEnCocina),
    precioUnitario: Number(pedido.precioUnitario) || PRECIO_PASTEL_NORMAL
  };
  if (base.estado === 'En reparto' && !base.enCamino) {
    base.estado = 'Asignado';
  }
  return base;
}

function esPedidoEnRutaOAsignado(pedido) {
  return pedido.estado === 'Asignado' || pedido.estado === 'En reparto';
}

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

function obtenerConfigDescuentoActivo() {
  return state.descuentoActivoKey ? (TIPOS_DESCUENTO[state.descuentoActivoKey] || null) : null;
}

function obtenerPrecioPastelPedido(pedido) {
  if (pedido && Number(pedido.precioUnitario) > 0) {
    return Number(pedido.precioUnitario);
  }
  return PRECIO_PASTEL_NORMAL;
}

function obtenerPrecioUnitarioActualFormulario() {
  const cfg = obtenerConfigDescuentoActivo();
  if (cfg) {
    return Math.max(0, PRECIO_PASTEL_NORMAL - cfg.monto);
  }
  return PRECIO_PASTEL_NORMAL;
}

function sincronizarBotonesDescuento() {
  const cfgActivo = obtenerConfigDescuentoActivo();
  const precioActual = obtenerPrecioUnitarioActualFormulario();

  Object.values(TIPOS_DESCUENTO).forEach((cfg) => {
    const btn = dom[cfg.btnId] || document.getElementById(cfg.btnId);
    if (!btn) return;
    const activo = cfgActivo && cfgActivo.key === cfg.key;
    btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
    cfg.activeRing.split(' ').forEach((cls) => btn.classList.toggle(cls, activo));
  });

  if (dom.formTotalDisplay) {
    const allTotalText = ['text-[#a7e068]', 'text-emerald-300', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalText)];
    allTotalText.forEach((cls) => dom.formTotalDisplay.classList.remove(cls));
    dom.formTotalDisplay.classList.add(cfgActivo ? cfgActivo.totalText : 'text-[#a7e068]');
  }

  if (dom.formTotalBox) {
    const allTotalBorder = ['border-[#6f9b32]/60', 'border-emerald-400/40', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalBorder)];
    allTotalBorder.forEach((cls) => dom.formTotalBox.classList.remove(cls));
    dom.formTotalBox.classList.add(cfgActivo ? cfgActivo.totalBorder : 'border-[#6f9b32]/60');
  }

  if (dom.orderPricingInfo) {
    if (cfgActivo) {
      dom.orderPricingInfo.innerHTML = `Descuento <strong>${cfgActivo.label} (-${formatMoney(cfgActivo.monto)})</strong> activo • Precio unitario: <strong>${formatMoney(precioActual)} c/u</strong>.`;
    } else {
      dom.orderPricingInfo.innerHTML = `Precio unitario normal: <strong>$22.000</strong> • Selecciona un chip de descuento si aplica.`;
    }
  }

  document.querySelectorAll('.flavor-unit-price').forEach((el) => {
    el.textContent = `${formatMoney(precioActual)} c/u`;
  });
}

function alternarDescuentoChip(key) {
  if (!TIPOS_DESCUENTO[key]) return;
  const esMismo = state.descuentoActivoKey === key;
  state.descuentoActivoKey = esMismo ? null : key;

  sincronizarBotonesDescuento();
  recalcularTotalForm();

  if (esMismo) {
    mostrarToast('🏷️ Descuento quitado. Precio normal restaurado ($22.000 c/u).', 'info', 2200);
  } else {
    const cfg = TIPOS_DESCUENTO[key];
    mostrarToast(`🏷️ ${cfg.label} activado (-${formatMoney(cfg.monto)} c/u → ${formatMoney(obtenerPrecioUnitarioActualFormulario())}).`, 'success', 2400);
  }
}

// =========================================================================
// FIREBASE REALTIME DATABASE: INICIALIZACIÓN Y SINCRONIZACIÓN EN TIEMPO REAL
// =========================================================================
function inicializarFirebase() {
  try {
    if (!firebaseConfig || !firebaseConfig.databaseURL || firebaseConfig.databaseURL.includes('TU_PROYECTO')) {
      mostrarToast('⚠️ Configura firebase-config.js para sincronizar PC y teléfono en tiempo real.', 'warning', 5000);
      return;
    }

    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    jornadaRef = ref(db, 'jornada');
    pedidosRef = ref(db, 'pedidos');
    costosRef = ref(db, 'costos');
    state.firebaseReady = true;

    onValue(ref(db, '.info/connected'), (snap) => {
      state.firebaseConectado = snap.val() === true;
    });

    onValue(ref(db, 'clientes'), (snap) => {
      state.clientes = snap.val() || {};
      renderizarClientes();
    }, (err) => console.warn('Error leyendo clientes:', err));

    onValue(jornadaRef, (snap) => {
      const data = snap.val();
      if (!data) return;
      if (data.inventario) state.inventario = { pollo: 0, cerdo: 0, mixto: 0, ...data.inventario };
      if (typeof data.mensajeTicket === 'string') state.mensajeTicket = data.mensajeTicket;
      state.mensajeAlineacion = data.mensajeAlineacion || 'center';
      state.horaReparto = data.horaReparto || '';
      state.historial = data.historial || {};
      if (typeof data.costoBaseReferencia === 'number') state.costoBaseReferencia = data.costoBaseReferencia;
      if (data.basesDomiciliarios) state.basesDomiciliarios = { Mateo: 50000, Rafael: 50000, ...data.basesDomiciliarios };
      if (typeof data.jornadaIniciada === 'boolean') state.jornadaIniciada = data.jornadaIniciada;
      if (typeof data.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = data.avisoVentaTotalMostrado;
      if (typeof data.secuenciaOrden === 'number') state.secuenciaOrden = data.secuenciaOrden;
      if (typeof data.secuenciaCosto === 'number') state.secuenciaCosto = data.secuenciaCosto;

      guardarHistorialLocalSolo();
      actualizarBarraInventario();
      actualizarTodasLasVistas();
      if (!state.guardandoPedido) verificarVentaTotal();
    }, (err) => {
      console.warn('Error escuchando jornada en Firebase:', err);
    });

    onValue(pedidosRef, (snap) => {
      const val = snap.val();
      const lista = val
        ? Object.values(val).map((p) => normalizarEstadoPedido(p))
        : [];
      lista.sort((a, b) => (a.creadoEn || 0) - (b.creadoEn || 0));
      state.pedidos = lista;

      guardarHistorialLocalSolo();
      actualizarBarraInventario();
      actualizarTodasLasVistas();
    }, (err) => {
      console.warn('Error escuchando pedidos en Firebase:', err);
    });

    onValue(costosRef, (snap) => {
      const val = snap.val();
      state.costos = val ? Object.values(val) : [];
      guardarHistorialLocalSolo();
      actualizarBarraInventario();
      actualizarTodasLasVistas();
    }, (err) => {
      console.warn('Error escuchando costos en Firebase:', err);
    });
  } catch (err) {
    console.warn('Firebase no inicializado:', err);
  }
}

function sincronizarJornadaFirebase() {
  if (!state.firebaseReady || !jornadaRef) return;
  update(jornadaRef, {
    mensajeTicket: state.mensajeTicket,
    mensajeAlineacion: state.mensajeAlineacion,
    horaReparto: state.horaReparto,
    costoBaseReferencia: state.costoBaseReferencia,
    basesDomiciliarios: state.basesDomiciliarios,
    jornadaIniciada: state.jornadaIniciada,
    avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
    actualizadoEn: Date.now()
  }).catch((err) => console.warn('Error guardando jornada en Firebase:', err));
}

// El inventario es global: solo se suma o resta, nunca se reemplaza el total,
// para que un equipo no pise los movimientos de otro.
function ajustarInventario(deltas) {
  const cambios = {};
  SABORES.forEach((sabor) => {
    const delta = deltas[sabor] || 0;
    if (!delta) return;
    state.inventario[sabor] += delta;
    cambios[sabor] = increment(delta);
  });
  if (!state.firebaseReady || !db || !Object.keys(cambios).length) return;
  update(ref(db, 'jornada/inventario'), cambios).catch((err) => {
    console.warn('Error actualizando inventario en Firebase:', err);
    mostrarToast('❌ No se pudo actualizar el inventario en la nube.', 'error', 8000);
  });
}

// Aparta pasteles de forma atómica: si dos equipos piden las últimas unidades al
// tiempo, Firebase solo le confirma a uno. 'consumo' positivo descuenta y negativo devuelve.
async function reservarInventario(consumo) {
  const calcular = (actual) => {
    const nuevo = { ...actual };
    for (const sabor of SABORES) {
      nuevo[sabor] = (Number(actual[sabor]) || 0) - (consumo[sabor] || 0);
      if (consumo[sabor] > 0 && nuevo[sabor] < 0) return undefined;
    }
    return nuevo;
  };

  if (!state.firebaseReady) {
    const nuevo = calcular(state.inventario);
    if (!nuevo) {
      mostrarToast('❌ Inventario insuficiente.', 'error', 6500);
      return false;
    }
    state.inventario = nuevo;
    return true;
  }

  const sinConexion = '📡 Sin conexión: no se puede confirmar el inventario. No se guardó; intenta de nuevo.';
  if (!state.firebaseConectado) {
    mostrarToast(sinConexion, 'error', 8000);
    return false;
  }

  const transaccion = runTransaction(
    ref(db, 'jornada/inventario'),
    (actual) => (actual === null ? null : calcular(actual)),
    { applyLocally: false }
  );
  try {
    const resultado = await Promise.race([
      transaccion,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Tiempo agotado')), 8000))
    ]);
    const valor = resultado.snapshot.val();
    if (!resultado.committed || !valor) {
      mostrarToast('❌ Inventario insuficiente: otro equipo pudo haber tomado esas unidades.', 'error', 6500);
      return false;
    }
    state.inventario = { pollo: 0, cerdo: 0, mixto: 0, ...valor };
    actualizarBarraInventario();
    return true;
  } catch (err) {
    console.warn('No se pudo confirmar el inventario:', err);
    // Si Firebase la confirma tarde, se devuelven las unidades apartadas.
    transaccion.then((r) => {
      if (r.committed && r.snapshot.val()) ajustarInventario(consumo);
    }).catch(() => {});
    mostrarToast(sinConexion, 'error', 8000);
    return false;
  }
}

// Registro por fecha: con cuánto inventario empezó el día, cuánto se sumó o corrigió,
// y el costo base y las bases que aplicaron. Se crea con el primer movimiento del día.
function registrarJornadaDelDia(stockAntes, agregado = null) {
  const fecha = obtenerFechaHoyISO();
  const calcular = (actual) => {
    const esNuevo = !actual;
    const registro = esNuevo ? { inicio: { ...stockAntes } } : { ...actual };
    const suma = {};
    SABORES.forEach((sabor) => {
      suma[sabor] = (registro.agregado?.[sabor] || 0) + (agregado?.[sabor] || 0);
    });
    registro.agregado = suma;
    if (esNuevo || agregado) {
      registro.costoBase = state.costoBaseReferencia;
      registro.bases = { ...state.basesDomiciliarios };
    }
    return registro;
  };

  if (!state.firebaseReady) {
    state.historial[fecha] = calcular(state.historial[fecha]);
    return;
  }
  runTransaction(ref(db, `jornada/historial/${fecha}`), calcular)
    .catch((err) => console.warn('Error guardando el registro de la jornada:', err));
}

// Costo base y bases de la fecha que se está consultando.
function configDeFechaConsultada() {
  const registro = state.filtroHistorialModo === 'fecha' ? state.historial[state.filtroHistorialFecha] : null;
  return {
    costoBase: registro?.costoBase ?? state.costoBaseReferencia,
    bases: registro?.bases ?? state.basesDomiciliarios
  };
}

// Hoja de Excel con el inventario de cada jornada. Los días sin registro se
// reconstruyen suponiendo venta total: inicial = pasteles pedidos (sin cancelados).
function filasJornadas() {
  const hoy = obtenerFechaHoyISO();
  const conPedidos = state.pedidos.map((p) => p.fechaISO).filter((f) => f && f < hoy);
  let fechas = [...new Set([...Object.keys(state.historial), ...conPedidos])].sort();
  if (state.filtroHistorialModo !== 'todo') {
    const elegida = state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : hoy;
    fechas = fechas.filter((f) => f === elegida);
  }
  return fechas.map((fecha) => {
    const registro = state.historial[fecha];
    const validos = pedidosValidos(state.pedidos.filter((p) => p.fechaISO === fecha));
    const vendidos = (sabor) => validos.reduce((total, p) => total + nonNegInt(p[sabor]), 0);
    const inicial = (sabor) => (registro
      ? (registro.inicio?.[sabor] || 0) + (registro.agregado?.[sabor] || 0)
      : vendidos(sabor));
    return {
      FECHA: obtenerFechaFormateada(fecha),
      'INICIAL CERDO': inicial('cerdo'),
      'INICIAL POLLO': inicial('pollo'),
      'INICIAL MIXTO': inicial('mixto'),
      'INICIAL TOTAL': inicial('cerdo') + inicial('pollo') + inicial('mixto'),
      'VENDIDOS CERDO': vendidos('cerdo'),
      'VENDIDOS POLLO': vendidos('pollo'),
      'VENDIDOS MIXTO': vendidos('mixto'),
      'COSTO BASE': registro ? registro.costoBase : 'Sin registro',
      'BASE MATEO': registro ? registro.bases?.Mateo : 'Sin registro',
      'BASE RAFAEL': registro ? registro.bases?.Rafael : 'Sin registro'
    };
  });
}

function construirMensajeConfirmacion(p) {
  const miles = (valor) => (valor / 1000).toLocaleString('es-CO');
  const sabores = SABORES.filter((sabor) => p[sabor] > 0)
    .map((sabor) => `•  ${p[sabor]} PASTEL ${sabor.toUpperCase()}`);
  return [
    `¡Listo, ${p.cliente.toUpperCase()} ! 🙏🏻☺️ Le confirmo su pedido en Candelaria Sabor & Sazón:`,
    '',
    ...sabores,
    `•  ${p.direccion.toUpperCase()}`,
    `•  ${p.telefono}`,
    p.medioPago === 'Transferencia' ? 'PAGO POR TRANSFERENCIA' : 'PAGO EN EFECTIVO',
    '',
    ...(p.domicilioValor > 0 ? [`Domicilio +${miles(p.domicilioValor)}mil`] : []),
    `Total pedido: ${miles(p.valor)} mil`,
    '',
    '📲 Nequi / Llave Candelaria:',
    '0094162414',
    '',
    'Nuestro domiciliario se comunicará con usted apenas vaya en camino a su dirección. 🛵🌿✨'
  ].join('\n');
}

async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch (err) {
    const campo = document.createElement('textarea');
    campo.value = texto;
    document.body.appendChild(campo);
    campo.select();
    const copiado = document.execCommand('copy');
    campo.remove();
    return copiado;
  }
}

// Copia el pedido que está en el formulario; si está vacío, el último confirmado.
async function copiarPedidoWhatsApp() {
  const { pollo, cerdo, mixto, domicilio } = leerCantidadesFormulario();
  const unidades = pollo + cerdo + mixto;
  let pedido = state.ultimoPedidoConfirmado;
  if (unidades > 0) {
    pedido = {
      cliente: dom.cliNombre.value.trim(),
      direccion: dom.cliDir.value.replace(/\s+/g, ' ').trim(),
      telefono: dom.cliTel.value.trim(),
      medioPago: dom.cliPago.value,
      pollo, cerdo, mixto,
      domicilioValor: domicilio,
      valor: unidades * obtenerPrecioUnitarioActualFormulario() + domicilio
    };
    if (!pedido.cliente || !pedido.direccion || !pedido.telefono) {
      mostrarToast('⚠️ Completa nombre, teléfono y dirección antes de copiar.', 'warning');
      return;
    }
  }
  if (!pedido) {
    mostrarToast('⚠️ No hay ningún pedido para copiar.', 'warning');
    return;
  }
  if (await copiarTexto(construirMensajeConfirmacion(pedido))) {
    mostrarToast(`📋 Mensaje de ${pedido.cliente} copiado. Pégalo en WhatsApp.`, 'success');
  } else {
    mostrarToast('⚠️ No se pudo copiar el mensaje.', 'warning');
  }
}

// ---------- Registros en MAYÚSCULA SOSTENIDA ----------
const CAMPOS_MAYUSCULA = ['cliente', 'direccion', 'obs', 'motivoCancelacion', 'nombre', 'otrasDirecciones', 'notas', 'item', 'descripcion'];

function aMayusculas(registro) {
  CAMPOS_MAYUSCULA.forEach((campo) => {
    if (typeof registro?.[campo] === 'string') registro[campo] = registro[campo].toLocaleUpperCase('es');
  });
  return registro;
}

// Convierte mientras se escribe. No toca claves, búsquedas, correos ni el mensaje del ticket.
function forzarMayusculasEnCampo(e) {
  const campo = e.target;
  const esTexto = campo.tagName === 'TEXTAREA' || (campo.tagName === 'INPUT' && ['text', 'tel'].includes(campo.type));
  if (!esTexto || e.isComposing || campo.id === 'initMensajeTicket' || campo.closest('#loginForm')) return;
  const mayus = campo.value.toLocaleUpperCase('es');
  if (mayus === campo.value) return;
  const { selectionStart, selectionEnd } = campo;
  campo.value = mayus;
  campo.setSelectionRange(selectionStart, selectionEnd);
}
document.addEventListener('input', forzarMayusculasEnCampo, true);
document.addEventListener('change', forzarMayusculasEnCampo, true);

function guardarPedidoFirebase(pedido) {
  aMayusculas(pedido);
  if (!state.firebaseReady || !db || !pedido || !pedido.id) return;
  set(ref(db, `pedidos/${pedido.id}`), pedido).catch((err) => {
    console.warn('Error guardando pedido en Firebase:', err);
    mostrarToast(`❌ El pedido ${pedido.id} NO se guardó en la nube. Anótalo y revisa la conexión.`, 'error', 10000);
  });
}

function actualizarPedidoFirebase(pedidoId, cambios) {
  aMayusculas(cambios);
  if (!state.firebaseReady || !db || !pedidoId) return;
  const actual = state.pedidos.find((p) => p.id === pedidoId);
  if (cambios.estadoCompra === 'Pagado' && !cambios.fechaPago && !actual?.fechaPago) cambios = { ...cambios, fechaPago: Date.now() };
  if (cambios.estadoCompra === 'Debe') cambios = { ...cambios, fechaPago: null };
  update(ref(db, `pedidos/${pedidoId}`), cambios).catch((err) => {
    console.warn('Error actualizando pedido en Firebase:', err);
  });
}

function guardarCostoFirebase(costo) {
  aMayusculas(costo);
  if (!state.firebaseReady || !db || !costo || !costo.id) return;
  set(ref(db, `costos/${costo.id}`), costo).catch((err) => {
    console.warn('Error guardando costo en Firebase:', err);
  });
}

function eliminarCostoFirebase(costId) {
  if (!state.firebaseReady || !db || !costId) return;
  remove(ref(db, `costos/${costId}`)).catch((err) => {
    console.warn('Error eliminando costo en Firebase:', err);
  });
}

function resetearTodoFirebase() {
  if (!state.firebaseReady || !db) return;
  set(ref(db, 'pedidos'), null).catch(() => {});
  set(ref(db, 'costos'), null).catch(() => {});
  set(jornadaRef, {
    inventario: state.inventario,
    mensajeTicket: state.mensajeTicket,
    mensajeAlineacion: state.mensajeAlineacion,
    horaReparto: state.horaReparto,
    costoBaseReferencia: state.costoBaseReferencia,
    basesDomiciliarios: state.basesDomiciliarios,
    jornadaIniciada: state.jornadaIniciada,
    avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
    secuenciaOrden: state.secuenciaOrden,
    secuenciaCosto: state.secuenciaCosto,
    actualizadoEn: Date.now()
  }).catch(() => {});
}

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
  if (dom.pedidosFilterDate && !dom.pedidosFilterDate.value) {
    dom.pedidosFilterDate.value = hoyISO;
  }
  if (!state.filtroHistorialFecha) {
    state.filtroHistorialFecha = hoyISO;
  }
}

// Reserva un consecutivo único. Firebase lo entrega de forma atómica, así dos
// equipos nunca reciben el mismo número y el contador no puede retroceder.
async function reservarConsecutivo(campo, idsExistentes) {
  const mayorExistente = idsExistentes.reduce((max, id) => {
    const m = String(id).match(/-(\d+)/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  const minimo = Math.max(Number(state[campo]) || 1, mayorExistente + 1);

  if (state.firebaseReady && state.firebaseConectado) {
    try {
      const resultado = await Promise.race([
        runTransaction(ref(db, `jornada/${campo}`), (actual) => Math.max(Number(actual) || 1, minimo) + 1),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Tiempo agotado')), 5000))
      ]);
      if (resultado.committed) {
        const siguiente = resultado.snapshot.val();
        state[campo] = siguiente;
        return { numero: siguiente - 1, sufijo: '' };
      }
    } catch (err) {
      console.warn('No se pudo reservar el consecutivo en Firebase:', err);
    }
  }

  // Sin conexión: se agrega un sufijo aleatorio para no pisar registros de otro equipo.
  state[campo] = minimo + 1;
  const sufijo = state.firebaseReady ? `-${Math.random().toString(36).slice(2, 6).toUpperCase()}` : '';
  return { numero: minimo, sufijo };
}

// Si la página quedó abierta y cambió el día, pasa a hoy los campos que seguían
// en la fecha anterior. Una fecha elegida a mano se respeta.
function revisarCambioDeDia() {
  const hoy = obtenerFechaHoyISO();
  const anterior = state.fechaHoyAplicada;
  if (!anterior || anterior === hoy) return;
  state.fechaHoyAplicada = hoy;
  [dom.cliFechaPedido, dom.costFecha, dom.historyFilterDate, dom.pedidosFilterDate].forEach((campo) => {
    if (campo && (!campo.value || campo.value === anterior)) campo.value = hoy;
  });
  if (state.filtroHistorialFecha === anterior) state.filtroHistorialFecha = hoy;
  actualizarBarraInventario();
  actualizarTodasLasVistas();
}

async function generarIdPedido(fechaISO = null) {
  const { dd, mm, yy } = extraerPartesFecha(fechaISO);
  // Cada fecha de pedido tiene su propio contador, que empieza en 001.
  const dia = `${dd}${mm}${yy}`;
  const idsDelDia = state.pedidos.map((p) => p.id).filter((id) => String(id).startsWith(`${dia}-`));
  const { numero, sufijo } = await reservarConsecutivo(`consecutivos/${dia}`, idsDelDia);
  return `${dia}-${String(numero).padStart(3, '0')}${sufijo}`;
}

function guardarHistorialLocalSolo() {
  try {
    const payload = {
      inventario: state.inventario,
      mensajeTicket: state.mensajeTicket,
      mensajeAlineacion: state.mensajeAlineacion,
      horaReparto: state.horaReparto,
      historial: state.historial,
      clientes: state.clientes,
      costoBaseReferencia: state.costoBaseReferencia,
      basesDomiciliarios: state.basesDomiciliarios,
      jornadaIniciada: state.jornadaIniciada,
      avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
      pedidos: state.pedidos,
      costos: state.costos,
      secuenciaOrden: state.secuenciaOrden,
      secuenciaCosto: state.secuenciaCosto
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('No se pudo guardar historial local:', err);
  }
}

function guardarHistorialLocal() {
  guardarHistorialLocalSolo();
  sincronizarJornadaFirebase();
}

function cargarHistorialLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.inventario) state.inventario = { ...state.inventario, ...saved.inventario };
      if (typeof saved.mensajeTicket === 'string') state.mensajeTicket = saved.mensajeTicket;
      if (saved.mensajeAlineacion) state.mensajeAlineacion = saved.mensajeAlineacion;
      if (typeof saved.horaReparto === 'string') state.horaReparto = saved.horaReparto;
      if (saved.historial) state.historial = saved.historial;
      if (saved.clientes) state.clientes = saved.clientes;
      if (typeof saved.costoBaseReferencia === 'number') state.costoBaseReferencia = saved.costoBaseReferencia;
      if (saved.basesDomiciliarios) state.basesDomiciliarios = { ...state.basesDomiciliarios, ...saved.basesDomiciliarios };
      if (typeof saved.jornadaIniciada === 'boolean') state.jornadaIniciada = saved.jornadaIniciada;
      if (typeof saved.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = saved.avisoVentaTotalMostrado;
      if (Array.isArray(saved.pedidos)) {
        state.pedidos = saved.pedidos.map((p) => normalizarEstadoPedido(p));
      }
      if (Array.isArray(saved.costos)) state.costos = saved.costos;
      if (typeof saved.secuenciaOrden === 'number') state.secuenciaOrden = saved.secuenciaOrden;
      if (typeof saved.secuenciaCosto === 'number') state.secuenciaCosto = saved.secuenciaCosto;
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
  return nonNegInt(configDeFechaConsultada().costoBase) + costosDetallados;
}

function sincronizarControlesFiltroJornada() {
  if (dom.historyFilterMode && dom.historyFilterMode.value !== state.filtroHistorialModo) {
    dom.historyFilterMode.value = state.filtroHistorialModo;
  }
  if (dom.pedidosFilterMode && dom.pedidosFilterMode.value !== state.filtroHistorialModo) {
    dom.pedidosFilterMode.value = state.filtroHistorialModo;
  }
  const fechaActual = state.filtroHistorialFecha || obtenerFechaHoyISO();
  if (dom.historyFilterDate) {
    dom.historyFilterDate.value = fechaActual;
    dom.historyFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
  }
  if (dom.pedidosFilterDate) {
    dom.pedidosFilterDate.value = fechaActual;
    dom.pedidosFilterDate.classList.toggle('hidden', state.filtroHistorialModo !== 'fecha');
  }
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
    'cancelOrderModal', 'cancelOrderIdLabel', 'cancelOrderClientLabel',
    'cancelOrderReason', 'editOrderModal', 'editOrderForm', 'editOrderIdLabel',
    'editOrderPricingInfo', 'editBtnDescClienteFiel', 'editBtnDescFamiliar',
    'editBtnDescEspecial', 'editBtnDescPromo', 'editTotalBox', 'editTotalDisplay',
    'editCliNombre', 'editCliTel', 'editCliDir', 'editCantPollo', 'editCantCerdo',
    'editCantMixto', 'editValorDomi', 'editMedioPago', 'editEstadoCompra', 'editCliObs',
    'soldOutModal', 'soldOutSummary', 'btnSoldOutBanner',
    'confirmDriverModal', 'confirmCurrentDriver', 'confirmReturnQueueModal',
    'confirmReturnOrderId', 'modalTitle', 'modalSubtitle', 'initPollo', 'initCerdo',
    'initMixto', 'initCostoProduccion', 'initBaseMateo', 'initBaseRafael', 'pillPollo', 'pillCerdo',
    'btnAlerta', 'alertCount', 'alertList', 'initMensajeTicket', 'initMensajeAlineacion',
    'pillMixto', 'stockPollo', 'stockCerdo', 'stockMixto', 'pillEquilibrio', 'iconEquilibrio',
    'textoEquilibrio', 'btnAdminAjustar', 'btnAdminReiniciar', 'mainNav',
    'countCola', 'countListos', 'countReparto', 'countEntregados', 'kitchenStage', 'kitchenQueueList', 'initHoraReparto',
    'orderPricingInfo',
    'btnDescClienteFiel', 'btnDescFamiliar', 'btnDescEspecial', 'btnDescPromo',
    'formTotalBox', 'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs',
    'pedidosFilterMode', 'pedidosFilterDate',
    'historyFilterMode', 'historyFilterDate', 'sheetsSearchInput', 'sheetsTableBody',
    'costForm', 'costFecha', 'costCategoria', 'costItem', 'costValor', 'costDescripcion',
    'costosTotalDisplay', 'costsTableBody',
    'balScopeSubtitle', 'balVentasPasteles', 'balDetallePasteles',
    'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad', 'balUtilidadNeta',
    'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios', 'estadoResultadosBody',
    'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe', 'balDriversGrid',
    'driverLogin', 'driverPanel', 'driverNameTitle', 'badgeMateo', 'badgeRafael',
    'tabDomiReparto', 'tabDomiDisponibles', 'countMisRepartos', 'countDisponiblesReparto',
    'driverSubViewReparto', 'driverEnRepartoSection', 'driverAsignadosSection',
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
// MOTOR DE AUDIO (MP3 PRIMERO, LUEGO VOZ) Y SÍNTESIS DE VOZ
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
  if (!state.audioCtx) return;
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
      setTimeout(finalizar, 140);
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

function reproducirMp3YContinuar(onDone) {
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
      setTimeout(continuar, 550);
    }, 6000);

    audio.addEventListener('ended', () => {
      clearTimeout(timeoutId);
      continuar();
    });

    audio.addEventListener('error', () => {
      clearTimeout(timeoutId);
      tocarTimbre();
      setTimeout(continuar, 750);
    });

    const promesa = audio.play();
    if (promesa && typeof promesa.catch === 'function') {
      promesa.catch(() => {
        clearTimeout(timeoutId);
        tocarTimbre();
        setTimeout(continuar, 750);
      });
    }
  } catch (err) {
    console.warn('Error reproduciendo mp3:', err);
    tocarTimbre();
    setTimeout(continuar, 750);
  }
}

function reproducirAperturaJornada() {
  hablar('Encomienda tus obras al Señor, y tus propósitos se afianzarán.', () => {
    reproducirMp3YContinuar(() => {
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
  const texto = construirTextoAnuncioPedido(pedido);
  reproducirMp3YContinuar(() => {
    if (!esVistaCocinaActiva()) {
      if (typeof alTerminar === 'function') alTerminar();
      return;
    }
    hablar(texto, alTerminar);
  });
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
  if (pedido.pollo > 0) lineasPedido.push(`${pedido.pollo}  Pollo`);
  if (pedido.cerdo > 0) lineasPedido.push(`${pedido.cerdo}  Cerdo`);
  if (pedido.mixto > 0) lineasPedido.push(`${pedido.mixto}  Mixto`);

  const descuentoTotal = (PRECIO_PASTEL_NORMAL - obtenerPrecioPastelPedido(pedido)) * (pedido.totalPasteles || 0);
  const subtotalPasteles = (pedido.totalPasteles || 0) * PRECIO_PASTEL_NORMAL;
  const valorDomicilioTicket = pedido.domicilioValor || 0;

  dom.ticketPrintArea.innerHTML = `
    <div class="ticket-card">
      <img src="images/Logocande1.webp" alt="Logo Candelaria" class="ticket-logo ticket-logo--print-black" />
      <div class="ticket-label" style="font-size: 9px;">PEDIDO: ${escapeHtml(pedido.id)}</div>
      <div class="ticket-divider"></div>

      <div>
        <div class="ticket-label">NOMBRE</div>
        <div class="ticket-value-main">${escapeHtml(pedido.cliente)}</div>
      </div>

      <div class="ticket-divider"></div>

      <div style="text-align: left !important;">
        <div class="ticket-label">DIRECCIÓN</div>
        <div class="ticket-value-dir">${escapeHtml(pedido.direccion)}</div>
      </div>

      <div class="ticket-divider"></div>

      <div class="ticket-two-cols">
        <div class="ticket-col ticket-col--left">
          <div style="text-align: left;" class="ticket-label">PEDIDO</div>
         <div class="ticket-items-list">${lineasPedido.map((l) => `<div style="word-spacing: 14px;">${escapeHtml(l)}</div>`).join('')}</div>
        </div>
        <div class="ticket-col">
          <div class="ticket-breakdown">
            <div class="ticket-breakdown-line">
              <span>Subtotal:</span>
              <span>${formatMoney(subtotalPasteles).replace('$', '').trim()}</span>
            </div>
            <div class="ticket-breakdown-line">
              <span>+Domicilio:</span>
              <span>${formatMoney(valorDomicilioTicket).replace('$', '').trim()}</span>
            </div>
            ${descuentoTotal > 0 ? `
            <div class="ticket-breakdown-line">
              <span>Descuento:</span>
              <span>-${formatMoney(descuentoTotal).replace('$', '').trim()}</span>
            </div>` : ''}
            <div class="ticket-breakdown-line ticket-breakdown-line--total">
              <div class="ticket-label">TOTAL</div>
              <div class="ticket-total-amount">${formatMoney(pedido.valor).replace('$', '').trim()}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="ticket-divider"></div>
      <div class="ticket-thanks" style="text-align: ${escapeHtml(state.mensajeAlineacion)}; white-space: pre-wrap; word-break: break-word;">${escapeHtml(state.mensajeTicket)}</div>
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

  const porPrecio = new Map([22000, 20000, 19000, 18000, 16000].map((precio) => [precio, 0]));
  pedidosValidos(listaActiva).forEach((p) => {
    const precio = obtenerPrecioPastelPedido(p);
    porPrecio.set(precio, (porPrecio.get(precio) || 0) + p.totalPasteles);
  });
  const filasPreciosHtml = [...porPrecio].map(([precio, cantidad]) => `
    <div class="balance-print-row">
      <span>${cantidad} pasteles a ${formatMoney(precio)}</span>
      <span>${formatMoney(cantidad * precio)}</span>
    </div>
  `).join('');

  dom.ticketPrintArea.innerHTML = `
    <div class="balance-print-card">
      <div style="text-align:center; margin-bottom:12px;">
        <img src="images/Logocande1.webp" alt="Logo Candelaria" class="ticket-logo ticket-logo--print-black" />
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

      <div style="font-size:13px; font-weight:900; margin-top:16px; border-bottom:2px solid #000; padding-bottom:4px;">PASTELES VENDIDOS POR PRECIO</div>
      ${filasPreciosHtml}
      <div class="balance-print-row balance-print-row--total">
        <span>Total: ${m.vendidos} pasteles</span>
        <span>${formatMoney(m.ventasPasteles)}</span>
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
  state.pedidosExpandidosDomi = [];
  dom.driverPanel.classList.add('hidden');
  dom.driverLogin.classList.remove('hidden');
  setModalVisible('roleSelectModal', true);
  renderizarDomiciliario();
  revisarAlertas();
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

  state.inventario = { pollo: 0, cerdo: 0, mixto: 0 };
  state.costoBaseReferencia = 0;
  state.basesDomiciliarios = { Mateo: 50000, Rafael: 50000 };
  state.historial = {};
  state.jornadaIniciada = false;
  state.avisoVentaTotalMostrado = false;
  state.descuentoActivoKey = null;
  state.pedidos = [];
  state.costos = [];
  state.secuenciaOrden = 1;
  state.secuenciaCosto = 1;
  state.pedidoEnPantallaId = null;
  state.ultimoPedidoAnunciadoId = null;
  state.pedidoSeleccionadoId = null;
  state.pedidosExpandidosDomi = [];
  state.domiciliarioActivo = null;
  state.busquedaHistorial = '';
  if (dom.sheetsSearchInput) dom.sheetsSearchInput.value = '';

  resetearTodoFirebase();
  sincronizarBotonesDescuento();
  precargarFormularioJornada();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  cambiarVista('jornada');
  mostrarToast('🔄 Sistema reiniciado en local y Firebase. Listo para empezar de cero.', 'success');
}

// =========================================================================
// JORNADA DEL DÍA, INVENTARIO, VENTA TOTAL Y PUNTO DE EQUILIBRIO
// =========================================================================
function totalPastelesVendidos(lista = state.pedidos) {
  return pedidosValidos(lista).reduce((acc, p) => acc + p.totalPasteles, 0);
}

function minimoPastelesEquilibrio() {
  const costoTotal = obtenerCostoTotalOperativo();
  return costoTotal > 0 ? Math.ceil(costoTotal / PRECIO_PASTEL_NORMAL) : 0;
}

function inventarioAgotado() {
  return state.jornadaIniciada && (state.inventario.pollo + state.inventario.cerdo + state.inventario.mixto) <= 0;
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
  reproducirMp3YContinuar(() => {
    hablar('Venta total, la gloria es para Dios. Ya puedes cerrar el aviso y revisar el balance.');
  });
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
      : '<i class="bi bi-check-circle-fill mr-1"></i> Confirmar Pedido';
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
  // Las casillas de inventario son "cantidad a sumar", por eso inician en 0.
  dom.initPollo.value = 0;
  dom.initCerdo.value = 0;
  dom.initMixto.value = 0;
  if (dom.initCostoProduccion) dom.initCostoProduccion.value = state.costoBaseReferencia;
  dom.initBaseMateo.value = state.basesDomiciliarios.Mateo;
  dom.initBaseRafael.value = state.basesDomiciliarios.Rafael;
  if (dom.initMensajeTicket) dom.initMensajeTicket.value = state.mensajeTicket;
  if (dom.initMensajeAlineacion) dom.initMensajeAlineacion.value = state.mensajeAlineacion;
  if (dom.initHoraReparto) dom.initHoraReparto.value = state.horaReparto;
}

function solicitarConfirmacionJornada() {
  const entero = (input) => parseInt(input.value, 10) || 0;
  const pollo = entero(dom.initPollo);
  const cerdo = entero(dom.initCerdo);
  const mixto = entero(dom.initMixto);
  const costoBaseReferencia = dom.initCostoProduccion ? nonNegInt(dom.initCostoProduccion.value) : 0;
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);
  const mensajeTicket = dom.initMensajeTicket.value.trim() || MENSAJE_TICKET_DEFECTO;
  const mensajeAlineacion = dom.initMensajeAlineacion.value;
  const horaReparto = dom.initHoraReparto.value;
  const final = {
    pollo: state.inventario.pollo + pollo,
    cerdo: state.inventario.cerdo + cerdo,
    mixto: state.inventario.mixto + mixto
  };

  if ([[pollo, final.pollo], [cerdo, final.cerdo], [mixto, final.mixto]].some(([d, f]) => d < 0 && f < 0)) {
    mostrarToast('⚠️ No puedes restar más pasteles de los que hay en inventario.', 'warning');
    return;
  }
  if (!state.jornadaIniciada && final.pollo + final.cerdo + final.mixto <= 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario.', 'warning');
    return;
  }

  const signo = (n) => (n >= 0 ? `+${n}` : `${n}`);
  state.valoresJornadaPendientes = { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael, mensajeTicket, mensajeAlineacion, horaReparto };
  dom.confirmUpdateJornadaText.textContent =
    `Inventario: Pollo ${signo(pollo)} (queda ${final.pollo}), Cerdo ${signo(cerdo)} (queda ${final.cerdo}), Mixto ${signo(mixto)} (queda ${final.mixto}) • Costo base: ${formatMoney(costoBaseReferencia)} • Bases: ${formatMoney(baseMateo)} / ${formatMoney(baseRafael)}.`;
  setModalVisible('confirmUpdateJornadaModal', true);
}

function cancelarConfirmacionJornada() {
  state.valoresJornadaPendientes = null;
  setModalVisible('confirmUpdateJornadaModal', false);
}

async function aplicarActualizacionJornada() {
  if (!state.valoresJornadaPendientes) return;
  const { pollo, cerdo, mixto, costoBaseReferencia, baseMateo, baseRafael, mensajeTicket, mensajeAlineacion, horaReparto } = state.valoresJornadaPendientes;
  const fuePrimeraApertura = !state.jornadaIniciada;
  const stockAntes = { ...state.inventario };
  state.valoresJornadaPendientes = null;

  // Las correcciones (números negativos) no pueden dejar el inventario bajo cero.
  if (pollo < 0 || cerdo < 0 || mixto < 0) {
    setModalVisible('confirmUpdateJornadaModal', false);
    if (!(await reservarInventario({ pollo: -pollo, cerdo: -cerdo, mixto: -mixto }))) return;
  } else {
    ajustarInventario({ pollo, cerdo, mixto });
  }

  state.mensajeTicket = mensajeTicket;
  state.mensajeAlineacion = mensajeAlineacion;
  state.horaReparto = horaReparto;
  state.costoBaseReferencia = costoBaseReferencia;
  state.basesDomiciliarios = { Mateo: baseMateo, Rafael: baseRafael };
  state.jornadaIniciada = true;
  state.avisoVentaTotalMostrado = false;
  desbloquearAudio();
  // Primero se guarda la configuración: cada escritura en Firebase vuelve a leer la jornada
  // y, si esto fuera después, los valores nuevos se reemplazarían por los anteriores.
  guardarHistorialLocal();
  registrarJornadaDelDia(stockAntes, { pollo, cerdo, mixto });
  precargarFormularioJornada();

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

function actualizarBarraInventario() {
  SABORES.forEach((sabor) => {
    const el = document.getElementById(`stockActual-${sabor}`);
    if (el) el.textContent = `Hay ${state.inventario[sabor]} en inventario`;
  });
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
// REGISTRO DE PEDIDOS, DESCUENTOS, SELECCIÓN EN TABLA Y EDICIÓN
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
  const precioUnitario = obtenerPrecioUnitarioActualFormulario();
  const total = ((pollo + cerdo + mixto) * precioUnitario) + domicilio;
  if (dom.formTotalDisplay) {
    dom.formTotalDisplay.textContent = formatMoney(total);
  }
  pintarResumenPedido();
}

function pintarResumenPedido() {
  const caja = document.getElementById('orderSummaryLines');
  if (!caja) return;
  const cantidades = leerCantidadesFormulario();
  // Resalta el contenedor de cada sabor que ya tiene cantidad.
  SABORES.forEach((sabor) => {
    const input = document.getElementById(`cant${sabor[0].toUpperCase()}${sabor.slice(1)}`);
    input?.closest('.order-product')?.classList.toggle('has-qty', cantidades[sabor] > 0);
  });
  const descuento = obtenerConfigDescuentoActivo();
  const unidades = cantidades.pollo + cantidades.cerdo + cantidades.mixto;
  const linea = (texto, valor) => `<div class="order-line"><span>${texto}</span><strong>${valor}</strong></div>`;
  const filas = SABORES.filter((sabor) => cantidades[sabor] > 0)
    .map((sabor) => linea(`${cantidades[sabor]} ${sabor.toUpperCase()}`, formatMoney(cantidades[sabor] * PRECIO_PASTEL_NORMAL)));
  if (cantidades.domicilio > 0) filas.push(linea('DOMICILIO', `+${formatMoney(cantidades.domicilio)}`));
  if (descuento && unidades > 0) filas.push(linea(`DESCUENTO (${descuento.label.toUpperCase()})`, `-${formatMoney(descuento.monto * unidades)}`));
  caja.innerHTML = filas.join('') || '<p class="text-sm text-[#c4d0b8]">Agrega pasteles para ver el resumen.</p>';
}

// Botones de Medio de Pago y Estado Compra (reflejan el valor del campo oculto).
function sincronizarSegmentos() {
  document.querySelectorAll('[data-seg-target]').forEach((btn) => {
    const activo = document.getElementById(btn.dataset.segTarget).value === btn.dataset.segValue;
    btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
  });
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

  // Se capturan antes de esperar el ID, para que no cambien mientras tanto.
  const precioUnitario = Number(datos.precioUnitario) || obtenerPrecioUnitarioActualFormulario();
  const cfgDesc = obtenerConfigDescuentoActivo();
  const fechaInfo = extraerPartesFecha(datos.fechaISO || obtenerFechaHoyISO());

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

  const reservado = await reservarInventario({ pollo: datos.pollo, cerdo: datos.cerdo, mixto: datos.mixto });
  if (!reservado) return false;
  registrarJornadaDelDia(Object.fromEntries(SABORES.map((sabor) => [sabor, state.inventario[sabor] + datos[sabor]])));
  const idPedido = await generarIdPedido(fechaInfo.iso);
  actualizarBarraInventario();
  actualizarBarraInventario();

  const domicilioValor = datos.domicilio || 0;
  const quedaAgotadoConEstePedido = inventarioAgotado();

  const nuevoPedido = {
    id: idPedido,
    clienteId: datos.clienteId || null,
    fechaPago: datos.estadoCompra === 'Pagado' ? Date.now() : null,
    fecha: obtenerFechaFormateada(fechaInfo.iso),
    fechaISO: fechaInfo.iso,
    cliente: datos.cliente,
    domi: '',
    domicilioValor,
    precioUnitario,
    descuentoTipo: cfgDesc ? cfgDesc.key : null,
    descuentoMonto: cfgDesc ? cfgDesc.monto : 0,
    cerdo: datos.cerdo,
    pollo: datos.pollo,
    mixto: datos.mixto,
    totalPasteles,
    direccion: datos.direccion,
    telefono: datos.telefono,
    estado: 'Pendiente',
    listoEnCocina: false,
    enCamino: false,
    valor: (totalPasteles * precioUnitario) + domicilioValor,
    medioPago: datos.medioPago || 'Efectivo',
    estadoCompra: datos.estadoCompra || 'Debe',
    obs: datos.obs || '',
    motivoCancelacion: '',
    creadoEn: Date.now()
  };

  if (!state.firebaseReady) {
    state.pedidos.push(nuevoPedido);
  }
  guardarHistorialLocal();
  guardarPedidoFirebase(nuevoPedido);
  state.ultimoPedidoConfirmado = nuevoPedido;
  actualizarTodasLasVistas();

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

async function registrarPedidoManual() {
  if (state.guardandoPedido) return;
  revisarCambioDeDia();
  if (inventarioAgotado()) {
    verificarVentaTotal();
    return;
  }

  const fechaISO = dom.cliFechaPedido.value || obtenerFechaHoyISO();
  const cliente = dom.cliNombre.value.trim();
  const telefono = dom.cliTel.value.trim();
  const direccion = dom.cliDir.value.replace(/\s+/g, ' ').trim();
  const medioPago = dom.cliPago.value;
  const estadoCompra = dom.cliEstadoCompra.value;
  const obs = dom.cliObs.value.trim();
  const precioUnitario = obtenerPrecioUnitarioActualFormulario();
  const { pollo, cerdo, mixto, domicilio } = leerCantidadesFormulario();

  if (!cliente || !telefono || !direccion) {
    mostrarToast('⚠️ Completa nombre, teléfono y dirección del cliente.', 'warning');
    return;
  }

  const clienteExistente = buscarClienteParaPedido(cliente, telefono);
  state.guardandoPedido = true;
  let creado = false;
  try {
    creado = await validarYCrearPedido({
      fechaISO, cliente, telefono, direccion, medioPago, estadoCompra, domicilio, pollo, cerdo, mixto, obs, precioUnitario, clienteId: clienteExistente?.id || null
    });
    if (creado) await vincularClienteAPedido(creado, clienteExistente);
  } finally {
    state.guardandoPedido = false;
  }

  if (creado) {
    dom.orderForm.reset();
    establecerFechaHoyPorDefecto();
    dom.cantPollo.value = 0;
    dom.cantCerdo.value = 0;
    dom.cantMixto.value = 0;
    dom.valorDomicilio.value = 0;
    state.descuentoActivoKey = null;

    state.clienteElegidoId = null;
    sincronizarBotonesDescuento();
    recalcularTotalForm();
    mostrarToast(`✅ Pedido ${creado.id} guardado (${creado.fecha}) y enviado a cola.`, 'success');
  }
}

function seleccionarPedidoEnTabla(id) {
  state.pedidoSeleccionadoId = state.pedidoSeleccionadoId === id ? null : id;
  renderizarTablaSheets();
}

// =========================================================================
// EDICIÓN DE PEDIDOS (AJUSTANDO INVENTARIO, DESCUENTOS Y TOTALES)
// =========================================================================
function inferirDescuentoKeyDesdePedido(pedido) {
  if (!pedido) return null;
  if (pedido.descuentoTipo && TIPOS_DESCUENTO[pedido.descuentoTipo]) {
    return pedido.descuentoTipo;
  }
  const precio = obtenerPrecioPastelPedido(pedido);
  const diff = PRECIO_PASTEL_NORMAL - precio;
  if (diff === 2000) return 'cliente_fiel';
  if (diff === 3000) return 'familiar';
  if (diff === 4000) return 'especial';
  if (diff === 6000) return 'promo';
  return null;
}

function obtenerPrecioUnitarioEdicion() {
  const cfg = state.editDescuentoActivoKey ? (TIPOS_DESCUENTO[state.editDescuentoActivoKey] || null) : null;
  return cfg ? Math.max(0, PRECIO_PASTEL_NORMAL - cfg.monto) : PRECIO_PASTEL_NORMAL;
}

function sincronizarChipsEdicionPedido() {
  const cfgActivo = state.editDescuentoActivoKey ? (TIPOS_DESCUENTO[state.editDescuentoActivoKey] || null) : null;
  const precioActual = obtenerPrecioUnitarioEdicion();

  Object.values(TIPOS_DESCUENTO).forEach((cfg) => {
    const btn = document.getElementById(`edit${cfg.btnId.slice(3)}`);
    if (!btn) return;
    const activo = Boolean(cfgActivo && cfgActivo.key === cfg.key);
    btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
    cfg.activeRing.split(' ').forEach((cls) => btn.classList.toggle(cls, activo));
  });

  if (dom.editTotalDisplay) {
    const allText = ['text-[#a7e068]', 'text-emerald-300', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalText)];
    allText.forEach((cls) => dom.editTotalDisplay.classList.remove(cls));
    dom.editTotalDisplay.classList.add(cfgActivo ? cfgActivo.totalText : 'text-emerald-300');
  }

  if (dom.editTotalBox) {
    const allBorder = ['border-[#6f9b32]/60', 'border-emerald-400/40', ...Object.values(TIPOS_DESCUENTO).map((c) => c.totalBorder)];
    allBorder.forEach((cls) => dom.editTotalBox.classList.remove(cls));
    dom.editTotalBox.classList.add(cfgActivo ? cfgActivo.totalBorder : 'border-emerald-400/40');
  }

  if (dom.editOrderPricingInfo) {
    if (cfgActivo) {
      dom.editOrderPricingInfo.innerHTML = `Descuento <strong>${cfgActivo.label} (-${formatMoney(cfgActivo.monto)})</strong> activo • Precio unitario: <strong>${formatMoney(precioActual)} c/u</strong>.`;
    } else {
      dom.editOrderPricingInfo.innerHTML = 'Precio unitario normal: <strong>$22.000</strong> • Selecciona un chip de descuento si aplica.';
    }
  }
}

function recalcularTotalEdicionPedido() {
  if (!dom.editTotalDisplay) return;
  const pollo = nonNegInt(dom.editCantPollo && dom.editCantPollo.value);
  const cerdo = nonNegInt(dom.editCantCerdo && dom.editCantCerdo.value);
  const mixto = nonNegInt(dom.editCantMixto && dom.editCantMixto.value);
  const domi = nonNegInt(dom.editValorDomi && dom.editValorDomi.value);
  const precio = obtenerPrecioUnitarioEdicion();
  dom.editTotalDisplay.textContent = formatMoney(((pollo + cerdo + mixto) * precio) + domi);
}

function alternarDescuentoEdicionChip(key) {
  if (!TIPOS_DESCUENTO[key]) return;
  state.editDescuentoActivoKey = state.editDescuentoActivoKey === key ? null : key;
  sincronizarChipsEdicionPedido();
  recalcularTotalEdicionPedido();
}

function abrirModalEditarPedido(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (!pedido || pedido.estado === 'Cancelado') return;

  state.pedidoPendienteEditarId = pedido.id;
  state.editDescuentoActivoKey = inferirDescuentoKeyDesdePedido(pedido);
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
  sincronizarChipsEdicionPedido();
  recalcularTotalEdicionPedido();
  setModalVisible('editOrderModal', true);
}

function cerrarModalEditarPedido() {
  state.pedidoPendienteEditarId = null;
  state.editDescuentoActivoKey = null;
  setModalVisible('editOrderModal', false);
}

async function guardarEdicionPedido() {
  if (!state.pedidoPendienteEditarId || state.guardandoEdicion) return;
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

  const consumo = Object.fromEntries(
    SABORES.map((sabor) => [sabor, nuevasCant[sabor] - nonNegInt(pedido[sabor])])
  );
  if (SABORES.some((sabor) => consumo[sabor] > 0)) {
    state.guardandoEdicion = true;
    const reservado = await reservarInventario(consumo);
    state.guardandoEdicion = false;
    if (!reservado) return;
  } else {
    ajustarInventario(Object.fromEntries(SABORES.map((sabor) => [sabor, -consumo[sabor]])));
  }

  const cfgDesc = state.editDescuentoActivoKey ? (TIPOS_DESCUENTO[state.editDescuentoActivoKey] || null) : null;
  const precioUnitario = obtenerPrecioUnitarioEdicion();
  const totalPasteles = nuevoPollo + nuevoCerdo + nuevoMixto;
  const cambios = {
    cliente,
    telefono,
    direccion,
    pollo: nuevoPollo,
    cerdo: nuevoCerdo,
    mixto: nuevoMixto,
    totalPasteles,
    domicilioValor: nuevoDomi,
    precioUnitario,
    descuentoTipo: cfgDesc ? cfgDesc.key : null,
    descuentoMonto: cfgDesc ? cfgDesc.monto : 0,
    valor: (totalPasteles * precioUnitario) + nuevoDomi,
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

function alternarResumenFilaPedido(id) {
  state.pedidoSeleccionadoId = state.pedidoSeleccionadoId === id ? null : id;
  renderizarTablaSheets();
}

function construirFilaResumenInline(p) {
  const cfgDesc = inferirDescuentoKeyDesdePedido(p);
  const etiquetaDesc = cfgDesc ? `${TIPOS_DESCUENTO[cfgDesc].label} (-${formatMoney(TIPOS_DESCUENTO[cfgDesc].monto)})` : 'Sin descuento';
  const precioUnit = obtenerPrecioPastelPedido(p);

  return `
    <tr class="bg-[#051404]/95 border-b border-[#c88719]/40">
      <td colspan="11" class="px-4 py-3 whitespace-normal">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="space-y-1 text-xs">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-black text-[#e5a93c]">Resumen #${escapeHtml(p.id)}</span>
              <span class="text-white font-bold">${escapeHtml(p.cliente)}</span>
              <span class="px-2 py-0.5 rounded bg-[#10320b] text-emerald-300 font-bold">${escapeHtml(etiquetaDesc)} • ${formatMoney(precioUnit)} c/u</span>
              <span class="text-[#d6dec8]">Domicilio: <strong>${formatMoney(p.domicilioValor)}</strong></span>
              <span class="text-[#d6dec8]">📅 ${escapeHtml(p.fecha)} • 🕒 ${formatHora(p.creadoEn)} • ${escapeHtml(p.medioPago)}</span>
            </div>
            <div class="text-[#d6dec8]/85">📍 ${escapeHtml(p.direccion)} • 📞 ${escapeHtml(p.telefono)} • 📌 ${escapeHtml(p.obs || 'Sin observación')}</div>
            ${p.motivoCancelacion ? `<div class="text-red-300 font-bold">🚫 Motivo cancelación: ${escapeHtml(p.motivoCancelacion)}</div>` : ''}
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" data-action="print-ticket" data-order-id="${escapeHtml(p.id)}" class="candelaria-btn-secondary px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer">
              🖨️ Imprimir Ticket
            </button>
            ${p.estado !== 'Cancelado' ? `
              <button type="button" data-action="open-edit-order" data-order-id="${escapeHtml(p.id)}" class="candelaria-btn-primary px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer">
                ✏️ Editar Pedido
              </button>
              <button type="button" data-action="open-cancel-order" data-order-id="${escapeHtml(p.id)}" class="bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer">
                Cancelar Pedido
              </button>
            ` : ''}
            <button type="button" data-action="toggle-order-summary" data-order-id="${escapeHtml(p.id)}" class="bg-[#10320b] hover:bg-[#1a4712] text-[#f2f5e9] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer">
              Cerrar
            </button>
          </div>
        </div>
      </td>
    </tr>
  `;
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
    const cambios = {
      estado: 'Cancelado',
      listoEnCocina: false,
      enCamino: false,
      domi: '',
      motivoCancelacion: motivo
    };
    Object.assign(pedido, cambios);
    state.pedidosExpandidosDomi = state.pedidosExpandidosDomi.filter((item) => item !== pedido.id);

    ajustarInventario(Object.fromEntries(SABORES.map((sabor) => [sabor, nonNegInt(pedido[sabor])])));

    guardarHistorialLocal();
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
// VISTA 1: COCINA / ALISTAMIENTO
// =========================================================================
function renderizarListaCola(enCola, actualId) {
  if (!dom.kitchenQueueList) return;
  dom.kitchenQueueList.innerHTML = enCola.length
    ? enCola.map((p) => `
      <button type="button" data-action="select-queue-order" data-order-id="${escapeHtml(p.id)}" class="w-full text-left rounded-xl p-3 cursor-pointer ${p.id === actualId ? 'candelaria-surface border-2 border-[#e5c100]' : 'candelaria-surface hover:border-[#e5c100]'}">
        <span class="flex justify-between gap-2 text-xs font-black">
          <span class="text-[#e5c100]">#${escapeHtml(p.id)}</span>
          <span class="text-[#c4d0b8]">🕒 ${formatHora(p.creadoEn)}</span>
        </span>
        <span class="block font-bold text-white text-sm mt-1">${escapeHtml(p.cliente)}</span>
        <span class="block text-xs text-[#c4d0b8]">${escapeHtml(SABORES.filter((s) => p[s] > 0).map((s) => `${p[s]} ${s}`).join(' • '))}</span>
      </button>`).join('')
    : '<p class="text-sm text-[#c4d0b8] text-center py-4">No hay pedidos en cola.</p>';
}

function renderizarCocina() {
  // Alistamiento solo trabaja con los pedidos de hoy (no los encargados para otro día).
  const hoyISO = obtenerFechaHoyISO();
  const deHoy = state.pedidos.filter((p) => p.fechaISO === hoyISO);
  const enCola = deHoy.filter((p) => p.estado === 'Pendiente' && !p.listoEnCocina)
    .sort((a, b) => a.creadoEn - b.creadoEn);
  const listos = deHoy.filter((p) => p.estado === 'Pendiente' && p.listoEnCocina);
  const enReparto = deHoy.filter((p) => esPedidoEnRutaOAsignado(p));
  const entregados = deHoy.filter((p) => p.estado === 'Entregado');
  const actual = enCola.find((p) => p.id === state.pedidoCocinaElegidoId) || enCola[0];
  renderizarListaCola(enCola, actual?.id);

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
        Cuando ingrese un nuevo registro en Pedidos, al entrar a Alistamiento sonará el mp3 e inmediatamente se dictará en voz alta.
      </p>
    `;
    return;
  }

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
    actualizarPedidoFirebase(pedido.id, { listoEnCocina: true });
    mostrarToast(`✅ Pedido ${pedido.id} marcado como LISTO para reparto.`, 'success', 2500);
    actualizarTodasLasVistas();
  }
}

// =========================================================================
// TABLA COMPACTA DE PEDIDOS
// =========================================================================
function renderizarTablaSheets() {
  if (!dom.sheetsTableBody) return;

  sincronizarControlesFiltroJornada();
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
      const peso = (pedido) => (esPedidoEnRutaOAsignado(pedido) ? 0 : 1);
      return peso(a) - peso(b) || b.creadoEn - a.creadoEn;
    });


  if (pedidosVisibles.length === 0) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="11" class="py-8 text-center text-[#b8c4ab] font-semibold">
          No hay registros que coincidan con el filtro o la búsqueda.
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = pedidosVisibles.map((p) => {
    const estadoClase = obtenerClaseEstadoPedido(p.estado);
    const esSeleccionado = state.pedidoSeleccionadoId === p.id;
    const esEnReparto = esPedidoEnRutaOAsignado(p);

    const filaBase = `
      <tr data-select-order-id="${p.id}" class="cursor-pointer hover:bg-[#1c3b13]/65 transition ${esSeleccionado ? 'order-row--selected' : ''} ${esEnReparto ? 'bg-[#e5c100]/10' : ''} ${p.estado === 'Cancelado' ? 'opacity-70' : ''}">
        <td class="py-2 px-1.5 font-black text-[#e5c100] whitespace-nowrap">${esPedidoDemorado(p) ? '<span class="bg-red-600 text-white text-[10px] font-black px-1.5 py-0.5 rounded mr-1.5">+40</span>' : ''}${escapeHtml(p.id)}</td>
        <td class="py-2 px-1.5 font-bold text-white">${escapeHtml(p.cliente)}</td>
        <td class="py-2 px-1.5"><span class="status-badge ${estadoClase}">${escapeHtml(p.estado)}</span></td>
        <td class="py-2 px-1.5"><span class="status-badge ${p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe'}">${escapeHtml(p.estadoCompra)}</span></td>
        <td class="py-2 px-1.5 font-bold text-[#fde047]">${escapeHtml(p.domi || '-')}</td>
        <td class="py-2 px-1.5 text-center font-bold">${p.cerdo}</td>
        <td class="py-2 px-1.5 text-center font-bold">${p.pollo}</td>
        <td class="py-2 px-1.5 text-center font-bold">${p.mixto}</td>
        <td class="py-2 px-1.5 text-center font-black text-[#e5c100]">${p.totalPasteles}</td>
        <td class="py-2 px-1.5 text-[#d7decb] break-words" title="${escapeHtml(p.direccion)}">${escapeHtml(p.direccion)}</td>
        <td class="py-2 px-1.5 font-black text-[#a7e068] whitespace-nowrap">${formatMoney(p.valor)}</td>
      </tr>
    `;
    return esSeleccionado ? filaBase + construirFilaResumenInline(p) : filaBase;
  }).join('');
}

// =========================================================================
// VISTA 3: COSTOS OPERATIVOS Y GASTOS OPERACIONALES
// =========================================================================
async function registrarCostoOperativo() {
  if (state.guardandoCosto) return;
  revisarCambioDeDia();
  const fechaISO = dom.costFecha.value || obtenerFechaHoyISO();
  const categoria = dom.costCategoria.value;
  const item = dom.costItem.value.trim();
  const valor = nonNegInt(dom.costValor.value);
  const descripcion = dom.costDescripcion.value.trim();

  if (!item || valor <= 0) {
    mostrarToast('⚠️ Ingresa el ítem y un valor mayor a $0.', 'warning');
    return;
  }

  state.guardandoCosto = true;
  const { numero, sufijo } = await reservarConsecutivo('secuenciaCosto', state.costos.map((c) => c.id));
  state.guardandoCosto = false;

  const nuevoCosto = {
    id: `CST-${String(numero).padStart(3, '0')}${sufijo}`,
    fechaISO,
    fecha: obtenerFechaFormateada(fechaISO),
    categoria,
    item,
    valor,
    descripcion
  };

  if (!state.firebaseReady) {
    state.costos.push(nuevoCosto);
  }
  guardarHistorialLocal();
  guardarCostoFirebase(nuevoCosto);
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
  eliminarCostoFirebase(costId);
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
          No hay costos ni gastos registrados en el período seleccionado${configDeFechaConsultada().costoBase > 0 ? ` (Costo base referencia: ${formatMoney(configDeFechaConsultada().costoBase)})` : ''}.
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
  const ventasPasteles = validos.reduce(
    (acc, p) => acc + (p.totalPasteles * obtenerPrecioPastelPedido(p)),
    0
  );
  const totalDomicilios = validos.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const totalGeneral = ventasPasteles + totalDomicilios;

  const totalEfectivo = sumarRecaudo(validos, 'Efectivo', 'Pagado');
  const totalTransferencia = sumarRecaudo(validos, 'Transferencia', 'Pagado');
  const totalDebe = validos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.valor, 0);

  const pagados = validos.filter((p) => p.estadoCompra === 'Pagado');
  const domiciliosCobrados = pagados.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const ventasCobradasSinDomi = pagados.reduce(
    (acc, p) => acc + (p.totalPasteles * obtenerPrecioPastelPedido(p)),
    0
  );
  const pastelesDebe = validos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.totalPasteles, 0);

  const utilidadNetaCobrada = (ventasCobradasSinDomi + domiciliosCobrados) - costoTotal;
  const utilidadNetaTotal = totalGeneral - costoTotal;
  const minimo = minimoPastelesEquilibrio();

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = configDeFechaConsultada().bases[nombre] || 0;
    const pedidosDomi = validos.filter((p) => p.domi === nombre);
    const entregadosDomi = pedidosDomi.filter((p) => p.estado === 'Entregado');
    const enRutaDomi = pedidosDomi.filter((p) => p.estado === 'En reparto');
    const asignadosDomi = pedidosDomi.filter((p) => p.estado === 'Asignado');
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
      asignadosCount: asignadosDomi.length,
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

  sincronizarControlesFiltroJornada();
  const listaActiva = obtenerPedidosFiltrados();
  const m = calcularMetricasBalance(listaActiva);

  const etiquetaScope =
    state.filtroHistorialModo === 'todo' ? 'Todo el historial acumulado' :
    state.filtroHistorialModo === 'fecha' ? `Fecha filtrada: ${obtenerFechaFormateada(state.filtroHistorialFecha)}` :
    `Jornada de hoy (${obtenerFechaFormateada(obtenerFechaHoyISO())})`;

  dom.balScopeSubtitle.textContent = `${etiquetaScope} • Cruce en tiempo real de ventas, costos operativos, efectivo y transferencias.`;

  dom.balVentasPasteles.textContent = formatMoney(m.ventasPasteles);
  dom.balDetallePasteles.textContent = `${m.vendidos} pasteles vendidos`;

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
            <span class="text-xs text-[#b8c4ab]">${d.entregadosCount} entregados • ${d.enRutaCount} en reparto • ${d.asignadosCount} asignados</span>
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
// VISTA 5 Y 6: DOMICILIARIO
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
  
  Soy el domiciliario de Candelaria Sabor & sazon. Ya voy en camino con tu pedido de pasteles hacia:
  
  ${p.direccion} 
  
  Agradecemos tu espera 🙏🏻`;
  const msgWa = encodeURIComponent(msgTexto);

  const botonVoyOUnNo = esEnReparto
    ? `<button type="button" data-action="toggle-voy-domi" data-order-id="${p.id}" class="bg-slate-700 hover:bg-slate-600 text-white font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer shrink-0">
         Aún no
       </button>`
    : `<button type="button" data-action="toggle-voy-domi" data-order-id="${p.id}" class="bg-blue-600 hover:bg-blue-500 text-white font-black py-2.5 px-5 rounded-xl text-sm transition cursor-pointer shrink-0 shadow">
         Voy
       </button>`;

  const bloqueEntrega = esEnReparto
    ? `<div class="flex flex-wrap items-center gap-2">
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
       </div>`
    : `<span class="text-xs font-bold text-blue-300 bg-blue-500/15 border border-blue-400/35 px-3 py-2 rounded-xl">
         Estado: Asignado • Pulsa "Voy" para pasar a En reparto
       </span>`;

  return `
    <div class="candelaria-card border-2 ${esEnReparto ? 'border-blue-500/65' : 'border-[#284715]'} rounded-2xl overflow-hidden shadow-lg">
      <div class="p-4 flex items-center justify-between gap-3">
        <div
          data-toggle-domi-order="${p.id}"
          class="flex-1 min-w-0 cursor-pointer select-none"
          title="Clic para expandir o contraer detalles"
        >
          <div class="flex items-center gap-2 mb-1">
            <span class="candelaria-btn-primary text-[11px] font-black px-2 py-0.5 rounded">#${escapeHtml(p.id)}</span>
            <span class="status-badge ${obtenerClaseEstadoPedido(p.estado)}">${escapeHtml(p.estado)}</span>
            <i class="bi ${expandido ? 'bi-chevron-up' : 'bi-chevron-down'} text-xs text-[#c4d0b8]"></i>
          </div>
          <div class="text-base sm:text-lg font-extrabold text-[#e7edd9] truncate">${escapeHtml(p.cliente)}</div>
          <div class="text-lg sm:text-2xl font-black text-white leading-snug mt-1 break-words">📍 ${escapeHtml(p.direccion)}</div>
        </div>

        <div class="shrink-0 flex flex-col items-end gap-2">
          <div class="text-right">
            <span class="block text-[10px] font-extrabold uppercase tracking-wider text-[#b8c4ab]">A cobrar</span>
            <span class="text-xl sm:text-2xl font-black text-[#a7e068] tabular-nums">${formatMoney(p.valor)}</span>
          </div>
          ${botonVoyOUnNo}
        </div>
      </div>

      ${expandido ? `
        <div class="px-4 pb-4 pt-2 border-t border-[#2b4d16]/80 space-y-3.5 bg-[#091506]/60">
          <div class="candelaria-surface rounded-xl p-3 text-sm flex flex-wrap items-center justify-between gap-2 font-bold text-[#f4f4e6]">
            <div class="flex flex-wrap gap-3">
              ${p.pollo > 0 ? `<span>🐔 ${p.pollo} Pollo</span>` : ''}
              ${p.cerdo > 0 ? `<span>🐷 ${p.cerdo} Cerdo</span>` : ''}
              ${p.mixto > 0 ? `<span>🍖🍗 ${p.mixto} Mixto</span>` : ''}
              ${p.domicilioValor > 0 ? `<span class="text-[#b8c4ab]">(Domi: ${formatMoney(p.domicilioValor)})</span>` : ''}
            </div>
            <span class="text-xs font-extrabold ${p.estadoCompra === 'Pagado' ? 'text-[#a7e068]' : 'text-[#e5c100]'}">
              ${escapeHtml(p.estadoCompra)} • ${escapeHtml(p.medioPago)}
            </span>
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
           <button type="button" data-driver="${rep}" class="candelaria-btn-secondary px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
             Ver ${rep}
           </button>
         `).join('')}
       </div>`
    : `<span class="candelaria-btn-secondary text-xs font-bold px-3 py-1.5 rounded-full">
         ${d.entregadosCount} entregados • ${d.enRutaCount} en reparto • ${d.asignadosCount} asignados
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
          <i class="bi bi-send-check-fill"></i>
          <span>En reparto</span>
        </h3>
        <span class="bg-blue-500/20 text-blue-200 border border-blue-400/40 text-xs font-extrabold px-2.5 py-0.5 rounded-full">
          ${pedidosEnReparto.length}
        </span>
      </div>
      ${pedidosEnReparto.length > 0
        ? `<div class="space-y-3">${pedidosEnReparto.map((p) => renderizarItemAcordeonDomi(p, true)).join('')}</div>`
        : `<div class="candelaria-surface rounded-xl p-4 text-xs text-[#b8c4ab] text-center">No tienes pedidos marcados como "Voy" en reparto.</div>`
      }
    `;
  }

  if (dom.driverAsignadosSection) {
    dom.driverAsignadosSection.innerHTML = `
      <div class="flex items-center justify-between border-b border-[#6f9b32]/35 pb-2">
        <h3 class="text-base sm:text-lg font-black text-[#e5c100] flex items-center gap-2">
          <i class="bi bi-card-checklist"></i>
          <span>Asignados</span>
        </h3>
        <span class="bg-[#e5c100]/15 text-[#e5c100] border border-[#e5c100]/40 text-xs font-extrabold px-2.5 py-0.5 rounded-full">
          ${pedidosAsignados.length}
        </span>
      </div>
      ${pedidosAsignados.length > 0
        ? `<div class="space-y-3">${pedidosAsignados.map((p) => renderizarItemAcordeonDomi(p, false)).join('')}</div>`
        : `<div class="candelaria-surface rounded-xl p-4 text-xs text-[#b8c4ab] text-center">No hay pedidos pendientes en Asignados. Revisa <strong>Disponibles para Tomar</strong>.</div>`
      }
    `;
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
                ${estaListo ? '✅ Listo para tomar' : '⏳ En espera / Alistando en cocina'}
              </span>
            </div>
            <h3 class="text-lg font-black text-white">${escapeHtml(p.cliente)}</h3>
            <p class="text-base sm:text-lg font-black text-[#f4f4e6]">📍 ${escapeHtml(p.direccion)}</p>
            <p class="text-xs font-bold text-[#b8c4ab]">
              ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Cobrar: <span class="text-base font-black text-[#a7e068]">${formatMoney(p.valor)}</span> (${escapeHtml(p.medioPago)} • ${escapeHtml(p.estadoCompra)})
            </p>
          </div>
          ${estaListo
            ? `<button type="button" data-action="take-order" data-order-id="${p.id}" class="candelaria-btn-primary font-black py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
                <i class="bi bi-truck mr-1"></i> Tomar Pedido
              </button>`
            : `<button type="button" disabled class="candelaria-btn-secondary opacity-60 cursor-not-allowed font-bold py-3 px-4 rounded-xl text-xs shrink-0">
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
  const costos = obtenerCostosFiltrados();
  const m = calcularMetricasBalance(lista);
  const libro = XLSX.utils.book_new();

  const fechaJornadaFiltro = state.filtroHistorialModo === 'fecha'
    ? obtenerFechaFormateada(state.filtroHistorialFecha)
    : (state.filtroHistorialModo === 'todo'
      ? 'Todo el historial'
      : obtenerFechaFormateada(obtenerFechaHoyISO()));

  const filasPedidos = lista.map((p) => {
    const claveDesc = inferirDescuentoKeyDesdePedido(p);
    const precioUnitario = obtenerPrecioPastelPedido(p);
    const descuentoUnidad = PRECIO_PASTEL_NORMAL - precioUnitario;
    return {
    'FECHA DE PEDIDO': p.fecha,
    'HORA DE PEDIDO': formatHora(p.creadoEn),
    'ID': p.id,
    'CLIENTE': p.cliente,
    'ESTADO PEDIDO': p.estado,
    'DOMICILIARIO': p.domi || '-',
    'CERDO': p.cerdo,
    'POLLO': p.pollo,
    'MIXTO': p.mixto,
    'TOTAL PASTELES': p.totalPasteles,
    'PRECIO NORMAL': PRECIO_PASTEL_NORMAL,
    'TIPO DE DESCUENTO': claveDesc ? TIPOS_DESCUENTO[claveDesc].label : 'Sin descuento',
    'DESCUENTO POR UNIDAD': descuentoUnidad,
    'DESCUENTO TOTAL': descuentoUnidad * p.totalPasteles,
    'PRECIO UNITARIO': precioUnitario,
    'SUBTOTAL PASTELES': precioUnitario * p.totalPasteles,
    'VALOR DOMICILIO': p.domicilioValor || 0,
    'VALOR TOTAL': p.valor,
    'MEDIO DE PAGO': p.medioPago,
    'ESTADO COMPRA': p.estadoCompra,
    'DIRECCION': p.direccion,
    'TELEFONO': p.telefono,
    'OBSERVACION': p.obs || '-',
    'MOTIVO CANCELACION': p.motivoCancelacion || '-'
    };
  });

  const filasCostos = costos.map((c) => ({
    'FECHA DE PEDIDO / JORNADA': c.fecha,
    CATEGORIA: c.categoria,
    ITEM: c.item,
    VALOR: c.valor,
    DESCRIPCION: c.descripcion || '-'
  }));

  const filasBalance = [
    { 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, Concepto: 'Costo Base de Referencia (Jornada)', Valor: configDeFechaConsultada().costoBase },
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
    XLSX.utils.json_to_sheet(filasCostos.length ? filasCostos : [{ 'FECHA DE PEDIDO / JORNADA': fechaJornadaFiltro, ITEM: 'Sin costos registrados' }]),
    'Costos y Gastos'
  );
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasBalance), 'Estado y Balance');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(filasCuadre), 'Cuadre Domiciliarios');
  const jornadas = filasJornadas();
  XLSX.utils.book_append_sheet(
    libro,
    XLSX.utils.json_to_sheet(jornadas.length ? jornadas : [{ FECHA: fechaJornadaFiltro, 'INICIAL TOTAL': 'Sin registros' }]),
    'Jornadas'
  );

  const fechaArchivo = extraerPartesFecha(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `CentralCandess_Reporte_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con fecha de pedido en todas las hojas.', 'success');
}

// =========================================================================
// ALERTA DE PEDIDOS DEMORADOS
// =========================================================================
function formatHora(ms) {
  if (!ms) return '--:--';
  const f = new Date(ms);
  return `${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`;
}

// Momento desde el que cuentan los 40 min: el ingreso del pedido o, si es
// preventa, la hora en que empieza el reparto.
function inicioConteo(pedido) {
  if (!state.horaReparto) return pedido.creadoEn;
  const [hora, minuto] = state.horaReparto.split(':').map(Number);
  return Math.max(pedido.creadoEn, new Date().setHours(hora, minuto, 0, 0));
}

function minutosTranscurridos(pedido) {
  return Math.floor((Date.now() - inicioConteo(pedido)) / 60000);
}

// Solo pedidos de hoy que no se han entregado ni cancelado.
function esPedidoDemorado(pedido) {
  if (!pedido.creadoEn || pedido.estado === 'Entregado' || pedido.estado === 'Cancelado') return false;
  const hoy = obtenerFechaHoyISO();
  const d = new Date(pedido.creadoEn);
  const creado = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return pedido.fechaISO === hoy && (state.horaReparto || creado === hoy) && minutosTranscurridos(pedido) >= MINUTOS_ALERTA;
}

function renderizarListaAlertas(demorados) {
  if (!dom.alertList) return;
  dom.alertList.innerHTML = demorados.length
    ? demorados.map((p) => `
      <div class="candelaria-surface rounded-xl p-3 text-sm">
        <div class="flex justify-between gap-2 font-black">
          <span class="text-[#e5c100]">#${escapeHtml(p.id)}</span>
          <span class="text-red-400">${minutosTranscurridos(p)} min</span>
        </div>
        <div class="font-bold text-white">${escapeHtml(p.cliente)}</div>
        <div class="text-xs text-[#c4d0b8]">🕒 ${formatHora(p.creadoEn)} • ${escapeHtml(p.estado)}${p.domi ? ` • ${escapeHtml(p.domi)}` : ''} • 📍 ${escapeHtml(p.direccion)}</div>
      </div>`).join('')
    : '<p class="text-sm text-[#c4d0b8] text-center">No hay pedidos demorados.</p>';
}

function sonarAlerta() {
  if (!state.audioHabilitado) return;
  const audio = new Audio(RUTA_ALERTA);
  const promesa = audio.play();
  if (promesa && promesa.catch) promesa.catch((err) => console.warn('No se pudo reproducir la alerta:', err));
}

function revisarAlertas() {
  const demorados = state.pedidos.filter(esPedidoDemorado).sort((a, b) => a.creadoEn - b.creadoEn);
  const visible = Boolean(state.usuarioActivo) && demorados.length > 0;
  if (dom.btnAlerta) dom.btnAlerta.classList.toggle('hidden', !visible);
  if (dom.alertCount) dom.alertCount.textContent = demorados.length;
  renderizarListaAlertas(demorados);

  // Suena una sola vez por cada pedido que pasa los 40 minutos.
  if (state.usuarioActivo) {
    const nuevos = demorados.filter((p) => !state.pedidosAlertados.has(p.id));
    nuevos.forEach((p) => state.pedidosAlertados.add(p.id));
    if (nuevos.length) sonarAlerta();
  }

  const clave = demorados.map((p) => p.id).join('|');
  if (clave !== state.claveAlertas) {
    state.claveAlertas = clave;
    renderizarTablaSheets();
  }
}

function actualizarTodasLasVistas() {
  actualizarIndicadorEquilibrio();
  renderizarCocina();
  renderizarTablaSheets();
  renderizarCostos();
  renderizarBalance();
  renderizarDomiciliario();
  revisarAlertas();
  renderizarClientes();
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

  [dom.cliNombre, dom.cliTel].forEach((campo) => campo.addEventListener('input', () => {
    campo.parentElement.appendChild(document.getElementById('clientSuggestions'));
    sugerirClientes(campo.value);
  }));
  const cerrarSugerencias = () => document.getElementById('clientSuggestions').classList.add('hidden');
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#clientSuggestions') && e.target !== dom.cliNombre && e.target !== dom.cliTel) cerrarSugerencias();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarSugerencias(); });
  [dom.cliDir, dom.cliObs].forEach((campo) => campo.addEventListener('focus', cerrarSugerencias));
  document.getElementById('clientSearch').addEventListener('input', renderizarClientes);
  document.getElementById('clientOnlyDebt').addEventListener('click', (e) => {
    const activo = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', String(activo));
    e.currentTarget.classList.toggle('candelaria-btn-primary', activo);
    e.currentTarget.classList.toggle('candelaria-btn-secondary', !activo);
    renderizarClientes();
  });

  dom.orderForm.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-seg-target]');
    if (!btn) return;
    document.getElementById(btn.dataset.segTarget).value = btn.dataset.segValue;
    sincronizarSegmentos();
  });
  dom.orderForm.addEventListener('reset', () => setTimeout(() => { sincronizarSegmentos(); pintarResumenPedido(); }));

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

  ['editCantPollo', 'editCantCerdo', 'editCantMixto', 'editValorDomi'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', recalcularTotalEdicionPedido);
  });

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

  if (dom.historyFilterMode) {
    dom.historyFilterMode.addEventListener('change', (e) => {
      aplicarModoFiltroJornada(e.target.value);
    });
  }

  if (dom.pedidosFilterMode) {
    dom.pedidosFilterMode.addEventListener('change', (e) => {
      aplicarModoFiltroJornada(e.target.value);
    });
  }

  if (dom.historyFilterDate) {
    dom.historyFilterDate.addEventListener('change', (e) => {
      aplicarModoFiltroJornada('fecha', e.target.value || obtenerFechaHoyISO());
    });
  }

  if (dom.pedidosFilterDate) {
    dom.pedidosFilterDate.addEventListener('change', (e) => {
      aplicarModoFiltroJornada('fecha', e.target.value || obtenerFechaHoyISO());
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
      manejarAccionCliente(action, actionBtn);
      const orderId = actionBtn.getAttribute('data-order-id');
      const costId = actionBtn.getAttribute('data-cost-id');

      switch (action) {
        case 'toggle-sidebar': alternarSidebar(); break;
        case 'toggle-discount': alternarDescuentoChip(actionBtn.getAttribute('data-discount-key')); break;
        case 'toggle-edit-discount': alternarDescuentoEdicionChip(actionBtn.getAttribute('data-discount-key')); break;
        case 'toggle-order-summary': alternarResumenFilaPedido(orderId); break;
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
        case 'export-excel': exportarReporteExcel(); break;
        case 'select-queue-order':
          state.pedidoCocinaElegidoId = actionBtn.dataset.orderId;
          renderizarCocina();
          break;
        case 'copy-whatsapp': copiarPedidoWhatsApp(); break;
        case 'open-alerts': setModalVisible('alertModal', true); break;
        case 'close-alerts': setModalVisible('alertModal', false); break;
        case 'repeat-voice': repetirVozActual(); break;
        case 'print-ticket': imprimirTicketPedido(orderId); break;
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
      seleccionarPedidoEnTabla(rowEl.getAttribute('data-select-order-id'));
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!document.getElementById('alertModal').classList.contains('hidden')) {
        setModalVisible('alertModal', false);
        return;
      }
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
      'confirmReturnQueueModal',
      'alertModal',
      'clientFormModal'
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
  setInterval(revisarCambioDeDia, 30000);
  setInterval(revisarAlertas, 30000);
  if ('speechSynthesis' in window) {
    cargarVoces();
    window.speechSynthesis.onvoiceschanged = cargarVoces;
  }
  establecerFechaHoyPorDefecto();
  state.fechaHoyAplicada = obtenerFechaHoyISO();
  sincronizarControlesFiltroJornada();
  precargarFormularioJornada();
  registrarEventos();
  actualizarBarraInventario();
  recalcularTotalForm();
  actualizarTodasLasVistas();
  verificarVentaTotal();
  inicializarFirebase();
});

// =========================================================================
// CLIENTES
// =========================================================================
const soloDigitos = (v) => String(v || '').replace(/\D/g, '');
const normalizarTexto = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const listaClientes = () => Object.values(state.clientes).filter((c) => !c.archivado);

function resumenCliente(id) {
  const pedidos = state.pedidos.filter((p) => p.clienteId === id).sort((a, b) => b.creadoEn - a.creadoEn);
  const validos = pedidosValidos(pedidos);
  const saldo = validos.filter((p) => p.estado === 'Entregado' && p.estadoCompra === 'Debe')
    .reduce((total, p) => total + p.valor, 0);
  return { pedidos, validos, saldo };
}

function guardarCliente(cliente) {
  aMayusculas(cliente);
  state.clientes[cliente.id] = cliente;
  guardarHistorialLocalSolo();
  if (!state.firebaseReady) return;
  set(ref(db, `clientes/${cliente.id}`), cliente).catch((err) => {
    console.warn('Error guardando cliente:', err);
    mostrarToast('❌ El cliente no se guardó en la nube. Revisa las reglas de Firebase.', 'error', 9000);
  });
}

async function crearCliente({ nombre, telefono, direccion, otrasDirecciones = '', notas = '' }) {
  const { numero, sufijo } = await reservarConsecutivo('secuenciaCliente', Object.keys(state.clientes));
  const id = `CLI-${String(numero).padStart(4, '0')}${sufijo}`;
  guardarCliente({ id, nombre, telefono, direccion, otrasDirecciones, notas, creadoEn: Date.now() });
  return id;
}

function buscarClienteParaPedido(nombre, telefono) {
  const tel = soloDigitos(telefono);
  const todos = Object.values(state.clientes);
  const elegido = state.clientes[state.clienteElegidoId];
  if (elegido && soloDigitos(elegido.telefono) === tel) return elegido;
  const mismoTel = todos.filter((c) => tel && soloDigitos(c.telefono) === tel);
  const exacto = mismoTel.find((c) => normalizarTexto(c.nombre) === normalizarTexto(nombre));
  if (exacto) return exacto;
  return mismoTel.find((c) => window.confirm(
    `El teléfono ${telefono} ya es de ${c.nombre} (${c.id}).\n\nAceptar: es el mismo cliente.\nCancelar: es otra persona.`
  )) || null;
}

// Vincula el pedido recién guardado; si el cliente no existe, lo crea.
async function vincularClienteAPedido(pedido, existente) {
  let id = existente?.id;
  if (!id) {
    id = await crearCliente({ nombre: pedido.cliente, telefono: pedido.telefono, direccion: pedido.direccion });
  } else {
    const direcciones = [existente.direccion, ...String(existente.otrasDirecciones || '').split('\n')].map(normalizarTexto);
    const nueva = !direcciones.includes(normalizarTexto(pedido.direccion));
    if (nueva || existente.archivado) {
      guardarCliente({
        ...existente,
        archivado: false,
        otrasDirecciones: nueva ? [existente.otrasDirecciones, pedido.direccion].filter(Boolean).join('\n') : existente.otrasDirecciones || ''
      });
    }
  }
  pedido.clienteId = id;
  actualizarPedidoFirebase(pedido.id, { clienteId: id });
  guardarHistorialLocalSolo();
  actualizarTodasLasVistas();
}

function sugerirClientes(texto) {
  const caja = document.getElementById('clientSuggestions');
  const q = normalizarTexto(texto);
  const hallados = q.length < 3 ? [] : listaClientes()
    .filter((c) => normalizarTexto(`${c.nombre} ${c.telefono}`).includes(q)).slice(0, 5);
  caja.classList.toggle('hidden', !hallados.length);
  caja.scrollTop = 0;
  caja.innerHTML = hallados.map((c) => `
    <button type="button" data-action="pick-client" data-client-id="${escapeHtml(c.id)}" class="candelaria-surface w-full text-left rounded-xl px-3 py-2 text-sm cursor-pointer">
      <strong>${escapeHtml(c.nombre)}</strong> • ${escapeHtml(c.telefono)} • ${escapeHtml(c.direccion)}
    </button>`).join('');
}

function usarClienteEnPedido(id) {
  const c = state.clientes[id];
  if (!c) return;
  state.clienteElegidoId = id;
  dom.cliNombre.value = c.nombre;
  dom.cliTel.value = c.telefono;
  dom.cliDir.value = c.direccion;
  document.getElementById('clientSuggestions').classList.add('hidden');
}

function renderizarClientes() {
  const cuerpo = document.getElementById('clientsTableBody');
  if (!cuerpo) return;
  const ficha = document.getElementById('clientDetail');
  const panel = document.getElementById('clientPanel');
  const abierto = state.clientes[state.clienteAbiertoId];
  panel.classList.toggle('hidden', Boolean(abierto));
  ficha.classList.toggle('hidden', !abierto);
  if (abierto) {
    ficha.innerHTML = construirFichaCliente(abierto);
    return;
  }

  const datos = listaClientes().map((c) => ({ c, r: resumenCliente(c.id) }));
  const enMora = datos.filter((d) => d.r.saldo > 0);
  document.getElementById('clientsTotal').textContent = datos.length;
  document.getElementById('clientsDebtors').textContent = enMora.length;
  document.getElementById('clientsBalance').textContent = formatMoney(enMora.reduce((t, d) => t + d.r.saldo, 0));

  const q = normalizarTexto(document.getElementById('clientSearch').value);
  const visibles = (document.getElementById('clientOnlyDebt').getAttribute('aria-pressed') === 'true' ? enMora : datos)
    .filter(({ c }) => normalizarTexto(`${c.id} ${c.nombre} ${c.telefono} ${c.direccion} ${c.otrasDirecciones || ''}`).includes(q))
    .sort((a, b) => a.c.nombre.localeCompare(b.c.nombre, 'es'));

  cuerpo.innerHTML = visibles.length ? visibles.map(({ c, r }) => `
    <tr data-action="open-client" data-client-id="${escapeHtml(c.id)}" class="cursor-pointer hover:bg-[#1c3b13]/65">
      <td class="py-2 px-2 font-black text-[#e5c100] whitespace-nowrap">${escapeHtml(c.id)}</td>
      <td class="py-2 px-2 font-bold text-white">${escapeHtml(c.nombre)}</td>
      <td class="py-2 px-2">${escapeHtml(c.telefono)}</td>
      <td class="py-2 px-2 break-words">${escapeHtml(c.direccion)}</td>
      <td class="py-2 px-2 text-center">${r.validos.length}</td>
      <td class="py-2 px-2"><span class="status-badge ${r.saldo ? 'buy-badge--debe' : 'buy-badge--pagado'}">${r.saldo ? 'Cartera' : 'Al día'}</span></td>
      <td class="py-2 px-2 whitespace-nowrap">${r.saldo ? formatMoney(r.saldo) : '—'}</td>
    </tr>`).join('') : '<tr><td colspan="7" class="py-6 text-center">No hay clientes que coincidan.</td></tr>';
}

function construirFichaCliente(c) {
  const { pedidos, validos, saldo } = resumenCliente(c.id);
  const suma = (campo) => validos.reduce((t, p) => t + (Number(p[campo]) || 0), 0);
  const boton = (accion, texto, clase = 'candelaria-btn-secondary', extra = '') =>
    `<button type="button" data-action="${accion}" data-client-id="${escapeHtml(c.id)}" ${extra} class="${clase} px-4 py-2 rounded-xl text-sm font-extrabold cursor-pointer">${texto}</button>`;
  const dato = (titulo, valor, nota = '') => `<div class="candelaria-card rounded-2xl p-4"><span class="text-[11px] font-bold uppercase text-[#c4d0b8] block">${titulo}</span><span class="text-2xl font-black block mt-1">${valor}</span><span class="text-xs text-[#c4d0b8]">${nota}</span></div>`;
  const filas = pedidos.map((p) => `
    <tr class="${p.estado === 'Cancelado' ? 'opacity-60' : ''}">
      ${[p.id, p.fecha, p.pollo, p.cerdo, p.mixto, p.totalPasteles, formatMoney(p.domicilioValor || 0), formatMoney(p.valor), p.estado]
    .map((v) => `<td class="py-2 px-2">${escapeHtml(v)}</td>`).join('')}
      <td class="py-2 px-2">${p.estado === 'Cancelado' ? '—' : `<span class="status-badge ${p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe'}">${escapeHtml(p.estadoCompra)}</span>`}</td>
      <td class="py-2 px-2">${p.estado !== 'Cancelado' && p.estadoCompra === 'Debe' ? boton('pay-order', 'Marcar pagado', 'candelaria-btn-primary', `data-order-id="${escapeHtml(p.id)}"`) : ''}</td>
    </tr>`).join('');

  return `
    ${boton('close-client', '← Volver a clientes')}
    <div class="candelaria-card rounded-2xl p-4 flex flex-wrap justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black">${escapeHtml(c.nombre)}</h2>
        <div class="flex flex-wrap items-center gap-2 mt-1">
          <strong class="text-[#e5c100]">${escapeHtml(c.id)}</strong>
          <span class="status-badge ${saldo ? 'buy-badge--debe' : 'buy-badge--pagado'}">${saldo ? 'En cartera' : 'Al día'}</span>
          ${saldo ? `<strong class="text-red-300 text-lg">Saldo: ${formatMoney(saldo)}</strong>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        ${boton('client-new-order', 'Nuevo pedido', 'candelaria-btn-primary')}
        ${boton('client-whatsapp', 'WhatsApp')}
        ${boton('edit-client', 'Editar')}
        ${boton('delete-client', 'Eliminar', 'bg-red-900 text-red-100')}
      </div>
    </div>
    <div class="candelaria-card rounded-2xl p-4 text-sm space-y-1 whitespace-pre-line"><div>📞 ${escapeHtml(c.telefono)}</div><div>📍 ${escapeHtml(c.direccion)}</div>${c.otrasDirecciones ? `<div class="text-[#c4d0b8]">Otras direcciones:\n${escapeHtml(c.otrasDirecciones)}</div>` : ''}${c.notas ? `<div>📌 ${escapeHtml(c.notas)}</div>` : ''}</div>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${dato('Pedidos registrados', validos.length, 'Sin contar cancelados')}
      ${dato('Pasteles comprados', suma('totalPasteles'), `Pollo ${suma('pollo')} · Cerdo ${suma('cerdo')} · Mixto ${suma('mixto')}`)}
      ${dato('Valor total', formatMoney(suma('valor')), 'Incluye domicilios')}
      ${dato('Última compra', validos[0] ? escapeHtml(validos[0].fecha) : '—')}
    </div>
    <div class="candelaria-card overflow-x-auto rounded-2xl p-3">
      <table class="w-full text-left border-collapse text-xs">
        <thead><tr class="bg-[#071105] text-[#e6edd9] border-b border-[#2b4d16] font-extrabold uppercase">${['ID PEDIDO', 'FECHA', 'POLLO', 'CERDO', 'MIXTO', 'TOTAL PASTELES', 'DOMICILIO', 'VALOR', 'ESTADO', 'PAGO', ''].map((t) => `<th class="py-2 px-2">${t}</th>`).join('')}</tr></thead>
        <tbody class="divide-y divide-[#1f3b10]/80 bg-[#0c1a08]/65">${filas || '<tr><td colspan="11" class="py-4 text-center">Sin pedidos.</td></tr>'}</tbody>
      </table>
    </div>`;
}

function abrirFormularioCliente(id = null) {
  const c = state.clientes[id] || {};
  state.clienteEditandoId = id;
  ['nombre', 'telefono', 'direccion', 'otrasDirecciones', 'notas'].forEach((campo) => {
    document.getElementById(`client-${campo}`).value = c[campo] || '';
  });
  setModalVisible('clientFormModal', true);
}

async function guardarFormularioCliente() {
  if (state.guardandoCliente) return;
  const datos = Object.fromEntries(['nombre', 'telefono', 'direccion', 'otrasDirecciones', 'notas']
    .map((campo) => [campo, document.getElementById(`client-${campo}`).value.trim()]));
  if (!datos.nombre || !datos.telefono || !datos.direccion) {
    mostrarToast('⚠️ Nombre, teléfono y dirección son obligatorios.', 'warning');
    return;
  }
  const id = state.clienteEditandoId;
  const repetido = listaClientes().find((c) => c.id !== id && soloDigitos(c.telefono) === soloDigitos(datos.telefono));
  if (repetido && !window.confirm(`Ese teléfono ya es de ${repetido.nombre} (${repetido.id}). ¿Guardar de todas formas?`)) return;
  state.guardandoCliente = true;
  if (id) guardarCliente({ ...state.clientes[id], ...datos });
  else await crearCliente(datos);
  state.guardandoCliente = false;
  setModalVisible('clientFormModal', false);
  renderizarClientes();
}

function eliminarCliente(id) {
  const c = state.clientes[id];
  const { pedidos, validos } = resumenCliente(id);
  if (validos.some((p) => p.estadoCompra === 'Debe')) {
    mostrarToast('⚠️ No se puede eliminar: tiene pedidos sin pagar.', 'warning', 6000);
    return;
  }
  const conHistorial = pedidos.length > 0;
  if (!window.confirm(conHistorial ? `${c.nombre} tiene historial: se archivará. ¿Continuar?` : `¿Eliminar a ${c.nombre}?`)) return;
  if (conHistorial) {
    guardarCliente({ ...c, archivado: true });
  } else {
    delete state.clientes[id];
    guardarHistorialLocalSolo();
    if (state.firebaseReady) remove(ref(db, `clientes/${id}`)).catch((err) => console.warn('Error eliminando cliente:', err));
  }
  state.clienteAbiertoId = null;
  renderizarClientes();
}

function marcarPedidoPagado(orderId) {
  const pedido = state.pedidos.find((p) => p.id === orderId);
  if (!pedido || !window.confirm(`¿Marcar como pagado el pedido ${orderId} por ${formatMoney(pedido.valor)}?`)) return;
  const cambios = { estadoCompra: 'Pagado', fechaPago: Date.now() };
  Object.assign(pedido, cambios);
  actualizarPedidoFirebase(pedido.id, cambios);
  guardarHistorialLocalSolo();
  actualizarTodasLasVistas();
}

function manejarAccionCliente(accion, boton) {
  const id = boton.getAttribute('data-client-id');
  const acciones = {
    'pick-client': () => usarClienteEnPedido(id),
    'open-client': () => { state.clienteAbiertoId = id; renderizarClientes(); },
    'close-client': () => { state.clienteAbiertoId = null; renderizarClientes(); },
    'new-client': () => abrirFormularioCliente(),
    'edit-client': () => abrirFormularioCliente(id),
    'save-client': () => guardarFormularioCliente(),
    'cancel-client': () => setModalVisible('clientFormModal', false),
    'delete-client': () => eliminarCliente(id),
    'pay-order': () => marcarPedidoPagado(boton.getAttribute('data-order-id')),
    'client-new-order': () => { cambiarVista('pedidos'); usarClienteEnPedido(id); },
    'client-whatsapp': () => {
      const tel = soloDigitos(state.clientes[id].telefono);
      window.open(`https://wa.me/${tel.length === 10 ? '57' : ''}${tel}`, '_blank', 'noopener');
    }
  };
  if (acciones[accion]) acciones[accion]();
}
