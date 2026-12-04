// ============================================================
// VOXORA AI — shell + routeur (Phase 3 : interface premium)
// ============================================================
import "./style.css";
import {
  state, on, initCore, toggleCapture, hideErr, typesPresent,
} from "./core.js";
import { mount as mountDashboard } from "./views/dashboard.js";
import { mount as mountModels } from "./views/models.js";
import { mount as mountLive } from "./views/live.js";
import { mount as mountVoice } from "./views/voice.js";
import { mount as mountPerf } from "./views/perf.js";
import { mount as mountSettings } from "./views/settings.js";

const routes = {
  dashboard: { title: "Tableau de bord", mount: mountDashboard },
  models: { title: "Modèles", mount: mountModels },
  live: { title: "Live Studio", mount: mountLive },
  voice: { title: "Voix (TTS)", mount: mountVoice },
  perf: { title: "Performance", mount: mountPerf },
  settings: { title: "Réglages", mount: mountSettings },
};

const viewRoot = document.getElementById("view");
const titleEl = document.getElementById("pageTitle");
let dispose = null;

function currentRoute() {
  const key = (location.hash || "").replace(/^#\/?/, "");
  return routes[key] ? key : "dashboard";
}

function render() {
  const key = currentRoute();
  if (dispose) { try { dispose(); } catch (e) { console.error(e); } dispose = null; }
  viewRoot.innerHTML = "";
  const r = routes[key];
  titleEl.textContent = r.title;
  document.title = `${r.title} · VOXORA AI`;
  document.querySelectorAll(".nav-link").forEach((a) => {
    const active = a.dataset.route === key;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  try { localStorage.setItem("voxora.route", key); } catch { /* stockage indisponible */ }
  dispose = r.mount(viewRoot) || null;
}

window.addEventListener("hashchange", render);

// ---------------- bannière d'erreur ----------------
const banner = document.getElementById("errBanner");
const errText = document.getElementById("errText");
document.getElementById("errClose").addEventListener("click", hideErr);
on("error", (msg) => {
  if (msg == null) banner.hidden = true;
  else { errText.textContent = String(msg); banner.hidden = false; }
});

// ---------------- statut ping ----------------
const pingBadge = document.getElementById("pingBadge");
on("ping", () => {
  pingBadge.textContent = state.ping ? "● En ligne" : "● Hors ligne";
  pingBadge.className = "badge " + (state.ping ? "badge--ok" : "badge--err");
});

// ---------------- bouton capture global ----------------
const captureBtn = document.getElementById("captureBtn");
captureBtn.addEventListener("click", () => toggleCapture());
on("capture", () => {
  captureBtn.textContent = state.capture.active ? "■ Arrêter la capture" : "● Démarrer la capture";
  captureBtn.className = state.capture.active ? "btn btn--danger" : "btn btn--primary";
  const d = document.querySelector('[data-dot="dashboard"]');
  if (d) d.className = "nav-dot " + (state.capture.active ? "nav-dot--live" : "nav-dot--off");
});

// ---------------- points d'état de la sidebar ----------------
on("models", () => {
  const n = typesPresent().length;
  const d = document.querySelector('[data-dot="models"]');
  if (d) {
    d.className = "nav-dot " + (n === 3 ? "nav-dot--ok" : n > 0 ? "nav-dot--warn" : "nav-dot--off");
    d.title = `${n}/3 emplacements renseignés`;
  }
});

// ---------------- démarrage ----------------
(function boot() {
  if (!location.hash) {
    let stored = null;
    try { stored = localStorage.getItem("voxora.route"); } catch { /* ignore */ }
    const target = stored && routes[stored] ? stored : "dashboard";
    history.replaceState(null, "", `#/${target}`);
  }
  render();
  initCore().catch((e) => console.error("initCore:", e));
})();
