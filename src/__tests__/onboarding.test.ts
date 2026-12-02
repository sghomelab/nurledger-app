/**
 * Onboarding carousel stage machine (issue #31, design ONBOARDING-SCREENS).
 * Pure logic — the component (OnboardingCarousel.tsx) is a thin renderer.
 */

import { ONBOARDING_SLIDES, ONBOARDING_LAST_INDEX, isLastSlide, nextSlide } from '../lib/onboarding';

describe('onboarding slides (O1 = 4 screens, Mas 2026-12-01)', () => {
  it('has exactly 4 slides — the drafted 3 + the safety teaser', () => {
    expect(ONBOARDING_SLIDES).toHaveLength(4);
    expect(ONBOARDING_LAST_INDEX).toBe(3);
  });

  it('each slide has an emoji icon and title/body keys', () => {
    for (const s of ONBOARDING_SLIDES) {
      expect(s.icon).toMatch(/\p{Extended_Pictographic}/u);
      expect(s.titleKey).toMatch(/^onb\.s\dTitle$/);
      expect(s.bodyKey).toMatch(/^onb\.s\dBody$/);
    }
  });

  it('slide keys are unique (no duplicated screen)', () => {
    const keys = ONBOARDING_SLIDES.map((s) => s.titleKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('nextSlide', () => {
  it('advances one at a time from 0', () => {
    expect(nextSlide(0)).toBe(1);
    expect(nextSlide(1)).toBe(2);
    expect(nextSlide(2)).toBe(3);
  });

  it('clamps at the last slide (never runs past the end)', () => {
    expect(nextSlide(3)).toBe(3);
    expect(nextSlide(99)).toBe(3);
  });
});

describe('isLastSlide — the Get started hand-off', () => {
  it('is false on every slide except the last', () => {
    expect(isLastSlide(0)).toBe(false);
    expect(isLastSlide(1)).toBe(false);
    expect(isLastSlide(2)).toBe(false);
  });

  it('is true on the last slide (CTA becomes Get started → FirstRunScreen)', () => {
    expect(isLastSlide(3)).toBe(true);
    expect(isLastSlide(99)).toBe(true); // defensive: past-the-end also hands off
  });

  it('driving the machine from 0 reaches the hand-off in exactly 3 Next taps', () => {
    let index = 0;
    let taps = 0;
    while (!isLastSlide(index)) {
      index = nextSlide(index);
      taps++;
    }
    expect(taps).toBe(3);
    expect(index).toBe(ONBOARDING_LAST_INDEX);
  });
});
