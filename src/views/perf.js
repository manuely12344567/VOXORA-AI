// Écran 5 — Performance : métriques réelles de capture + sections Phase 7/8.
import { state, on } from "../core.js";
import { h, panel, kpi, badge, note, kv } from "../ui.js";

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  const kRms = kpi("RMS actuel", { tone: "accent" });
  const kSamp = kpi("Samples 16 kHz");
  const kSeg = kpi("Segments VAD", { tone: "violet" });
  const kDrop = kpi("Drops");

  const lat = panel("Latence de bout en bout (E2E)", { icon: "gauge", actions: [badge("Phase 7", "idle")] });
  lat.body.append(
    kv([
      ["ASR (EN → texte)", "—"],
      ["MT (EN → FR)", "—"],
      ["TTS (FR → voix)", "—"],
      ["Total chaîne", "—"],
    ]),
    note("Mesurées uniquement quand la chaîne tournera (Phase 7). Aucun chiffre inventé : " +
         "les références de benchmark sont dans docs/03 (sources citées)."),
  );

  const res = panel("Ressources", { icon: "gear", actions: [badge("Phase 8", "idle")] });
  res.body.append(
    kv([
      ["Mémoire (RAM)", "—"],
      ["CPU", "—"],
      ["Budget par étage", "—"],
    ]),
    note("Les compteurs OS arriveront en Phase 8 (docs/06 §11 — optimisation)."),
  );

  function update() {
    const c = state.capture;
    kRms.set(c.active ? `${Math.round(Math.min(1, c.rms) * 100)} %` : "—");
    kSamp.set(c.active ? c.samples16k.toLocaleString("fr-FR") : "—");
    kSeg.set(c.active ? String(state.vad.segments) : "—");
    kDrop.set(c.active ? String(c.dropped) : "—");
  }
  sub("capture", update);
  sub("vad", update);

  root.append(
    h("div", { class: "grid grid--kpi" }, kRms.el, kSamp.el, kSeg.el, kDrop.el),
    h("div", { class: "grid grid--2 mt" }, lat.el, res.el),
  );
  update();

  return () => offs.forEach((o) => o());
}
