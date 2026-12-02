import { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useT } from '../hooks/useT';
import { ONBOARDING_SLIDES, isLastSlide, nextSlide } from '../lib/onboarding';
import { colors, fonts, radius, spacing } from '../theme/tokens';

/**
 * First-launch onboarding carousel (issue #31, design ONBOARDING-SCREENS).
 *
 * Shown ONCE while the `seeded_v1` first-run gate is pending — the root
 * layout renders this BEFORE FirstRunScreen; "Get started" hands off to the
 * existing sample-vs-empty choice (D1: no new DB flag, component-internal
 * stage state; re-appears after a factory reset like the choice screen).
 *
 * D2: Next button + dot indicators, NO swipe (no gesture dependency).
 * D4: one large emoji per screen, brand font, no image assets.
 * D6: full-screen centered column, max-width ~480, ≥44pt tap targets.
 *
 * Pre-provider screen (like FirstRunScreen) — always the light palette.
 */
export function OnboardingCarousel({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const [index, setIndex] = useState(0);
  // ONBOARDING_SLIDES is a non-empty const tuple; clamp so an out-of-range
  // index (never happens — nextSlide clamps) still renders slide 0.
  const slide = ONBOARDING_SLIDES[Math.min(index, ONBOARDING_SLIDES.length - 1)] ?? ONBOARDING_SLIDES[0]!;
  const last = isLastSlide(index);

  const next = useMemo(
    () => () => {
      if (last) onDone();
      else setIndex(nextSlide(index));
    },
    [last, index, onDone],
  );

  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <Text style={styles.emoji} accessibilityElementsHidden>
          {slide.icon}
        </Text>
        <Text style={styles.title}>{t(slide.titleKey)}</Text>
        <Text style={styles.body}>{t(slide.bodyKey)}</Text>

        {/* Dot indicators (D2) — decorative, the buttons drive the flow. */}
        <View style={styles.dots} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: ONBOARDING_SLIDES.length, now: index + 1 }}>
          {ONBOARDING_SLIDES.map((s, i) => (
            <View key={s.titleKey} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>

        <Pressable
          style={styles.cta}
          onPress={next}
          accessibilityRole="button"
          accessibilityLabel={last ? t('onb.getStarted') : t('onb.next')}
        >
          <Text style={styles.ctaText}>{last ? t('onb.getStarted') : t('onb.next')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // D6: full-screen centered column, max-width ~480 (tablet-first app).
  wrap: { flex: 1, backgroundColor: colors.slate50, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: { width: '100%', maxWidth: 480, alignItems: 'center', gap: spacing.md },
  emoji: { fontSize: 64, lineHeight: 76, marginTop: spacing.lg },
  title: { fontFamily: fonts.sansBold, fontSize: 24, color: colors.slate900, textAlign: 'center' },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.slate500, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.slate200 },
  dotActive: { backgroundColor: colors.primary, width: 20 },
  // ≥44pt tap target (D6).
  cta: {
    marginTop: spacing.lg,
    minHeight: 48,
    minWidth: 200,
    borderRadius: radius.control,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  ctaText: { fontFamily: fonts.sansBold, fontSize: 16, color: colors.white },
});
