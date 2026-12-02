/**
 * Onboarding carousel logic (issue #31, design ONBOARDING-SCREENS).
 *
 * Pure — no RN/DB imports (module-map rule: `src/lib` is unit-testable in
 * node). The component (`src/components/OnboardingCarousel.tsx`) holds the
 * stage index in component state (D1: NO new DB flag — the `seeded_v1`
 * first-run gate decides whether the flow is shown at all).
 *
 * O1 (Mas, 2026-12-01): **4 screens** — the drafted 3 + a safety teaser
 * (cashier PINs / register lock). D2: Next button + dots, no swipe.
 */

import type { MsgKey } from '../i18n';

export interface OnboardingSlide {
  /** One large emoji per screen (D4 — no image assets in the bundle). */
  icon: string;
  titleKey: MsgKey;
  bodyKey: MsgKey;
}

/** The 4 slides in order (D1 flow: carousel → FirstRunScreen). */
export const ONBOARDING_SLIDES: readonly OnboardingSlide[] = [
  { icon: '🏪', titleKey: 'onb.s1Title', bodyKey: 'onb.s1Body' },
  { icon: '📶', titleKey: 'onb.s2Title', bodyKey: 'onb.s2Body' },
  { icon: '☁️', titleKey: 'onb.s3Title', bodyKey: 'onb.s3Body' },
  { icon: '🔐', titleKey: 'onb.s4Title', bodyKey: 'onb.s4Body' },
];

/** Index of the last slide (where the CTA becomes "Get started"). */
export const ONBOARDING_LAST_INDEX = ONBOARDING_SLIDES.length - 1;

/** True when `index` is the last slide — the CTA hands off to FirstRunScreen. */
export function isLastSlide(index: number): boolean {
  return index >= ONBOARDING_LAST_INDEX;
}

/** Advance one slide; clamps at the last (never runs past the end). */
export function nextSlide(index: number): number {
  return Math.min(index + 1, ONBOARDING_LAST_INDEX);
}
