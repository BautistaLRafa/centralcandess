// =========================================================================
// CENTRALCANDESS — SCRIPT PRINCIPAL (FIREBASE AUTH + REALTIME DATABASE)
// =========================================================================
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
  onValue,
  off
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

// Configuración oficial de Firebase para CentralCandessDB
const firebaseConfig = {
  apiKey: "AIzaSyCb_dVjrkLRA19IZPCVIE312v7uZSfQFi0",
  authDomain: "centralcandessdb.firebaseapp.com",
  databaseURL: "https://centralcandessdb-default-rtdb.firebaseio.com",
  projectId: "centralcandessdb",
  storageBucket: "centralcandessdb.firebasestorage.app",
  messagingSenderId: "796163452470",
  appId: "1:796163452470:web:6bee8bf40b40bba5437297"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

// =========================================================================
// ESTADO EN MEMORIA Y REFERENCIAS DEL DOM
// =========================================================================
const state = {
  user: null,
  rol: null, // "admin" | "cocina" | "domiciliario"
  jornada: {
    activa: false,
    fecha: "",
    stockInicial: { cerdo: 0, pollo: 0, mixto: 0 },
    stockActual: { cerdo: 0, pollo: 0, mixto: 0 },
    precioUnitario: 12000
  },
  pedidos: {},
  costos: {},
  selectedOrderId: null,
  dbListeners: []
};

const el = {
  appShell: document.querySelector(".app-shell"),
  sidebar: document.querySelector(".app-sidebar"),
  mobileBackdrop: document.getElementById("mobileSidebarBackdrop"),
  roleSelectModal: document.getElementById("roleSelectModal"),
  loginForm: document.getElementById("loginForm"),
  loginEmail: document.getElementById("loginEmail"),
  loginPass: document.getElementById("loginPass"),
  btnLoginSubmit: document.getElementById("btnLoginSubmit"),
  logoutModal: document.getElementById("logoutConfirmModal"),
  btnConfirmLogout: document.getElementById("btnConfirmLogout"),
  btnCancelLogout: document.getElementById("btnCancelLogout"),
  toastContainer: document.getElementById("toastContainer"),
  ticketPrintArea: document.getElementById("ticketPrintArea"),
  activeUserBadge: document.getElementById("activeUserBadge"),
  activeRoleBadge: document.getElementById("activeRoleBadge"),
  ordersTableBody: document.getElementById("ordersTableBody"),
  costsTableBody: document.getElementById("costsTableBody")
};

// =========================================================================
// UTILIDADES GENERALES
// =========================================================================
function mostrarToast(mensaje, tipo = "info") {
  if (!el.toastContainer) {
    console.log(`[${tipo.toUpperCase()}] ${mensaje}`);
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast-item toast--${tipo}`;
  toast.textContent = mensaje;
  el.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("is-hiding");
    setTimeout(() => toast.remove(), 250);
  }, 3400);
}

function formatoMoneda(valor) {
  const num = Number(valor) || 0;
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
  }).format(num);
}

function normalizarRol(rolRaw) {
  const limpio = String(rolRaw || "").trim().toLowerCase();
  if (["admin", "administrador"].includes(limpio)) return "admin";
  if (["cocina", "kitchen", "alistamiento"].includes(limpio)) return "cocina";
  if (["domiciliario", "domi", "repartidor"].includes(limpio)) return "domiciliario";
  return "cocina";
}

function setLoginModalVisible(visible) {
  if (!el.roleSelectModal) return;
  el.roleSelectModal.classList.toggle("hidden", !visible);
  el.roleSelectModal.classList.toggle("flex", visible);
}

function setLogoutModalVisible(visible) {
  if (!el.logoutModal) return;
  el.logoutModal.classList.toggle("hidden", !visible);
  el.logoutModal.classList.toggle("flex", visible);
}

function limpiarListenersDB() {
  state.dbListeners.forEach(({ path, callback }) => {
    off(ref(db, path), "value", callback);
  });
  state.dbListeners = [];
}

function suscribirRuta(path, onData) {
  const dbRef = ref(db, path);
  const cb = (snapshot) => {
    onData(snapshot.exists() ? snapshot.val() : null);
  };
  onValue(dbRef, cb, (error) => {
    console.error(`Error leyendo ${path}:`, error);
    mostrarToast(`Sin permiso o error al leer ${path}.`, "error");
  });
  state.dbListeners.push({ path, callback: cb });
}

// =========================================================================
// PERMISOS Y VISTAS POR ROL ("admin" | "cocina" | "domiciliario")
// =========================================================================
function aplicarPermisosPorRol(rol) {
  const esAdmin = rol === "admin";
  const esCocina = rol === "cocina";
  const esDomi = rol === "domiciliario";

  // Si usas atributos data-role="admin,cocina" o clases en tus botones/secciones:
  document.querySelectorAll("[data-roles]").forEach((nodo) => {
    const permitidos = nodo.dataset.roles
      .split(",")
      .map((r) => r.trim().toLowerCase());
    const permitido = permitidos.includes(rol);
    nodo.classList.toggle("hidden", !permitido);
  });

  // Controles exclusivos de administración si existen en el DOM
  const adminOnlyIds = ["btnAdminAjustar", "btnAdminReiniciar", "seccionCostos", "seccionBalance"];
  adminOnlyIds.forEach((id) => {
    const elem = document.getElementById(id);
    if (elem) {
      elem.classList.toggle("hidden", !esAdmin);
    }
  });

  if (el.activeUserBadge) {
    el.activeUserBadge.textContent = state.user ? state.user.email : "Invitado";
  }
  if (el.activeRoleBadge) {
    el.activeRoleBadge.textContent = rol ? rol.toUpperCase() : "SIN ROL";
  }

  // Si entra domiciliario o cocina y existe una vista por defecto, priorizar su pestaña
  if (esDomi) {
    const tabDomi = document.querySelector('[data-section="reparto"], [data-view="reparto"]');
    if (tabDomi) tabDomi.click();
  } else if (esCocina) {
    const tabCocina = document.querySelector('[data-section="cocina"], [data-view="cocina"]');
    if (tabCocina) tabCocina.click();
  }
}

// =========================================================================
// AUTENTICACIÓN CON FIREBASE AUTH + LECTURA DE ROL EN REALTIME DB
// =========================================================================
async function obtenerRolUsuario(uid, emailFallback = "") {
  try {
    const snap = await get(ref(db, `usuarios/${uid}`));
    if (snap.exists()) {
      const data = snap.val();
      if (typeof data === "string") return normalizarRol(data);
      if (data && data.rol) return normalizarRol(data.rol);
    }
  } catch (err) {
    console.error("No se pudo leer usuarios/" + uid, err);
  }

  // Respaldo seguro por correo si aún no existiera o fallara lectura
  const correo = (emailFallback || "").toLowerCase();
  if (correo.startsWith("admin@")) return "admin";
  if (correo.startsWith("domi@")) return "domiciliario";
  return "cocina";
}

function iniciarSincronizacionDatos() {
  limpiarListenersDB();

  suscribirRuta("jornada", (data) => {
    if (data && typeof data === "object") {
      state.jornada = {
        ...state.jornada,
        ...data
      };
    }
    renderizarResumen();
  });

  suscribirRuta("pedidos", (data) => {
    state.pedidos = data && typeof data === "object" ? data : {};
    renderizarPedidos();
    renderizarResumen();
  });

  suscribirRuta("costos", (data) => {
    state.costos = data && typeof data === "object" ? data : {};
    renderizarCostos();
    renderizarResumen();
  });
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    state.user = null;
    state.rol = null;
    limpiarListenersDB();
    setLoginModalVisible(true);
    aplicarPermisosPorRol("cocina");
    return;
  }

  state.user = user;
  if (el.btnLoginSubmit) el.btnLoginSubmit.disabled = true;

  try {
    state.rol = await obtenerRolUsuario(user.uid, user.email);
    setLoginModalVisible(false);
    aplicarPermisosPorRol(state.rol);
    iniciarSincronizacionDatos();
    mostrarToast(`Sesión iniciada como ${user.email} (${state.rol}).`, "success");
  } catch (err) {
    console.error("Error cargando perfil:", err);
    mostrarToast("No fue posible verificar tu rol en la base de datos.", "error");
  } finally {
    if (el.btnLoginSubmit) el.btnLoginSubmit.disabled = false;
    if (el.loginPass) el.loginPass.value = "";
  }
});

if (el.loginForm) {
  el.loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const correo = (el.loginEmail?.value || "").trim().toLowerCase();
    const clave = el.loginPass?.value || "";

    if (!correo || !clave) {
      mostrarToast("Ingresa tu correo y contraseña.", "warning");
      return;
    }

    try {
      if (el.btnLoginSubmit) el.btnLoginSubmit.disabled = true;
      await signInWithEmailAndPassword(auth, correo, clave);
    } catch (error) {
      console.error("Error de login:", error.code);
      if (
        error.code === "auth/invalid-credential" ||
        error.code === "auth/user-not-found" ||
        error.code === "auth/wrong-password" ||
        error.code === "auth/invalid-email"
      ) {
        mostrarToast("Correo o clave incorrectos.", "error");
      } else {
        mostrarToast("No se pudo iniciar sesión. Intenta de nuevo.", "error");
      }
      if (el.btnLoginSubmit) el.btnLoginSubmit.disabled = false;
    }
  });
}

document.addEventListener("click", (e) => {
  if (e.target.closest('[data-action="request-logout"]')) {
    setLogoutModalVisible(true);
  }
});

if (el.btnCancelLogout) {
  el.btnCancelLogout.addEventListener("click", () => {
    setLogoutModalVisible(false);
  });
}

if (el.btnConfirmLogout) {
  el.btnConfirmLogout.addEventListener("click", async () => {
    try {
      await signOut(auth);
      setLogoutModalVisible(false);
      mostrarToast("Cerraste sesión correctamente.", "info");
    } catch (err) {
      console.error("Error al cerrar sesión:", err);
      mostrarToast("No se pudo cerrar sesión.", "error");
    }
  });
}

// =========================================================================
// OPERACIONES EN REALTIME DATABASE (PEDIDOS, COSTOS, JORNADA)
// Respetando reglas .validate:
// - pedidos/$pedidoId: id, cliente, totalPasteles (number), valor (number >= 0), estado
// - costos/$costoId: id, item, valor (number >= 0)
// =========================================================================
async function guardarPedido(pedidoData) {
  if (!state.user) {
    mostrarToast("Debes iniciar sesión primero.", "warning");
    return false;
  }

  const id = String(pedidoData.id || `PED-${Date.now()}`).trim();
  const cerdo = Math.max(0, Number(pedidoData.cerdo) || 0);
  const pollo = Math.max(0, Number(pedidoData.pollo) || 0);
  const mixto = Math.max(0, Number(pedidoData.mixto) || 0);
  const totalPasteles = Number(
    pedidoData.totalPasteles ?? cerdo + pollo + mixto
  );
  const valor = Math.max(0, Number(pedidoData.valor) || 0);
  const cliente = String(pedidoData.cliente || "Cliente sin nombre").trim();
  const estado = String(pedidoData.estado || "Pendiente").trim();

  const payload = {
    ...pedidoData,
    id,
    cliente,
    cerdo,
    pollo,
    mixto,
    totalPasteles,
    valor,
    estado,
    actualizadoPor: state.user.email,
    actualizadoEn: Date.now()
  };

  try {
    await set(ref(db, `pedidos/${id}`), payload);
    mostrarToast(`Pedido ${id} guardado.`, "success");
    return true;
  } catch (err) {
    console.error("Error guardando pedido:", err);
    mostrarToast("Error al guardar pedido. Revisa los datos.", "error");
    return false;
  }
}

async function actualizarEstadoPedido(pedidoId, nuevoEstado) {
  if (!state.user || !pedidoId) return;
  try {
    await update(ref(db, `pedidos/${pedidoId}`), {
      estado: String(nuevoEstado),
      actualizadoPor: state.user.email,
      actualizadoEn: Date.now()
    });
    mostrarToast(`Pedido ${pedidoId} → ${nuevoEstado}`, "success");
  } catch (err) {
    console.error("Error actualizando estado:", err);
    mostrarToast("No se pudo actualizar el estado del pedido.", "error");
  }
}

async function eliminarPedido(pedidoId) {
  if (state.rol !== "admin") {
    mostrarToast("Solo administración puede eliminar pedidos.", "warning");
    return;
  }
  try {
    await remove(ref(db, `pedidos/${pedidoId}`));
    mostrarToast(`Pedido ${pedidoId} eliminado.`, "info");
  } catch (err) {
    console.error("Error eliminando pedido:", err);
    mostrarToast("No se pudo eliminar el pedido.", "error");
  }
}

async function guardarCosto(costoData) {
  if (!state.user) {
    mostrarToast("Debes iniciar sesión primero.", "warning");
    return false;
  }
  if (state.rol !== "admin") {
    mostrarToast("Solo administración puede registrar costos.", "warning");
    return false;
  }

  const id = String(costoData.id || `COSTO-${Date.now()}`).trim();
  const item = String(costoData.item || "").trim();
  const valor = Math.max(0, Number(costoData.valor) || 0);

  if (!item) {
    mostrarToast("Escribe el nombre del costo.", "warning");
    return false;
  }

  const payload = {
    ...costoData,
    id,
    item,
    valor,
    registradoPor: state.user.email,
    registradoEn: Date.now()
  };

  try {
    await set(ref(db, `costos/${id}`), payload);
    mostrarToast(`Costo "${item}" guardado.`, "success");
    return true;
  } catch (err) {
    console.error("Error guardando costo:", err);
    mostrarToast("Error al guardar costo.", "error");
    return false;
  }
}

async function guardarJornada(nuevaJornada) {
  if (!state.user) return false;
  if (state.rol !== "admin") {
    mostrarToast("Solo administración puede modificar la jornada.", "warning");
    return false;
  }

  try {
    await set(ref(db, "jornada"), {
      ...state.jornada,
      ...nuevaJornada,
      actualizadoPor: state.user.email,
      actualizadoEn: Date.now()
    });
    mostrarToast("Jornada actualizada.", "success");
    return true;
  } catch (err) {
    console.error("Error guardando jornada:", err);
    mostrarToast("No se pudo guardar la jornada.", "error");
    return false;
  }
}

// =========================================================================
// RENDERIZADO BASE (PEDIDOS, COSTOS Y BALANCE)
// =========================================================================
function renderizarPedidos() {
  if (!el.ordersTableBody) return;
  const lista = Object.values(state.pedidos || {});

  if (lista.length === 0) {
    el.ordersTableBody.innerHTML = `
      <tr>
        <td colspan="7" class="px-4 py-6 text-center text-sm opacity-75">
          No hay pedidos registrados todavía.
        </td>
      </tr>
    `;
    return;
  }

  el.ordersTableBody.innerHTML = lista
    .map((p) => {
      const selectedClass = state.selectedOrderId === p.id ? "order-row--selected" : "";
      const estadoSlug = String(p.estado || "pendiente").toLowerCase();
      return `
        <tr data-order-id="${p.id}" class="${selectedClass} border-b border-[#284715]/50 hover:bg-white/5 cursor-pointer">
          <td class="px-3 py-2.5 font-mono text-xs font-bold">${p.id}</td>
          <td class="px-3 py-2.5 font-semibold">${p.cliente || "-"}</td>
          <td class="px-3 py-2.5 text-xs">${p.cerdo || 0}C · ${p.pollo || 0}P · ${p.mixto || 0}M (${p.totalPasteles || 0})</td>
          <td class="px-3 py-2.5 table-dir-cell text-xs" title="${p.direccion || ""}">${p.direccion || "-"}</td>
          <td class="px-3 py-2.5 font-bold">${formatoMoneda(p.valor)}</td>
          <td class="px-3 py-2.5">
            <span class="status-badge status-badge--${estadoSlug}">${p.estado || "Pendiente"}</span>
          </td>
          <td class="px-3 py-2.5 text-right">
            <button type="button" data-action="cycle-status" data-id="${p.id}" class="candelaria-btn-secondary px-2.5 py-1 rounded-lg text-xs font-bold">
              Cambiar estado
            </button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderizarCostos() {
  if (!el.costsTableBody) return;
  const lista = Object.values(state.costos || {});

  if (lista.length === 0) {
    el.costsTableBody.innerHTML = `
      <tr>
        <td colspan="3" class="px-4 py-6 text-center text-sm opacity-75">
          No hay costos registrados todavía.
        </td>
      </tr>
    `;
    return;
  }

  el.costsTableBody.innerHTML = lista
    .map((c) => `
      <tr class="border-b border-[#284715]/50">
        <td class="px-3 py-2.5 font-semibold">${c.item || "-"}</td>
        <td class="px-3 py-2.5 font-bold">${formatoMoneda(c.valor)}</td>
        <td class="px-3 py-2.5 text-right text-xs opacity-75">${c.id}</td>
      </tr>
    `)
    .join("");
}

function renderizarResumen() {
  const pedidosArr = Object.values(state.pedidos || {}).filter(
    (p) => String(p.estado || "").toLowerCase() !== "cancelado"
  );
  const costosArr = Object.values(state.costos || {});

  const totalVentas = pedidosArr.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
  const totalCostos = costosArr.reduce((acc, c) => acc + (Number(c.valor) || 0), 0);
  const totalPastelesVendidos = pedidosArr.reduce(
    (acc, p) => acc + (Number(p.totalPasteles) || 0),
    0
  );
  const balanceNeto = totalVentas - totalCostos;

  const setTexto = (id, texto) => {
    const nodo = document.getElementById(id);
    if (nodo) nodo.textContent = texto;
  };

  setTexto("kpiVentasTotal", formatoMoneda(totalVentas));
  setTexto("kpiCostosTotal", formatoMoneda(totalCostos));
  setTexto("kpiBalanceNeto", formatoMoneda(balanceNeto));
  setTexto("kpiPastelesVendidos", String(totalPastelesVendidos));
}

// Cambio rápido de estado de pedido desde la tabla
if (el.ordersTableBody) {
  el.ordersTableBody.addEventListener("click", (e) => {
    const fila = e.target.closest("tr[data-order-id]");
    if (fila) {
      state.selectedOrderId = fila.dataset.orderId;
      renderizarPedidos();
    }

    const btnEstado = e.target.closest('[data-action="cycle-status"]');
    if (btnEstado) {
      e.stopPropagation();
      const id = btnEstado.dataset.id;
      const pedido = state.pedidos[id];
      if (!pedido) return;

      const orden = ["Pendiente", "Reparto", "Entregado"];
      const idx = orden.indexOf(pedido.estado);
      const siguiente = orden[(idx + 1) % orden.length];
      actualizarEstadoPedido(id, siguiente);
    }
  });
}

// Exponer utilidades básicas por si necesitas llamarlas desde otros módulos
window.CentralCandess = {
  auth,
  db,
  state,
  guardarPedido,
  actualizarEstadoPedido,
  eliminarPedido,
  guardarCosto,
  guardarJornada,
  mostrarToast
};
