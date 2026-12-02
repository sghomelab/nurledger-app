/**
 * Accent colours (issue #22) — pure overlay logic in theme/tokens.
 * The ThemeProvider applies `withAccent` to the active light/dark palette;
 * these tests pin that only primary/primarySoft change (semantic colours
 * must never shift — a primary button that looks like a status message is
 * the bug this guard exists to prevent) and that a corrupted stored value
 * falls back to indigo instead of blanking the UI.
 */

import { colors, colorsDark, withAccent, ACCENTS, type AccentId } from '../theme/tokens';

const ACCENT_IDS: AccentId[] = ['indigo', 'blue', 'violet', 'sky'];

describe('ACCENTS', () => {
  it('defines light + dark primary pairs for every accent', () => {
    for (const id of ACCENT_IDS) {
      expect(ACCENTS[id].light.primary).toMatch(/^#[0-9A-F]{6}$/);
      expect(ACCENTS[id].light.primarySoft).toMatch(/^#[0-9A-F]{6}$/);
      expect(ACCENTS[id].dark.primary).toMatch(/^#[0-9A-F]{6}$/);
      expect(ACCENTS[id].dark.primarySoft).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('no accent collides with a semantic colour (positive/warning/danger)', () => {
    const semantic = [
      colors.positive, colors.warning, colors.danger,
      colorsDark.positive, colorsDark.warning, colorsDark.danger,
    ];
    for (const id of ACCENT_IDS) {
      for (const s of [ACCENTS[id].light, ACCENTS[id].dark]) {
        expect(semantic).not.toContain(s.primary);
      }
    }
  });

  it('indigo is the historic default (matches the base palettes)', () => {
    expect(ACCENTS.indigo.light.primary).toBe(colors.primary);
    expect(ACCENTS.indigo.light.primarySoft).toBe(colors.primarySoft);
    expect(ACCENTS.indigo.dark.primary).toBe(colorsDark.primary);
    expect(ACCENTS.indigo.dark.primarySoft).toBe(colorsDark.primarySoft);
  });
});

describe('withAccent', () => {
  it('overlays primary + primarySoft on the light palette', () => {
    const p = withAccent(colors, 'blue', false);
    expect(p.primary).toBe(ACCENTS.blue.light.primary);
    expect(p.primarySoft).toBe(ACCENTS.blue.light.primarySoft);
  });

  it('overlays the dark shades when isDark', () => {
    const p = withAccent(colorsDark, 'violet', true);
    expect(p.primary).toBe(ACCENTS.violet.dark.primary);
    expect(p.primarySoft).toBe(ACCENTS.violet.dark.primarySoft);
  });

  it('leaves every other key untouched (semantic + neutrals)', () => {
    const p = withAccent(colors, 'sky', false);
    for (const key of Object.keys(colors) as Array<keyof typeof colors>) {
      if (key === 'primary' || key === 'primarySoft') continue;
      expect(p[key]).toBe(colors[key]);
    }
  });

  it('falls back to indigo for an unknown/corrupted value', () => {
    const p = withAccent(colors, 'not-a-colour', false);
    expect(p.primary).toBe(colors.primary);
    const d = withAccent(colorsDark, '', true);
    expect(d.primary).toBe(colorsDark.primary);
  });

  it('indigo overlay is identity (default users see zero change)', () => {
    expect(withAccent(colors, 'indigo', false)).toEqual(colors);
    expect(withAccent(colorsDark, 'indigo', true)).toEqual(colorsDark);
  });
});
