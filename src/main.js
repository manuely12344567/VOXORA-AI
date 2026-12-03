// VOXORA AI — frontend minimal Phase 2/4 (scaffold, non testé sous Windows).
// Branche les commandes Rust : ping, import_model, list_imported_models.
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

const logEl = document.getElementById("log");

function log(msg) {
  const t = new Date().toLocaleTimeString();
  logEl.textContent += `\n[${t}] ${msg}`;
  logEl.scrollTop = logEl.scrollHeight;
}

async function withBusy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } catch (e) {
    log(`ERREUR: ${e}`);
  } finally {
    btn.disabled = false;
  }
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
