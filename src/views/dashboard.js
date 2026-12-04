// Écran 1 — Tableau de bord : KPI temps réel, capture, visualiseur, journal.
import { state, on, toggleCapture } from "../core.js";
import { h, panel, kpi, badge, btn, note } from "../ui.js";

const kvRow = (k, vEl) => h("div", { class: "kv-row" }, h("span", { class: "k", text: k }), vEl);

export function mount(root) {
  const offs = [];
  const sub = (e, fn) => offs.push(on(e, fn));

  // ---- KPI ----
  const kRms = kpi("RMS actuel", { tone: "accent" });
  const kSamp = kpi("Samples 16 kHz");
  const kSeg = kpi("Segments VAD", { tone: "violet" });
  const kDrop = kpi("Drops");

  // ---- panneau Capture ----
  const statut = badge("IDLE", "idle");
  const deviceV = h("span", { class: "v", text: "—" });
  const rcV = h("span", { class: "v", text: "—" });
  const errV = h("span", { class: "v", text: "—" });
  const capBtn = btn("● Démarrer la capture", { primary: true, onClick: () => toggleCapture() });

  const canvas = h("canvas", {
    class: "viz", role: "img",
    "aria-label": "Visualiseur du signal d'entrée (RMS)",
  });

  const cap = panel("Capture système", { icon: "wave", actions: [statut] });
  cap.body.append(
    h("div", { class: "kv" },
      kvRow("Périphérique", deviceV),
      kvRow("Entrée", rcV),
      kvRow("Erreurs WASAPI", errV)),
    h("div", { class: "mt-s" }, canvas),
    h("div", { class: "row mt-s" }, capBtn,
      h("span", { class: "spacer" }),
      note("Capture locale : sortie mixée WASAPI (boucle locale, aucun micro requis).")),
  );

  // ---- panneau Journal ----
  const journalBox = h("div", { class: "journal" });
  function appendLine(line) {
    const div = h("div", line.err ? { class: "err" } : {},
      h("span", { class: "t", text: `[${line.t}] ` }), line.msg);
    journalBox.append(div);
    while (journalBox.children.length > 250) journalBox.firstChild.remove();
    journalBox.scrollTop = journalBox.scrollHeight;
  }
  state.journal.forEach(appendLine);
  sub("journal", appendLine);

  const jour = panel("Journal", {
    icon: "grid",
    actions: [btn("Modèles →", { ghost: true, onClick: () => { location.hash = "#/models"; } })],
  });
  jour.body.append(
    journalBox,
    note("Journal local. Les erreurs s'affichent aussi en bannière rouge en haut."),
  );

  // ---- visualiseur ----
  function draw() {
    const w = canvas.clientWidth, hh = canvas.clientHeight;
    if (!w || !hh) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hh * dpr);
    }
    const c = canvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, hh);
    c.strokeStyle = "rgba(255,255,255,0.05)";
    c.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75]) {
      c.beginPath(); c.moveTo(0, hh * f); c.lineTo(w, hh * f); c.stroke();
    }
    if (!state.capture.active) {
      c.fillStyle = "#565e7a";
      c.font = "12px system-ui, sans-serif";
      c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText("En attente de la capture — « Démarrer la capture » en haut à droite", w / 2, hh / 2);
      return;
    }
    const hist = state.rmsHistory;
    if (!hist.length) return;
    const maxBars = Math.max(8, Math.floor(w / 7));
    const data = hist.slice(-maxBars);
    const bw = w / data.length;
    const speaking = state.capture.speaking || state.vad.event === "speaking";
    for (let i = 0; i < data.length; i++) {
      const raw = Math.max(0, Number(data[i].v) || 0);
      const v = Math.min(1, Math.sqrt(raw)); // échelle racine (mètres audio)
      const bh = Math.max(2, v * hh * 0.92);
      c.fillStyle = speaking ? "rgba(167,139,250,0.9)" : "rgba(34,211,238,0.75)";
      c.fillRect(i * bw + 1, hh - bh, Math.max(1.5, bw - 2), bh);
    }
  }

  // ---- mise à jour depuis l'état ----
  function update() {
    const c = state.capture;
    const speaking = c.speaking || state.vad.event === "speaking";
    kRms.set(c.active ? `${Math.round(Math.min(1, c.rms) * 100)} %` : "—");
    kSamp.set(c.active ? c.samples16k.toLocaleString("fr-FR") : "—");
    kSeg.set(c.active ? String(state.vad.segments) : "—");
    kDrop.set(c.active ? String(c.dropped) : "—");
    deviceV.textContent = c.device || "—";
    rcV.textContent = c.rateIn ? `${c.rateIn} Hz · ${c.channels} ch` : "—";
    errV.textContent = c.error ?? "—";
    errV.style.color = c.error ? "var(--danger)" : "";
    statut.textContent = !c.active ? "IDLE" : speaking ? "PAROLE" : "CAPTURE";
    statut.className =
      "badge " + (!c.active ? "badge--idle" : speaking ? "badge--violet" : "badge--accent");
    capBtn.textContent = c.active ? "■ Arrêter la capture" : "● Démarrer la capture";
    draw();
  }

  sub("capture", update);
  sub("vad", update);
  const onResize = () => draw();
  window.addEventListener("resize", onResize);

  root.append(
    h("div", { class: "grid grid--kpi" }, kRms.el, kSamp.el, kSeg.el, kDrop.el),
    h("div", { class: "grid grid--2 mt" }, cap.el, jour.el),
  );
  update();

  return () => {
    window.removeEventListener("resize", onResize);
    offs.forEach((o) => o());
  };
}
