/**
 * The remote console's stylesheet.
 *
 * It intentionally mirrors DSH's settings dialog rather than inventing a new
 * visual language: a 188px navigation rail, a 54px header row, the same type
 * scale, hairline rows instead of cards, and the shared `--dsw-*` tokens. The
 * `--drc-*` aliases only supply fallbacks for tokens missing from older DSH
 * builds, so the page inherits the host theme in both light and dark modes.
 */

export const CSS = `
.drc-page {
  --drc-text: var(--dsw-alias-label-primary);
  --drc-muted: var(--dsw-alias-label-secondary);
  --drc-tertiary: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary));
  --drc-border: var(--dsw-alias-border-l2, var(--dsw-alias-border-l1));
  --drc-hairline: var(--dsw-alias-border-l4, var(--dsw-alias-border-l1));
  --drc-card-border: var(--dsw-alias-border-l1, var(--dsw-alias-border-l2));
  --drc-surface: var(--dsw-alias-bg-layer-1);
  --drc-surface-2: var(--dsw-alias-bg-layer-2);
  --drc-surface-3: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-1));
  --drc-hover: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  --drc-accent: var(--dsw-alias-brand-primary);
  --drc-success: var(--dsw-alias-state-success-primary);
  --drc-error: var(--dsw-alias-state-error-primary);
  --drc-radius: var(--dsw-radius-md, 8px);
  --drc-radius-sm: var(--dsw-radius-sm, 6px);
  --drc-card-radius: var(--dsw-radius-lg, 12px);
  height: 100%;
  max-height: none;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--drc-text);
  background: var(--dsw-alias-bg-base);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
}

.drc-shell {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 188px minmax(0, 1fr);
  grid-template-rows: 54px minmax(0, 1fr);
  grid-template-areas:
    'title head'
    'nav main';
}

/* Page-level feedback floats over the top of the scrolling content. The
 * zero-height sticky box keeps the banner at the top while scrolling but does
 * not take part in layout, so showing or hiding it never reflows the page. */
.drc-banner-slot {
  position: sticky;
  top: 0;
  z-index: 5;
  height: 0;
  overflow: visible;
  pointer-events: none;
}

.drc-banner-slot .drc-banner {
  margin: 0;
}

/* These float over the content, so the tint must be mixed with an opaque
 * surface instead of the transparent keyword; otherwise the settings text
 * shows through. */
.drc-banner-slot .drc-banner.is-ok {
  background: color-mix(in srgb, var(--drc-success) 10%, var(--dsw-alias-bg-layer-1, var(--drc-surface)));
}

.drc-banner-slot .drc-banner.is-error {
  background: color-mix(in srgb, var(--drc-error) 10%, var(--dsw-alias-bg-layer-1, var(--drc-surface)));
}

.drc-banner-slot .drc-banner + .drc-banner {
  margin-top: 8px;
}

.drc-nav-title {
  grid-area: title;
  padding: 22px 12px 8px 24px;
  overflow: hidden;
  color: var(--drc-text);
  font-size: 16px;
  font-weight: 500;
  line-height: 24px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.drc-head {
  grid-area: head;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
  height: 54px;
  padding: 10px 20px 14px 10px;
  box-sizing: border-box;
}

.drc-head-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-left: auto;
  min-width: 0;
}

.drc-nav {
  grid-area: nav;
  min-width: 0;
  min-height: 0;
  padding: 10px 12px 0;
  overflow-y: auto;
  box-sizing: border-box;
}

.drc-nav-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
}

.drc-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 40px;
  padding: 9px 16px 9px 12px;
  box-sizing: border-box;
  border: 0;
  border-radius: var(--drc-radius);
  background: transparent;
  color: var(--drc-text);
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
}

.drc-nav-item svg {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
}

.drc-nav-item:hover {
  background: var(--drc-hover);
}

.drc-nav-item.is-active {
  background: var(--dsw-specific-sidebar-nav-item-active, var(--dsw-alias-bg-layer-2));
  font-weight: 500;
}

.drc-nav-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.drc-nav-compact {
  padding: 0 16px 12px;
}

.drc-nav-select-wrap {
  position: relative;
  width: 100%;
}

.drc-nav-select {
  width: 100%;
  height: 40px;
  padding: 0 36px 0 12px;
  box-sizing: border-box;
  border: 0.5px solid var(--drc-hairline);
  border-radius: var(--drc-radius);
  outline: none;
  appearance: none;
  background: var(--dsw-alias-bg-layer-1, var(--drc-surface));
  color: var(--drc-text);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  cursor: pointer;
}

.drc-nav-select-wrap::after {
  content: '';
  position: absolute;
  top: 50%;
  right: 14px;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid var(--drc-muted);
  border-bottom: 1.5px solid var(--drc-muted);
  transform: translateY(-70%) rotate(45deg);
  pointer-events: none;
}

.drc-main {
  grid-area: main;
  min-width: 0;
  min-height: 0;
  padding: 0 24px 24px;
  overflow-y: auto;
  box-sizing: border-box;
  scrollbar-width: thin;
}

.drc-main::-webkit-scrollbar { width: 8px; }
.drc-main::-webkit-scrollbar-thumb { background: var(--drc-border); border-radius: 999px; }

.drc-section {
  width: 100%;
  max-width: 760px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--drc-text);
}

.drc-section-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 2px;
}

.drc-section-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 26px;
}

.drc-intro {
  margin: 0;
  color: var(--drc-tertiary);
  font-size: 13px;
  line-height: 20px;
}

.drc-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0 16px;
  border: 0.5px solid var(--drc-card-border);
  border-radius: var(--drc-card-radius);
  background: var(--dsw-alias-bg-layer-1, var(--drc-surface));
  box-sizing: border-box;
}

.drc-group-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 0 4px;
}

.drc-group-title {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 22px;
}

.drc-group-desc {
  margin: 0;
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
}

/* Separator between distinct setting groups inside one card. Never use it
 * directly under the card header or between a control and its own action. */
.drc-divider {
  height: 0;
  margin: 8px 0;
  border-top: 0.5px solid var(--drc-border);
}

/* List rows keep a separator, but inset from both sides so it reads lighter
 * than the card border instead of touching the card edge. */
.drc-list-row + .drc-list-row,
.drc-order-row + .drc-order-row,
.drc-status-row + .drc-status-row,
.drc-map-row + .drc-map-row,
.drc-client + .drc-client,
.drc-fact-row + .drc-fact-row,
.drc-fact-columns + .drc-fact-row {
  position: relative;
}

.drc-list-row + .drc-list-row::before,
.drc-order-row + .drc-order-row::before,
.drc-status-row + .drc-status-row::before,
.drc-map-row + .drc-map-row::before,
.drc-client + .drc-client::before,
.drc-fact-row + .drc-fact-row::before,
.drc-fact-columns + .drc-fact-row::before {
  content: '';
  position: absolute;
  top: 0;
  right: 12px;
  left: 12px;
  height: 0.5px;
  background: var(--drc-border);
}

/* A row hidden by dragging leaves no visible predecessor, so the next row
 * must not draw a separator above the first visible item. */
.drc-order-row.is-dragging + .drc-order-row::before { display: none; }

.drc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 10px 0;
}

/* A card without a header (for example the pomodoro timer group) starts
 * directly with its first row; keep the same top breathing room as a card
 * header would give it. */
.drc-group > .drc-row:first-child { padding-top: 16px; }

.drc-row-main,
.drc-map-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drc-row-title {
  font-size: 14px;
  line-height: 22px;
  font-weight: 400;
}

.drc-row-desc {
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
}

/* Hint prose stays plain; the link differs only by an underline, with the
 * same color, size, and weight as the surrounding text and no hover effect. */
.drc-hint-link {
  display: inline;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  line-height: inherit;
  text-align: inherit;
  text-decoration: underline;
  cursor: pointer;
}

/* Jump confirmation: a CSS-only layer behind the target row. It spans the
 * full card row without touching the row's layout, so it stays stable while
 * the panel is scrolling. The class may survive the pulses; once they finish
 * the layer is transparent, and the next jump removes and re-adds the class
 * to restart it. */
@keyframes drc-flash {
  0%, 100% { background-color: transparent; }
  50% { background-color: color-mix(in srgb, var(--drc-accent) 16%, transparent); }
}

/* Reduced motion: one steady tint that still ends transparent. */
@keyframes drc-flash-hold {
  0%, 100% { background-color: transparent; }
  1%, 90% { background-color: color-mix(in srgb, var(--drc-accent) 16%, transparent); }
}

.drc-flash {
  position: relative;
  isolation: isolate;
}

.drc-flash::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  right: -16px;
  left: -16px;
  z-index: -1;
  border-radius: var(--drc-card-radius);
  background-color: transparent;
  animation: drc-flash 360ms ease-in-out 3;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .drc-flash::before { animation: drc-flash-hold 1080ms linear 1; }
}

.drc-row-control,
.drc-map-meta {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

.drc-btn {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--drc-radius);
  background: transparent;
  color: var(--drc-text);
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3, var(--drc-border));
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 22px;
  white-space: nowrap;
  cursor: pointer;
}

.drc-btn:hover:not(:disabled) { background: var(--drc-hover); }

.drc-btn.is-primary {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-label-primary));
  color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-layer-3));
  box-shadow: none;
}

.drc-btn.is-primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-label-primary));
}

.drc-btn.is-danger {
  color: var(--drc-error);
  box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--drc-error) 35%, transparent);
}

.drc-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--drc-error) 10%, transparent);
}

.drc-btn.is-sm {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--drc-radius-sm);
  font-size: 12px;
  line-height: 18px;
}

.drc-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.drc-btn:focus-visible,
.drc-nav-item:focus-visible,
.drc-nav-select:focus-visible,
.drc-toggle:focus-visible,
.drc-seg button:focus-visible,
.drc-city-option:focus-visible,
.drc-hint-link:focus-visible,
.drc-app:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--drc-accent)));
  outline-offset: 1px;
}

.drc-toggle {
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dsw-alias-border-l3, var(--drc-border));
  cursor: pointer;
}

.drc-toggle i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  corner-shape: round;
  background: var(--dsw-alias-switch-thumb, var(--drc-muted));
  transition: transform 120ms ease, background 120ms ease;
}

.drc-toggle.is-on { background: var(--drc-accent); }
.drc-toggle.is-on i {
  transform: translateX(16px);
  background: var(--dsw-alias-label-primary-foreground, #fff);
}

.drc-toggle:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.drc-seg {
  display: inline-grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 2px;
  max-width: 100%;
  padding: 4px;
  border-radius: var(--drc-radius);
  background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2));
  box-sizing: border-box;
}

.drc-seg button {
  height: 28px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--drc-radius-sm);
  background: transparent;
  color: var(--drc-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}

.drc-seg button.is-active {
  background: var(--dsw-alias-bg-layer-1);
  color: var(--drc-text);
  box-shadow: var(--dsw-elevation-soft, 0 1px 2px rgb(0 0 0 / 8%));
}

.drc-seg button[aria-pressed='false']:hover { color: var(--drc-text); }

.drc-seg.is-disabled { opacity: 0.55; }
.drc-seg button:disabled { cursor: not-allowed; }
.drc-seg button:disabled:hover { color: var(--drc-muted); }
.drc-seg button.is-active:disabled:hover { color: var(--drc-text); }

.drc-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 10px 0;
}

/* Countdown presets are a vertical list: one preset per row, the input grows
 * and the remove action stays on the same line. */
.drc-preset-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 8px 0;
}

.drc-preset-main {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1 1 auto;
  min-width: 0;
}

.drc-preset-label {
  flex: 0 0 auto;
  min-width: 96px;
  color: var(--drc-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  white-space: nowrap;
}

/* Countdown presets read as "x 分 y 秒": two compact fields with unit labels. */
.drc-preset-duration {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
}

.drc-preset-row .drc-preset-part {
  flex: 0 1 92px;
  width: 92px;
  min-width: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.drc-preset-unit {
  flex: 0 0 auto;
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.drc-preset-count {
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}

.drc-field {
  flex: 1 1 190px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.drc-field > span {
  color: var(--drc-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.drc-field input,
.drc-field select,
.drc-field textarea,
.drc-map-input {
  width: 100%;
  box-sizing: border-box;
  border: 0.5px solid var(--drc-hairline);
  border-radius: var(--drc-radius);
  outline: none;
  background: var(--drc-surface-3);
  color: var(--drc-text);
  font: inherit;
  font-size: 13px;
}

.drc-field input,
.drc-field textarea,
.drc-map-input {
  line-height: 20px;
}

.drc-field input,
.drc-map-input {
  height: 34px;
  padding: 0 12px;
}

.drc-field select {
  height: 34px;
  padding: 0 10px;
  cursor: pointer;
}

.drc-field textarea {
  min-height: 92px;
  padding: 8px 12px;
  resize: vertical;
}

.drc-field input::placeholder,
.drc-field textarea::placeholder { color: var(--dsw-alias-label-dimmed, var(--drc-tertiary)); }

.drc-field input:focus,
.drc-field select:focus,
.drc-field textarea:focus,
.drc-map-input:focus { border-color: var(--dsw-alias-state-business-primary, var(--drc-accent)); }

/* Validation feedback reuses the error token; no new field component. */
.drc-field input[aria-invalid='true'],
.drc-field textarea[aria-invalid='true'],
.drc-order-input[aria-invalid='true'] { border-color: var(--drc-error); }

.drc-field input:disabled,
.drc-field select:disabled,
.drc-field textarea:disabled { opacity: 0.5; cursor: not-allowed; }

/* Quick Q&A: two plugin status rows, one horizontal settings row per workspace. */
.drc-quickqa-groups { display: flex; flex-direction: column; gap: 10px; }
.drc-quickqa-gated { opacity: 0.62; }
.drc-quickqa-plugins { display: flex; flex-direction: column; }
/* The two plugin rows read as one status block: no rule between them. */
.drc-quickqa-plugins .drc-status-row + .drc-status-row::before { display: none; }
.drc-quickqa-plugin-refresh { display: flex; justify-content: flex-end; padding: 4px 0 14px; }
.drc-quickqa-workspaces,
.drc-list { display: flex; flex-direction: column; }
.drc-quickqa-workspace-row.drc-order-row {
  display: grid;
  grid-template-columns: 18px minmax(210px, 1fr) minmax(300px, 0.92fr);
  align-items: end;
  gap: 12px 18px;
  padding: 10px 10px 10px 0;
}
.drc-quickqa-workspace-row.is-disabled,
.drc-quickqa-workspace-row.is-locked { cursor: default; }
.drc-quickqa-workspace-row .drc-drag-handle.is-disabled { opacity: 0.35; }
.drc-quickqa-workspace-check {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  cursor: pointer;
}
.drc-quickqa-workspace-check input[type='checkbox'] { flex: 0 0 auto; }
.drc-quickqa-workspace-check input[type='checkbox']:disabled { cursor: not-allowed; }
.drc-quickqa-workspace-name {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}
.drc-quickqa-workspace-name .drc-row-title,
.drc-quickqa-workspace-name .drc-code,
.drc-map-key {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drc-quickqa-profile { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.drc-list-row.is-disabled { opacity: 0.7; }
.drc-list-row.is-disabled input { cursor: not-allowed; }

@media (max-width: 760px) {
  .drc-quickqa-workspace-row.drc-order-row {
    grid-template-columns: 18px minmax(0, 1fr);
    align-items: stretch;
  }
  .drc-quickqa-workspace-row .drc-quickqa-profile { grid-column: 2; }
}

.drc-field-area { flex-basis: 100%; }

.drc-field-area.is-mono textarea {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  line-height: 18px;
}

.drc-token {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 0 2px;
}

.drc-public-key {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.drc-token-output {
  width: 100%;
  padding: 8px 12px;
  box-sizing: border-box;
  border: 0.5px solid var(--drc-hairline);
  border-radius: var(--drc-radius);
  outline: none;
  background: var(--drc-surface-3);
  color: var(--drc-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  line-height: 18px;
  resize: vertical;
}

.drc-warning {
  color: var(--drc-error);
  font-size: 13px;
  line-height: 20px;
}

.drc-row-desc.is-warning { color: var(--drc-error); }

.drc-console { padding: 12px 0 16px; }

.drc-console-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 0 0;
}

/* City combobox: the field keeps the normal label/input layout and hosts the
 * suggestion list in an absolutely positioned popover so the card never
 * reflows while typing. */
.drc-city { position: relative; }

.drc-city-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  z-index: 30;
  max-height: 236px;
  padding: 4px;
  overflow-y: auto;
  border: 0.5px solid var(--drc-card-border);
  border-radius: var(--drc-radius);
  background: var(--dsw-alias-bg-layer-1, var(--drc-surface));
  box-shadow: var(--dsw-elevation-soft, 0 12px 32px rgb(0 0 0 / 18%));
  box-sizing: border-box;
  scrollbar-width: thin;
}

.drc-city-option {
  display: flex;
  flex-direction: column;
  gap: 1px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: var(--drc-radius-sm);
  background: transparent;
  color: var(--drc-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.drc-city-option.is-active { background: var(--drc-hover); }

.drc-city-name {
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.drc-city-meta {
  color: var(--drc-tertiary);
  font-size: 11px;
  line-height: 17px;
}

.drc-city-empty {
  padding: 8px 10px;
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.drc-city-empty.is-error { color: var(--drc-error); }

.drc-city-error-title,
.drc-city-error-detail { display: block; }

.drc-city-error-detail {
  margin-top: 2px;
  color: var(--drc-tertiary);
  font-size: 10px;
  line-height: 15px;
  overflow-wrap: anywhere;
}

.drc-list-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  font-size: 13px;
  line-height: 20px;
}

.drc-list-row label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.drc-list-row input[type='checkbox'],
.drc-quickqa-workspace-check input[type='checkbox'] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--drc-accent);
}

.drc-list-row input[type='checkbox'] { cursor: inherit; }

.drc-code {
  color: var(--drc-tertiary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 17px;
  overflow-wrap: anywhere;
}

.drc-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
}

.drc-actions-stack {
  flex-direction: column;
  align-items: flex-start;
}

/* Page theme color: the native picker is the control, so only the swatch and
 * its readout need styling. The reset button appears only with a saved color. */
.drc-color {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.drc-color-input {
  width: 40px;
  height: 26px;
  padding: 0;
  border: 0.5px solid var(--drc-border);
  border-radius: var(--drc-radius-sm);
  background: transparent;
  appearance: none;
  cursor: pointer;
}

.drc-color-input::-webkit-color-swatch-wrapper { padding: 2px; }

.drc-color-input::-webkit-color-swatch {
  border: 0;
  border-radius: calc(var(--drc-radius-sm) - 1px);
}

.drc-color-input::-moz-color-swatch {
  border: 0;
  border-radius: calc(var(--drc-radius-sm) - 1px);
}

.drc-color-value {
  color: var(--drc-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  line-height: 18px;
  white-space: nowrap;
}

.drc-qr {
  display: flex;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
  padding: 4px 0 12px;
}

.drc-qr-frame {
  flex: 0 0 auto;
  width: 176px;
  height: 176px;
  padding: 8px;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  border-radius: var(--drc-radius);
  background: #fff;
  box-shadow: var(--dsw-elevation-soft, 0 8px 24px rgb(0 0 0 / 14%));
}

.drc-qr-frame img {
  display: block;
  width: 160px;
  height: 160px;
  image-rendering: pixelated;
}

.drc-qr-copy { flex: 1 1 280px; min-width: 220px; }

.drc-url {
  display: block;
  max-height: 62px;
  margin-top: 12px;
  padding: 8px 10px;
  overflow: hidden;
  border: 0.5px solid var(--drc-hairline);
  border-radius: var(--drc-radius);
  background: var(--drc-surface-3);
  color: var(--drc-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-all;
  overflow-wrap: anywhere;
}

.drc-apps {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
}

.drc-app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 0.5px solid var(--drc-hairline);
  border-radius: 999px;
  background: transparent;
  color: var(--drc-muted);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}

.drc-app i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.55;
}

.drc-app.is-on {
  border-color: transparent;
  background: color-mix(in srgb, var(--drc-accent) 10%, transparent);
  color: var(--drc-text);
}

.drc-app.is-on i { background: var(--drc-accent); opacity: 1; }

.drc-map-row,
.drc-client {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
}

.drc-search {
  padding: 2px 0 6px;
}

.drc-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dsw-alias-bg-module-platform, var(--drc-surface-2));
  color: var(--drc-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 17px;
  white-space: nowrap;
}

.drc-tag[data-tone='outline'] {
  border: 0.5px solid var(--drc-hairline);
  background: transparent;
  color: var(--drc-tertiary);
}

.drc-tag[data-tone='success'],
.drc-banner.is-ok {
  background: color-mix(in srgb, var(--drc-success) 10%, transparent);
  color: var(--drc-success);
}

.drc-tag[data-tone='warning'] {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, var(--drc-accent)) 12%, transparent);
  color: var(--dsw-alias-state-warn-primary, var(--drc-accent));
}

.drc-tag[data-tone='danger'],
.drc-banner.is-error {
  background: color-mix(in srgb, var(--drc-error) 10%, transparent);
  color: var(--drc-error);
}

.drc-order-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  font-size: 13px;
  line-height: 20px;
  cursor: grab;
  touch-action: none;
  transition: opacity 150ms ease;
}

.drc-order-row.is-dragging {
  position: absolute;
  width: 0;
  height: 0;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  opacity: 0;
  visibility: hidden;
  overflow: hidden;
  pointer-events: none;
  transition: none;
}

.drc-order-row b {
  width: 18px;
  color: var(--drc-tertiary);
  font-family: ui-monospace, monospace;
  font-size: 11px;
  font-weight: 500;
}

.drc-order-row .drc-order-label { flex: 1; min-width: 0; }

/* The custom page keeps a compact address field on its own row, sized to the
   page name's line height instead of the regular form control height. */
.drc-order-row .drc-order-label.is-custom { flex: 0 0 auto; }

.drc-order-input {
  flex: 1 1 120px;
  min-width: 0;
  box-sizing: border-box;
  height: 22px;
  padding: 0 8px;
  border: 0.5px solid var(--drc-hairline);
  border-radius: 6px;
  outline: none;
  background: var(--drc-surface-3);
  color: var(--drc-text);
  font: inherit;
  font-size: 12px;
  line-height: 20px;
  cursor: text;
  touch-action: auto;
}

.drc-order-input::placeholder { color: var(--dsw-alias-label-dimmed, var(--drc-tertiary)); }

.drc-order-input:focus { border-color: var(--dsw-alias-state-business-primary, var(--drc-accent)); }

.drc-order-input:disabled { opacity: 0.5; cursor: not-allowed; }

.drc-drag-handle {
  color: var(--drc-tertiary);
  font-size: 12px;
  letter-spacing: -2px;
  cursor: grab;
}

.drc-order-placeholder {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 41px;
  padding: 0 12px;
  border: 1px dashed var(--drc-accent);
  border-radius: var(--drc-radius);
  background: color-mix(in srgb, var(--drc-accent) 9%, transparent);
  pointer-events: none;
}

.drc-order-placeholder-title {
  color: var(--drc-accent);
  font-size: 13px;
  font-weight: 500;
}

.drc-order-placeholder .drc-drag-handle {
  color: var(--drc-accent);
  cursor: grabbing;
}

body.drc-sorting,
body.drc-sorting * {
  user-select: none !important;
  cursor: grabbing !important;
}

.drc-order-end { height: 8px; }

.drc-status-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 0;
}

.drc-status-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.drc-status-row.is-inline { gap: 10px; }
.drc-status-row.is-inline .drc-status-main {
  flex-direction: row;
  align-items: baseline;
  gap: 8px;
}
.drc-status-row.is-inline .drc-status-detail {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drc-status-label {
  font-size: 13px;
  line-height: 20px;
}

.drc-status-detail {
  color: var(--drc-tertiary);
  font-size: 11px;
  line-height: 17px;
  overflow-wrap: anywhere;
}

.drc-status {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--drc-muted);
  font-size: 12px;
  line-height: 18px;
}

.drc-dot {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  color: var(--dsw-alias-state-idle-primary);
}

.drc-dot::after {
  content: '';
  position: absolute;
  inset: 20%;
  border-radius: 50%;
  background: currentColor;
}

.drc-dot.ok { color: var(--drc-success); }
.drc-dot.bad { color: var(--drc-error); }

.drc-client-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.drc-client-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.drc-client-tip {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  color: var(--drc-tertiary);
  cursor: help;
}

.drc-client-tip svg { display: block; }

.drc-client strong {
  display: block;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.drc-client small {
  display: block;
  color: var(--drc-tertiary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 17px;
}

.drc-banner {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: var(--drc-radius);
  background: var(--drc-surface-2);
  font-size: 12px;
  line-height: 18px;
}

.drc-fact-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 0 32px;
  padding: 2px 0 0;
}

.drc-fact-column { min-width: 0; }

.drc-fact-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 0;
  min-width: 0;
}

.drc-fact-key {
  flex: 0 0 auto;
  color: var(--drc-tertiary);
  font-size: 11px;
  line-height: 17px;
}

.drc-fact-value {
  min-width: 0;
  color: var(--drc-muted);
  font-size: 11px;
  line-height: 17px;
  text-align: right;
  overflow-wrap: anywhere;
}

.drc-backends {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 0 8px;
}

.drc-empty {
  margin: 0;
  padding: 12px 0;
  color: var(--drc-tertiary);
  font-size: 12px;
  line-height: 18px;
}

@media (max-width: 767px) {
  .drc-shell {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto auto minmax(0, 1fr);
    grid-template-areas:
      'title head'
      'nav nav'
      'main main';
  }

  .drc-nav-title { padding: 22px 0 0 16px; }
  .drc-head { height: auto; padding: 20px 16px 8px 10px; }
  .drc-nav { padding: 0; }
  .drc-main { padding: 0 16px 24px; }
}
`;
