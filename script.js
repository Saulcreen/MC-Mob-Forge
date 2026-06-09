/**
 * MC Mob Forge — script.js
 * ─────────────────────────────────────────────────────────────────────────
 * Maneja la navegación entre pantallas, el wizard del Modo Simple
 * y la generación del .mcaddon (compartida por ambos modos).
 *
 * Dependencias: JSZip 3.10.1 (cargado antes en el HTML)
 * ─────────────────────────────────────────────────────────────────────────
 */

'use strict';

/* ══════════════════════════════════════════════════════════════════════════
   UTILIDADES
   ══════════════════════════════════════════════════════════════════════════ */

/** Genera UUID v4 aleatorio */
function generateUUIDv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** "Monstruo de las Sombras" → "monstruo_de_las_sombras" */
function toSafeName(name) {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Lee archivo como texto (Promise) */
function readText(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload  = e => res(e.target.result);
    r.onerror = ()  => rej(new Error(`No se pudo leer: ${file.name}`));
    r.readAsText(file);
  });
}

/** Lee archivo como ArrayBuffer (Promise) */
function readBinary(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload  = e => res(e.target.result);
    r.onerror = ()  => rej(new Error(`No se pudo leer: ${file.name}`));
    r.readAsArrayBuffer(file);
  });
}

/* ══════════════════════════════════════════════════════════════════════════
   GENERADORES DE CONTENIDO
   ══════════════════════════════════════════════════════════════════════════ */

function genBPManifest(mobName) {
  return JSON.stringify({
    format_version: 2,
    header: {
      name: `${mobName} — Behavior Pack`,
      description: `Behavior Pack para: ${mobName}. Generado con MC Mob Forge.`,
      uuid: generateUUIDv4(), version: [1,0,0],
      min_engine_version: [1,20,0]
    },
    modules: [{ type: 'data', uuid: generateUUIDv4(), version: [1,0,0] }]
  }, null, 2);
}

function genRPManifest(mobName) {
  return JSON.stringify({
    format_version: 2,
    header: {
      name: `${mobName} — Resource Pack`,
      description: `Resource Pack para: ${mobName}. Generado con MC Mob Forge.`,
      uuid: generateUUIDv4(), version: [1,0,0],
      min_engine_version: [1,20,0]
    },
    modules: [{ type: 'resources', uuid: generateUUIDv4(), version: [1,0,0] }]
  }, null, 2);
}

function genServerEntity({ mobId, health, speed, fireImmune }) {
  const components = {
    'minecraft:health':          { value: health, max: health },
    'minecraft:movement':        { value: speed },
    'minecraft:navigation.walk': { can_path_over_water: true },
    'minecraft:movement.basic':  {},
    'minecraft:collision_box':   { width: 0.6, height: 1.8 },
    'minecraft:physics':         {},
    'minecraft:pushable':        { is_pushable: true, is_pushable_by_piston: true }
  };
  if (fireImmune) components['minecraft:fire_immune'] = {};

  return JSON.stringify({
    format_version: '1.20.0',
    'minecraft:entity': {
      description: {
        identifier: mobId,
        is_spawnable: true, is_summonable: true, is_experimental: false
      },
      components
    }
  }, null, 2);
}

function genClientEntity({ mobId, safeName, geoId }) {
  return JSON.stringify({
    format_version: '1.10.0',
    'minecraft:client_entity': {
      description: {
        identifier: mobId,
        materials: { default: 'entity_alphatest' },
        textures:  { default: `textures/entity/${safeName}` },
        geometry:  { default: geoId },
        render_controllers: ['controller.render.default'],
        spawn_egg: { base_color: '#1a1a2e', overlay_color: '#4ade80' }
      }
    }
  }, null, 2);
}

/**
 * Extrae el identificador de geometría del .geo.json de Blockbench.
 * Soporta formato moderno (minecraft:geometry) y legacy (geometry.xxx).
 */
function extractGeoId(geoText, safeName) {
  try {
    const d = JSON.parse(geoText);
    if (d['minecraft:geometry']?.[0]?.description?.identifier)
      return d['minecraft:geometry'][0].description.identifier;
    const k = Object.keys(d).find(k => k.startsWith('geometry.'));
    if (k) return k;
  } catch (_) { /* silencioso */ }
  return `geometry.${safeName}`;
}

/* ══════════════════════════════════════════════════════════════════════════
   GENERADOR PRINCIPAL DEL .mcaddon
   ══════════════════════════════════════════════════════════════════════════ */

/**
 * Construye y descarga el ZIP .mcaddon.
 * @param {object} p - { mobName, mobId, health, speed, fireImmune, geoFile, texFile, statusEl, btnEl }
 */
async function generateAddon(p) {
  const safeName = toSafeName(p.mobName);
  const bpDir    = `${safeName}_BP`;
  const rpDir    = `${safeName}_RP`;

  showStatus(p.statusEl, 'loading', '⏳ Leyendo archivos…');
  const [geoText, texBuf] = await Promise.all([readText(p.geoFile), readBinary(p.texFile)]);

  const geoId = extractGeoId(geoText, safeName);

  showStatus(p.statusEl, 'loading', '⏳ Generando estructura del add-on…');

  const zip = new JSZip();

  /* ── Behavior Pack ── */
  zip.file(`${bpDir}/manifest.json`,             genBPManifest(p.mobName));
  zip.file(`${bpDir}/entities/${safeName}.json`, genServerEntity({
    mobId: p.mobId, health: p.health, speed: p.speed, fireImmune: p.fireImmune
  }));

  /* ── Resource Pack ── */
  zip.file(`${rpDir}/manifest.json`,                        genRPManifest(p.mobName));
  zip.file(`${rpDir}/entity/${safeName}.json`,              genClientEntity({ mobId: p.mobId, safeName, geoId }));
  zip.file(`${rpDir}/models/entity/${safeName}.geo.json`,   geoText);
  zip.file(`${rpDir}/textures/entity/${safeName}.png`,      texBuf);

  showStatus(p.statusEl, 'loading', '⏳ Comprimiendo y preparando descarga…');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });

  const filename = `${safeName}.mcaddon`;
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  showStatus(p.statusEl, 'success',
    `✅ ¡Descarga iniciada! Abre <strong>${filename}</strong> en tu dispositivo para importar el add-on.`
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   UI HELPERS
   ══════════════════════════════════════════════════════════════════════════ */

function showStatus(el, type, html) {
  el.classList.remove('success', 'error', 'loading', 'show');
  const spin = type === 'loading' ? '<div class="spinner"></div>' : '';
  el.innerHTML = `${spin}<span>${html}</span>`;
  el.classList.add(type, 'show');
}

function hideStatus(el) {
  el.classList.remove('success', 'error', 'loading', 'show');
}

/** Marca un área de upload como cargada */
function markLoaded(dropArea, nameEl, filename) {
  dropArea.classList.add('file-loaded');
  nameEl.textContent = `📄 ${filename}`;
}

/** Configura drag & drop en un área de carga */
function setupDrop(dropArea, fileInput, nameEl) {
  ['dragenter', 'dragover'].forEach(ev =>
    dropArea.addEventListener(ev, e => { e.preventDefault(); dropArea.classList.add('drag-over'); })
  );
  ['dragleave', 'drop'].forEach(ev =>
    dropArea.addEventListener(ev, e => { e.preventDefault(); dropArea.classList.remove('drag-over'); })
  );
  dropArea.addEventListener('drop', e => {
    const f = e.dataTransfer?.files?.[0];
    if (f) {
      const dt = new DataTransfer(); dt.items.add(f);
      fileInput.files = dt.files;
      markLoaded(dropArea, nameEl, f.name);
    }
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files[0]) markLoaded(dropArea, nameEl, fileInput.files[0].name);
  });
}

/** Navega entre pantallas con animación */
function goTo(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const next = document.getElementById(screenId);
  next.classList.add('entering');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      next.classList.remove('entering');
      next.classList.add('active');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

/* ══════════════════════════════════════════════════════════════════════════
   WIZARD — ESTADO Y NAVEGACIÓN
   ══════════════════════════════════════════════════════════════════════════ */

const wizardState = {
  step: 1,
  name: '',
  health: 20,
  speed: 0.25,
  fireImmune: false,
  geoFile: null,
  texFile: null
};

/** Actualiza los círculos y líneas de progreso */
function updateProgress(step) {
  for (let i = 1; i <= 4; i++) {
    const dot  = document.getElementById(`dot-${i}`);
    const line = document.getElementById(`line-${i}`);
    dot.classList.remove('active', 'done');
    if (i < step)  { dot.classList.add('done');   dot.textContent = '✓'; }
    if (i === step) { dot.classList.add('active'); dot.textContent = i; }
    if (i > step)  { dot.textContent = i; }
    if (line) line.classList.toggle('done', i < step);
  }
}

/** Muestra un pane del wizard */
function showPane(n) {
  document.querySelectorAll('.wizard-pane').forEach(p => p.classList.remove('active'));
  document.getElementById(`wpane-${n}`).classList.add('active');
  wizardState.step = n;
  updateProgress(n);
}

/** Rellena el resumen del paso 4 */
function fillSummary() {
  const safeName = toSafeName(wizardState.name);
  document.getElementById('sum-name').textContent  = wizardState.name        || '—';
  document.getElementById('sum-id').textContent    = `custom:${safeName}`    || '—';
  document.getElementById('sum-hp').textContent    = `${wizardState.health} HP`;
  document.getElementById('sum-spd').textContent   = wizardState.speed;
  document.getElementById('sum-fire').textContent  = wizardState.fireImmune ? '🔥 Sí' : 'No';
  document.getElementById('sum-geo').textContent   = wizardState.geoFile?.name || '—';
  document.getElementById('sum-tex').textContent   = wizardState.texFile?.name || '—';
}

/* ══════════════════════════════════════════════════════════════════════════
   INICIALIZACIÓN
   ══════════════════════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {

  /* ─── Navegación entre pantallas ─── */
  const goScreen = (id) => goTo(id);

  // Tarjetas del home (clic y teclado)
  ['btn-mode-code', 'btn-mode-simple'].forEach(btnId => {
    const el = document.getElementById(btnId);
    const target = btnId === 'btn-mode-code' ? 'screen-code' : 'screen-simple';
    el.addEventListener('click', () => goScreen(target));
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') goScreen(target); });
  });

  document.getElementById('back-from-code').addEventListener('click',   () => goScreen('screen-home'));
  document.getElementById('back-from-simple').addEventListener('click', () => goScreen('screen-home'));

  /* ─────────────────────────────────────────────────────────────
     MODO CÓDIGO
     ───────────────────────────────────────────────────────────── */
  setupDrop(
    document.getElementById('c-geo-drop'),
    document.getElementById('c-geo-file'),
    document.getElementById('c-geo-name')
  );
  setupDrop(
    document.getElementById('c-tex-drop'),
    document.getElementById('c-tex-file'),
    document.getElementById('c-tex-name')
  );

  document.getElementById('mob-form-code').addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById('c-status');
    const btnEl    = document.getElementById('c-btn-gen');

    const mobName    = document.getElementById('c-mob-name').value.trim();
    const mobId      = document.getElementById('c-mob-id').value.trim();
    const health     = parseFloat(document.getElementById('c-health').value)  || 20;
    const speed      = parseFloat(document.getElementById('c-speed').value)   || 0.25;
    const fireImmune = document.getElementById('c-fire-immune').checked;
    const geoFile    = document.getElementById('c-geo-file').files[0];
    const texFile    = document.getElementById('c-tex-file').files[0];

    // Validaciones
    if (!mobName)                          return showStatus(statusEl, 'error', '❌ El nombre del Mob es obligatorio.');
    if (!mobId || !mobId.includes(':'))    return showStatus(statusEl, 'error', '❌ El identificador debe tener formato <code>namespace:nombre</code>.');
    if (!geoFile)                          return showStatus(statusEl, 'error', '❌ Sube el archivo de geometría <code>.geo.json</code>.');
    if (!texFile)                          return showStatus(statusEl, 'error', '❌ Sube la textura <code>.png</code>.');
    if (!geoFile.name.toLowerCase().endsWith('.json')) return showStatus(statusEl, 'error', '❌ El modelo debe ser un archivo <code>.json</code>.');
    if (!texFile.name.toLowerCase().endsWith('.png'))  return showStatus(statusEl, 'error', '❌ La textura debe ser un archivo <code>.png</code>.');

    btnEl.disabled = true;
    try {
      await generateAddon({ mobName, mobId, health, speed, fireImmune, geoFile, texFile, statusEl });
    } catch (err) {
      console.error(err);
      showStatus(statusEl, 'error', `❌ Error: ${err.message}`);
    } finally {
      btnEl.disabled = false;
    }
  });

  /* ─────────────────────────────────────────────────────────────
     MODO SIMPLE — WIZARD
     ───────────────────────────────────────────────────────────── */

  // Presets de fuerza
  document.getElementById('s-preset-grid').addEventListener('click', e => {
    const btn = e.target.closest('.preset-btn');
    if (!btn) return;
    document.querySelectorAll('#s-preset-grid .preset-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    wizardState.health = parseFloat(btn.dataset.health);
    wizardState.speed  = parseFloat(btn.dataset.speed);
  });

  // Toggle fuego
  document.getElementById('s-fire-toggle').addEventListener('change', function() {
    wizardState.fireImmune = this.checked;
  });

  // Drag & drop del modo simple
  setupDrop(
    document.getElementById('s-geo-drop'),
    document.getElementById('s-geo-file'),
    document.getElementById('s-geo-name')
  );
  setupDrop(
    document.getElementById('s-tex-drop'),
    document.getElementById('s-tex-file'),
    document.getElementById('s-tex-name')
  );
  document.getElementById('s-geo-file').addEventListener('change', function() {
    if (this.files[0]) wizardState.geoFile = this.files[0];
  });
  document.getElementById('s-tex-file').addEventListener('change', function() {
    if (this.files[0]) wizardState.texFile = this.files[0];
  });

  // ── Navegación de pasos ──

  // Paso 1 → 2
  document.getElementById('s-next-1').addEventListener('click', () => {
    const name = document.getElementById('s-name').value.trim();
    if (!name) {
      document.getElementById('s-name').focus();
      document.getElementById('s-name').style.borderColor = '#ef4444';
      setTimeout(() => document.getElementById('s-name').style.borderColor = '', 2000);
      return;
    }
    wizardState.name = name;
    showPane(2);
  });

  // Paso 2 → 1
  document.getElementById('s-prev-2').addEventListener('click', () => showPane(1));

  // Paso 2 → 3
  document.getElementById('s-next-2').addEventListener('click', () => showPane(3));

  // Paso 3 → 2
  document.getElementById('s-prev-3').addEventListener('click', () => showPane(2));

  // Paso 3 → 4 (con validación de archivos)
  document.getElementById('s-next-3').addEventListener('click', () => {
    const geo = document.getElementById('s-geo-file').files[0];
    const tex = document.getElementById('s-tex-file').files[0];
    if (!geo) {
      document.getElementById('s-geo-drop').style.borderColor = '#ef4444';
      setTimeout(() => document.getElementById('s-geo-drop').style.borderColor = '', 2500);
      return;
    }
    if (!tex) {
      document.getElementById('s-tex-drop').style.borderColor = '#ef4444';
      setTimeout(() => document.getElementById('s-tex-drop').style.borderColor = '', 2500);
      return;
    }
    wizardState.geoFile = geo;
    wizardState.texFile = tex;
    fillSummary();
    showPane(4);
  });

  // Paso 4 → 3
  document.getElementById('s-prev-4').addEventListener('click', () => showPane(3));

  // Paso 4 — DESCARGA
  document.getElementById('s-btn-gen').addEventListener('click', async () => {
    const statusEl = document.getElementById('s-status');
    const btnEl    = document.getElementById('s-btn-gen');
    const safeName = toSafeName(wizardState.name);
    const mobId    = `custom:${safeName}`;

    btnEl.disabled = true;
    hideStatus(statusEl);
    try {
      await generateAddon({
        mobName:    wizardState.name,
        mobId,
        health:     wizardState.health,
        speed:      wizardState.speed,
        fireImmune: wizardState.fireImmune,
        geoFile:    wizardState.geoFile,
        texFile:    wizardState.texFile,
        statusEl
      });
    } catch (err) {
      console.error(err);
      showStatus(statusEl, 'error', `❌ Error: ${err.message}`);
    } finally {
      btnEl.disabled = false;
    }
  });

  /* Inicializar el primer paso del wizard */
  updateProgress(1);
});
