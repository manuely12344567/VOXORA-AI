// ============================================================
// VOXORA AI — helpers DOM (petite bibliothèque, zéro dépendance)
// ============================================================

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "html") el.innerHTML = v; // uniquement interne/contrôlé
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "object") { try { el[k] = v; } catch { el.setAttribute(k, String(v)); } }
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function badge(text, tone = "idle") {
  return h("span", { class: `badge badge--${tone}`, text });
}

// Bouton ; si disabled + reason : désactivé + raison affichée (règle 0 bouton fictif)
export function btn(label, { primary, danger, ghost, disabled, reason, onClick, block, title } = {}) {
  const b = h("button", {
    type: "button",
    class: [
      "btn",
      primary && "btn--primary",
      danger && "btn--danger",
      ghost && "btn--ghost",
      block && "btn--block",
    ].filter(Boolean).join(" "),
    disabled: !!disabled,
    onClick,
    title: title ?? (disabled ? reason : undefined),
    text: label,
  });
  return b;
}

export function note(text, warn = false) {
  return h("p", { class: `note${warn ? " note--warn" : ""}`, text });
}

const ICONS = {
  wave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 12h3l2.5-6 3.5 12 3-9 2 3h4"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 8.5v7l-9 5-9-5v-7l9-5 9 5Z"/><path d="M3.5 8.5 12 13l8.5-4.5M12 13v7"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.3"/><circle cx="10" cy="17" r="2.3"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
};

export function panel(title, { icon = "grid", actions = [] } = {}) {
  const body = h("div", { class: "panel-body" });
  const head = h(
    "div", { class: "panel-head" },
    h("span", { class: "panel-icon", html: ICONS[icon] ?? ICONS.grid }),
    h("h2", { class: "panel-title", text: title }),
    actions.length ? h("div", { class: "panel-actions" }, ...actions) : null,
  );
  const el = h("section", { class: "panel" }, head, body);
  return { el, body, head, actions };
}

export function kpi(label, { initial = "—", tone = "" } = {}) {
  const val = h("span", { class: `kpi-val ${tone ? "kpi-val--" + tone : ""}`, text: initial });
  const el = h("div", { class: "kpi-card" }, h("div", { class: "kpi-label", text: label }), val);
  return { el, set: (v) => { val.textContent = v; } };
}

export function kv(rows) {
  return h("div", { class: "kv" },
    ...rows.map(([k, v]) =>
      h("div", { class: "kv-row" }, h("span", { class: "k", text: k }), h("span", { class: "v", text: v ?? "—" }))));
}

export function emptyState(title, subtitle) {
  return h("div", { class: "empty" },
    h("span", { html: ICONS.box }),
    h("b", { text: title }),
    h("span", { class: "muted", text: subtitle ?? "" }));
}

export function skeletonNote(text) {
  return h("div", { class: "skeleton-note" }, h("span", { text: "🔒" }), h("span", { text }));
}
