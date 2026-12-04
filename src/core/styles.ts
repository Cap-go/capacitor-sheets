const STYLE_ID = 'capgo-capacitor-sheets-styles';

const CSS = `
:root {
  --cap-sheet-100-lvh-dvh-pct: 100%;
  --cap-sheet-backdrop-color: rgb(0 0 0);
  --cap-sheet-backdrop-opacity: 0.44;
  --cap-sheet-radius: 1.5em;
  --cap-sheet-handle-color: rgb(115 115 115);
  --cap-sheet-surface: Canvas;
  --cap-sheet-shadow: 0 0.5em 2.5em rgb(0 0 0 / 0.18);
  --cap-sheet-z-index: 1000;
  --cap-sheet-safe-area-top: max(env(safe-area-inset-top, 0em), var(--safe-area-inset-top, 0em));
  --cap-sheet-safe-area-bottom: max(env(safe-area-inset-bottom, 0em), var(--safe-area-inset-bottom, 0em));
  --cap-sheet-safe-area-left: max(env(safe-area-inset-left, 0em), var(--safe-area-inset-left, 0em));
  --cap-sheet-safe-area-right: max(env(safe-area-inset-right, 0em), var(--safe-area-inset-right, 0em));
  --cap-sheet-applied-safe-area-top: var(--cap-sheet-safe-area-top);
  --cap-sheet-applied-safe-area-bottom: var(--cap-sheet-safe-area-bottom);
  --cap-sheet-applied-safe-area-left: var(--cap-sheet-safe-area-left);
  --cap-sheet-applied-safe-area-right: var(--cap-sheet-safe-area-right);
  --cap-sheet-container-offset-top: 0em;
  --cap-sheet-container-offset-bottom: 0em;
  --cap-sheet-container-offset-left: 0em;
  --cap-sheet-container-offset-right: 0em;
  --cap-sheet-keyboard-offset: 0em;
}

@supports (height: 1dvh) {
  :root {
    --cap-sheet-100-lvh-dvh-pct: 100dvh;
  }
}

cap-sheet,
cap-sheet-portal,
cap-sheet-special-wrapper,
cap-sheet-special-wrapper-content,
cap-sheet-stack {
  display: contents;
}

cap-sheet-view {
  position: fixed;
  inset: 0;
  display: grid;
  width: 100%;
  height: var(--cap-sheet-100-lvh-dvh-pct);
  z-index: var(--cap-sheet-z-index);
  pointer-events: none;
  touch-action: none;
  overscroll-behavior: none;
  contain: layout style;
  box-sizing: border-box;
  padding-top: calc(var(--cap-sheet-applied-safe-area-top, 0em) + var(--cap-sheet-container-offset-top, 0em));
  padding-bottom: calc(
    var(--cap-sheet-applied-safe-area-bottom, 0em) + var(--cap-sheet-container-offset-bottom, 0em) +
      var(--cap-sheet-keyboard-offset, 0em)
  );
  padding-left: calc(var(--cap-sheet-applied-safe-area-left, 0em) + var(--cap-sheet-container-offset-left, 0em));
  padding-right: calc(var(--cap-sheet-applied-safe-area-right, 0em) + var(--cap-sheet-container-offset-right, 0em));
}

cap-sheet-view[hidden] {
  display: none !important;
}

cap-sheet-view[content-placement="top"] {
  align-items: start;
  justify-items: center;
}

cap-sheet-view[content-placement="bottom"],
cap-sheet-view:not([content-placement]) {
  align-items: end;
  justify-items: center;
}

cap-sheet-view[content-placement="left"] {
  align-items: center;
  justify-items: start;
}

cap-sheet-view[content-placement="right"] {
  align-items: center;
  justify-items: end;
}

cap-sheet-view[content-placement="center"] {
  align-items: center;
  justify-items: center;
}

cap-sheet-backdrop {
  position: absolute;
  inset: 0;
  display: block;
  background: var(--cap-sheet-backdrop-color);
  opacity: 0;
  pointer-events: none;
  touch-action: none;
  will-change: opacity;
}

cap-sheet-content {
  --cap-sheet-content-border-radius: var(--cap-sheet-radius) var(--cap-sheet-radius) 0 0;
  box-sizing: border-box;
  position: relative;
  display: block;
  width: min(100%, 34em);
  max-height: 100%;
  color: CanvasText;
  background: var(--cap-sheet-surface);
  border-radius: var(--cap-sheet-content-border-radius);
  box-shadow: var(--cap-sheet-shadow), var(--cap-sheet-edge-bleed-shadow, 0 0 0 0 transparent);
  overflow: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
  touch-action: pan-x pan-y;
  will-change: transform, opacity;
  -webkit-overflow-scrolling: touch;
}

cap-sheet-view[content-placement="top"] cap-sheet-content {
  --cap-sheet-content-border-radius: 0 0 var(--cap-sheet-radius) var(--cap-sheet-radius);
}

cap-sheet-view[content-placement="left"] cap-sheet-content {
  width: min(88%, 28em);
  height: 100%;
  max-height: 100%;
  --cap-sheet-content-border-radius: 0 var(--cap-sheet-radius) var(--cap-sheet-radius) 0;
}

cap-sheet-view[content-placement="right"] cap-sheet-content {
  width: min(88%, 28em);
  height: 100%;
  max-height: 100%;
  --cap-sheet-content-border-radius: var(--cap-sheet-radius) 0 0 var(--cap-sheet-radius);
}

cap-sheet-view[content-placement="center"] cap-sheet-content {
  width: min(90%, 30em);
  max-height: min(90%, 42em);
  --cap-sheet-content-border-radius: var(--cap-sheet-radius);
}

cap-sheet-view[data-detached="true"] cap-sheet-content {
  --cap-sheet-content-border-radius: var(--cap-sheet-detached-radius, var(--cap-sheet-radius));
}

cap-sheet-view[data-detached="true"] cap-sheet-content[data-cap-sheet-bleeds] {
  --cap-sheet-edge-bleed-shadow: 0 0 0 0 transparent;
}

cap-sheet-bleeding-background {
  display: none;
}

cap-sheet-view[content-placement="bottom"] cap-sheet-content[data-cap-sheet-bleeds],
cap-sheet-view:not([content-placement]) cap-sheet-content[data-cap-sheet-bleeds] {
  --cap-sheet-edge-bleed-shadow: 0 8em 0 0 var(--cap-sheet-surface);
}

cap-sheet-view[content-placement="top"] cap-sheet-content[data-cap-sheet-bleeds] {
  --cap-sheet-edge-bleed-shadow: 0 -8em 0 0 var(--cap-sheet-surface);
}

cap-sheet-view[content-placement="left"] cap-sheet-content[data-cap-sheet-bleeds] {
  --cap-sheet-edge-bleed-shadow: -8em 0 0 0 var(--cap-sheet-surface);
}

cap-sheet-view[content-placement="right"] cap-sheet-content[data-cap-sheet-bleeds] {
  --cap-sheet-edge-bleed-shadow: 8em 0 0 0 var(--cap-sheet-surface);
}

cap-sheet-handle {
  box-sizing: border-box;
  display: grid;
  place-items: center;
  width: 100%;
  height: 2.25em;
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}

cap-sheet-handle::before {
  content: "";
  display: block;
  width: 2.75em;
  height: 0.3125em;
  border-radius: 999em;
  background: var(--cap-sheet-handle-color);
  opacity: 0.65;
  transition:
    opacity 160ms cubic-bezier(0.23, 1, 0.32, 1),
    transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

cap-sheet-handle:active {
  cursor: grabbing;
}

/* Press and drag feedback: the grabber firms up and widens slightly under the finger. */
cap-sheet-handle:active::before,
cap-sheet-view[data-status="dragging"] cap-sheet-handle::before {
  opacity: 1;
  transform: scaleX(1.12);
  transition-duration: 80ms;
}

cap-sheet-trigger {
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}

/* Default press state replacing the tap highlight. Zero specificity, so any app style wins. */
:where(cap-sheet-trigger) {
  transition: opacity 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

:where(cap-sheet-trigger:active) {
  opacity: 0.7;
  transition-duration: 0ms;
}

cap-sheet-title,
cap-sheet-description {
  display: block;
}

cap-sheet-outlet {
  display: block;
  transform-origin: center;
}

/*
 * Promote outlets only while a sheet is moving. A permanent will-change keeps a full-page layer
 * alive and turns the outlet into the containing block of its position: fixed descendants.
 */
cap-sheet-outlet[data-sheet-status="entering"],
cap-sheet-outlet[data-sheet-status="exiting"],
cap-sheet-outlet[data-sheet-status="dragging"],
cap-sheet-outlet[data-sheet-status="settling"] {
  will-change: transform, opacity;
}

cap-scroll {
  display: block;
  overflow: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scroll-behavior: smooth;
}

@media (prefers-reduced-motion: reduce) {
  cap-scroll {
    scroll-behavior: auto;
  }

  cap-sheet-handle:active::before,
  cap-sheet-view[data-status="dragging"] cap-sheet-handle::before {
    transform: none;
  }
}

cap-scroll[axis="x"] {
  overflow-x: auto;
  overflow-y: hidden;
}

cap-scroll[axis="y"],
cap-scroll:not([axis]) {
  overflow-x: hidden;
  overflow-y: auto;
}

cap-scroll-content {
  display: block;
  min-width: 100%;
  min-height: 100%;
}

cap-fixed {
  position: fixed;
  inset-inline: 0;
  z-index: calc(var(--cap-sheet-z-index) + 1);
}

cap-island,
cap-external-overlay {
  display: contents;
}

cap-visually-hidden,
cap-auto-focus-target[hidden-target] {
  position: absolute;
  width: 0.0625em;
  height: 0.0625em;
  margin: -0.0625em;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
  padding: 0;
}
`;

/** Injects the structural styles required by the sheet web components. */
export function injectCapSheetStyles(root: Document = document): void {
  if (root.getElementById(STYLE_ID)) return;

  const style = root.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  root.head.appendChild(style);
}

export { CSS as CAP_SHEETS_CSS };
