import type { SheetPlacement, SheetTrack } from './types.js';

const focusableSelector = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable]',
  '[tabindex]:not([tabindex="-1"])',
  'cap-sheet-handle',
  'cap-sheet-trigger',
].join(',');

/** Clamp a number between a minimum and maximum value. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Convert an attribute string to boolean with a safe default. */
export function parseBoolean(value: string | null, defaultValue: boolean): boolean {
  if (value === null) return defaultValue;
  if (value === '' || value === 'true') return true;
  if (value === 'false') return false;
  return defaultValue;
}

/** Convert a comma/space separated attribute to an array. */
export function parseList(value: string | null): string[] {
  return value
    ? value
        .split(/[,\s]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

/** Parse sheet tracks from an attribute value. */
export function parseTracks(value: string | null, fallback: SheetTrack): SheetTrack[] {
  const tracks = parseList(value).filter((item): item is SheetTrack =>
    ['top', 'bottom', 'left', 'right'].includes(item),
  );
  return tracks.length > 0 ? tracks : [fallback];
}

/** Resolve a placement value from an attribute. */
export function parsePlacement(value: string | null): SheetPlacement {
  return ['top', 'bottom', 'left', 'right', 'center'].includes(value || '') ? (value as SheetPlacement) : 'bottom';
}

/** Resolve the primary track used for travel. */
export function trackForPlacement(placement: SheetPlacement, tracks: SheetTrack[]): SheetTrack {
  if (placement !== 'center' && tracks.includes(placement)) return placement;
  return tracks[0] || (placement === 'center' ? 'bottom' : placement);
}

/** Returns true when a placement travels vertically. */
export function isVerticalTrack(track: SheetTrack): boolean {
  return track === 'top' || track === 'bottom';
}

/** Returns the travel sign for an edge track. */
export function trackSign(track: SheetTrack): 1 | -1 {
  return track === 'bottom' || track === 'right' ? 1 : -1;
}

/** Read the CSS `em` size for an element. */
export function getEmPx(element: Element | null): number {
  if (!element?.ownerDocument.defaultView) return 16;
  const fontSize = element.ownerDocument.defaultView.getComputedStyle(element).fontSize;
  const parsed = Number.parseFloat(fontSize);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 16;
}

/** Convert a measured layout value to `em` units for a given element. */
export function toEm(element: Element | null, value: number): number {
  return value / getEmPx(element);
}

/** Measure a CSS length against a context element. */
export function measureCssLength(length: string, context: HTMLElement, axis: 'x' | 'y'): number {
  const doc = context.ownerDocument;
  const probe = doc.createElement('div');
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.inset = '0';
  if (axis === 'x') {
    probe.style.width = length;
    probe.style.height = '0';
  } else {
    probe.style.height = length;
    probe.style.width = '0';
  }
  context.appendChild(probe);
  const rect = probe.getBoundingClientRect();
  probe.remove();
  return axis === 'x' ? rect.width : rect.height;
}

/** Query focusable descendants in DOM order. */
export function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter((element) => {
    if (element.hasAttribute('disabled')) return false;
    if (element.getAttribute('aria-hidden') === 'true') return false;
    const rects = element.getClientRects();
    return rects.length > 0;
  });
}

/** Dispatch a bubbling custom event with typed detail. */
export function dispatch<T>(target: EventTarget, type: string, detail: T): void {
  target.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
}

/** Define a custom element if it has not been registered yet. */
export function defineElement(name: string, constructor: CustomElementConstructor): void {
  if (typeof customElements === 'undefined') return;
  if (!customElements.get(name)) {
    customElements.define(name, constructor);
  }
}

/** True when the user asked the OS to reduce motion. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const keywordEasings: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

/**
 * Build a JS function matching a CSS easing string, so values derived from time
 * (outlet animations, travel events, theme dimming) follow the same curve as the
 * WAAPI animation driving the sheet. Unsupported easings fall back to linear.
 */
export function createEasingFunction(easing: string | undefined): (progress: number) => number {
  const value = (easing || 'linear').trim().toLowerCase();
  let points = keywordEasings[value];
  if (!points) {
    const match = /^cubic-bezier\(([^)]+)\)$/.exec(value);
    const parsed = match?.[1].split(',').map((part) => Number.parseFloat(part));
    if (parsed?.length === 4 && parsed.every(Number.isFinite)) {
      points = parsed as [number, number, number, number];
    }
  }
  if (!points) return (progress) => clamp(progress, 0, 1);

  const [x1, y1, x2, y2] = points;
  const curve = (t: number, a: number, b: number): number => {
    const inverse = 1 - t;
    return 3 * inverse * inverse * t * a + 3 * inverse * t * t * b + t * t * t;
  };
  const slope = (t: number, a: number, b: number): number => {
    const inverse = 1 - t;
    return 3 * inverse * inverse * a + 6 * inverse * t * (b - a) + 3 * t * t * (1 - b);
  };

  return (progress) => {
    const x = clamp(progress, 0, 1);
    if (x === 0 || x === 1) return x;

    // Newton-Raphson first, bisection fallback when the slope is too flat.
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const error = curve(t, x1, x2) - x;
      if (Math.abs(error) < 1e-6) return curve(t, y1, y2);
      const derivative = slope(t, x1, x2);
      if (Math.abs(derivative) < 1e-6) break;
      t -= error / derivative;
    }

    let low = 0;
    let high = 1;
    t = x;
    for (let i = 0; i < 32; i += 1) {
      const estimate = curve(t, x1, x2);
      if (Math.abs(estimate - x) < 1e-6) break;
      if (estimate < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return curve(t, y1, y2);
  };
}

/** Creates a stable id with a readable prefix. */
export function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}
