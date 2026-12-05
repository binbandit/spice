// The panel's stylesheet, as a string so it works in a shadow root (overlay) and a plain page alike, with no
// bundler CSS handling. Every class is `sd-` prefixed.

// One set of dark tokens, applied by the system preference unless a mount forces a theme.
const darkTokens = `
  --sd-bg: #17171a;
  --sd-bg-subtle: #1d1d21;
  --sd-bg-hover: #25252a;
  --sd-bg-selected: #1c2740;
  --sd-fg: #ececf0;
  --sd-fg-muted: #a0a0aa;
  --sd-fg-faint: #6c6c76;
  --sd-border: #2b2b31;
  --sd-border-strong: #3a3a42;
  --sd-accent: #7aa2ff;
  --sd-accent-soft: rgba(122, 162, 255, 0.14);
  --sd-flash: rgba(122, 162, 255, 0.18);
  --sd-green: #4ade80;
  --sd-amber: #fbbf24;
  --sd-red: #fb923c;
  --sd-violet: #c58af9;
  --sd-teal: #2dd4bf;
  --sd-shadow: 0 10px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08);
  color-scheme: dark;
`;

export const panelStyles = `
.sd-theme {
  --sd-bg: #ffffff;
  --sd-bg-subtle: #f7f7f8;
  --sd-bg-hover: #f0f0f2;
  --sd-bg-selected: #e9f0fd;
  --sd-fg: #1c1c1f;
  --sd-fg-muted: #66666e;
  --sd-fg-faint: #9b9ba3;
  --sd-border: #e4e4e8;
  --sd-border-strong: #d2d2d8;
  --sd-accent: #2563eb;
  --sd-accent-soft: rgba(37, 99, 235, 0.1);
  --sd-flash: rgba(37, 99, 235, 0.14);
  --sd-green: #15803d;
  --sd-amber: #a16207;
  --sd-red: #c2410c;
  --sd-violet: #7c3aed;
  --sd-teal: #0f766e;
  --sd-shadow: 0 8px 28px rgba(15, 15, 20, 0.14), 0 0 0 1px rgba(15, 15, 20, 0.06);
  --sd-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  --sd-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;

  color: var(--sd-fg);
  font: 12px/1.4 var(--sd-sans);
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  .sd-theme:not([data-theme="light"]) {
${darkTokens}
  }
}
.sd-theme[data-theme="dark"] {
${darkTokens}
}
.sd-theme *, .sd-theme *::before, .sd-theme *::after { box-sizing: border-box; }
.sd-theme button, .sd-theme input { font: inherit; color: inherit; }
.sd-theme :focus-visible { outline: 2px solid var(--sd-accent); outline-offset: -2px; }

.sd-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--sd-bg);
}
.sd-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0 8px;
  border-bottom: 1px solid var(--sd-border);
  background: var(--sd-bg-subtle);
  flex: none;
}
.sd-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 2px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.sd-mark {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: linear-gradient(135deg, #f59e0b, #d97706);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
}
.sd-tabs { display: flex; gap: 2px; height: 100%; }
.sd-tab {
  position: relative;
  display: flex;
  align-items: center;
  height: 100%;
  padding: 0 10px;
  border: 0;
  background: none;
  color: var(--sd-fg-muted);
  cursor: pointer;
}
.sd-tab:hover { color: var(--sd-fg); }
.sd-tab[aria-selected="true"] { color: var(--sd-fg); font-weight: 500; }
.sd-tab[aria-selected="true"]::after {
  content: "";
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--sd-accent);
}
.sd-count { margin-left: 2px; color: var(--sd-fg-faint); font-weight: 400; }
.sd-spacer { flex: 1; }
.sd-search {
  width: 200px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--sd-border);
  border-radius: 6px;
  background: var(--sd-bg);
  outline: none;
}
.sd-search:focus { border-color: var(--sd-accent); box-shadow: 0 0 0 3px var(--sd-accent-soft); }
.sd-search::placeholder { color: var(--sd-fg-faint); }
.sd-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: none;
  color: var(--sd-fg-muted);
  cursor: pointer;
  white-space: nowrap;
}
.sd-button:hover:enabled { background: var(--sd-bg-hover); color: var(--sd-fg); }
.sd-button:disabled { opacity: 0.45; cursor: default; }
.sd-button[aria-pressed="true"] { color: var(--sd-accent); background: var(--sd-accent-soft); }
.sd-button-bordered { border-color: var(--sd-border); background: var(--sd-bg); color: var(--sd-fg); }
.sd-icon { width: 14px; height: 14px; flex: none; }
.sd-status { display: flex; align-items: center; gap: 6px; max-width: 240px; padding: 0 6px; color: var(--sd-fg-muted); }
.sd-status-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sd-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--sd-fg-faint); flex: none; }
.sd-dot[data-state="live"] { background: var(--sd-green); }
.sd-dot[data-state="paused"] { background: var(--sd-amber); }
.sd-divider { width: 1px; height: 16px; margin: 0 4px; background: var(--sd-border); }

.sd-warning {
  padding: 6px 12px;
  border-bottom: 1px solid var(--sd-border);
  background: color-mix(in srgb, var(--sd-amber) 10%, var(--sd-bg));
  color: var(--sd-fg);
  flex: none;
}
.sd-page { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sd-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 32px;
  padding: 0 12px;
  border-bottom: 1px solid var(--sd-border);
  color: var(--sd-fg-muted);
  flex: none;
}
.sd-check { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
.sd-check input { margin: 0; accent-color: var(--sd-accent); }
.sd-scroll { flex: 1; min-height: 0; overflow: auto; }

.sd-table { width: 100%; border-collapse: separate; border-spacing: 0; }
.sd-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  height: 26px;
  padding: 0 12px;
  border-bottom: 1px solid var(--sd-border);
  background: var(--sd-bg);
  color: var(--sd-fg-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}
.sd-table td {
  height: 26px;
  padding: 0 12px;
  border-bottom: 1px solid var(--sd-border);
  white-space: nowrap;
}
.sd-table .sd-num { text-align: right; width: 1%; }
.sd-table .sd-fit { width: 1%; }
.sd-table tbody tr:hover { background: var(--sd-bg-hover); }
.sd-table tbody tr[data-selected="true"] { background: var(--sd-bg-selected); }
.sd-name { font-family: var(--sd-mono); font-size: 11.5px; }
.sd-name-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  text-align: left;
}
.sd-name-button:hover .sd-name { color: var(--sd-accent); text-decoration: underline; text-underline-offset: 2px; }
.sd-muted { color: var(--sd-fg-muted); }
.sd-faint { color: var(--sd-fg-faint); }
.sd-cell-name { display: inline-flex; align-items: baseline; gap: 4px; }
.sd-cell-name .sd-chevron { align-self: center; }
.sd-indent { display: inline-block; width: 16px; flex: none; }
.sd-chevron {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: var(--sd-fg-muted);
  cursor: pointer;
}
.sd-chevron:hover { background: var(--sd-bg-hover); color: var(--sd-fg); }
.sd-chevron svg { transition: transform 120ms ease; }
.sd-chevron[aria-expanded="true"] svg, .sd-chevron[data-open="true"] svg { transform: rotate(90deg); }
.sd-badge {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--sd-bg-hover);
  color: var(--sd-fg-muted);
  font-size: 11px;
}
.sd-badge[data-tone="named"] { color: var(--sd-accent); background: var(--sd-accent-soft); }
.sd-badge[data-tone="derived"] { color: var(--sd-violet); background: color-mix(in srgb, var(--sd-violet) 12%, transparent); }
.sd-badge[data-tone="resource"] { color: var(--sd-teal); background: color-mix(in srgb, var(--sd-teal) 12%, transparent); }
.sd-badge[data-tone="family"] { color: var(--sd-amber); background: color-mix(in srgb, var(--sd-amber) 12%, transparent); }
.sd-badge[data-tone="serve"] { color: var(--sd-teal); background: color-mix(in srgb, var(--sd-teal) 12%, transparent); }
.sd-badge[data-tone="bridge"] { color: var(--sd-accent); background: var(--sd-accent-soft); }
.sd-badges { display: inline-flex; gap: 4px; }
.sd-badge[data-tone="loading"] { color: var(--sd-amber); background: color-mix(in srgb, var(--sd-amber) 12%, transparent); }
.sd-over-count { color: var(--sd-red); font-weight: 500; }
.sd-badge[data-tone="over"] { color: var(--sd-red); background: color-mix(in srgb, var(--sd-red) 12%, transparent); }
.sd-cell-num { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; }
/* Two header rows: group names over their columns, each row sticky at its own offset. */
.sd-grouped tr + tr th { top: 26px; }
.sd-grouped th[rowspan] { vertical-align: bottom; padding-bottom: 6px; }
.sd-table .sd-group { text-align: center; height: 22px; color: var(--sd-fg); }
.sd-table .sd-group-start { border-left: 1px solid var(--sd-border); }
.sd-table tbody tr[data-gone="true"] td { opacity: 0.55; }
.sd-table td[data-over="true"] { color: var(--sd-red); background: color-mix(in srgb, var(--sd-red) 10%, transparent); font-weight: 500; }
.sd-status-cell { display: inline-flex; align-items: center; gap: 6px; }
.sd-status-cell[data-status="computed"], .sd-status-cell[data-status="ready"] { color: var(--sd-green); }
.sd-status-cell[data-status="stale"], .sd-status-cell[data-status="loading"] { color: var(--sd-amber); }
.sd-status-cell[data-status="failed"], .sd-status-cell[data-status="unavailable"] { color: var(--sd-red); }
.sd-commit[data-kind="transition"] { color: var(--sd-violet); }
.sd-empty {
  display: grid;
  place-items: center;
  height: 100%;
  min-height: 120px;
  padding: 24px;
  color: var(--sd-fg-muted);
  text-align: center;
}
.sd-empty strong { display: block; margin-bottom: 4px; color: var(--sd-fg); font-weight: 500; }

.sd-split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(180px, 260px) 1fr; }
.sd-list { overflow: auto; border-right: 1px solid var(--sd-border); padding: 4px; }
.sd-list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border: 0;
  border-radius: 5px;
  background: none;
  cursor: pointer;
  text-align: left;
}
.sd-list-item:hover { background: var(--sd-bg-hover); }
.sd-list-item[aria-current="true"] { background: var(--sd-bg-selected); }
.sd-list-item .sd-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sd-detail { min-width: 0; display: flex; flex-direction: column; }
.sd-detail-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid var(--sd-border);
  flex: none;
}
.sd-detail-title { font-family: var(--sd-mono); font-size: 12.5px; font-weight: 600; }
.sd-detail-body { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px 16px; }
.sd-note { padding: 6px 12px; border-bottom: 1px solid var(--sd-border); color: var(--sd-amber); flex: none; }

.sd-tree { font-family: var(--sd-mono); font-size: 11.5px; line-height: 20px; }
.sd-tree ul { list-style: none; margin: 0; padding: 0 0 0 16px; }
.sd-tree > ul { padding-left: 0; }
.sd-tree li { white-space: nowrap; }
.sd-tree .sd-chevron, .sd-tree .sd-indent { vertical-align: middle; margin-top: -2px; }
.sd-tree-toggle {
  display: inline-block;
  padding: 0 4px 0 0;
  line-height: inherit;
  border: 0;
  border-radius: 3px;
  background: none;
  cursor: pointer;
}
.sd-tree-toggle:hover { background: var(--sd-bg-hover); }
.sd-key { color: var(--sd-fg); }
.sd-punct { color: var(--sd-fg-faint); }
.sd-v-string { color: var(--sd-green); }
.sd-v-number { color: var(--sd-accent); }
.sd-v-bool, .sd-v-null { color: var(--sd-violet); }
.sd-v-tag { color: var(--sd-teal); }
.sd-v-cut { color: var(--sd-amber); font-style: italic; }
.sd-summary { color: var(--sd-fg-faint); }

/* Flex plus \`margin: auto\` centers a graph that fits and scrolls one that does not, without clipping its start. */
.sd-graph { flex: 1; min-height: 0; display: flex; overflow: auto; background:
  radial-gradient(circle, var(--sd-border) 1px, transparent 1px) 0 0 / 16px 16px; }
.sd-graph svg { display: block; flex: none; margin: auto; }
.sd-node-box { fill: var(--sd-bg); stroke: var(--sd-border-strong); stroke-width: 1; }
.sd-node text { fill: var(--sd-fg); font: 11.5px var(--sd-mono); }
.sd-node .sd-node-kind { fill: var(--sd-fg-faint); font: 10px var(--sd-sans); }
.sd-node { cursor: pointer; outline: none; }
.sd-node:focus-visible .sd-node-box { stroke: var(--sd-accent); stroke-width: 2; }
.sd-node:hover .sd-node-box { stroke: var(--sd-accent); }
.sd-node[data-tone="derived"] .sd-node-bar { fill: var(--sd-violet); }
.sd-node[data-tone="named"] .sd-node-bar { fill: var(--sd-accent); }
.sd-node[data-tone="resource"] .sd-node-bar { fill: var(--sd-teal); }
.sd-node[data-tone="declared"] .sd-node-bar { fill: var(--sd-fg-faint); }
.sd-node[data-focus="self"] .sd-node-box { stroke: var(--sd-accent); stroke-width: 1.5; }
.sd-node[data-focus="near"] .sd-node-box { stroke: var(--sd-accent); }
.sd-node[data-focus="far"] { opacity: 0.45; }
.sd-edge { fill: none; stroke: var(--sd-fg-faint); stroke-width: 1.25; }
.sd-edge[data-focus="near"] { stroke: var(--sd-accent); stroke-width: 1.5; }
.sd-edge[data-focus="far"] { opacity: 0.3; }
.sd-arrow { fill: context-stroke; }

.sd-form { display: flex; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--sd-border); flex: none; }
.sd-form .sd-search { flex: 1; width: auto; font-family: var(--sd-mono); font-size: 11.5px; }
.sd-error { color: var(--sd-red); }
.sd-form-error { padding: 8px 12px; border-bottom: 1px solid var(--sd-border); flex: none; }
.sd-stack { display: inline-flex; flex-wrap: wrap; gap: 0 12px; }
.sd-facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; padding: 10px 12px 4px; }
.sd-facts dt { color: var(--sd-fg-muted); }
.sd-facts dd { margin: 0; }
.sd-section-title {
  padding: 12px 12px 6px;
  color: var(--sd-fg-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

/* The overlay: a launcher pill and a bottom drawer. */
.sd-launcher {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483646;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 12px 0 10px;
  border: 0;
  border-radius: 15px;
  background: var(--sd-bg);
  box-shadow: var(--sd-shadow);
  color: var(--sd-fg);
  font: 500 12px/1 var(--sd-sans);
  cursor: pointer;
}
.sd-launcher:hover { background: var(--sd-bg-subtle); }
.sd-launcher kbd { color: var(--sd-fg-faint); font: 11px var(--sd-sans); }
.sd-drawer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  box-shadow: var(--sd-shadow);
}
.sd-resize {
  height: 5px;
  margin-bottom: -5px;
  position: relative;
  z-index: 2;
  cursor: ns-resize;
  flex: none;
}
.sd-resize:hover, .sd-resize[data-active="true"] { background: var(--sd-accent); opacity: 0.5; }
`;
