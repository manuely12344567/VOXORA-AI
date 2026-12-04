// ============================================================
// VOXORA AI — noyau partagé : état, événements, services.
// Aucun DOM ici (le shell et les vues s'y abonnent).
// ============================================================
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";

// ---------------- état ----------------
export const state = {
  journal: [],            // {t, msg, err?}
  models: [],             // ImportedModel (champ type: asr|mt|tts)
  paths: { dataDir: "", dataLocalDir: "" },
  ping: false,
  capture: {
    active: false, device: "—", rateIn: 0, channels: 0,
    samples16k: 0, dropped: 0, events: 0, rms: 0,
    speaking: false, error: null,
  },
  vad: { event: "idle", rms: 0, samples16k: 0, segments: 0 },
  rmsHistory: [],         // pour le visualiseur (borné)
};

// ---------------- événements ----------------
const listeners = new Map(); // evt -> Set<fn>
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt)?.delete(fn);
}
export function emit(evt, detail) {
  listeners.get(evt)?.forEach((fn) => { try { fn(detail); } catch (e) { console.error(e); } });
}

// ---------------- journal + bannière ----------------
const hhmmss = (d) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;

export function log(msg, err = false) {
  const line = { t: hhmmss(new Date()), msg: String(msg), err };
  state.journal.push(line);
  if (state.journal.length > 300) state.journal.shift();
  (err ? console.error : console.log)(`[${line.t}] ${line.msg}`);
  emit("journal", line);
}
export function showErr(msg) { log(msg, true); emit("error", msg); }
export function hideErr() { emit("error", null); }

// ---------------- ping ----------------
export async function ping() {
  const was = state.ping;
  try {
    const r = await invoke("ping");
    state.ping = true;
    if (!was) log(`ping -> ${r}`); // journalise la reconnexion seulement (pas de spam /5 s)
  } catch {
    state.ping = false;
    if (was) log("ping KO — backend injoignable", true);
  }
  emit("ping");
}

// ---------------- chemins (Settings / Modèles) ----------------
export async function initPaths() {
  try {
    const p = await invoke("init");
    state.paths.dataDir = p?.data_dir ?? "";
    state.paths.dataLocalDir = p?.data_local_dir ?? "";
  } catch (e) { log("init paths KO: " + e); }
  emit("paths");
}

// ---------------- capture ----------------
let statusTimer = null;
let lastStatusOk = true;

export async function refreshStatus() {
  try {
    const s = await invoke("audio_status");
    const c = state.capture;
    c.device = s.device; c.rateIn = s.rate_in; c.channels = s.channels;
    c.samples16k = s.samples_16k; c.dropped = s.dropped; c.events = s.events;
    c.rms = s.rms; c.speaking = s.speaking; c.error = s.error ?? null;
    pushRms(c.rms);
    if (!lastStatusOk) log("audio_status: de nouveau disponible");
    lastStatusOk = true;
  } catch (e) {
    if (lastStatusOk) log("audio_status KO: " + e);
    lastStatusOk = false;
  }
  emit("capture");
}

function pushRms(v) {
  const now = performance.now();
  const last = state.rmsHistory;
  if (last.length && now - last[last.length - 1]?.t < 90) return;
  state.rmsHistory.push({ t: now, v: Number(v) || 0 });
  if (state.rmsHistory.length > 240) state.rmsHistory.shift();
}

export async function startCapture() {
  try {
    await invoke("start_capture");
    state.capture.active = true;
    state.vad.segments = 0;
    log("capture démarrée (WASAPI loopback)");
    emit("capture");
  } catch (e) { showErr("Capture impossible — " + e); }
}

export async function stopCapture() {
  try {
    await invoke("stop_capture");
    state.capture.active = false;
    log("capture arrêtée");
    emit("capture");
  } catch (e) { showErr("Arrêt impossible — " + e); }
}

export async function toggleCapture() {
  if (state.capture.active) await stopCapture();
  else await startCapture();
}

// événement VAD poussé par le backend (16 kHz)
export async function listenVad() {
  await listen("vad", (ev) => {
    const p = ev.payload ?? {};
    const wasSpeaking = state.vad.event === "speaking";
    state.vad.event = p.event;
    state.vad.rms = p.rms;
    state.vad.samples16k = p.samples_16k;
    if (p.event === "speaking" && !wasSpeaking) {
      state.vad.segments += 1;
      log("PAROLE détectée");
    }
    pushRms(p.rms);
    emit("vad", p);
  });
}

// ---------------- modèles ----------------
export function modelsOfType(type) { return state.models.filter((m) => m.type === type); }
export function hasType(type) { return state.models.some((m) => m.type === type); }
export function typesPresent() { return ["asr", "mt", "tts"].filter(hasType); }

export async function refreshModels() {
  try {
    state.models = (await invoke("list_imported_models")) ?? [];
  } catch (e) { log("list KO: " + e); state.models = []; }
  emit("models");
}

const DIR_FILTERS = {
  asr: [{ name: "Modèle ASR", extensions: ["onnx", "bin", "json", "txt", "model", "tflite"] }],
  mt: [{ name: "Modèle MT", extensions: ["onnx", "bin", "json", "model", "safetensors", "txt"] }],
  tts: [{ name: "Voix Piper", extensions: ["onnx", "json"] }],
};

async function pickDirectory(kind) {
  const picked = await open({
    directory: true,
    multiple: false,
    title: `Importer un dossier — ${kind.toUpperCase()}`,
    filters: DIR_FILTERS[kind] ?? undefined,
  });
  if (picked == null) { log("import annulé."); return null; }
  return Array.isArray(picked) ? picked[0] : picked;
}

// Ouvre le dialogue, importe, journalise, rafraîchit la liste.
// Retourne {ok, model|error} ou null si annulé.
export async function importFolder(engine, kind, { sha256 = null, license = null } = {}) {
  const path = await pickDirectory(kind);
  if (path == null) return null;
  log(`import: ${path}`);
  try {
    const model = await invoke("import_model", {
      req: { path, kind, engine, sha256, license, copy_into_voxora: true },
    });
    log("modèle importé: " + JSON.stringify(model));
    await refreshModels();
    return { ok: true, model, path };
  } catch (e) {
    const msg = String(e);
    showErr("Échec de l'import — " + msg);
    return { ok: false, error: msg };
  }
}

// ---------------- démarrage ----------------
export async function initCore() {
  // erreurs async (dialogue refusé, etc.) déjà gérées par showErr côté vues
  await Promise.allSettled([initPaths(), refreshModels(), ping()]);
  await listenVad().catch((e) => log("listen(vad) KO: " + e));
  setInterval(ping, 5000);
  statusTimer = setInterval(refreshStatus, 800);
  refreshStatus();
}
