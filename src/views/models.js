// Écran 2 — Model Manager : 3 emplacements (ASR/MT/TTS) + liste des importés.
// C'est l'écran prioritaire : les imports s'y font et s'y voient (Phase 3).
import { state, on, importFolder, hasType, modelsOfType } from "../core.js";
import { h, panel, badge, btn, note, emptyState } from "../ui.js";

const SLOTS = [
  {
    kind: "asr", title: "Reconnaissance (ASR)", engineLabel: "moteur",
    engines: [
      ["sherpa-onnx", "sherpa-onnx — Moonshine / Parakeet (ONNX)"],
      ["faster-whisper", "faster-whisper — CTranslate2 (fallback)"],
      ["whisper", "whisper — openai/whisper.cpp"],
    ],
    defaultEngine: "sherpa-onnx",
    desc: "Transforme le parlé anglais en texte (Phase 4). Défaut docs/02 : Moonshine streaming.",
    files: "sherpa-onnx : *.onnx + *.onnx.json  ·  faster-whisper : model.bin + config.json",
  },
  {
    kind: "mt", title: "Traduction (MT)", engineLabel: "moteur",
    engines: [["ctranslate2", "ctranslate2 — opus-mt-en-fr (CT2)"]],
    defaultEngine: "ctranslate2",
    desc: "Traduit l'anglais vers le français (Phase 5). Défaut docs/02 : opus-mt-en-fr INT8.",
    files: "model.bin (CTranslate2) + vocab / config — dossier « opus-mt-en-fr »",
  },
  {
    kind: "tts", title: "Synthèse vocale (TTS)", engineLabel: "moteur",
    engines: [["piper", "piper — voix ONNX"]],
    defaultEngine: "piper",
    desc: "Restitue la traduction en voix française (Phase 6). Défaut docs/02 : siwis.",
    files: "fr_FR-*.onnx + fr_FR-*.onnx.json (Piper) — les2 fichiers ensemble",
  },
];

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  const countBadge = badge("0", "idle");
  const storageLine = note("Stockage : …");

  const list = h("div", { class: "imp-list" });

  // ---- construction des cartes ----
  const cards = SLOTS.map((s) => {
    const status = badge("…", "idle");
    const line = h("div", { class: "note", hidden: true });

    const engineSelect = s.engines.length > 1
      ? h("select", { id: `eng-${s.kind}`, "aria-label": `Moteur ${s.kind}` },
          ...s.engines.map(([v, t]) => h("option", { value: v, text: t, selected: v === s.defaultEngine })))
      : h("div", { class: "mono muted", text: s.engines[0][0] });

    const importBtn = btn("Importer un dossier…", {
      primary: true,
      onClick: async () => {
        const engine = s.engines.length > 1
          ? (document.getElementById(`eng-${s.kind}`)?.value ?? s.defaultEngine)
          : s.defaultEngine;
        importBtn.disabled = true;
        const prev = importBtn.textContent;
        importBtn.textContent = "Sélection du dossier…";
        line.hidden = false;
        line.className = "note";
        line.style.color = "";
        line.textContent = "";
        try {
          const res = await importFolder(engine, s.kind);
          if (res == null) { line.textContent = "Import annulé."; return; }
          if (res.ok) {
            line.style.color = "var(--ok)";
            line.textContent = `Importé ✓ — ${res.path}`;
          } else {
            line.className = "note note--warn";
            line.textContent = `Échec : ${res.error}`;
          }
        } finally {
          importBtn.disabled = false;
          importBtn.textContent = prev;
        }
      },
    });

    const card = h("div", { class: "slot" },
      h("div", { class: "slot-head" },
        h("span", { class: "slot-kind", text: s.kind.toUpperCase() }),
        h("span", { class: "slot-name", text: s.title }),
        status),
      h("p", { class: "slot-desc", text: s.desc }),
      h("div", { class: "slot-files", text: s.files }),
      s.engines.length > 1
        ? h("label", { class: "field", for: `eng-${s.kind}`, text: "Moteur" })
        : h("div", { class: "field", text: "Moteur" }),
      engineSelect,
      h("div", { class: "row" }, importBtn),
      line,
    );
    return { s, status, line, card };
  });

  function refreshCards() {
    for (const { s, status } of cards) {
      const n = modelsOfType(s.kind).length;
      if (n > 0) {
        status.textContent = `Importé (${n})`;
        status.className = "badge badge--ok";
      } else {
        status.textContent = "Manquant";
        status.className = "badge badge--warn";
      }
    }
  }

  // ---- liste des importés ----
  function renderList() {
    list.innerHTML = "";
    countBadge.textContent = String(state.models.length);
    if (!state.models.length) {
      list.append(emptyState(
        "Aucun modèle importé",
        "Utilisez les cartes ci-dessus — tout est stocké en local, aucun envoi réseau.",
      ));
      return;
    }
    for (const m of state.models) {
      const lic = m.license || "";
      const licTone = /NC|AGPL/i.test(lic) ? "warn" : lic ? "ok" : "idle";
      const typeTone = m.type === "asr" ? "accent" : m.type === "mt" ? "violet" : "ok";
      list.append(
        h("div", { class: "imp-item" },
          badge(m.type, typeTone),
          h("div", { class: "imp-main" },
            h("div", { class: "imp-id", text: `${m.engine} · ${m.id}` }),
            h("div", { class: "imp-path", title: m.local_path, text: m.local_path })),
          m.license ? badge(lic, licTone) : badge("licence —", "idle")),
      );
    }
  }

  function updateStorage() {
    storageLine.textContent = state.paths.dataLocalDir
      ? `Stockage local : ${state.paths.dataLocalDir}`
      : "Stockage local : …";
  }

  sub("models", () => { refreshCards(); renderList(); });
  sub("paths", updateStorage);

  const impPanel = panel("Modèles importés", { icon: "box", actions: [countBadge] });
  impPanel.body.append(list, storageLine);

  root.append(
    h("div", { class: "skeleton-note" },
      h("span", { text: "📦" }),
      h("span", {
        text: "3 emplacements à remplir (kit ~250 Mo, docs/02) : ASR → Moonshine, MT → opus-mt-en-fr, TTS → Piper siwis. " +
              "Le détail d'une erreur de format s'affiche en rouge sous la carte et en bannière.",
      })),
    h("div", { class: "grid grid--slots mt" }, ...cards.map((c) => c.card)),
    h("div", { class: "mt" }, impPanel.el),
  );

  refreshCards();
  renderList();
  updateStorage();

  return () => offs.forEach((o) => o());
}
