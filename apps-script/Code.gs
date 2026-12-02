/**
 * Connects the Google Sheet with the website.
 *
 * Paste this into the sheet: Extensions > Apps Script, then deploy it as a
 * web app (see README.md). The website reads the plan with GET and saves
 * changes (the log, and exercises edited in the app) with POST.
 *
 * Columns are found by their heading in the first row, so they can be moved,
 * and extra columns are ignored. Columns marked optional may be left out.
 */

const TAB_EXERCISES = 'Ejercicios';
const TAB_WEEK = 'Semana';
const TAB_RULES = 'Seguridad';
const TAB_SETTINGS = 'Ajustes';
const TAB_LOG = 'Registro';

const EXERCISE_COLS = {
  id: 'ID',
  name: 'Nombre',
  sets: 'Series',
  reps: 'Repeticiones',
  hold: 'Mantener (s)',
  restRep: 'Descanso entre reps (s)',
  restSet: 'Descanso entre series (s)',
  circuit: 'En el circuito',
};
const EXERCISE_OPTIONAL = {
  target: 'Objetivo',
  equip: 'Equipo',
  perSide: 'Por lado',
  angle: 'Flexión máx (°)',
  cue: 'Instrucciones',
  nameEn: 'Name (EN)',
  targetEn: 'Target (EN)',
  equipEn: 'Equipment (EN)',
  cueEn: 'Instructions (EN)',
};
const WEEK_COLS = { plan: 'Plan', items: 'Ejercicios' };
const WEEK_OPTIONAL = { day: 'Día', note: 'Nota', planEn: 'Plan (EN)', noteEn: 'Note (EN)' };
const RULE_COLS = { title: 'Título', text: 'Texto' };
const RULE_OPTIONAL = { kind: 'Tipo', angle: 'Flexión (°)', today: 'Mostrar en Hoy', titleEn: 'Title (EN)', textEn: 'Text (EN)' };
const LOG_COLS = { date: 'Fecha', done: 'Sesión hecha', weight: 'Peso (kg)', pain: 'Dolor (0-10)' };

const SETTING_KEYS = {
  'Nombre del plan': 'name',
  'Subtítulo': 'subtitle',
  'Subtítulo (EN)': 'subtitleEn',
  'Descanso entre ejercicios (s)': 'restEx',
};

function doGet() {
  try {
    return json_(Object.assign({ ok: true }, readAll_()));
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const change = JSON.parse(e.postData.contents);
    saveChange_(change);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Helpers ---------- */

function sheet_(name, required) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet && required) throw new Error('No encuentro la pestaña «' + name + '».');
  return sheet;
}

/** Maps each field to its column number (1-based) using the heading row. */
function columns_(sheet, required, optional) {
  const width = Math.max(1, sheet.getLastColumn());
  const headings = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
  const cols = {};
  Object.keys(required).forEach(function (key) {
    const at = headings.indexOf(required[key]);
    if (at === -1) throw new Error('Falta la columna «' + required[key] + '» en «' + sheet.getName() + '».');
    cols[key] = at + 1;
  });
  Object.keys(optional || {}).forEach(function (key) {
    const at = headings.indexOf(optional[key]);
    if (at !== -1) cols[key] = at + 1;
  });
  return cols;
}

function rows_(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  return sheet.getRange(2, 1, n, sheet.getLastColumn()).getValues();
}

function text_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function num_(v, fallback) {
  const n = Number(String(v).replace(',', '.'));
  return v === '' || isNaN(n) ? fallback : n;
}
function yes_(v) {
  if (v === true) return true;
  return /^(s[ií]|x|true|yes|1)$/i.test(text_(v));
}
function slug_(text) {
  return text_(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'ejercicio';
}
/** Text starting with these characters would be read as a formula by Sheets. */
function plainText_(text, limit) {
  const clean = text_(text).slice(0, limit || 120);
  return /^[=+\-@]/.test(clean) ? "'" + clean : clean;
}
function tz_() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(); }
function dateKey_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  const m = text_(v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) || text_(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return m[1].length === 4
    ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2)
    : m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

/* ---------- Reading ---------- */

function readExercises_() {
  const sheet = sheet_(TAB_EXERCISES, true);
  const cols = columns_(sheet, EXERCISE_COLS, EXERCISE_OPTIONAL);
  const values = rows_(sheet);
  const used = new Set();
  values.forEach(function (row) { const id = text_(row[cols.id - 1]); if (id) used.add(id.toLowerCase()); });
  const seen = new Set();
  const list = [];
  values.forEach(function (row, i) {
    const cell = function (key) { return cols[key] ? row[cols[key] - 1] : ''; };
    const name = text_(cell('name'));
    if (!name) return;
    // New rows, and rows copied with their ID, get an ID of their own.
    let id = text_(cell('id'));
    if (!id || seen.has(id.toLowerCase())) {
      const base = slug_(name);
      id = base;
      for (let k = 2; used.has(id.toLowerCase()); k++) id = base + '-' + k;
      used.add(id.toLowerCase());
      sheet.getRange(i + 2, cols.id).setValue(id);
    }
    seen.add(id.toLowerCase());
    list.push({
      id: id,
      name: name,
      nameEn: text_(cell('nameEn')),
      target: text_(cell('target')),
      targetEn: text_(cell('targetEn')),
      equip: text_(cell('equip')),
      equipEn: text_(cell('equipEn')),
      sets: Math.max(1, Math.round(num_(cell('sets'), 1))),
      reps: Math.max(1, Math.round(num_(cell('reps'), 1))),
      hold: Math.max(0, Math.round(num_(cell('hold'), 0))),
      restRep: Math.max(0, Math.round(num_(cell('restRep'), 0))),
      restSet: Math.max(0, Math.round(num_(cell('restSet'), 0))),
      circuit: yes_(cell('circuit')),
      perSide: yes_(cell('perSide')),
      angle: num_(cell('angle'), 0),
      cue: text_(cell('cue')),
      cueEn: text_(cell('cueEn')),
    });
  });
  return list;
}

function readWeek_() {
  const sheet = sheet_(TAB_WEEK, false);
  if (!sheet) return [];
  const cols = columns_(sheet, WEEK_COLS, WEEK_OPTIONAL);
  return rows_(sheet).slice(0, 7).map(function (row) {
    const cell = function (key) { return cols[key] ? row[cols[key] - 1] : ''; };
    return {
      day: text_(cell('day')),
      plan: text_(cell('plan')),
      planEn: text_(cell('planEn')),
      items: text_(cell('items')).split(/[,+;]/).map(function (s) { return s.trim(); }).filter(String),
      note: text_(cell('note')),
      noteEn: text_(cell('noteEn')),
    };
  });
}

function readRules_() {
  const sheet = sheet_(TAB_RULES, false);
  if (!sheet) return [];
  const cols = columns_(sheet, RULE_COLS, RULE_OPTIONAL);
  return rows_(sheet).map(function (row) {
    const cell = function (key) { return cols[key] ? row[cols[key] - 1] : ''; };
    return {
      title: text_(cell('title')),
      text: text_(cell('text')),
      titleEn: text_(cell('titleEn')),
      textEn: text_(cell('textEn')),
      kind: /^aviso|warn/i.test(text_(cell('kind'))) ? 'warn' : 'caution',
      angle: num_(cell('angle'), 0),
      today: yes_(cell('today')),
    };
  }).filter(function (r) { return r.title || r.text; });
}

function readSettings_() {
  const sheet = sheet_(TAB_SETTINGS, false);
  const settings = {};
  if (!sheet) return settings;
  rows_(sheet).forEach(function (row) {
    const key = SETTING_KEYS[text_(row[0])];
    if (key) settings[key] = key === 'restEx' ? Math.max(0, Math.round(num_(row[1], 60))) : text_(row[1]);
  });
  return settings;
}

function readLog_() {
  const sheet = sheet_(TAB_LOG, false);
  const log = {};
  if (!sheet) return log;
  const cols = columns_(sheet, LOG_COLS, {});
  rows_(sheet).forEach(function (row) {
    const key = dateKey_(row[cols.date - 1]);
    if (!key) return;
    const entry = {};
    if (yes_(row[cols.done - 1])) entry.done = true;
    const w = num_(row[cols.weight - 1], NaN);
    if (!isNaN(w)) entry.weight = w;
    const p = num_(row[cols.pain - 1], NaN);
    if (!isNaN(p)) entry.pain = p;
    log[key] = entry;
  });
  return log;
}

function readAll_() {
  return {
    settings: readSettings_(),
    exercises: readExercises_(),
    week: readWeek_(),
    rules: readRules_(),
    log: readLog_(),
    sheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  };
}

/* ---------- Saving ---------- */

function saveChange_(c) {
  if (!c || !c.action) throw new Error('Falta el cambio.');
  if (c.action === 'log') return saveLog_(c);
  if (c.action === 'exercise') return saveExercise_(c.id, c.fields || {}, false);
  if (c.action === 'add') return saveExercise_(c.id, c.fields || {}, true);
  if (c.action === 'delete') return deleteExercise_(c.id);
  if (c.action === 'order') return reorder_(c.ids || []);
  if (c.action === 'setting') return saveSetting_(c.key, c.value);
  throw new Error('No entiendo el cambio «' + c.action + '».');
}

function saveLog_(c) {
  const key = dateKey_(c.date);
  if (!key) throw new Error('Fecha no válida.');
  const sheet = sheet_(TAB_LOG, true);
  const cols = columns_(sheet, LOG_COLS, {});
  const values = rows_(sheet);
  let at = -1;
  values.forEach(function (row, i) { if (dateKey_(row[cols.date - 1]) === key) at = i; });
  const done = c.done === true;
  const weight = typeof c.weight === 'number' && c.weight > 0 ? Math.round(c.weight * 10) / 10 : '';
  const pain = typeof c.pain === 'number' ? Math.max(0, Math.min(10, Math.round(c.pain))) : '';
  if (!done && weight === '' && pain === '') {
    if (at !== -1) sheet.deleteRow(at + 2);
    return;
  }
  const row = at === -1 ? sheet.getLastRow() + 1 : at + 2;
  sheet.getRange(row, cols.date).setValue(Utilities.parseDate(key, tz_(), 'yyyy-MM-dd')).setNumberFormat('yyyy-mm-dd');
  sheet.getRange(row, cols.done).setValue(done);
  sheet.getRange(row, cols.weight).setValue(weight);
  sheet.getRange(row, cols.pain).setValue(pain);
  if (at === -1 && sheet.getLastRow() > 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).sort({ column: cols.date, ascending: true });
  }
}

function findExerciseRow_(sheet, cols, id) {
  const values = rows_(sheet);
  for (let i = 0; i < values.length; i++) {
    if (text_(values[i][cols.id - 1]).toLowerCase() === String(id).toLowerCase()) return i + 2;
  }
  return -1;
}

function saveExercise_(id, fields, create) {
  if (!id) throw new Error('Falta el ejercicio.');
  const sheet = sheet_(TAB_EXERCISES, true);
  const cols = columns_(sheet, EXERCISE_COLS, EXERCISE_OPTIONAL);
  let row = findExerciseRow_(sheet, cols, id);
  if (row === -1) {
    if (!create) throw new Error('Ese ejercicio ya no está en la hoja.');
    row = sheet.getLastRow() + 1;
    sheet.getRange(row, cols.id).setValue(String(id));
    sheet.getRange(row, cols.circuit).insertCheckboxes();
    if (cols.perSide) sheet.getRange(row, cols.perSide).insertCheckboxes().setValue(false);
  }
  const set = function (key, value) { if (cols[key]) sheet.getRange(row, cols[key]).setValue(value); };
  if ('name' in fields) set('name', plainText_(fields.name, 60) || 'Ejercicio nuevo');
  if ('nameEn' in fields) set('nameEn', plainText_(fields.nameEn, 60));
  const limits = { sets: [1, 20], reps: [1, 100], hold: [0, 7200], restRep: [0, 600], restSet: [0, 600] };
  Object.keys(limits).forEach(function (key) {
    if (key in fields) set(key, Math.max(limits[key][0], Math.min(limits[key][1], Math.round(Number(fields[key]) || 0))));
  });
  if ('circuit' in fields) set('circuit', fields.circuit === true);
  if ('perSide' in fields) set('perSide', fields.perSide === true);
}

function deleteExercise_(id) {
  const sheet = sheet_(TAB_EXERCISES, true);
  const cols = columns_(sheet, EXERCISE_COLS, EXERCISE_OPTIONAL);
  const row = findExerciseRow_(sheet, cols, id);
  if (row !== -1) sheet.deleteRow(row);
}

/** Puts the exercise rows in the order given; rows not listed keep their place at the end. */
function reorder_(ids) {
  const sheet = sheet_(TAB_EXERCISES, true);
  const cols = columns_(sheet, EXERCISE_COLS, EXERCISE_OPTIONAL);
  const n = sheet.getLastRow() - 1;
  if (n < 2) return;
  const range = sheet.getRange(2, 1, n, sheet.getLastColumn());
  const values = range.getValues();
  const pos = {};
  ids.forEach(function (id, i) { pos[String(id).toLowerCase()] = i; });
  const sorted = values.map(function (row, i) { return { row: row, i: i }; }).sort(function (a, b) {
    const pa = pos[text_(a.row[cols.id - 1]).toLowerCase()];
    const pb = pos[text_(b.row[cols.id - 1]).toLowerCase()];
    const ka = pa === undefined ? 1e6 + a.i : pa;
    const kb = pb === undefined ? 1e6 + b.i : pb;
    return ka - kb;
  }).map(function (x) { return x.row; });
  range.setValues(sorted);
}

function saveSetting_(key, value) {
  const label = Object.keys(SETTING_KEYS).filter(function (k) { return SETTING_KEYS[k] === key; })[0];
  if (!label) throw new Error('Ajuste desconocido.');
  const sheet = sheet_(TAB_SETTINGS, true);
  const values = rows_(sheet);
  let row = -1;
  values.forEach(function (r, i) { if (text_(r[0]) === label) row = i + 2; });
  if (row === -1) { row = sheet.getLastRow() + 1; sheet.getRange(row, 1).setValue(label); }
  sheet.getRange(row, 2).setValue(key === 'restEx' ? Math.max(0, Math.min(600, Math.round(Number(value) || 0))) : plainText_(value, 80));
}
