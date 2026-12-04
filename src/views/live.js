// Écran 3 — Live Studio : squelette réel (Phase 4-7) + états VAD/RMS vivants.
// Règle docs/11 : aucun bouton fictif — désactivé + raison visible.
import { state, on } from "../core.js";
import { h, panel, badge, btn, note, skeletonNote } from "../ui.js";

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  const signalBadge = badge("IDLE", "idle");
  const rmsV = h("span", { class: "v", text: "—" });
  const segV = h("span", { class: "v", text: "—" });

  const srcArea = h("div", { class: "col-area" },
    h("span", { class: "ph", text: "La transcription anglaise s'affichera ici (Phase 4 — ASR)." }));
  const tgtArea = h("div", { class: "col-area" },
    h("span", { class: "ph", text: "La traduction française s'affichera ici (Phase 5 — MT)." }));

  const src = panel("Source — English", {
    icon: "mic",
    actions: [h("select", { disabled: true, title: "Phase 4 — moteur ASR non branché", style: "width:auto" },
      h("option", { text: "Anglais (auto)" }))],
  });
  src.body.append(srcArea, note("Reconnaissance : Phase 4 (docs/06)."));

  const tgt = panel("Cible — Français", {
    icon: "wave",
    actions: [h("select", { disabled: true, title: "Phase 5 — moteur MT non branché", style: "width:auto" },
      h("option", { text: "Français" }))],
  });
  tgt.body.append(tgtArea, note("Traduction : Phase 5 (docs/06)."));

  const ctrl = panel("Contrôles", { icon: "gear" });
  ctrl.body.append(
    h("div", { class: "toggle-row" },
      h("span", { class: "toggle", "aria-hidden": "true" }),
      h("span", { text: "Micro / capture" }),
      badge("Phase 4", "idle")),
    note("Le toggle s'activera avec l'ASR — pas de simulation avant le branchement réel."),
    h("div", { class: "row mt-s" },
      btn("▶ Lecture automatique", { disabled: true, reason: "Phase 7 — pipeline complet (Phases 4 → 6)" }),
      btn("⏹ Stop", { disabled: true, reason: "Phase 7 — pipeline complet (Phases 4 → 6)" })),
    note("Phase 7 : boutons actifs uniquement quand la chaîne réelle tourne (docs/06)."),
  );

  const signal = panel("Signal (réel)", { icon: "wave", actions: [signalBadge] });
  signal.body.append(
    h("div", { class: "kv" },
      h("div", { class: "kv-row" }, h("span", { class: "k", text: "RMS" }), rmsV),
      h("div", { class: "kv-row" }, h("span", { class: "k", text: "Segments VAD" }), segV)),
    note("Ces valeurs viennent de la capture locale — elles vivent déjà pendant les Phases 4-7."),
  );

  function updateSignal() {
    const active = state.capture.active;
    const speaking = state.vad.event === "speaking" || state.capture.speaking;
    signalBadge.textContent = !active ? "IDLE" : speaking ? "PAROLE" : "CAPTURE";
    signalBadge.className =
      "badge " + (!active ? "badge--idle" : speaking ? "badge--violet" : "badge--accent");
    rmsV.textContent = active ? `${Math.round(Math.min(1, state.capture.rms) * 100)} %` : "—";
    segV.textContent = active ? String(state.vad.segments) : "—";
  }
  sub("capture", updateSignal);
  sub("vad", updateSignal);

  root.append(
    skeletonNote(
      "Ce module s'active en Phases 4-7 (docs/06). Les contrôles non branchés sont désactivés " +
      "avec leur raison affichée — règle « 0 bouton fictif » (docs/11)."),
    h("div", { class: "grid grid--2 mt" }, src.el, tgt.el),
    h("div", { class: "grid grid--2 mt" }, signal.el, ctrl.el),
  );
  updateSignal();

  return () => offs.forEach((o) => o());
}
