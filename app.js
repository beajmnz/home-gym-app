"use strict";

/*
 * The plan (exercises, week, safety rules, settings) and the log (sessions
 * done, weight, knee pain) live in a Google Sheet. A small Apps Script in
 * that sheet (apps-script/Code.gs) is the bridge: each person has their own
 * sheet and script, and opens the site with ?lista=<script address>.
 * Without that link the site shows the example plan (data/plan.json) and
 * keeps changes on this phone only.
 */

const STORE_LIST = "gym.lista.v1";
const STORE_DATA = "gym.datos.v1";
const STORE_PENDING = "gym.pendiente.v1";
const STORE_PREFS = "gym.prefs.v1";
const REFRESH_EVERY = 2 * 60 * 1000;
const PREP = 5;

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: this visit only */ }
  },
};

const prefs = Object.assign({
  lang: (navigator.language || "es").toLowerCase().startsWith("es") ? "es" : "en",
  sound: true,
}, store.get(STORE_PREFS, {}));
function savePrefs() { store.set(STORE_PREFS, prefs); }

let data = null;                          // what the app shows: the sheet, plus changes not yet saved
let pending = store.get(STORE_PENDING, []); // changes not yet saved in the sheet, in order
let listUrl = "";
let lastRefresh = 0;
let flushing = false;
let saveFailed = false;
let flushTimer;
const UI = { tab: "today", day: dayIdx(new Date()), edit: null, confirm: null, pain: null };
let P = null; // the session player

/* ---------- Texts ---------- */

const T = {
  es: {today: "Hoy", routine: "Rutina", progress: "Progreso", safety: "Seguridad",
    days: ["L","M","X","J","V","S","D"], dayNames: ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"],
    start: "Empezar sesión", markDone: "Marcar como hecho", done: "Hecho", undo: "Deshacer", about: "aprox.", min: "min",
    restDay: "Hoy toca descansar.", walkDay: "Sin temporizadores hoy. Márcalo cuando termines.",
    session: "Sesión del día", remember: "Recuerda", reps: "reps", perSide: "por lado", sets: "Series", repsL: "Repeticiones",
    hold: "Mantener (s)", restRep: "Descanso entre reps (s)", restSet: "Descanso entre series (s)",
    name: "Nombre del ejercicio", inCircuit: "Incluir en el circuito", perSideL: "Por lado (cada pierna o brazo)",
    edit: "Editar", close: "Cerrar", del: "Eliminar", delConfirm: "Confirmar eliminación", up: "Subir", down: "Bajar",
    add: "Añadir ejercicio", newEx: "Ejercicio nuevo", settings: "Ajustes", restEx: "Descanso entre ejercicios (s)", sound: "Sonidos del temporizador (en este móvil)",
    holdHint0: "0 = sin temporizador, se cuenta por repeticiones", exercises: "Ejercicios", play: "Iniciar",
    checkin: "Registro de hoy", weight: "Peso (kg)", pain: "Dolor", pain0: "0 sin dolor", pain10: "10 máximo", save: "Guardar", saved: "Guardado",
    thisWeek: "Esta semana", sessionsOf: (n) => `de ${n} días activos`, weightChart: "Peso", painChart: "Dolor", history: "Historial",
    noData: "Aún no hay registros. Guarda tu peso o tu dolor de hoy y aparecerán aquí.", need2: "Con dos registros o más verás aquí la evolución.",
    sessionDone: "sesión hecha", weekPlan: "Planificación semanal", rules: "Reglas de seguridad", noRules: "No hay reglas en la hoja.",
    pPrep: "Prepárate", pHold: "Mantén", pRest: "Descansa", pGo: "En marcha", pRepsDo: "Haz", setN: "Serie", repN: "Rep", next: "Siguiente",
    pause: "Pausa", resume: "Seguir", skip: "Saltar", back: "Atrás", setDone: "Serie hecha", sec: "segundos",
    finish: "Sesión completada", finishSub: "Buen trabajo. ¿Qué tal el dolor ahora?", exDone: "Ejercicio completado", quit: "Salir", limit: "Flexión máxima",
    weightBad: "Escribe un peso entre 20 y 300 kg, por ejemplo 72,5",
    sheet: "Tu hoja de Google", connected: "Conectada. Los cambios se guardan en la hoja y llegan a todos tus dispositivos.",
    openSheet: "Abrir la hoja", copyLink: "Copiar mi enlace", copied: "Enlace copiado.",
    example: "Estás viendo el plan de ejemplo y los cambios se guardan solo en este móvil. Para usar tu hoja, abre tu enlace o pégalo en Rutina → Tu hoja de Google.",
    pasteLabel: "¿Tienes el enlace de una hoja? Pégalo aquí:", connect: "Conectar", badLink: "No reconozco ese enlace. Pega el enlace completo, el que termina en /exec o el de la app con ?lista=.",
    linked: "Hoja conectada.", openFail: "No se pudo abrir tu hoja. Comprueba el enlace y que el script siga publicado.",
    saving: "Guardando…", offline: (n) => `Sin conexión: ${n} ${n === 1 ? "cambio se guardará" : "cambios se guardarán"} al volver la señal.`,
    sheetErr: "La hoja no aceptó un cambio: ", loadFail: "No se pudo cargar el plan. Comprueba la conexión y vuelve a abrir la página.",
    linkNote: "Quien tenga este enlace puede ver y cambiar tu hoja. Compártelo solo con quien quieras.", strength: "Circuito"},
  en: {today: "Today", routine: "Routine", progress: "Progress", safety: "Safety",
    days: ["M","T","W","T","F","S","S"], dayNames: ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],
    start: "Start session", markDone: "Mark as done", done: "Done", undo: "Undo", about: "about", min: "min",
    restDay: "Today is a rest day.", walkDay: "No timers today. Mark it when you finish.",
    session: "Today's session", remember: "Remember", reps: "reps", perSide: "per side", sets: "Sets", repsL: "Repetitions",
    hold: "Hold (s)", restRep: "Rest between reps (s)", restSet: "Rest between sets (s)",
    name: "Exercise name", inCircuit: "Include in the circuit", perSideL: "Per side (each leg or arm)",
    edit: "Edit", close: "Close", del: "Delete", delConfirm: "Confirm delete", up: "Move up", down: "Move down",
    add: "Add exercise", newEx: "New exercise", settings: "Settings", restEx: "Rest between exercises (s)", sound: "Timer sounds (on this phone)",
    holdHint0: "0 = no timer, counted by repetitions", exercises: "Exercises", play: "Start",
    checkin: "Today's check-in", weight: "Weight (kg)", pain: "Pain", pain0: "0 no pain", pain10: "10 worst", save: "Save", saved: "Saved",
    thisWeek: "This week", sessionsOf: (n) => `of ${n} active days`, weightChart: "Weight", painChart: "Pain", history: "History",
    noData: "No entries yet. Save today's weight or pain and they will appear here.", need2: "With two or more entries you will see the trend here.",
    sessionDone: "session done", weekPlan: "Weekly plan", rules: "Safety rules", noRules: "There are no rules in the sheet.",
    pPrep: "Get ready", pHold: "Hold", pRest: "Rest", pGo: "Keep going", pRepsDo: "Do", setN: "Set", repN: "Rep", next: "Next",
    pause: "Pause", resume: "Resume", skip: "Skip", back: "Back", setDone: "Set done", sec: "seconds",
    finish: "Session complete", finishSub: "Well done. How is the pain now?", exDone: "Exercise complete", quit: "Quit", limit: "Maximum bend",
    weightBad: "Enter a weight between 20 and 300 kg, for example 72.5",
    sheet: "Your Google Sheet", connected: "Connected. Changes are saved in the sheet and reach all your devices.",
    openSheet: "Open the sheet", copyLink: "Copy my link", copied: "Link copied.",
    example: "You are looking at the example plan and changes are saved on this phone only. To use your sheet, open your link or paste it in Routine → Your Google Sheet.",
    pasteLabel: "Have a sheet link? Paste it here:", connect: "Connect", badLink: "I don't recognise that link. Paste the whole link, the one ending in /exec or the app link with ?lista=.",
    linked: "Sheet connected.", openFail: "Couldn't open your sheet. Check the link and that the script is still deployed.",
    saving: "Saving…", offline: (n) => `Offline: ${n} ${n === 1 ? "change" : "changes"} will be saved when you're back online.`,
    sheetErr: "The sheet refused a change: ", loadFail: "Couldn't load the plan. Check your connection and open the page again.",
    linkNote: "Anyone with this link can see and change your sheet. Share it only with people you choose.", strength: "Circuit"},
};
function t(k) { return T[prefs.lang][k]; }
const $ = (id) => document.getElementById(id);
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]); }

/* ---------- Reading the plan ---------- */

function loc(obj, field) {
  if (prefs.lang === "en" && obj[field + "En"]) return obj[field + "En"];
  return obj[field] || "";
}
const exName = (ex) => loc(ex, "name") || t("newEx");
const exercises = () => data.exercises || [];
function findEx(id) { const k = String(id).toLowerCase(); return exercises().find((e) => String(e.id).toLowerCase() === k); }
function week() {
  const w = (data.week || []).slice(0, 7);
  while (w.length < 7) w.push({ plan: "", items: ["descanso"] });
  return w;
}
function dayInfo(i) {
  const w = week()[i];
  const tokens = (w.items || []).map((s) => String(s).trim().toLowerCase());
  const rest = tokens.some((s) => s === "descanso" || s === "rest");
  const items = [];
  tokens.forEach((tok) => {
    if (tok === "circuito" || tok === "circuit") exercises().forEach((e) => { if (e.circuit) items.push(e); });
    else { const e = findEx(tok); if (e) items.push(e); }
  });
  return { w, rest: rest && !items.length, items };
}
function activeDays() { let n = 0; for (let i = 0; i < 7; i++) if (!dayInfo(i).rest) n++; return n; }
function restEx() { const v = Number(data.settings && data.settings.restEx); return isNaN(v) ? 60 : v; }

/* ---------- Changes: applied here at once, sent to the sheet in order ---------- */

function applyOp(d, op) {
  if (op.action === "log") {
    const e = {};
    if (op.done) e.done = true;
    if (typeof op.weight === "number") e.weight = op.weight;
    if (typeof op.pain === "number") e.pain = op.pain;
    d.log = d.log || {};
    if (Object.keys(e).length) d.log[op.date] = e; else delete d.log[op.date];
  } else if (op.action === "exercise") {
    const ex = (d.exercises || []).find((e) => String(e.id).toLowerCase() === String(op.id).toLowerCase());
    if (ex) Object.assign(ex, op.fields);
  } else if (op.action === "add") {
    if (!(d.exercises || []).some((e) => e.id === op.id)) {
      d.exercises.push(Object.assign({ id: op.id, name: "", sets: 3, reps: 10, hold: 0, restRep: 0, restSet: 45, circuit: true, perSide: false, angle: 0 }, op.fields));
    }
  } else if (op.action === "delete") {
    d.exercises = (d.exercises || []).filter((e) => String(e.id).toLowerCase() !== String(op.id).toLowerCase());
  } else if (op.action === "order") {
    const pos = {}; op.ids.forEach((id, i) => { pos[String(id).toLowerCase()] = i; });
    d.exercises = (d.exercises || []).map((e, i) => ({ e, i })).sort((a, b) => {
      const pa = pos[String(a.e.id).toLowerCase()], pb = pos[String(b.e.id).toLowerCase()];
      return (pa === undefined ? 1e6 + a.i : pa) - (pb === undefined ? 1e6 + b.i : pb);
    }).map((x) => x.e);
  } else if (op.action === "setting") {
    d.settings = d.settings || {};
    d.settings[op.key] = op.value;
  }
}

function sameTarget(a, b) {
  if (a.action !== b.action) return false;
  if (a.action === "log") return a.date === b.date;
  if (a.action === "exercise") return a.id === b.id;
  if (a.action === "setting") return a.key === b.key;
  return a.action === "order";
}

function change(op) {
  applyOp(data, op);
  store.set(STORE_DATA, data);
  if (!listUrl) return;
  const last = pending[pending.length - 1];
  if (last && !(flushing && pending.length === 1) && sameTarget(last, op)) {
    if (op.action === "exercise") last.fields = Object.assign({}, last.fields, op.fields);
    else pending[pending.length - 1] = op;
  } else pending.push(op);
  store.set(STORE_PENDING, pending);
  queueFlush();
}

/* ---------- Talking to the sheet ---------- */

function showSyncState() {
  const el = $("sync");
  const n = pending.length;
  if (!listUrl || !n) { el.hidden = true; return; }
  el.textContent = navigator.onLine === false || saveFailed ? t("offline")(n) : t("saving");
  el.hidden = false;
}

async function fetchList() {
  const res = await fetch(listUrl, { redirect: "follow" });
  const body = await res.json();
  if (!body.ok) throw new Error(body.error || "");
  return body;
}

async function refresh({ force = false } = {}) {
  if (!listUrl) return;
  if (!force && Date.now() - lastRefresh < REFRESH_EVERY) return;
  if (P || UI.edit) return; // don't swap the plan under a running session or an open editor
  lastRefresh = Date.now();
  try {
    const body = await fetchList();
    if (P || UI.edit) { lastRefresh = 0; return; }
    const fresh = { settings: body.settings || {}, exercises: body.exercises || [], week: body.week || [], rules: body.rules || [], log: body.log || {}, sheetUrl: body.sheetUrl || "" };
    pending.forEach((op) => applyOp(fresh, op));
    data = fresh;
    store.set(STORE_DATA, data);
    render();
  } catch (e) {
    if (navigator.onLine !== false && !(data && data.sheetUrl)) toast(t("openFail"), 4000);
  }
}

async function flush() {
  if (!listUrl || flushing || !pending.length) { showSyncState(); return; }
  flushing = true;
  showSyncState();
  try {
    while (pending.length) {
      const op = pending[0];
      const res = await fetch(listUrl, {
        method: "POST",
        // Plain text keeps the browser from sending a pre-check that Apps Script can't answer.
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(op),
      });
      const body = await res.json();
      if (!body.ok) toast(t("sheetErr") + (body.error || ""), 4000); // the sheet refused it: drop it, don't retry forever
      pending.shift();
      store.set(STORE_PENDING, pending);
    }
    saveFailed = false;
  } catch {
    saveFailed = true; // no signal or a Google hiccup: try again later
  }
  flushing = false;
  showSyncState();
  if (pending.length) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 30000); }
}

function queueFlush() {
  showSyncState();
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 800);
}

/* ---------- Connecting a sheet ---------- */

function validListUrl(text) {
  try {
    const u = new URL(String(text).trim());
    const fromGoogle = u.protocol === "https:" && u.hostname === "script.google.com" && u.pathname.endsWith("/exec");
    return (fromGoogle || u.hostname === "localhost" || u.hostname === "127.0.0.1") ? u.href : "";
  } catch { return ""; }
}
function listFrom(text) {
  try { const nested = new URL(String(text).trim()).searchParams.get("lista"); if (nested) return validListUrl(nested); }
  catch { /* not a link */ }
  return validListUrl(text);
}
function myLink() { return `${location.origin}${location.pathname}?lista=${encodeURIComponent(listUrl)}`; }
function connect(url) {
  if (url !== listUrl && store.get(STORE_LIST, "") !== url) { pending = []; store.set(STORE_PENDING, pending); }
  listUrl = url;
  store.set(STORE_LIST, url);
  // Keep the sheet in the address, so a Home Screen icon added now opens it.
  // iPhone icons don't share Safari's storage, so they need the link itself.
  try { history.replaceState(null, "", myLink()); } catch { /* not important */ }
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t("copied")); }
  catch {
    const out = $("link-out");
    if (out) { out.hidden = false; out.value = text; out.select(); }
  }
}

/* ---------- Helpers ---------- */

function dayIdx(d) { return (d.getDay() + 6) % 7; }
function key(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
function todayKey() { return key(new Date()); }
function weekKeys() { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - dayIdx(d)); const a = []; for (let i = 0; i < 7; i++) { a.push(key(d)); d.setDate(d.getDate() + 1); } return a; }
function fmtDur(s) { if (s < 90) return s + " s"; if (s % 60 === 0) return (s / 60) + " min"; return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2) + " min"; }
function clock(s) { if (s < 60) return String(s); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
function fmtNum(n) { return prefs.lang === "es" ? String(n).replace(".", ",") : String(n); }
function dose(ex) {
  if (ex.hold > 0) { const p = []; if (ex.sets > 1) p.push(ex.sets); if (ex.reps > 1) p.push(ex.reps); p.push(fmtDur(ex.hold)); return p.join(" × "); }
  return ex.sets + " × " + ex.reps + " " + t("reps") + (ex.perSide ? " " + t("perSide") : "");
}
function clamp(n, a, b) { n = Math.round(+n); if (isNaN(n)) n = a; return Math.min(b, Math.max(a, n)); }
function gauge(deg) {
  const r = deg * Math.PI / 180, x = 50 + 38 * Math.sin(r), y = 50 + 38 * Math.cos(r), ax = 50 + 22 * Math.sin(r), ay = 50 + 22 * Math.cos(r);
  return `<svg class="gauge" viewBox="0 0 100 100" aria-hidden="true"><line class="g-ref" x1="50" y1="50" x2="50" y2="92"/><line class="g-bone" x1="50" y1="8" x2="50" y2="50"/><line class="g-bone" x1="50" y1="50" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><path class="g-arc" d="M50 72 A22 22 0 0 0 ${ax.toFixed(1)} ${ay.toFixed(1)}"/><circle class="g-joint" cx="50" cy="50" r="6"/></svg>`;
}
function toast(msg, ms) { const el = $("toast"); el.textContent = msg; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms || 1800); }

function buildSteps(items) {
  const st = [];
  items.forEach((ex, i) => {
    const timed = ex.hold > 0;
    if (timed) st.push({ t: "prep", dur: PREP, ex, i, set: 1, rep: 1 });
    for (let s = 1; s <= ex.sets; s++) {
      if (timed) {
        for (let r = 1; r <= ex.reps; r++) {
          st.push({ t: "hold", dur: ex.hold, ex, i, set: s, rep: r });
          if (r < ex.reps && ex.restRep > 0) st.push({ t: "rest", dur: ex.restRep, ex, i, set: s, rep: r });
        }
      } else st.push({ t: "reps", ex, i, set: s });
      if (s < ex.sets && ex.restSet > 0) st.push({ t: "restSet", dur: ex.restSet, ex, i, set: s });
    }
    if (i < items.length - 1 && restEx() > 0) st.push({ t: "restEx", dur: restEx(), ex, i, nextEx: items[i + 1] });
  });
  return st;
}
function estMin(items) { let s = 0; buildSteps(items).forEach((x) => { s += x.t === "reps" ? x.ex.reps * (x.ex.perSide ? 7 : 3.5) : x.dur; }); return Math.max(1, Math.round(s / 60)); }

/* ---------- Views ---------- */

const ICONS = {
  today: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/>',
  routine: '<path d="M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10"/>',
  progress: '<path d="M4 19h16M5 15l4-4 4 3 6-7"/>',
  safety: '<path d="M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6z"/><path d="M12 8v5M12 16.5v.01"/>',
};
function renderChrome() {
  document.documentElement.lang = prefs.lang;
  const s = data.settings || {};
  const name = s.name || "Home Gym";
  $("brand-name").textContent = name;
  document.title = name;
  $("tagline").textContent = prefs.lang === "en" ? (s.subtitleEn || s.subtitle || "") : (s.subtitle || "");
  $("lang-es").setAttribute("aria-pressed", prefs.lang === "es");
  $("lang-en").setAttribute("aria-pressed", prefs.lang === "en");
  $("tabs").innerHTML = ["today", "routine", "progress", "safety"].map((k) =>
    `<button type="button" data-act="tab" data-v="${k}"${UI.tab === k ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>${t(k)}</button>`).join("");
}
function render() {
  if (!data) return;
  renderChrome();
  $("view").innerHTML = ({ today: viewToday, routine: viewRoutine, progress: viewProgress, safety: viewSafety })[UI.tab]();
  showSyncState();
}
function weekStrip() {
  const keys = weekKeys(), ti = dayIdx(new Date()), log = data.log || {};
  return '<div class="week">' + week().map((w, i) => {
    const info = dayInfo(i);
    const circuit = (w.items || []).some((s) => /^(circuito|circuit)$/i.test(String(s).trim()));
    const c = "day" + (circuit ? " strength" : "") + (log[keys[i]] && log[keys[i]].done ? " done" : "") + (i === ti ? " today" : "") + (i === UI.day ? " sel" : "");
    return `<button type="button" class="${c}" data-act="day" data-v="${i}" aria-label="${t("dayNames")[i]}${info.rest ? "" : ""}" aria-pressed="${i === UI.day}">${t("days")[i]}<span class="dot"></span></button>`;
  }).join("") + "</div>";
}
function itemRow(ex, n) {
  return `<div class="item"><span class="num">${n}</span><div class="txt"><div class="nm">${esc(exName(ex))}</div><div class="meta">${esc(loc(ex, "equip"))}</div></div><span class="dose">${esc(dose(ex))}</span></div>`;
}
function ruleHtml(r) {
  return `<div class="rule ${r.kind === "caution" ? "caution" : ""}">${r.angle ? gauge(r.angle) : ""}<div class="txt"><b>${esc(loc(r, "title"))}</b><p>${esc(loc(r, "text"))}</p></div></div>`;
}
function viewToday() {
  const { w, rest, items } = dayInfo(UI.day);
  const isToday = UI.day === dayIdx(new Date()), e = (data.log || {})[todayKey()] || {};
  let h = "";
  if (!listUrl) h += `<p class="notice">${esc(t("example"))}</p>`;
  h += weekStrip();
  h += `<section class="card"><div class="h2">${t("dayNames")[UI.day]}</div><h1 class="title">${esc(loc(w, "plan") || (rest ? t("restDay") : ""))}</h1>`;
  const note = loc(w, "note");
  if (note) h += `<p class="sub">${esc(note)}</p>`;
  else if (rest) h += `<p class="sub">${t("restDay")}</p>`;
  else if (!items.length) h += `<p class="sub">${t("walkDay")}</p>`;
  if (items.length) {
    h += `<p class="sub">${items.length} ${t("exercises").toLowerCase()} · ${t("about")} ${estMin(items)} ${t("min")}</p>`;
    h += `<button type="button" class="btn" data-act="start">${t("start")}</button>`;
  }
  if (!rest && isToday) {
    h += e.done
      ? `<div class="row"><span class="btn ok small grow" style="text-align:center">✓ ${t("done")}</span><button type="button" class="btn ghost small" data-act="undone">${t("undo")}</button></div>`
      : `<button type="button" class="btn ghost" data-act="markdone">${t("markDone")}</button>`;
  }
  h += "</section>";
  if (items.length) h += `<section class="card"><div class="h2">${t("session")}</div><div class="list">${items.map((x, i) => itemRow(x, i + 1)).join("")}</div></section>`;
  const rules = (data.rules || []).filter((r) => r.today);
  if (rules.length) h += `<section class="card"><div class="h2">${t("remember")}</div>${rules.map(ruleHtml).join("")}</section>`;
  return h;
}
function stepper(id, field, label, val, hint) {
  const fid = "f-" + id + "-" + field;
  return `<div class="field"><label for="${fid}">${label}</label><div class="step"><button type="button" data-act="dec" data-for="${fid}" aria-label="−">−</button><input id="${fid}" type="number" inputmode="numeric" data-ex="${esc(id)}" data-field="${field}" value="${val}"><button type="button" data-act="inc" data-for="${fid}" aria-label="+">+</button></div><div class="hint" id="${fid}-h">${hint || ""}</div></div>`;
}
function holdHint(v) { return v > 0 ? (v >= 90 ? "= " + fmtDur(v) : "") : t("holdHint0"); }
function editor(ex) {
  const id = esc(ex.id), nameField = prefs.lang === "en" ? "nameEn" : "name";
  let h = '<div class="fields">';
  h += `<div class="field wide"><label for="f-${id}-name">${t("name")}</label><input id="f-${id}-name" type="text" maxlength="60" data-ex="${id}" data-field="${nameField}" value="${esc(ex[nameField] || "")}" placeholder="${esc(exName(ex))}"></div>`;
  h += stepper(ex.id, "sets", t("sets"), ex.sets) + stepper(ex.id, "reps", t("repsL"), ex.reps);
  h += stepper(ex.id, "hold", t("hold"), ex.hold, holdHint(ex.hold)) + stepper(ex.id, "restRep", t("restRep"), ex.restRep);
  h += stepper(ex.id, "restSet", t("restSet"), ex.restSet);
  h += "</div>";
  h += `<label class="check"><input type="checkbox" id="f-${id}-circuit" data-ex="${id}" data-field="circuit"${ex.circuit ? " checked" : ""}>${t("inCircuit")}</label>`;
  h += `<label class="check"><input type="checkbox" id="f-${id}-perSide" data-ex="${id}" data-field="perSide"${ex.perSide ? " checked" : ""}>${t("perSideL")}</label>`;
  const cue = loc(ex, "cue");
  if (cue) h += `<p class="note">${esc(cue)}</p>`;
  h += `<div class="row"><button type="button" class="btn ghost small" data-act="move" data-v="-1" data-id="${id}">↑ ${t("up")}</button><button type="button" class="btn ghost small" data-act="move" data-v="1" data-id="${id}">↓ ${t("down")}</button>`;
  h += `<button type="button" class="btn danger small" data-act="del" data-id="${id}">${UI.confirm === "del-" + ex.id ? t("delConfirm") : t("del")}</button>`;
  h += `<button type="button" class="btn small grow" data-act="edit" data-v="">${t("close")}</button></div>`;
  return h;
}
function sheetCard() {
  let h = `<section class="card"><div class="h2">${t("sheet")}</div>`;
  if (listUrl) {
    h += `<p class="sub"><span class="ok-dot"></span>${t("connected")}</p><div class="row">`;
    if (data.sheetUrl) h += `<a class="btn ghost small grow" href="${esc(data.sheetUrl)}" target="_blank" rel="noopener">${t("openSheet")}</a>`;
    h += `<button type="button" class="btn ghost small grow" data-act="copylink">${t("copyLink")}</button></div>`;
    h += `<p class="note">${t("linkNote")}</p><div class="field"><textarea id="link-out" rows="3" readonly hidden aria-label="${t("copyLink")}"></textarea></div>`;
  } else {
    h += `<p class="notice">${esc(t("example"))}</p>`;
  }
  h += `<div class="field"><label for="paste">${t("pasteLabel")}</label><textarea id="paste" rows="2" placeholder="https://script.google.com/…/exec"></textarea></div><button type="button" class="btn small" data-act="connect">${t("connect")}</button></section>`;
  return h;
}
function viewRoutine() {
  let h = `<div class="h2">${t("exercises")}</div>`;
  exercises().forEach((ex, i) => {
    const open = UI.edit === ex.id;
    const meta = [loc(ex, "target"), loc(ex, "equip")].filter(Boolean).join(" · ");
    h += `<section class="card"><div class="item"><span class="num">${i + 1}</span><div class="txt"><div class="nm">${esc(exName(ex))}</div><div class="meta">${esc(meta)}${ex.circuit ? "" : ' <span class="tag">' + (prefs.lang === "es" ? "fuera del circuito" : "not in circuit") + "</span>"}</div></div><span class="dose">${esc(dose(ex))}</span></div>`;
    if (open) h += editor(ex);
    else h += `<div class="row"><button type="button" class="btn ghost small grow" data-act="edit" data-v="${esc(ex.id)}">${t("edit")}</button><button type="button" class="btn small grow" data-act="play1" data-v="${esc(ex.id)}">▶ ${t("play")}</button></div>`;
    h += "</section>";
  });
  h += `<button type="button" class="btn ghost" data-act="add">+ ${t("add")}</button>`;
  h += `<section class="card"><div class="h2">${t("settings")}</div><div class="fields">${stepper("_", "restEx", t("restEx"), restEx())}</div><label class="check"><input type="checkbox" id="f-sound" data-field="sound"${prefs.sound ? " checked" : ""}>${t("sound")}</label></section>`;
  h += sheetCard();
  return h;
}
function spark(pts, color) {
  const W = 320, H = 96, pl = 6, pr = 10, pt = 10, pb = 10, vals = pts.map((p) => p.v);
  let mn = Math.min(...vals), mx = Math.max(...vals);
  if (mx === mn) { mx += 1; mn -= 1; }
  const xy = pts.map((p, i) => [pl + (W - pl - pr) * i / (pts.length - 1), pt + (H - pt - pb) * (1 - (p.v - mn) / (mx - mn))]);
  const line = xy.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" "), last = xy[xy.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" role="img"><line x1="${pl}" y1="${pt}" x2="${W - pr}" y2="${pt}" stroke="var(--line)" stroke-width="1" fill="none"/><line x1="${pl}" y1="${H - pb}" x2="${W - pr}" y2="${H - pb}" stroke="var(--line)" stroke-width="1" fill="none"/><polygon points="${pl},${H - pb} ${line} ${W - pr},${H - pb}" fill="${color}" opacity=".12"/><polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4.5" fill="${color}"/></svg>`;
}
function shortDate(k) { const p = k.split("-"); return (+p[2]) + "/" + (+p[1]); }
function chartCard(title, field, unit, color) {
  const log = data.log || {};
  const pts = Object.keys(log).sort().filter((k) => typeof log[k][field] === "number").slice(-30).map((k) => ({ k, v: log[k][field] }));
  let h = `<section class="card chart"><div class="row"><div class="h2 grow">${title}</div>${pts.length ? `<span class="dose">${fmtNum(pts[pts.length - 1].v)}${unit}</span>` : ""}</div>`;
  if (pts.length < 2) h += `<p class="empty">${t("need2")}</p>`;
  else {
    const vals = pts.map((p) => p.v);
    h += spark(pts, color) + `<div class="axis"><span>${shortDate(pts[0].k)}</span><span>min ${fmtNum(Math.min(...vals))}${unit} · max ${fmtNum(Math.max(...vals))}${unit}</span><span>${shortDate(pts[pts.length - 1].k)}</span></div>`;
  }
  return h + "</section>";
}
function painChips(sel, act) {
  let h = '<div class="chips">';
  for (let i = 0; i <= 10; i++) h += `<button type="button" data-act="${act}" data-v="${i}" aria-pressed="${sel === i}">${i}</button>`;
  return h + `</div><div class="scale"><span>${t("pain0")}</span><span>${t("pain10")}</span></div>`;
}
function viewProgress() {
  const log = data.log || {}, e = log[todayKey()] || {}, n = weekKeys().filter((k) => log[k] && log[k].done).length;
  let h = "";
  h += `<section class="card"><div class="h2">${t("thisWeek")}</div><div class="row" style="align-items:baseline"><span class="stat">${n}</span><span class="sub">${t("sessionsOf")(activeDays())}</span></div></section>`;
  h += `<section class="card"><div class="h2">${t("checkin")}</div><div class="field"><label for="f-weight">${t("weight")}</label><input id="f-weight" type="text" inputmode="decimal" autocomplete="off" placeholder="${prefs.lang === "es" ? "72,5" : "72.5"}" value="${typeof e.weight === "number" ? fmtNum(e.weight) : ""}"></div><div class="field"><label>${t("pain")}</label>${painChips(UI.pain != null ? UI.pain : (typeof e.pain === "number" ? e.pain : null), "pain")}</div><button type="button" class="btn" data-act="savecheck">${t("save")}</button></section>`;
  h += chartCard(t("weightChart"), "weight", " kg", "var(--accent)") + chartCard(t("painChart"), "pain", "", "var(--warn)");
  const keys = Object.keys(log).sort().reverse().slice(0, 21);
  h += `<section class="card"><div class="h2">${t("history")}</div>`;
  if (!keys.length) h += `<p class="empty">${t("noData")}</p>`;
  else h += '<div class="list">' + keys.map((k) => {
    const x = log[k], m = [];
    if (x.done) m.push("✓ " + t("sessionDone"));
    if (typeof x.weight === "number") m.push(fmtNum(x.weight) + " kg");
    if (typeof x.pain === "number") m.push(t("pain").toLowerCase() + " " + x.pain + "/10");
    return `<div class="item"><div class="txt"><div class="nm">${shortDate(k)}/${k.slice(0, 4)}</div><div class="meta">${esc(m.join(" · "))}</div></div><button type="button" class="icon" data-act="dellog" data-v="${k}" aria-label="${t("del")} ${k}">${UI.confirm === "log-" + k ? "✓" : "×"}</button></div>`;
  }).join("") + "</div>";
  return h + "</section>";
}
function viewSafety() {
  const rules = data.rules || [];
  let h = `<div class="h2">${t("rules")}</div><section class="card">${rules.length ? rules.map(ruleHtml).join("") : `<p class="empty">${t("noRules")}</p>`}</section>`;
  h += `<div class="h2">${t("weekPlan")}</div><section class="card"><div class="list">` + week().map((w, i) => {
    const circuit = (w.items || []).some((s) => /^(circuito|circuit)$/i.test(String(s).trim()));
    return `<div class="item"><div class="txt"><div class="nm">${t("dayNames")[i]}</div><div class="meta">${esc(loc(w, "plan"))}</div></div>${circuit ? `<span class="tag">${t("strength")}</span>` : ""}</div>`;
  }).join("") + "</div></section>";
  return h;
}

/* ---------- Player ---------- */

let actx = null, wake = null, ticker = null;
function beep(f, d) {
  if (!prefs.sound || !actx) return;
  try {
    const o = actx.createOscillator(), g = actx.createGain(), n = actx.currentTime;
    o.frequency.value = f; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.0001, n); g.gain.exponentialRampToValueAtTime(0.5, n + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, n + d);
    o.start(n); o.stop(n + d + 0.02);
  } catch { /* no sound */ }
}
function lockScreen() { try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then((w) => { wake = w; }, () => {}); } catch { /* not supported */ } }
function startPlayer(items, whole) {
  if (!items.length) return;
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { actx = actx || new AC(); if (actx.state === "suspended") actx.resume(); } } catch { /* no sound */ }
  lockScreen();
  P = { steps: buildSteps(items), i: 0, paused: false, whole, n: items.length };
  const el = $("player");
  el.innerHTML = `<div class="in"><div class="p-top"><button type="button" class="icon" data-act="quit" aria-label="${t("quit")}">×</button><div class="p-bar"><i id="p-bar"></i></div><span class="sub" id="p-idx"></span></div><div><div class="p-name" id="p-name"></div><div class="sub" id="p-eq"></div></div><div class="p-count" id="p-count"></div><div class="ringwrap" id="p-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="54"/><circle class="arc" id="p-arc" cx="60" cy="60" r="54" stroke-dasharray="339.3" stroke-dashoffset="0"/></svg><div class="ringmid"><div class="phase" id="p-phase"></div><div class="digits" id="p-digits"></div><div class="unit" id="p-unit"></div></div></div><div id="p-limit"></div><p class="p-cue" id="p-cue"></p><div class="p-ctrl"><button type="button" class="btn ghost" data-act="pback">${t("back")}</button><button type="button" class="btn" id="p-main" data-act="pmain"></button><button type="button" class="btn ghost" data-act="pskip">${t("skip")}</button></div></div>`;
  el.hidden = false;
  enter(0);
  clearInterval(ticker); ticker = setInterval(tick, 100);
}
function enter(i) {
  if (i >= P.steps.length) { finish(); return; }
  if (i < 0) i = 0;
  P.i = i; P.paused = false; P.last = null;
  const st = P.steps[i], ex = st.ex, timed = st.t !== "reps", shown = st.t === "restEx" ? st.nextEx : ex;
  if (timed) P.deadline = Date.now() + st.dur * 1000;
  $("p-bar").style.width = (100 * i / P.steps.length) + "%";
  $("p-idx").textContent = (st.i + 1) + "/" + P.n;
  $("p-name").textContent = (st.t === "restEx" ? t("next") + ": " : "") + exName(shown);
  $("p-eq").textContent = loc(shown, "equip");
  let c = "";
  if (st.t !== "restEx") {
    if (ex.sets > 1) c += `<span>${t("setN")} ${st.t === "restSet" ? st.set + 1 : st.set}/${ex.sets}</span>`;
    if (ex.hold > 0 && ex.reps > 1 && st.t !== "restSet" && st.t !== "prep") c += `<span>${t("repN")} ${st.t === "rest" ? st.rep + 1 : st.rep}/${ex.reps}</span>`;
  }
  $("p-count").innerHTML = c;
  $("p-ring").className = "ringwrap" + (st.t === "prep" ? " prep" : (st.t === "hold" || st.t === "reps") ? "" : " rest");
  $("p-phase").textContent = st.t === "prep" ? t("pPrep") : st.t === "hold" ? (st.dur >= 120 ? t("pGo") : t("pHold")) : st.t === "reps" ? t("pRepsDo") : t("pRest");
  $("p-digits").className = "digits" + (timed && st.dur >= 60 ? " long" : "");
  if (!timed) { $("p-digits").textContent = ex.reps; $("p-unit").textContent = t("reps") + (ex.perSide ? " " + t("perSide") : ""); $("p-arc").style.strokeDashoffset = 0; }
  else $("p-unit").textContent = st.dur < 60 ? t("sec") : "";
  $("p-limit").innerHTML = shown.angle ? `<div class="p-limit">${gauge(shown.angle)}<span>${t("limit")}: ${shown.angle}°</span></div>` : "";
  $("p-cue").textContent = loc(shown, "cue");
  $("p-main").textContent = timed ? t("pause") : t("setDone");
  beep(st.t === "hold" ? 880 : st.t === "reps" ? 660 : st.t === "prep" ? 520 : 440, st.t === "prep" ? 0.12 : 0.3);
  tick();
}
function tick() {
  if (!P || P.finished || P.paused) return;
  const st = P.steps[P.i]; if (st.t === "reps") return;
  const rem = (P.deadline - Date.now()) / 1000;
  if (rem <= 0) { enter(P.i + 1); return; }
  const sec = Math.ceil(rem);
  if (sec !== P.last) { P.last = sec; $("p-digits").textContent = clock(sec); if (sec <= 3 && st.dur > 3) beep(600, 0.08); }
  $("p-arc").style.strokeDashoffset = (339.3 * (1 - rem / st.dur)).toFixed(1);
}
function logEntry(k) { return Object.assign({}, (data.log || {})[k]); }
function saveLog(k, e) { change({ action: "log", date: k, done: !!e.done, weight: typeof e.weight === "number" ? e.weight : null, pain: typeof e.pain === "number" ? e.pain : null }); }
function finish() {
  P.finished = true; clearInterval(ticker);
  beep(660, 0.15); setTimeout(() => beep(880, 0.15), 180); setTimeout(() => beep(1100, 0.35), 360);
  if (P.whole) { const k = todayKey(), e = logEntry(k); e.done = true; saveLog(k, e); }
  const e = logEntry(todayKey());
  $("player").innerHTML = `<div class="in" style="justify-content:center"><div class="h2">${P.whole ? t("dayNames")[dayIdx(new Date())] : ""}</div><h1 class="title">${P.whole ? t("finish") : t("exDone")}</h1>${P.whole ? `<p class="sub">${t("finishSub")}</p><div class="field"><label>${t("pain")}</label>${painChips(typeof e.pain === "number" ? e.pain : null, "painfin")}</div>` : ""}<button type="button" class="btn" data-act="quit">${t("close")}</button></div>`;
}
function quitPlayer() {
  clearInterval(ticker); P = null; $("player").hidden = true; $("player").innerHTML = "";
  try { if (wake) { wake.release(); wake = null; } } catch { /* fine */ }
  render();
}

/* ---------- Events ---------- */

const LIMITS = { sets: [1, 20], reps: [1, 100], hold: [0, 7200], restRep: [0, 600], restSet: [0, 600] };
function applyField(inp) {
  const f = inp.dataset.field, id = inp.dataset.ex;
  if (f === "sound") { prefs.sound = inp.checked; savePrefs(); return; }
  if (id === "_" && f === "restEx") { const v = clamp(inp.value, 0, 600); inp.value = v; change({ action: "setting", key: "restEx", value: v }); return; }
  const ex = findEx(id); if (!ex) return;
  const fields = {};
  if (f === "name" || f === "nameEn") fields[f] = inp.value.trim().slice(0, 60);
  else if (f === "circuit" || f === "perSide") fields[f] = inp.checked;
  else {
    fields[f] = clamp(inp.value, LIMITS[f][0], LIMITS[f][1]); inp.value = fields[f];
    if (f === "hold") { const hh = $(inp.id + "-h"); if (hh) hh.textContent = holdHint(fields[f]); }
  }
  change({ action: "exercise", id: ex.id, fields });
}
document.addEventListener("change", (ev) => { const el = ev.target; if (el.dataset && el.dataset.field) applyField(el); });
document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-act]"); if (!el) return;
  const a = el.dataset.act, v = el.dataset.v;
  if (a !== "del" && a !== "dellog") UI.confirm = null;
  switch (a) {
    case "lang": prefs.lang = v; savePrefs(); if (P) quitPlayer(); else render(); break;
    case "tab": UI.tab = v; UI.edit = null; UI.pain = null; render(); window.scrollTo(0, 0); refresh(); break;
    case "day": UI.day = +v; render(); break;
    case "start": startPlayer(dayInfo(UI.day).items, true); break;
    case "play1": { const ex = findEx(v); if (ex) startPlayer([ex], false); break; }
    case "markdone": { const k = todayKey(), e = logEntry(k); e.done = true; saveLog(k, e); render(); break; }
    case "undone": { const k = todayKey(), e = logEntry(k); e.done = false; saveLog(k, e); render(); break; }
    case "edit": UI.edit = v || null; render(); if (!v) refresh(); break;
    case "inc": case "dec": {
      const inp = $(el.dataset.for);
      if (inp) { const big = /^(hold|restSet|restEx)$/.test(inp.dataset.field) ? 5 : 1; inp.value = (+inp.value || 0) + (a === "inc" ? big : -big); applyField(inp); }
      break;
    }
    case "move": {
      const list = exercises(), i = list.findIndex((e) => e.id === el.dataset.id), j = i + (+v);
      if (i >= 0 && j >= 0 && j < list.length) { const ids = list.map((e) => e.id); ids.splice(j, 0, ids.splice(i, 1)[0]); change({ action: "order", ids }); render(); }
      break;
    }
    case "del":
      if (UI.confirm === "del-" + el.dataset.id) { change({ action: "delete", id: el.dataset.id }); UI.edit = null; UI.confirm = null; }
      else UI.confirm = "del-" + el.dataset.id;
      render(); break;
    case "add": {
      const id = "c" + Date.now().toString(36);
      const fields = { name: t("newEx"), sets: 3, reps: 10, hold: 0, restRep: 0, restSet: 45, circuit: true, perSide: false };
      change({ action: "add", id, fields });
      UI.edit = id; render();
      const f = $("f-" + id + "-name"); if (f) { f.scrollIntoView({ block: "center" }); f.select(); }
      break;
    }
    case "pain": UI.pain = +v; [...el.parentNode.children].forEach((b) => b.setAttribute("aria-pressed", b === el)); break;
    case "painfin": { const k = todayKey(), e = logEntry(k); e.pain = +v; saveLog(k, e); [...el.parentNode.children].forEach((b) => b.setAttribute("aria-pressed", b === el)); toast(t("saved")); break; }
    case "savecheck": {
      const k = todayKey(), raw = String($("f-weight").value).trim().replace(/\s/g, "").replace(",", ".");
      const w = /^\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : NaN;
      if (raw !== "" && (isNaN(w) || w < 20 || w > 300)) { toast(t("weightBad"), 3000); $("f-weight").focus(); break; }
      const e = logEntry(k);
      if (!isNaN(w)) e.weight = Math.round(w * 10) / 10; else delete e.weight;
      if (UI.pain != null) e.pain = UI.pain;
      saveLog(k, e); toast(t("saved")); UI.pain = null; render(); break;
    }
    case "dellog":
      if (UI.confirm === "log-" + v) { change({ action: "log", date: v, done: false, weight: null, pain: null }); UI.confirm = null; }
      else UI.confirm = "log-" + v;
      render(); break;
    case "copylink": copyText(myLink()); break;
    case "connect": {
      const url = listFrom($("paste").value);
      if (!url) { toast(t("badLink"), 4000); break; }
      connect(url); toast(t("linked"));
      refresh({ force: true }).then(flush); render(); break;
    }
    case "quit": quitPlayer(); break;
    case "pskip": if (P && !P.finished) enter(P.i + 1); break;
    case "pback": if (P && !P.finished) enter(P.i - 1); break;
    case "pmain": {
      if (!P || P.finished) break;
      const st = P.steps[P.i];
      if (st.t === "reps") { enter(P.i + 1); break; }
      if (P.paused) { P.deadline = Date.now() + P.rem; P.paused = false; el.textContent = t("pause"); }
      else { P.rem = Math.max(0, P.deadline - Date.now()); P.paused = true; el.textContent = t("resume"); }
      break;
    }
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (P && !P.finished) { lockScreen(); tick(); }
  refresh(); flush();
});
window.addEventListener("online", () => { refresh({ force: true }); flush(); });
window.addEventListener("offline", showSyncState);
setInterval(() => { if (document.visibilityState === "visible") refresh(); }, REFRESH_EVERY);

/* ---------- Start ---------- */

async function start() {
  const fromLink = validListUrl(new URLSearchParams(location.search).get("lista") || "");
  const saved = store.get(STORE_LIST, "");
  if (fromLink || saved) connect(fromLink || saved);

  // Show the last copy straight away; the sheet can take a few seconds to answer.
  data = store.get(STORE_DATA, null);
  if (!data || !Array.isArray(data.exercises)) {
    try { data = await (await fetch("data/plan.json")).json(); }
    catch { $("view").innerHTML = `<p class="empty">${t("loadFail")}</p>`; return; }
  }
  render();
  if (listUrl) { await refresh({ force: true }); flush(); }
}

start();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
