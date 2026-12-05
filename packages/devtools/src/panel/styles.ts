// The panel's stylesheet, as a string so it works in a shadow root (overlay) and a plain page alike, with no
// bundler CSS handling. Every class is `dd-` prefixed.

// One set of dark tokens, applied by the system preference unless a mount forces a theme.
const darkTokens = `
  --dd-bg: #17171a;
  --dd-bg-subtle: #1d1d21;
  --dd-bg-hover: #25252a;
  --dd-bg-selected: #1c2740;
  --dd-fg: #ececf0;
  --dd-fg-muted: #a0a0aa;
  --dd-fg-faint: #6c6c76;
  --dd-border: #2b2b31;
  --dd-border-strong: #3a3a42;
  --dd-accent: #7aa2ff;
  --dd-accent-soft: rgba(122, 162, 255, 0.14);
  --dd-flash: rgba(122, 162, 255, 0.18);
  --dd-green: #4ade80;
  --dd-amber: #fbbf24;
  --dd-red: #fb923c;
  --dd-violet: #c58af9;
  --dd-teal: #2dd4bf;
  --dd-shadow: 0 10px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08);
  color-scheme: dark;
`;

export const panelStyles = `
.dd-theme {
  --dd-bg: #ffffff;
  --dd-bg-subtle: #f7f7f8;
  --dd-bg-hover: #f0f0f2;
  --dd-bg-selected: #e9f0fd;
  --dd-fg: #1c1c1f;
  --dd-fg-muted: #66666e;
  --dd-fg-faint: #9b9ba3;
  --dd-border: #e4e4e8;
  --dd-border-strong: #d2d2d8;
  --dd-accent: #2563eb;
  --dd-accent-soft: rgba(37, 99, 235, 0.1);
  --dd-flash: rgba(37, 99, 235, 0.14);
  --dd-green: #15803d;
  --dd-amber: #a16207;
  --dd-red: #c2410c;
  --dd-violet: #7c3aed;
  --dd-teal: #0f766e;
  --dd-shadow: 0 8px 28px rgba(15, 15, 20, 0.14), 0 0 0 1px rgba(15, 15, 20, 0.06);
  --dd-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  --dd-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;

  color: var(--dd-fg);
  font: 12px/1.4 var(--dd-sans);
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  .dd-theme:not([data-theme="light"]) {
${darkTokens}
  }
}
.dd-theme[data-theme="dark"] {
${darkTokens}
}
.dd-theme *, .dd-theme *::before, .dd-theme *::after { box-sizing: border-box; }
.dd-theme button, .dd-theme input { font: inherit; color: inherit; }
.dd-theme :focus-visible { outline: 2px solid var(--dd-accent); outline-offset: -2px; }

.dd-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--dd-bg);
}
.dd-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0 8px;
  border-bottom: 1px solid var(--dd-border);
  background: var(--dd-bg-subtle);
  flex: none;
}
.dd-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 2px;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.dd-mark {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: linear-gradient(135deg, #f59e0b, #d97706);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
}
.dd-tabs { display: flex; gap: 2px; height: 100%; }
.dd-tab {
  position: relative;
  display: flex;
  align-items: center;
  height: 100%;
  padding: 0 10px;
  border: 0;
  background: none;
  color: var(--dd-fg-muted);
  cursor: pointer;
}
.dd-tab:hover { color: var(--dd-fg); }
.dd-tab[aria-selected="true"] { color: var(--dd-fg); font-weight: 500; }
.dd-tab[aria-selected="true"]::after {
  content: "";
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--dd-accent);
}
.dd-count { margin-left: 2px; color: var(--dd-fg-faint); font-weight: 400; }
.dd-spacer { flex: 1; }
.dd-search {
  width: 200px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--dd-border);
  border-radius: 6px;
  background: var(--dd-bg);
  outline: none;
}
.dd-search:focus { border-color: var(--dd-accent); box-shadow: 0 0 0 3px var(--dd-accent-soft); }
.dd-search::placeholder { color: var(--dd-fg-faint); }
.dd-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: none;
  color: var(--dd-fg-muted);
  cursor: pointer;
  white-space: nowrap;
}
.dd-button:hover:enabled { background: var(--dd-bg-hover); color: var(--dd-fg); }
.dd-button:disabled { opacity: 0.45; cursor: default; }
.dd-button[aria-pressed="true"] { color: var(--dd-accent); background: var(--dd-accent-soft); }
.dd-button-bordered { border-color: var(--dd-border); background: var(--dd-bg); color: var(--dd-fg); }
.dd-icon { width: 14px; height: 14px; flex: none; }
.dd-status { display: flex; align-items: center; gap: 6px; max-width: 240px; padding: 0 6px; color: var(--dd-fg-muted); }
.dd-status-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dd-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dd-fg-faint); flex: none; }
.dd-dot[data-state="live"] { background: var(--dd-green); }
.dd-dot[data-state="paused"] { background: var(--dd-amber); }
.dd-divider { width: 1px; height: 16px; margin: 0 4px; background: var(--dd-border); }

.dd-warning {
  padding: 6px 12px;
  border-bottom: 1px solid var(--dd-border);
  background: color-mix(in srgb, var(--dd-amber) 10%, var(--dd-bg));
  color: var(--dd-fg);
  flex: none;
}
.dd-page { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.dd-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 32px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dd-border);
  color: var(--dd-fg-muted);
  flex: none;
}
.dd-check { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none; }
.dd-check input { margin: 0; accent-color: var(--dd-accent); }
.dd-scroll { flex: 1; min-height: 0; overflow: auto; }

.dd-table { width: 100%; border-collapse: separate; border-spacing: 0; }
.dd-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  height: 26px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dd-border);
  background: var(--dd-bg);
  color: var(--dd-fg-muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}
.dd-table td {
  height: 26px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dd-border);
  white-space: nowrap;
}
.dd-table .dd-num { text-align: right; width: 1%; }
.dd-table .dd-fit { width: 1%; }
.dd-table tbody tr:hover { background: var(--dd-bg-hover); }
.dd-table tbody tr[data-selected="true"] { background: var(--dd-bg-selected); }
.dd-name { font-family: var(--dd-mono); font-size: 11.5px; }
.dd-name-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  text-align: left;
}
.dd-name-button:hover .dd-name { color: var(--dd-accent); text-decoration: underline; text-underline-offset: 2px; }
.dd-muted { color: var(--dd-fg-muted); }
.dd-faint { color: var(--dd-fg-faint); }
.dd-cell-name { display: inline-flex; align-items: baseline; gap: 4px; }
.dd-cell-name .dd-chevron { align-self: center; }
.dd-indent { display: inline-block; width: 16px; flex: none; }
.dd-chevron {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: var(--dd-fg-muted);
  cursor: pointer;
}
.dd-chevron:hover { background: var(--dd-bg-hover); color: var(--dd-fg); }
.dd-chevron svg { transition: transform 120ms ease; }
.dd-chevron[aria-expanded="true"] svg, .dd-chevron[data-open="true"] svg { transform: rotate(90deg); }
.dd-badge {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--dd-bg-hover);
  color: var(--dd-fg-muted);
  font-size: 11px;
}
.dd-badge[data-tone="named"] { color: var(--dd-accent); background: var(--dd-accent-soft); }
.dd-badge[data-tone="derived"] { color: var(--dd-violet); background: color-mix(in srgb, var(--dd-violet) 12%, transparent); }
.dd-badge[data-tone="resource"] { color: var(--dd-teal); background: color-mix(in srgb, var(--dd-teal) 12%, transparent); }
.dd-badge[data-tone="family"] { color: var(--dd-amber); background: color-mix(in srgb, var(--dd-amber) 12%, transparent); }
.dd-badge[data-tone="serve"] { color: var(--dd-teal); background: color-mix(in srgb, var(--dd-teal) 12%, transparent); }
.dd-badge[data-tone="bridge"] { color: var(--dd-accent); background: var(--dd-accent-soft); }
.dd-badges { display: inline-flex; gap: 4px; }
.dd-badge[data-tone="loading"] { color: var(--dd-amber); background: color-mix(in srgb, var(--dd-amber) 12%, transparent); }
.dd-over-count { color: var(--dd-red); font-weight: 500; }
.dd-badge[data-tone="over"] { color: var(--dd-red); background: color-mix(in srgb, var(--dd-red) 12%, transparent); }
.dd-cell-num { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; }
/* Two header rows: group names over their columns, each row sticky at its own offset. */
.dd-grouped tr + tr th { top: 26px; }
.dd-grouped th[rowspan] { vertical-align: bottom; padding-bottom: 6px; }
.dd-table .dd-group { text-align: center; height: 22px; color: var(--dd-fg); }
.dd-table .dd-group-start { border-left: 1px solid var(--dd-border); }
.dd-table tbody tr[data-gone="true"] td { opacity: 0.55; }
.dd-table td[data-over="true"] { color: var(--dd-red); background: color-mix(in srgb, var(--dd-red) 10%, transparent); font-weight: 500; }
.dd-status-cell { display: inline-flex; align-items: center; gap: 6px; }
.dd-status-cell[data-status="computed"], .dd-status-cell[data-status="ready"] { color: var(--dd-green); }
.dd-status-cell[data-status="stale"], .dd-status-cell[data-status="loading"] { color: var(--dd-amber); }
.dd-status-cell[data-status="failed"], .dd-status-cell[data-status="unavailable"] { color: var(--dd-red); }
.dd-commit[data-kind="transition"] { color: var(--dd-violet); }
.dd-empty {
  display: grid;
  place-items: center;
  height: 100%;
  min-height: 120px;
  padding: 24px;
  color: var(--dd-fg-muted);
  text-align: center;
}
.dd-empty strong { display: block; margin-bottom: 4px; color: var(--dd-fg); font-weight: 500; }

.dd-split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(180px, 260px) 1fr; }
.dd-list { overflow: auto; border-right: 1px solid var(--dd-border); padding: 4px; }
.dd-list-item {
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
.dd-list-item:hover { background: var(--dd-bg-hover); }
.dd-list-item[aria-current="true"] { background: var(--dd-bg-selected); }
.dd-list-item .dd-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dd-detail { min-width: 0; display: flex; flex-direction: column; }
.dd-detail-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid var(--dd-border);
  flex: none;
}
.dd-detail-title { font-family: var(--dd-mono); font-size: 12.5px; font-weight: 600; }
.dd-detail-body { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px 16px; }
.dd-note { padding: 6px 12px; border-bottom: 1px solid var(--dd-border); color: var(--dd-amber); flex: none; }

.dd-tree { font-family: var(--dd-mono); font-size: 11.5px; line-height: 20px; }
.dd-tree ul { list-style: none; margin: 0; padding: 0 0 0 16px; }
.dd-tree > ul { padding-left: 0; }
.dd-tree li { white-space: nowrap; }
.dd-tree .dd-chevron, .dd-tree .dd-indent { vertical-align: middle; margin-top: -2px; }
.dd-tree-toggle {
  display: inline-block;
  padding: 0 4px 0 0;
  line-height: inherit;
  border: 0;
  border-radius: 3px;
  background: none;
  cursor: pointer;
}
.dd-tree-toggle:hover { background: var(--dd-bg-hover); }
.dd-key { color: var(--dd-fg); }
.dd-punct { color: var(--dd-fg-faint); }
.dd-v-string { color: var(--dd-green); }
.dd-v-number { color: var(--dd-accent); }
.dd-v-bool, .dd-v-null { color: var(--dd-violet); }
.dd-v-tag { color: var(--dd-teal); }
.dd-v-cut { color: var(--dd-amber); font-style: italic; }
.dd-summary { color: var(--dd-fg-faint); }

/* Flex plus \`margin: auto\` centers a graph that fits and scrolls one that does not, without clipping its start. */
.dd-graph { flex: 1; min-height: 0; display: flex; overflow: auto; background:
  radial-gradient(circle, var(--dd-border) 1px, transparent 1px) 0 0 / 16px 16px; }
.dd-graph svg { display: block; flex: none; margin: auto; }
.dd-node-box { fill: var(--dd-bg); stroke: var(--dd-border-strong); stroke-width: 1; }
.dd-node text { fill: var(--dd-fg); font: 11.5px var(--dd-mono); }
.dd-node .dd-node-kind { fill: var(--dd-fg-faint); font: 10px var(--dd-sans); }
.dd-node { cursor: pointer; outline: none; }
.dd-node:focus-visible .dd-node-box { stroke: var(--dd-accent); stroke-width: 2; }
.dd-node:hover .dd-node-box { stroke: var(--dd-accent); }
.dd-node[data-tone="derived"] .dd-node-bar { fill: var(--dd-violet); }
.dd-node[data-tone="named"] .dd-node-bar { fill: var(--dd-accent); }
.dd-node[data-tone="resource"] .dd-node-bar { fill: var(--dd-teal); }
.dd-node[data-tone="declared"] .dd-node-bar { fill: var(--dd-fg-faint); }
.dd-node[data-focus="self"] .dd-node-box { stroke: var(--dd-accent); stroke-width: 1.5; }
.dd-node[data-focus="near"] .dd-node-box { stroke: var(--dd-accent); }
.dd-node[data-focus="far"] { opacity: 0.45; }
.dd-edge { fill: none; stroke: var(--dd-fg-faint); stroke-width: 1.25; }
.dd-edge[data-focus="near"] { stroke: var(--dd-accent); stroke-width: 1.5; }
.dd-edge[data-focus="far"] { opacity: 0.3; }
.dd-arrow { fill: context-stroke; }

.dd-form { display: flex; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--dd-border); flex: none; }
.dd-form .dd-search { flex: 1; width: auto; font-family: var(--dd-mono); font-size: 11.5px; }
.dd-error { color: var(--dd-red); }
.dd-form-error { padding: 8px 12px; border-bottom: 1px solid var(--dd-border); flex: none; }
.dd-stack { display: inline-flex; flex-wrap: wrap; gap: 0 12px; }
.dd-facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; padding: 10px 12px 4px; }
.dd-facts dt { color: var(--dd-fg-muted); }
.dd-facts dd { margin: 0; }
.dd-section-title {
  padding: 12px 12px 6px;
  color: var(--dd-fg-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

/* The overlay: a launcher pill and a bottom drawer. */
.dd-launcher {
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
  background: var(--dd-bg);
  box-shadow: var(--dd-shadow);
  color: var(--dd-fg);
  font: 500 12px/1 var(--dd-sans);
  cursor: pointer;
}
.dd-launcher:hover { background: var(--dd-bg-subtle); }
.dd-launcher kbd { color: var(--dd-fg-faint); font: 11px var(--dd-sans); }
.dd-drawer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  box-shadow: var(--dd-shadow);
}
.dd-resize {
  height: 5px;
  margin-bottom: -5px;
  position: relative;
  z-index: 2;
  cursor: ns-resize;
  flex: none;
}
.dd-resize:hover, .dd-resize[data-active="true"] { background: var(--dd-accent); opacity: 0.5; }
`;
