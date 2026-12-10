import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove,
  onValue
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyCb_dVjrkLRA19IZPCVIE312v7uZSfQFi0",
  authDomain: "centralcandessdb.firebaseapp.com",
  databaseURL: "https://centralcandessdb-default-rtdb.firebaseio.com",
  projectId: "centralcandessdb",
  storageBucket: "centralcandessdb.firebasestorage.app",
  messagingSenderId: "796163452470",
  appId: "1:796163452470:web:6bee8bf40b40bba5437297"
};

// =========================================================================
// CONSTANTES Y CONFIGURACIÓN DE ROLES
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

const PERMISOS_POR_ROL = {
  admin: {
    nombreDefault: 'Admin',
    vistasPermitidas: ['jornada', 'cocina', 'pedidos', 'costos', 'balance', 'domiciliario'],
    vistaInicial: 'balance'
  },
  operacion: {
    nombreDefault: 'Cocina y Pedidos',
    vistasPermitidas: ['cocina', 'pedidos', 'jornada'],
    vistaInicial: 'cocina'
  },
  domiciliario: {
    nombreDefault: 'Domicilio',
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
  pedidosExpandidosDomi: [],
  pedidoPendienteEditarId: null,
  usuarioActivo: null, // { uid, email, nombre, rol, vistasPermitidas, vistaInicial }
  domiciliarioActivo: null,
  subVistaDomiActual: 'disponibles',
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
  vocesDisponibles: [],
  firebaseReady: false,
  autenticando: false
};

const dom = {};
let app = null;
let auth = null;
let db = null;
let jornadaRef = null;
let pedidosRef = null;
let costosRef = null;
let listenersDatosActivos = false;

// =========================================================================
// FIREBASE AUTH + REALTIME DATABASE
// =========================================================================
function inicializarFirebase() {
  try {
    if (!firebaseConfig || !firebaseConfig.databaseURL) return;

    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);
    jornadaRef = ref(db, 'jornada');
    pedidosRef = ref(db, 'pedidos');
    costosRef = ref(db, 'costos');
    state.firebaseReady = true;

    onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        state.usuarioActivo = null;
        state.domiciliarioActivo = null;
        state.pedidosExpandidosDomi = [];
        if (dom.driverPanel) dom.driverPanel.classList.add('hidden');
        if (dom.driverLogin) dom.driverLogin.classList.remove('hidden');
        setModalVisible('roleSelectModal', true);
        renderizarDomiciliario();
        return;
      }

      const perfil = await resolverPerfilUsuario(firebaseUser);
      if (!perfil) {
        mostrarToast('⚠️ Tu cuenta no tiene un rol asignado en el sistema.', 'warning', 5000);
        await signOut(auth);
        return;
      }

      state.usuarioActivo = perfil;
      setModalVisible('roleSelectModal', false);
      aplicarPermisosRolUI(perfil);
      activarListenersDatosFirebase();

      if (!state.jornadaIniciada && perfil.vistasPermitidas.includes('jornada')) {
        precargarFormularioJornada();
        cambiarVista('jornada');
        mostrarToast('👋 Configura la Jornada del día para iniciar en Alistamiento.', 'info');
      } else {
        cambiarVista(perfil.vistaInicial);
        mostrarToast(`✅ Sesión activa: ${perfil.nombre}`, 'success');
      }
    });
  } catch (err) {
    console.warn('Firebase no inicializado:', err);
  }
}

async function resolverPerfilUsuario(firebaseUser) {
  let rolDetectado = null;
  let nombreDetectado = firebaseUser.displayName || '';

  try {
    const userSnap = await get(ref(db, `usuarios/${firebaseUser.uid}`));
    if (userSnap.exists()) {
      const data = userSnap.val();
      if (data.rol && PERMISOS_POR_ROL[data.rol]) {
        rolDetectado = data.rol;
      }
      if (data.nombre) {
        nombreDetectado = data.nombre;
      }
    }

    if (!rolDetectado) {
      const allUsersSnap = await get(ref(db, 'usuarios'));
      if (allUsersSnap.exists()) {
        const usuariosMap = allUsersSnap.val();
        const correoMinus = (firebaseUser.email || '').toLowerCase();
        const match = Object.values(usuariosMap).find(
          (u) => u && typeof u.correo === 'string' && u.correo.toLowerCase() === correoMinus
        );
        if (match && match.rol && PERMISOS_POR_ROL[match.rol]) {
          rolDetectado = match.rol;
          if (match.nombre) nombreDetectado = match.nombre;
        }
      }
    }
  } catch (err) {
    console.warn('Error consultando perfil de usuario en DB:', err);
  }

  if (!rolDetectado) {
    const correo = (firebaseUser.email || '').toLowerCase();
    if (correo.includes('admin')) rolDetectado = 'admin';
    else if (correo.includes('domi') || correo.includes('reparto') || correo.includes('moto')) rolDetectado = 'domiciliario';
    else if (correo.includes('cocina') || correo.includes('operacion') || correo.includes('pastel')) rolDetectado = 'operacion';
  }

  if (!rolDetectado || !PERMISOS_POR_ROL[rolDetectado]) {
    return null;
  }

  const basePermisos = PERMISOS_POR_ROL[rolDetectado];
  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email || '',
    nombre: nombreDetectado || basePermisos.nombreDefault,
    rol: rolDetectado,
    vistasPermitidas: basePermisos.vistasPermitidas,
    vistaInicial: basePermisos.vistaInicial
  };
}

function aplicarPermisosRolUI(perfil) {
  const esAdmin = perfil.rol === 'admin';
  if (dom.btnAdminAjustar) {
    dom.btnAdminAjustar.classList.toggle('hidden', !perfil.vistasPermitidas.includes('jornada'));
  }
  if (dom.btnAdminReiniciar) {
    dom.btnAdminReiniciar.classList.toggle('hidden', !esAdmin);
  }

  document.querySelectorAll('#mainNav .nav-btn').forEach((btn) => {
    const vistaBtn = btn.getAttribute('data-view');
    btn.classList.toggle('hidden', !perfil.vistasPermitidas.includes(vistaBtn));
  });
}

function activarListenersDatosFirebase() {
  if (!state.firebaseReady || listenersDatosActivos) return;
  listenersDatosActivos = true;

  onValue(jornadaRef, (snap) => {
    const data = snap.val();
    if (!data) return;
    if (data.inventario) state.inventario = { pollo: 0, cerdo: 0, mixto: 0, ...data.inventario };
    if (typeof data.costoBaseReferencia === 'number') state.costoBaseReferencia = data.costoBaseReferencia;
    if (data.basesDomiciliarios) state.basesDomiciliarios = { Mateo: 50000, Rafael: 50000, ...data.basesDomiciliarios };
    if (typeof data.jornadaIniciada === 'boolean') state.jornadaIniciada = data.jornadaIniciada;
    if (typeof data.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = data.avisoVentaTotalMostrado;
    if (typeof data.secuenciaOrden === 'number') state.secuenciaOrden = data.secuenciaOrden;
    if (typeof data.secuenciaCosto === 'number') state.secuenciaCosto = data.secuenciaCosto;

    guardarHistorialLocalSolo();
    actualizarBarraInventario();
    actualizarTodasLasVistas();
    verificarVentaTotal();
  }, (err) => {
    console.warn('Error escuchando jornada en Firebase:', err);
  });

  onValue(pedidosRef, (snap) => {
    const val = snap.val();
    const lista = val
      ? Object.values(val).map((p) => ({ ...p, enCamino: Boolean(p.enCamino), listoEnCocina: Boolean(p.listoEnCocina) }))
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
}

function sincronizarJornadaFirebase() {
  if (!state.firebaseReady || !jornadaRef || !state.usuarioActivo) return;
  update(jornadaRef, {
    inventario: state.inventario,
    costoBaseReferencia: state.costoBaseReferencia,
    basesDomiciliarios: state.basesDomiciliarios,
    jornadaIniciada: state.jornadaIniciada,
    avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
    secuenciaOrden: state.secuenciaOrden,
    secuenciaCosto: state.secuenciaCosto,
    actualizadoEn: Date.now(),
    actualizadoPor: state.usuarioActivo.email || state.usuarioActivo.uid
  }).catch((err) => console.warn('Error guardando jornada en Firebase:', err));
}

function guardarPedidoFirebase(pedido) {
  if (!state.firebaseReady || !db || !pedido || !pedido.id || !state.usuarioActivo) return;
  set(ref(db, `pedidos/${pedido.id}`), pedido).catch((err) => {
    console.warn('Error guardando pedido en Firebase:', err);
  });
}

function actualizarPedidoFirebase(pedidoId, cambios) {
  if (!state.firebaseReady || !db || !pedidoId || !state.usuarioActivo) return;
  update(ref(db, `pedidos/${pedidoId}`), cambios).catch((err) => {
    console.warn('Error actualizando pedido en Firebase:', err);
  });
}

function guardarCostoFirebase(costo) {
  if (!state.firebaseReady || !db || !costo || !costo.id || !state.usuarioActivo) return;
  set(ref(db, `costos/${costo.id}`), costo).catch((err) => {
    console.warn('Error guardando costo en Firebase:', err);
  });
}

function eliminarCostoFirebase(costId) {
  if (!state.firebaseReady || !db || !costId || !state.usuarioActivo) return;
  remove(ref(db, `costos/${costId}`)).catch((err) => {
    console.warn('Error eliminando costo en Firebase:', err);
  });
}

function resetearTodoFirebase() {
  if (!state.firebaseReady || !db || !state.usuarioActivo) return;
  set(ref(db, 'pedidos'), null).catch(() => {});
  set(ref(db, 'costos'), null).catch(() => {});
  set(jornadaRef, {
    inventario: state.inventario,
    costoBaseReferencia: state.costoBaseReferencia,
    basesDomiciliarios: state.basesDomiciliarios,
    jornadaIniciada: state.jornadaIniciada,
    avisoVentaTotalMostrado: state.avisoVentaTotalMostrado,
    secuenciaOrden: state.secuenciaOrden,
    secuenciaCosto: state.secuenciaCosto,
    actualizadoEn: Date.now()
  }).catch(() => {});
}
