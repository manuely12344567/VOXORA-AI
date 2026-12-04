// Écran 4 — Voix (TTS) : import réel de voix Piper + état Phase 6.
import { state, on, importFolder } from "../core.js";
import { h, panel, badge, btn, note, emptyState, kv } from "../ui.js";

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  const statusBadge = badge("…", "idle");
  const body = h("div");

  function render() {
    body.innerHTML = "";
    const tts = state.models.filter((m) => m.type === "tts");
    if (!tts.length) {
      body.append(emptyState(
        "Aucune voix installée",
        "Importez une voix Piper (un .onnx + son .onnx.json) — l'écoute d'essai arrive en Phase 6.",
      ));
      return;
    }
    body.append(kv(tts.map((m) => [`${m.engine} · ${m.id}`, m.local_path])));
    body.append(
      h("div", { class: "row mt-s" },
        btn("▶ Écouter un essai", { disabled: true, reason: "Phase 6 — moteur TTS non branché" })),
      note("Le bouton s'activera avec Piper (Phase 6) — aucune lecture simulée avant."),
    );
  }

  sub("models", () => {
    const n = state.models.filter((m) => m.type === "tts").length;
    statusBadge.textContent = n ? `Importé (${n})` : "Manquant";
    statusBadge.className = "badge " + (n ? "badge--ok" : "badge--warn");
    render();
  });

  const importBtn = btn("Importer une voix…", {
    primary: true,
    onClick: async () => {
      importBtn.disabled = true;
      const prev = importBtn.textContent;
      importBtn.textContent = "Sélection du dossier…";
      try { await importFolder("piper", "tts"); }
      finally { importBtn.disabled = false; importBtn.textContent = prev; }
    },
  });

  const p = panel("Voix française (Piper)", { icon: "mic", actions: [statusBadge] });
  p.body.append(body, h("div", { class: "row mt-s" }, importBtn));

  root.append(
    note("Le TTS s'écrit en Phase 6 (docs/06). Importer une voix maintenant : c'est réel et conservé."),
    h("div", { class: "mt" }, p.el),
  );

  render();
  const n0 = state.models.filter((m) => m.type === "tts").length;
  statusBadge.textContent = n0 ? `Importé (${n0})` : "Manquant";
  statusBadge.className = "badge " + (n0 ? "badge--ok" : "badge--warn");

  return () => offs.forEach((o) => o());
}
