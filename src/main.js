// VOXORA AI — frontend minimal Phase 2/4 (scaffold, non testé sous Windows).
// Branche les commandes Rust : ping, import_model, list_imported_models.
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";

const logEl = document.getElementById("log");

function log(msg) {
  const t = new Date().toLocaleTimeString();
  logEl.textContent += `\n[${t}] ${msg}`;
  logEl.scrollTop = logEl.scrollHeight;
}

async function withBusy(btn, fn) {
  btn.disabled = true;
  hideErr();
  try {
    await fn();
  } catch (e) {
    log(`ERREUR: ${e}`);
    showErr(String(e));
  } finally {
    btn.disabled = false;
  }
}

const errBanner = document.getElementById("errBanner");
function showErr(msg) {
  errBanner.style.display = "block";
  errBanner.innerHTML =
    `<b>Échec de l'opération.</b> ${msg}<br>` +
    `<span style="opacity:.8">Si le dialogue ne s'ouvre pas : mettez à jour l'application ` +
    `(le build v0.1.0 n'avait pas les permissions de dialogue — correctif dans v0.1.1+).</span>`;
}
function hideErr() {
  errBanner.style.display = "none";
}

function importRequest(path) {
  return {
    path,
    kind: document.getElementById("kind").value,
    engine: document.getElementById("engine").value,
    sha256: document.getElementById("sha").value || null,
    license: document.getElementById("license").value || null,
    copy_into_voxora: document.getElementById("copy").checked,
  };
}

document.getElementById("ping").addEventListener("click", (e) =>
  withBusy(e.target, async () => {
    const r = await invoke("ping");
    log(`ping -> ${r}`);
  })
);

document.getElementById("importFile").addEventListener("click", (e) =>
  withBusy(e.target, async () => {
    const path = await open({
      multiple: false,
      filters: [
        { name: "Poids de modèle", extensions: ["onnx", "bin", "gguf", "pt", "json"] },
      ],
    });
    if (!path) return log("import annulé.");
    const res = await invoke("import_model", { req: importRequest(path) });
    log(`modèle importé: ${JSON.stringify(res)}`);
  })
);

document.getElementById("importDir").addEventListener("click", (e) =>
  withBusy(e.target, async () => {
    const path = await open({ multiple: false, directory: true });
    if (!path) return log("import annulé.");
    const res = await invoke("import_model", { req: importRequest(path) });
    log(`modèle importé: ${JSON.stringify(res)}`);
  })
);

document.getElementById("listImported").addEventListener("click", (e) =>
  withBusy(e.target, async () => {
    const list = await invoke("list_imported_models");
    log(
      list.length
        ? list.map((m) => `• ${m.engine}/${m.kind} → ${m.local_path}`).join("\n")
        : "aucun modèle importé pour l'instant."
    );
  })
);

// ─── Capture système : statut live + événements VAD ───
const cap = {
  device: document.getElementById("capDevice"),
  rmsBar: document.getElementById("capRmsBar"),
  rms: document.getElementById("capRms"),
  speaking: document.getElementById("capSpeaking"),
  samples: document.getElementById("capSamples"),
  events: document.getElementById("capEvents"),
  dropped: document.getElementById("capDropped"),
  err: document.getElementById("capErr"),
};

async function refreshStatus() {
  try {
    const s = await invoke("audio_status");
    cap.device.textContent = s.error
      ? `erreur capture`
      : `${s.device} · ${s.rate_in} Hz · ${s.channels} ch`;
    cap.rms.style.color = "#3ddc84";
    cap.rmsBar.style.width = `${Math.min(100, s.rms * 400).toFixed(1)}%`;
    cap.rms.textContent = s.rms.toFixed(3);
    cap.speaking.textContent = s.speaking ? "▶ PAROLE" : "silence";
    cap.speaking.style.background = s.speaking ? "#e94560" : "#34344a";
    cap.samples.textContent = s.samples_16k.toLocaleString("fr-FR");
    cap.events.textContent = String(s.events);
    cap.dropped.textContent = String(s.dropped);
    if (s.error) {
      cap.err.style.display = "block";
      cap.err.textContent = `Capture indisponible : ${s.error}`;
    } else {
      cap.err.style.display = "none";
    }
  } catch (e) {
    /* statut indisponible transitoire */
  }
}
setInterval(refreshStatus, 500);
refreshStatus();

listen("vad", (ev) => {
  const t = (ev.payload.samples_16k / 16).toFixed(0); // ms approx
  log(`VAD ${ev.payload.event} @${t} ms (rms=${ev.payload.rms.toFixed(3)})`);
});
