// =========================================================================
// CONSTANTES Y ESTADO GLOBAL
// =========================================================================
const PRECIO_PASTEL = 22000;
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
  usuarioActivo: null,
  domiciliarioActivo: null,
  subVistaDomiActual: 'reparto',
  pedidoPendienteDevolverId: null,
  filtroHistorialModo: 'hoy',
  filtroHistorialFecha: '',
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
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.inventario) state.inventario = { ...state.inventario, ...saved.inventario };
    if (typeof saved.costoProduccionDia === 'number') state.costoProduccionDia = saved.costoProduccionDia;
    if (saved.basesDomiciliarios) state.basesDomiciliarios = { ...state.basesDomiciliarios, ...saved.basesDomiciliarios };
    if (typeof saved.jornadaIniciada === 'boolean') state.jornadaIniciada = saved.jornadaIniciada;
    if (typeof saved.avisoVentaTotalMostrado === 'boolean') state.avisoVentaTotalMostrado = saved.avisoVentaTotalMostrado;
    if (Array.isArray(saved.pedidos)) state.pedidos = saved.pedidos;
    if (typeof saved.secuenciaOrden === 'number') state.secuenciaOrden = saved.secuenciaOrden;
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
    'toastContainer', 'roleSelectModal', 'loginForm', 'loginUser', 'loginPass',
    'confirmLogoutRoleModal', 'confirmCurrentRoleLabel', 'soldOutModal', 'soldOutSummary',
    'btnSoldOutBanner', 'confirmDriverModal', 'confirmCurrentDriver', 'confirmReturnQueueModal',
    'confirmReturnOrderId', 'invModal', 'modalTitle', 'modalSubtitle', 'initPollo', 'initCerdo',
    'initMixto', 'initCostoProduccion', 'initBaseMateo', 'initBaseRafael', 'pillPollo', 'pillCerdo',
    'pillMixto', 'stockPollo', 'stockCerdo', 'stockMixto', 'pillEquilibrio', 'iconEquilibrio',
    'textoEquilibrio', 'btnAdminAjustar', 'mainNav', 'countCola', 'countListos', 'countReparto',
    'countEntregados', 'kitchenStage', 'formTotalDisplay', 'orderForm', 'btnSubmitOrder',
    'cliFechaPedido', 'cliNombre', 'cliTel', 'cliDir', 'cantPollo', 'cantCerdo', 'cantMixto',
    'valorDomicilio', 'cliPago', 'cliEstadoCompra', 'cliObs', 'driverLogin', 'driverPanel',
    'driverNameTitle', 'badgeMateo', 'badgeRafael', 'tabDomiReparto', 'tabDomiDisponibles',
    'countMisRepartos', 'countDisponiblesReparto', 'driverSubViewReparto', 'driverActiveOrdersList',
    'driverSubViewDisponibles', 'driverAvailableOrdersList', 'historyFilterMode',
    'historyFilterDate', 'sheetsTableBody', 'balScopeSubtitle', 'balVentasPasteles',
    'balDetallePasteles', 'balCostoProduccion', 'balPuntoEquilibrioInfo', 'balCardUtilidad',
    'balUtilidadNeta', 'balEstadoUtilidad', 'balTotalGeneral', 'balTotalDomicilios',
    'balTotalEfectivo', 'balTotalTransferencia', 'balTotalDebe', 'balDriversGrid'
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
  if ('speechSynthesis' in window) {
    state.vocesDisponibles = window.speechSynthesis.getVoices();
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

function hablar(texto) {
  if (!state.audioHabilitado || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(texto);
    if (state.vocesDisponibles.length === 0) {
      state.vocesDisponibles = window.speechSynthesis.getVoices();
    }
    const vozEs = state.vocesDisponibles.find((v) => v.lang && v.lang.toLowerCase().startsWith('es'));
    if (vozEs) utterance.voice = vozEs;
    utterance.lang = 'es-CO';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    window.speechSynthesis.speak(utterance);
  } catch (e) {
    console.warn('Error en síntesis de voz:', e);
  }
}

function anunciarPedidoEnVozAlta(pedido) {
  tocarTimbre();
  const items = [];
  if (pedido.pollo > 0) items.push(`${pedido.pollo} ${pedido.pollo === 1 ? 'pastel de pollo' : 'pasteles de pollo'}`);
  if (pedido.cerdo > 0) items.push(`${pedido.cerdo} ${pedido.cerdo === 1 ? 'pastel de cerdo' : 'pasteles de cerdo'}`);
  if (pedido.mixto > 0) items.push(`${pedido.mixto} ${pedido.mixto === 1 ? 'pastel mixto' : 'pasteles mixtos'}`);

  let texto = `Atención cocina. Pedido para ${pedido.cliente}. Lleva: ${items.join(', ')}.`;
  if (pedido.obs && pedido.obs.trim() !== '') {
    texto += ` Observación: ${pedido.obs}.`;
  }
  setTimeout(() => hablar(texto), 450);
}

function repetirVozActual() {
  const actual = state.pedidos.find((p) => p.id === state.pedidoEnPantallaId);
  if (actual) anunciarPedidoEnVozAlta(actual);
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
    dom.modalTitle.textContent = 'Apertura del Día (Admin)';
    dom.modalSubtitle.textContent = 'Configura el inventario inicial, el costo de producción del día y la base en efectivo de cada domiciliario.';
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
// INVENTARIO, COSTOS, BASES, VENTA TOTAL Y PUNTO DE EQUILIBRIO
// =========================================================================
function totalPastelesVendidos(lista = state.pedidos) {
  return lista.reduce((acc, p) => acc + p.totalPasteles, 0);
}

function minimoPastelesEquilibrio() {
  return state.costoProduccionDia > 0 ? Math.ceil(state.costoProduccionDia / PRECIO_PASTEL) : 0;
}

function inventarioAgotado() {
  return (state.inventario.pollo + state.inventario.cerdo + state.inventario.mixto) <= 0;
}

function poblarResumenVentaTotal() {
  const vendidos = totalPastelesVendidos(obtenerPedidosFiltrados());
  const recaudado = obtenerPedidosFiltrados().reduce((acc, p) => acc + p.valor, 0);

  if (dom.soldOutSummary) {
    dom.soldOutSummary.innerHTML = `
      <div>
        <span class="text-xs text-slate-400 block">Pasteles Vendidos</span>
        <span class="text-lg font-black text-amber-400">${vendidos} unidades</span>
      </div>
      <div>
        <span class="text-xs text-slate-400 block">Total Ventas</span>
        <span class="text-lg font-black text-emerald-400">${formatMoney(recaudado)}</span>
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
    dom.btnSubmitOrder.textContent = agotado
      ? '🛑 Inventario Agotado — No se pueden crear más pedidos'
      : '✅ Guardar Pedido y Enviar a Cocina';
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

function guardarInventarioYActivar() {
  const pollo = nonNegInt(dom.initPollo.value);
  const cerdo = nonNegInt(dom.initCerdo.value);
  const mixto = nonNegInt(dom.initMixto.value);
  const costoProd = nonNegInt(dom.initCostoProduccion.value);
  const baseMateo = nonNegInt(dom.initBaseMateo.value);
  const baseRafael = nonNegInt(dom.initBaseRafael.value);

  if (pollo + cerdo + mixto === 0) {
    mostrarToast('⚠️ Debes ingresar al menos 1 pastel en el inventario para iniciar.', 'warning');
    return;
  }

  state.inventario = { pollo, cerdo, mixto };
  state.costoProduccionDia = costoProd;
  state.basesDomiciliarios = { Mateo: baseMateo, Rafael: baseRafael };
  state.jornadaIniciada = true;
  state.avisoVentaTotalMostrado = false;
  desbloquearAudio();
  guardarHistorialLocal();

  setModalVisible('invModal', false);
  setModalVisible('soldOutModal', false);
  actualizarBarraInventario();
  actualizarTodasLasVistas();

  tocarTimbre();
  hablar('Jornada iniciada. Sistema de timbre y voz activado.');
  mostrarToast('✅ Configuración del día guardada correctamente.', 'success');
}

function abrirAjusteInventario() {
  if (state.usuarioActivo !== 'admin') {
    mostrarToast('🔒 Solo el usuario Admin puede modificar inventario, costos y bases.', 'warning');
    return;
  }
  dom.modalTitle.textContent = 'Configuración del Día (Admin)';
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

  if (esActiva) {
    btn.className = 'nav-btn bg-amber-500 text-slate-950 font-extrabold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else if (vistaBtn === 'sheets') {
    btn.className = 'nav-btn bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else if (vistaBtn === 'balance') {
    btn.className = 'nav-btn bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
  } else {
    btn.className = 'nav-btn bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-3 py-2 rounded-xl text-xs sm:text-sm transition cursor-pointer flex items-center gap-1.5';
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
// REGISTRO DE PEDIDOS Y SIMULACIÓN DESDE SHEETS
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
    obs: datos.obs || ''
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

// =========================================================================
// VISTA 1: COCINA / ALISTAMIENTO (COLA FIFO)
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
      <h2 class="text-2xl sm:text-3xl font-black text-slate-200">Sin pedidos pendientes por alistar</h2>
      <p class="text-slate-400 mt-2 max-w-md text-sm sm:text-base">
        Cuando ingrese un nuevo registro en la tabla de Sheets o en Nuevo Pedido, sonará el timbre y se dictará en voz alta automáticamente.
      </p>
    `;
    return;
  }

  const actual = enCola[0];
  stage.className = 'kitchen-stage kitchen-stage--active rounded-3xl p-6 sm:p-10 min-h-[380px] flex flex-col items-center justify-center text-center shadow-2xl';

  const tarjetasSabores = [
    actual.pollo > 0 ? `<div class="bg-slate-950 border-2 border-amber-500/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-amber-400 block">${actual.pollo}</span><span class="text-sm font-extrabold text-slate-200 mt-1 block">🐔 Pollo</span></div>` : '',
    actual.cerdo > 0 ? `<div class="bg-slate-950 border-2 border-amber-500/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-amber-400 block">${actual.cerdo}</span><span class="text-sm font-extrabold text-slate-200 mt-1 block">🐷 Cerdo</span></div>` : '',
    actual.mixto > 0 ? `<div class="bg-slate-950 border-2 border-amber-500/50 rounded-2xl px-6 py-4 min-w-[125px]"><span class="text-4xl sm:text-5xl font-black text-amber-400 block">${actual.mixto}</span><span class="text-sm font-extrabold text-slate-200 mt-1 block">🍖🍗 Mixto</span></div>` : ''
  ].join('');

  stage.innerHTML = `
    <div class="flex flex-wrap items-center justify-center gap-2 mb-3">
      <span class="bg-amber-500 text-slate-950 text-xs sm:text-sm font-black px-3.5 py-1 rounded-full uppercase tracking-wide">
        Orden #${actual.id}
      </span>
      <span class="bg-slate-800 text-slate-300 text-xs font-bold px-3 py-1 rounded-full">
        🕒 ${actual.fecha}
      </span>
      ${enCola.length > 1 ? `<span class="bg-blue-500/20 text-blue-300 border border-blue-500/40 text-xs font-bold px-3 py-1 rounded-full">+${enCola.length - 1} en espera</span>` : ''}
    </div>

    <h1 class="text-3xl sm:text-5xl font-black text-white tracking-tight">${actual.cliente}</h1>
    <p class="text-slate-400 text-sm sm:text-base mt-1">📍 ${actual.direccion} • 📞 ${actual.telefono}</p>

    <div class="flex flex-wrap justify-center gap-4 my-6">
      ${tarjetasSabores}
    </div>

    ${actual.obs ? `<div class="bg-amber-500/15 border border-amber-500/40 text-amber-200 px-4 py-2.5 rounded-xl text-sm font-bold mb-5 max-w-lg">⚠️ Nota: ${actual.obs}</div>` : ''}

    <div class="flex flex-wrap items-center justify-center gap-3 w-full max-w-md">
      <button type="button" data-action="repeat-voice" class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-4 px-5 rounded-2xl text-base transition cursor-pointer">
        🔊 Repetir Voz
      </button>
      <button type="button" data-action="mark-ready" data-order-id="${actual.id}" class="flex-1 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-black py-4 px-6 rounded-2xl text-lg transition shadow-lg shadow-emerald-500/25 cursor-pointer">
        ✅ LISTO (Espacio)
      </button>
    </div>
    <p class="text-xs text-slate-500 mt-3">Oprime la tecla <strong>Espacio</strong> o el botón verde para pasar al siguiente pedido</p>
  `;

  if (state.pedidoEnPantallaId !== actual.id) {
    state.pedidoEnPantallaId = actual.id;
    anunciarPedidoEnVozAlta(actual);
  }
}

function marcarPedidoListo(id) {
  const pedido = state.pedidos.find((p) => p.id === id);
  if (pedido && !pedido.listoEnCocina) {
    pedido.listoEnCocina = true;
    guardarHistorialLocal();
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
  const misRepartos = state.pedidos.filter((p) => p.domi === nombre && p.estado !== 'Entregado');
  cambiarSubVistaDomi(misRepartos.length > 0 ? 'reparto' : 'disponibles');
  renderizarDomiciliario();
}

function cambiarSubVistaDomi(subvista) {
  state.subVistaDomiActual = subvista;
  const esReparto = subvista === 'reparto';

  dom.driverSubViewReparto.classList.toggle('hidden', !esReparto);
  dom.driverSubViewDisponibles.classList.toggle('hidden', esReparto);

  dom.tabDomiReparto.className = esReparto
    ? 'bg-purple-600 text-white font-extrabold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';

  dom.tabDomiDisponibles.className = !esReparto
    ? 'bg-amber-500 text-slate-950 font-extrabold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2 shadow'
    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-3 px-4 rounded-xl text-sm sm:text-base transition cursor-pointer flex items-center justify-center gap-2';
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
  if (selectPago && selectPago.value) {
    pedido.medioPago = selectPago.value;
  }
  pedido.estado = 'Entregado';
  pedido.estadoCompra = 'Pagado';
  guardarHistorialLocal();
  mostrarToast(`✅ Pedido ${pedido.id} marcado como ENTREGADO (${pedido.medioPago}).`, 'success');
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
      <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-8 text-center">
        <p class="text-slate-300 font-bold">No tienes pedidos asignados en reparto.</p>
        <p class="text-xs text-slate-400 mt-1">Ve a la pestaña <strong>Disponibles para Tomar</strong> para seleccionar domicilios.</p>
      </div>
    `;
  } else {
    dom.driverActiveOrdersList.innerHTML = misPedidos.map((p) => {
      const telLimpio = p.telefono.replace(/\D/g, '');
      const telWhatsApp = telLimpio.startsWith('57') ? telLimpio : `57${telLimpio}`;
      const msgWa = encodeURIComponent(`Hola ${p.cliente}, soy ${state.domiciliarioActivo} de los pasteles. Voy en camino con tu pedido #${p.id} hacia ${p.direccion}.`);

      return `
        <div class="bg-slate-900 border-2 border-purple-500/50 rounded-2xl p-5 shadow-lg space-y-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2">
                <span class="bg-purple-600 text-white text-xs font-black px-2.5 py-0.5 rounded-md">#${p.id}</span>
                <span class="text-xs font-bold ${p.listoEnCocina ? 'text-emerald-400' : 'text-amber-400'}">
                  ${p.listoEnCocina ? '✅ Listo en cocina' : '⏳ Alistando en cocina'}
                </span>
              </div>
              <h3 class="text-xl font-black text-white mt-1">${p.cliente}</h3>
              <p class="text-sm text-slate-300">📍 ${p.direccion}</p>
            </div>
            <div class="text-right">
              <span class="text-xs text-slate-400 block">Total a Cobrar</span>
              <span class="text-2xl font-black text-emerald-400">${formatMoney(p.valor)}</span>
              <span class="text-xs font-bold block ${p.estadoCompra === 'Pagado' ? 'text-emerald-300' : 'text-amber-300'}">${p.estadoCompra}</span>
            </div>
          </div>

          <div class="bg-slate-950 rounded-xl p-3 text-sm flex flex-wrap gap-3 font-bold text-slate-200">
            ${p.pollo > 0 ? `<span>🐔 ${p.pollo} Pollo</span>` : ''}
            ${p.cerdo > 0 ? `<span>🐷 ${p.cerdo} Cerdo</span>` : ''}
            ${p.mixto > 0 ? `<span>🍖🍗 ${p.mixto} Mixto</span>` : ''}
            ${p.domicilioValor > 0 ? `<span class="text-slate-400">(Domi: ${formatMoney(p.domicilioValor)})</span>` : ''}
          </div>

          ${p.obs ? `<p class="text-xs bg-amber-500/15 border border-amber-500/30 text-amber-200 px-3 py-2 rounded-lg">⚠️ ${p.obs}</p>` : ''}

          <div class="grid grid-cols-2 gap-2.5">
            <a href="tel:${telLimpio}" class="bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>📞</span> <span>Llamar (${p.telefono})</span>
            </a>
            <a href="https://wa.me/${telWhatsApp}?text=${msgWa}" target="_blank" rel="noopener noreferrer" class="bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold py-2.5 px-3 rounded-xl text-sm text-center transition flex items-center justify-center gap-1.5">
              <span>💬</span> <span>WhatsApp</span>
            </a>
          </div>

          <div class="pt-3 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button type="button" data-action="request-return-queue" data-order-id="${p.id}" class="bg-slate-800 hover:bg-red-950/70 hover:text-red-300 border border-slate-700 text-slate-300 font-bold py-2.5 px-3.5 rounded-xl text-xs transition cursor-pointer">
              ↩️ Quitar y poner en cola
            </button>

            <div class="flex items-center gap-2">
              <select id="pagoDomi-${p.id}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-100 focus:outline-none focus:border-emerald-500">
                <option value="Efectivo" ${p.medioPago === 'Efectivo' ? 'selected' : ''}>💵 Efectivo</option>
                <option value="Transferencia" ${p.medioPago === 'Transferencia' ? 'selected' : ''}>🏦 Transferencia</option>
              </select>
              <button type="button" data-action="mark-delivered" data-order-id="${p.id}" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-2.5 px-4 rounded-xl text-sm transition cursor-pointer">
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
      <div class="bg-slate-900/70 border border-slate-800 rounded-2xl p-8 text-center">
        <p class="text-slate-300 font-bold">No hay pedidos disponibles sin asignar en este momento.</p>
      </div>
    `;
  } else {
    dom.driverAvailableOrdersList.innerHTML = disponibles.map((p) => `
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <span class="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-black px-2.5 py-0.5 rounded-md">#${p.id}</span>
            <span class="text-xs font-bold ${p.listoEnCocina ? 'text-emerald-400' : 'text-blue-400'}">
              ${p.listoEnCocina ? '✅ Listo para llevar' : '⏳ En cocina'}
            </span>
          </div>
          <h3 class="text-lg font-black text-white">${p.cliente}</h3>
          <p class="text-sm text-slate-300">📍 ${p.direccion}</p>
          <p class="text-xs font-bold text-slate-400">
            ${p.pollo ? `${p.pollo} Pollo ` : ''}${p.cerdo ? `${p.cerdo} Cerdo ` : ''}${p.mixto ? `${p.mixto} Mixto` : ''} • Total: <span class="text-emerald-400">${formatMoney(p.valor)}</span> (${p.medioPago})
          </p>
        </div>
        <button type="button" data-action="take-order" data-order-id="${p.id}" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black py-3 px-5 rounded-xl text-sm transition cursor-pointer shrink-0">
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

  if (pedidosVisibles.length === 0) {
    dom.sheetsTableBody.innerHTML = `
      <tr>
        <td colspan="15" class="py-8 text-center text-slate-400 font-semibold">
          No hay registros para el filtro seleccionado. Crea un pedido o usa "Simular Registro Sheets".
        </td>
      </tr>
    `;
    return;
  }

  dom.sheetsTableBody.innerHTML = pedidosVisibles.map((p) => {
    const estadoClase =
      p.estado === 'Entregado' ? 'status-badge--entregado' :
      p.estado === 'En reparto' ? 'status-badge--reparto' :
      'status-badge--pendiente';

    const compraClase = p.estadoCompra === 'Pagado' ? 'buy-badge--pagado' : 'buy-badge--debe';

    return `
      <tr class="hover:bg-slate-800/40 transition">
        <td class="py-2.5 px-3 font-black text-amber-400">${p.id}</td>
        <td class="py-2.5 px-3 text-slate-300">${p.fecha}</td>
        <td class="py-2.5 px-3 font-bold text-white">${p.cliente}</td>
        <td class="py-2.5 px-3 font-bold text-purple-300">${p.domi || '-'}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.cerdo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.pollo}</td>
        <td class="py-2.5 px-3 text-center font-bold">${p.mixto}</td>
        <td class="py-2.5 px-3 text-center font-black text-amber-300">${p.totalPasteles}</td>
        <td class="py-2.5 px-3 text-slate-300">${p.direccion}</td>
        <td class="py-2.5 px-3 text-slate-300">${p.telefono}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${estadoClase}">${p.estado}</span></td>
        <td class="py-2.5 px-3 font-black text-emerald-400">${formatMoney(p.valor)}</td>
        <td class="py-2.5 px-3 font-semibold text-slate-200">${p.medioPago}</td>
        <td class="py-2.5 px-3"><span class="status-badge ${compraClase}">${p.estadoCompra}</span></td>
        <td class="py-2.5 px-3 text-slate-400">${p.obs || '-'}</td>
      </tr>
    `;
  }).join('');
}

// =========================================================================
// VISTA 5: BALANCE FINANCIERO Y CUADRE DE DOMICILIARIOS
// =========================================================================
function sumarRecaudo(listaPedidos, medioPago, estadoCompra) {
  return listaPedidos
    .filter((p) => p.medioPago === medioPago && p.estadoCompra === estadoCompra)
    .reduce((acc, p) => acc + p.valor, 0);
}

function calcularMetricasBalance(listaPedidos) {
  const vendidos = totalPastelesVendidos(listaPedidos);
  const ventasPasteles = vendidos * PRECIO_PASTEL;
  const totalDomicilios = listaPedidos.reduce((acc, p) => acc + (p.domicilioValor || 0), 0);
  const totalGeneral = ventasPasteles + totalDomicilios;
  const utilidadNeta = ventasPasteles - state.costoProduccionDia;
  const minimo = minimoPastelesEquilibrio();
  const totalEfectivo = sumarRecaudo(listaPedidos, 'Efectivo', 'Pagado');
  const totalTransferencia = sumarRecaudo(listaPedidos, 'Transferencia', 'Pagado');
  const totalDebe = listaPedidos
    .filter((p) => p.estadoCompra === 'Debe')
    .reduce((acc, p) => acc + p.valor, 0);

  const cuadresDomi = REPARTIDORES.map((nombre) => {
    const baseInicial = state.basesDomiciliarios[nombre] || 0;
    const pedidosDomi = listaPedidos.filter((p) => p.domi === nombre);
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
    utilidadNeta,
    minimo,
    totalEfectivo,
    totalTransferencia,
    totalDebe,
    cuadresDomi
  };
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

  dom.balUtilidadNeta.textContent = `${m.utilidadNeta < 0 ? '-' : ''}${formatMoney(Math.abs(m.utilidadNeta))}`;
  if (m.utilidadNeta >= 0) {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-emerald-400 mt-1 block';
    dom.balCardUtilidad.className = 'bg-slate-950 border-2 border-emerald-500/60 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-emerald-300 mt-1 block';
    dom.balEstadoUtilidad.textContent = '✅ Costos cubiertos • En ganancia';
  } else {
    dom.balUtilidadNeta.className = 'text-2xl font-black text-amber-400 mt-1 block';
    dom.balCardUtilidad.className = 'bg-slate-950 border-2 border-slate-800 rounded-2xl p-4';
    dom.balEstadoUtilidad.className = 'text-xs font-bold text-amber-300 mt-1 block';
    dom.balEstadoUtilidad.textContent = `Faltan ${Math.max(0, m.minimo - m.vendidos)} pasteles para cubrir costo`;
  }

  dom.balTotalGeneral.textContent = formatMoney(m.totalGeneral);
  dom.balTotalDomicilios.textContent = `Incluye ${formatMoney(m.totalDomicilios)} de domicilios`;

  dom.balTotalEfectivo.textContent = formatMoney(m.totalEfectivo);
  dom.balTotalTransferencia.textContent = formatMoney(m.totalTransferencia);
  dom.balTotalDebe.textContent = formatMoney(m.totalDebe);

  dom.balDriversGrid.innerHTML = m.cuadresDomi.map((d) => `
    <div class="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-3">
      <div class="flex items-center justify-between border-b border-slate-800 pb-3">
        <div class="flex items-center gap-2.5">
          <span class="text-2xl">${d.nombre === 'Mateo' ? '🧢' : '🪖'}</span>
          <div>
            <h4 class="text-lg font-black text-white">${d.nombre}</h4>
            <span class="text-xs text-slate-400">${d.entregadosCount} entregados • ${d.enRutaCount} en ruta</span>
          </div>
        </div>
        <span class="bg-slate-900 border border-slate-700 text-amber-300 text-xs font-bold px-3 py-1 rounded-full">
          Base: ${formatMoney(d.baseInicial)}
        </span>
      </div>

      <div class="space-y-2 text-sm">
        <div class="flex justify-between text-slate-300">
          <span>Base inicial entregada:</span>
          <span class="font-bold">${formatMoney(d.baseInicial)}</span>
        </div>
        <div class="flex justify-between text-emerald-300">
          <span>+ Cobrado en Efectivo:</span>
          <span class="font-bold">${formatMoney(d.efectivoCobrado)}</span>
        </div>
        <div class="flex justify-between text-blue-300">
          <span>Cobrado por Transferencia:</span>
          <span class="font-bold">${formatMoney(d.transferenciaCobrada)}</span>
        </div>
        <div class="pt-2 border-t border-slate-800 flex justify-between items-center">
          <span class="font-extrabold text-slate-100">💵 Total Efectivo a Entregar en Caja:</span>
          <span class="text-lg font-black text-emerald-400">${formatMoney(d.totalEfectivoEntregar)}</span>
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
    OBSERVACION: p.obs || '-'
  }));

  const filasBalance = [
    { Concepto: 'Ventas Brutas (Pasteles)', Valor: m.ventasPasteles, Detalle: `${m.vendidos} pasteles a ${formatMoney(PRECIO_PASTEL)}` },
    { Concepto: 'Costo de Producción', Valor: state.costoProduccionDia, Detalle: `Meta equilibrio: ${m.minimo} pasteles` },
    { Concepto: 'Utilidad Neta', Valor: m.utilidadNeta, Detalle: m.utilidadNeta >= 0 ? 'Costos cubiertos' : 'Pendiente cubrir costo' },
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
  XLSX.utils.book_append_sheet(libro, hojaBalance, 'Balance General');
  XLSX.utils.book_append_sheet(libro, hojaCuadre, 'Cuadre Domiciliarios');

  const fechaArchivo = extraerPartesFecha(
    state.filtroHistorialModo === 'fecha' ? state.filtroHistorialFecha : obtenerFechaHoyISO()
  );
  const sufijo = state.filtroHistorialModo === 'todo' ? 'Historial_Completo' : `${fechaArchivo.dd}-${fechaArchivo.mm}-${fechaArchivo.yyyy}`;
  XLSX.writeFile(libro, `Reporte_Pasteles_${sufijo}.xlsx`);
  mostrarToast('📥 Archivo Excel (.xlsx) descargado con Pedidos, Balance y Cuadres.', 'success');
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
      case 'request-logout': solicitarSalirRol(); break;
      case 'cancel-logout': cerrarModalSalirRol(); break;
      case 'confirm-logout': confirmarSalirRol(); break;
      case 'dismiss-sold-out': cerrarAvisoVentaTotal(); break;
      case 'reopen-sold-out': reabrirAvisoVentaTotal(); break;
      case 'restart-production': reiniciarNuevaProduccion(); break;
      case 'open-config': abrirAjusteInventario(); break;
      case 'save-inventory': guardarInventarioYActivar(); break;
      case 'simulate-sheets': simularRegistroDesdeSheets(); break;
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
