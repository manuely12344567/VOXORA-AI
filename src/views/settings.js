// Écran 6 — Réglages : périphérique (réel), stockage (réel), profils (Phase 4+).
import { state, on, refreshStatus } from "../core.js";
import { h, panel, badge, btn, note, kv } from "../ui.js";

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  const devPanel = panel("Périphérique d'entrée", {
    icon: "wave",
    actions: [btn("Rafraîchir", { ghost: true, onClick: () => refreshStatus() })],
  });
  const devBody = h("div");
  devPanel.body.append(devBody);

  function renderDev() {
    const c = state.capture;
    devBody.innerHTML = "";
    devBody.append(kv([
      ["Appareil par défaut", c.device || "—"],
      ["Fréquence", c.rateIn ? `${c.rateIn} Hz` : "—"],
      ["Canaux", c.channels ? String(c.channels) : "—"],
      ["Erreur WASAPI", c.error ?? "—"],
    ]));
    if (c.error) devBody.append(note(c.error, true));
  }
  sub("capture", renderDev);

  const storePanel = panel("Stockage", { icon: "box" });
  const storeBody = h("div");
  storePanel.body.append(storeBody, note("Les modèles vivent dans ces dossiers — aucun envoi réseau."));
  function renderStore() {
    storeBody.innerHTML = "";
    storeBody.append(kv([
      ["Données (roaming)", state.paths.dataDir || "—"],
      ["Modèles (local)", state.paths.dataLocalDir || "—"],
    ]));
  }
  sub("paths", renderStore);

  const profPanel = panel("Profil qualité", { icon: "gear", actions: [badge("Phase 4", "idle")] });
  profPanel.body.append(
    h("div", { class: "radio-cards" },
      h("div", { class: "radio-card" }, h("b", { text: "ECO" }), "Whisper tiny · ~150 Mo"),
      h("div", { class: "radio-card" }, h("b", { text: "BALANCED" }), "Moonshine base · ~106 Mo"),
      h("div", { class: "radio-card" }, h("b", { text: "QUALITY" }), "Parakeet INT8 · ~460 Mo")),
    note("Le choix s'appliquera aux moteurs dès leur arrivée (Phase 4) — désactivé tant que " +
         "rien ne le consomme (règle 0 bouton fictif)."),
  );

  const aboutPanel = panel("À propos", { icon: "grid" });
  aboutPanel.body.append(kv([
    ["Application", "VOXORA AI v0.2.0"],
    ["Plateforme", "Windows · WASAPI (sortie mixée)"],
    ["Licence", "MIT"],
    ["Phase courante", "3 — Interface premium (docs/06 v1.1)"],
  ]));

  root.append(
    h("div", { class: "grid grid--2" }, devPanel.el, storePanel.el),
    h("div", { class: "grid grid--2 mt" }, profPanel.el, aboutPanel.el),
  );
  renderDev();
  renderStore();

  return () => offs.forEach((o) => o());
}
