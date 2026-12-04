import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '../components/index.js';
import type { CapSheet } from '../components/cap-sheet.js';

import { CAP_SHEETS_CSS } from './styles.js';
import { createEasingFunction } from './utils.js';

type Keyframes = Keyframe[];

function mountSheet(): CapSheet {
  const sheet = document.createElement('cap-sheet') as CapSheet;
  sheet.id = 'polish-sheet';
  sheet.setAttribute('content-placement', 'bottom');
  sheet.setAttribute('detents', '400px');
  sheet.innerHTML = `
    <cap-sheet-view>
      <cap-sheet-backdrop></cap-sheet-backdrop>
      <cap-sheet-content style="height: 400px">
        <cap-sheet-handle></cap-sheet-handle>
      </cap-sheet-content>
    </cap-sheet-view>
  `;
  document.body.append(sheet);

  const rect = (y: number, height: number): DOMRect =>
    ({ x: 0, y, width: 390, height, top: y, left: 0, right: 390, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
  vi.spyOn(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect').mockReturnValue(rect(0, 844));
  vi.spyOn(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect').mockReturnValue(rect(444, 400));
  return sheet;
}

function recordAnimations(sheet: CapSheet): Map<string, Keyframes[]> {
  const calls = new Map<string, Keyframes[]>();
  for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
    const element = sheet.querySelector(selector) as HTMLElement;
    calls.set(selector, []);
    Object.defineProperty(element, 'animate', {
      configurable: true,
      value: (keyframes: Keyframes) => {
        calls.get(selector)!.push(keyframes);
        return { finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation;
      },
    });
  }
  return calls;
}

function mockReducedMotion(reduce: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createEasingFunction', () => {
  it('keeps the endpoints fixed', () => {
    const ease = createEasingFunction('cubic-bezier(0.22, 1, 0.36, 1)');
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
  });

  it('front-loads progress for an ease-out curve like the WAAPI animation', () => {
    const ease = createEasingFunction('cubic-bezier(0.22, 1, 0.36, 1)');
    // The sheet is ~84% of the way there at 30% time; a linear ramp would report 30%.
    expect(ease(0.3)).toBeGreaterThan(0.75);
    expect(ease(0.5)).toBeGreaterThan(ease(0.3));
  });

  it('matches CSS keyword easings', () => {
    expect(createEasingFunction('ease-out')(0.5)).toBeCloseTo(0.6847, 3);
    expect(createEasingFunction('ease-in')(0.5)).toBeCloseTo(0.3153, 3);
    expect(createEasingFunction('linear')(0.42)).toBeCloseTo(0.42, 6);
  });

  it('falls back to linear for easings it cannot evaluate', () => {
    expect(createEasingFunction('steps(4, end)')(0.42)).toBeCloseTo(0.42, 6);
    expect(createEasingFunction('cubic-bezier(nope)')(0.42)).toBeCloseTo(0.42, 6);
  });
});

describe('reduced motion', () => {
  it('fades the sheet in place instead of skipping all feedback', async () => {
    mockReducedMotion(true);
    const sheet = mountSheet();
    const calls = recordAnimations(sheet);
    sheet.controller.connect();

    await sheet.present();

    const [contentFrames] = calls.get('cap-sheet-content')!;
    expect(contentFrames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(contentFrames.some((frame) => 'transform' in frame)).toBe(false);
    expect(calls.get('cap-sheet-backdrop')!).toHaveLength(1);

    await sheet.dismiss();
    const exitFrames = calls.get('cap-sheet-content')![1];
    expect(exitFrames).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  });

  it('does not let a superseded dismissal fade hide a re-presented sheet', async () => {
    mockReducedMotion(true);
    const sheet = mountSheet();
    // Exit fades stay pending until released; enter fades finish immediately.
    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      const element = sheet.querySelector(selector) as HTMLElement;
      Object.defineProperty(element, 'animate', {
        configurable: true,
        value: (keyframes: Keyframes) => {
          const exiting = keyframes[0]?.opacity !== 0;
          let resolve: () => void = () => undefined;
          const finished = exiting ? new Promise<void>((done) => (resolve = done)) : Promise.resolve();
          if (exiting) pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();
    await sheet.present();

    const presentedChanges: boolean[] = [];
    sheet.addEventListener('cap-sheet-presented-change', (event) => {
      presentedChanges.push((event as CustomEvent<{ presented: boolean }>).detail.presented);
    });

    const dismissing = sheet.dismiss();
    await sheet.present();
    pending.forEach((release) => release());
    await dismissing;

    const view = sheet.querySelector('cap-sheet-view') as HTMLElement;
    expect(view.hidden).toBe(false);
    expect(view.dataset.presented).toBe('true');
    expect(presentedChanges).not.toContain(false);
  });

  it('does not let an entrance fade undo a detent step made during it', async () => {
    mockReducedMotion(true);
    const sheet = document.createElement('cap-sheet') as CapSheet;
    sheet.setAttribute('content-placement', 'bottom');
    sheet.setAttribute('detents', '200px 400px');
    sheet.innerHTML = `
      <cap-sheet-view>
        <cap-sheet-backdrop></cap-sheet-backdrop>
        <cap-sheet-content style="height: 400px"><cap-sheet-handle></cap-sheet-handle></cap-sheet-content>
      </cap-sheet-view>
    `;
    document.body.append(sheet);
    const rect = (y: number, height: number): DOMRect =>
      ({ x: 0, y, width: 390, height, top: y, left: 0, right: 390, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect').mockReturnValue(rect(0, 844));
    vi.spyOn(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect').mockReturnValue(rect(444, 400));

    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', {
        configurable: true,
        value: () => {
          let resolve: () => void = () => undefined;
          const finished = new Promise<void>((done) => (resolve = done));
          pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();

    const presenting = sheet.present({ detent: 1 });
    await sheet.stepTo(2);
    const internals = sheet.controller as unknown as { currentOffsetPx: number; detentOffsetsPx: number[] };
    const stepped = internals.currentOffsetPx;
    expect(stepped).toBeCloseTo(internals.detentOffsetsPx[2], 3);

    pending.forEach((release) => release());
    await presenting;
    expect(internals.currentOffsetPx).toBeCloseTo(stepped, 3);
    expect(sheet.controller.getTravelEvent().activeDetent).toBe(2);
  });

  it('does not let an entrance fade undo a forced (skip) detent snap', async () => {
    mockReducedMotion(true);
    const sheet = document.createElement('cap-sheet') as CapSheet;
    sheet.setAttribute('content-placement', 'bottom');
    sheet.setAttribute('detents', '200px 400px');
    sheet.innerHTML = `
      <cap-sheet-view>
        <cap-sheet-backdrop></cap-sheet-backdrop>
        <cap-sheet-content style="height: 400px"><cap-sheet-handle></cap-sheet-handle></cap-sheet-content>
      </cap-sheet-view>
    `;
    document.body.append(sheet);
    const rect = (y: number, height: number): DOMRect =>
      ({ x: 0, y, width: 390, height, top: y, left: 0, right: 390, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect').mockReturnValue(rect(0, 844));
    vi.spyOn(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect').mockReturnValue(rect(444, 400));

    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', {
        configurable: true,
        value: () => {
          let resolve: () => void = () => undefined;
          const finished = new Promise<void>((done) => (resolve = done));
          pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();

    const presenting = sheet.present({ detent: 1 });
    await sheet.stepTo(2, { animation: { skip: true } });
    const internals = sheet.controller as unknown as { currentOffsetPx: number; detentOffsetsPx: number[] };
    const stepped = internals.currentOffsetPx;
    expect(stepped).toBeCloseTo(internals.detentOffsetsPx[2], 3);

    pending.forEach((release) => release());
    await presenting;
    expect(internals.currentOffsetPx).toBeCloseTo(stepped, 3);
    expect(sheet.controller.getTravelEvent().activeDetent).toBe(2);
  });

  it('drops the entrance completion when dismiss() supersedes the entrance fade', async () => {
    mockReducedMotion(true);
    const sheet = mountSheet();
    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', {
        configurable: true,
        value: () => {
          let resolve: () => void = () => undefined;
          const finished = new Promise<void>((done) => (resolve = done));
          pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();

    const presentedChanges: boolean[] = [];
    sheet.addEventListener('cap-sheet-presented-change', (event) => {
      presentedChanges.push((event as CustomEvent<{ presented: boolean }>).detail.presented);
    });

    const presenting = sheet.present();
    const dismissing = sheet.dismiss();
    pending.splice(0).forEach((release) => release());
    await presenting;
    pending.splice(0).forEach((release) => release());
    await dismissing;

    expect(presentedChanges).toEqual([false]);
    const view = sheet.querySelector('cap-sheet-view') as HTMLElement;
    expect(view.dataset.presented).toBe('false');
  });

  it('does not complete a stale entrance against a later presentation', async () => {
    mockReducedMotion(true);
    const sheet = mountSheet();
    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', {
        configurable: true,
        value: () => {
          let resolve: () => void = () => undefined;
          const finished = new Promise<void>((done) => (resolve = done));
          pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();

    const presentedChanges: boolean[] = [];
    sheet.addEventListener('cap-sheet-presented-change', (event) => {
      presentedChanges.push((event as CustomEvent<{ presented: boolean }>).detail.presented);
    });

    const first = sheet.present();
    const firstEntrance = pending.splice(0);
    void sheet.dismiss();
    const second = sheet.present();
    const secondEntrance = pending.splice(0);

    // The first entrance finishes while the second is still running.
    firstEntrance.forEach((release) => release());
    await first;
    expect(presentedChanges).not.toContain(true);
    expect(sheet.controller.getTravelEvent().status).toBe('entering');

    secondEntrance.forEach((release) => release());
    await second;
    expect(presentedChanges.filter((value) => value)).toHaveLength(1);
  });

  it('keeps the entrance resumable after a detent snap made during its fade', async () => {
    mockReducedMotion(true);
    const sheet = document.createElement('cap-sheet') as CapSheet;
    sheet.setAttribute('content-placement', 'bottom');
    sheet.setAttribute('detents', '200px 400px');
    sheet.innerHTML = `
      <cap-sheet-view>
        <cap-sheet-backdrop></cap-sheet-backdrop>
        <cap-sheet-content style="height: 400px"><cap-sheet-handle></cap-sheet-handle></cap-sheet-content>
      </cap-sheet-view>
    `;
    document.body.append(sheet);
    const rect = (y: number, height: number): DOMRect =>
      ({ x: 0, y, width: 390, height, top: y, left: 0, right: 390, bottom: y + height, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect').mockReturnValue(rect(0, 844));
    vi.spyOn(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect').mockReturnValue(rect(444, 400));

    const pending: (() => void)[] = [];
    for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
      Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', {
        configurable: true,
        value: () => {
          let resolve: () => void = () => undefined;
          const finished = new Promise<void>((done) => (resolve = done));
          pending.push(() => resolve());
          return { finished, cancel: () => resolve() } as unknown as Animation;
        },
      });
    }
    sheet.controller.connect();

    const presentedChanges: boolean[] = [];
    sheet.addEventListener('cap-sheet-presented-change', (event) => {
      presentedChanges.push((event as CustomEvent<{ presented: boolean }>).detail.presented);
    });

    let presentResolved = false;
    const presenting = sheet.present({ detent: 1 }).then(() => (presentResolved = true));
    await sheet.stepTo(2);

    // A tap (no drag) cancels the entrance fade on pointerdown and must resume it on pointerup.
    const handle = sheet.querySelector('cap-sheet-handle')!;
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 195, clientY: 600 }));
    await Promise.resolve();
    await Promise.resolve();
    handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 195, clientY: 601 }));

    for (let i = 0; i < 5 && !presentResolved; i++) {
      pending.splice(0).forEach((release) => release());
      await new Promise((done) => setTimeout(done, 0));
    }
    await presenting;
    expect(presentedChanges).toEqual([true]);
    expect(sheet.controller.getTravelEvent().activeDetent).toBe(2);
  });

  it('still snaps when skip is forced', async () => {
    mockReducedMotion(true);
    const sheet = mountSheet();
    const calls = recordAnimations(sheet);
    sheet.controller.connect();

    await sheet.present({ animation: { skip: true } });
    expect(calls.get('cap-sheet-content')!).toHaveLength(0);
  });

  it('keeps the travel animation when reduced motion is off', async () => {
    mockReducedMotion(false);
    const sheet = mountSheet();
    const calls = recordAnimations(sheet);
    sheet.controller.connect();

    await sheet.present();
    const [contentFrames] = calls.get('cap-sheet-content')!;
    expect(contentFrames.every((frame) => typeof frame.transform === 'string')).toBe(true);
  });
});

describe('structural CSS', () => {
  it('stops long-press selection on controls and smooth scrolling under reduced motion', () => {
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-handle \{[^}]*user-select: none/);
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-trigger \{[^}]*touch-action: manipulation/);
    expect(CAP_SHEETS_CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\s*cap-scroll \{\s*scroll-behavior: auto/,
    );
  });
});
