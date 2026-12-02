import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { fonts, spacing, touchTarget, type Palette } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import { useMemo } from 'react';
import { useProducts } from '../../src/hooks/useAppData';
import { useT } from '../../src/hooks/useT';

/**
 * 5-section bottom navigation — prototype order (PROTOTYPE-REFERENCE §1, ADR-005):
 * Sell · Inventory · Expiry · Insights · Shift.
 */
export default function TabLayout() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { lowStock } = useProducts();
  const { t } = useT();
  const router = useRouter();

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.slate400,
        tabBarStyle: { height: touchTarget + 20, paddingTop: 6, backgroundColor: colors.white },
        tabBarLabelStyle: { fontFamily: fonts.sans, fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.slate50 },
        headerStyle: { backgroundColor: colors.slate50 },
        headerTitleStyle: {
          fontFamily: fonts.sansBold,
          fontSize: 18,
          color: colors.slate900,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tab.sell'),
          tabBarIcon: ({ color, size }) => <Ionicons name="cart" size={size} color={color as string} />,
          // Global settings entry point (issue #6): without it, Store settings
          // was reachable only via the Shift tab's "Change" button.
          // Refund short path (issue #20, O1 = both entries): one tap from the
          // register to the recent-sales picker. No gate here — the existing
          // refund gate fires one screen later at /refund/[saleId] (D5).
          // Issue #16: the clock deep-links to transaction history (Insights →
          // History) — one tap from the register instead of hunting sub-tabs.
          // A nonce param forces the tab to re-select even when Insights is
          // already mounted with the same ?tab value.
          headerRight: () => (
            <View style={styles.headerBtns}>
              <Pressable
                onPress={() => router.push('/refund-picker')}
                hitSlop={12}
                style={styles.headerBtn}
                accessibilityRole="button"
                accessibilityLabel={t('refund.pickerTitle')}
              >
                <Ionicons name="arrow-undo-outline" size={22} color={colors.slate700} />
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push({ pathname: '/insights', params: { tab: 'history', n: String(Date.now()) } })
                }
                hitSlop={12}
                style={styles.headerBtn}
                accessibilityRole="button"
                accessibilityLabel={t('insights.salesHistory')}
              >
                <Ionicons name="time-outline" size={22} color={colors.slate700} />
              </Pressable>
              <Pressable
                onPress={() => router.push('/settings')}
                hitSlop={12}
                style={styles.headerBtn}
                accessibilityRole="button"
                accessibilityLabel={t('nav.settings')}
              >
                <Ionicons name="settings-outline" size={22} color={colors.slate700} />
              </Pressable>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: t('tab.inventory'),
          tabBarBadge: lowStock > 0 ? lowStock : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.warning },
          tabBarIcon: ({ color, size }) => <Ionicons name="cube" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="expiry"
        options={{
          title: t('tab.expiry'),
          tabBarIcon: ({ color, size }) => <Ionicons name="hourglass-outline" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{
          title: t('tab.insights'),
          tabBarIcon: ({ color, size }) => <Ionicons name="stats-chart" size={size} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="shift"
        options={{
          title: t('tab.shift'),
          tabBarIcon: ({ color, size }) => <Ionicons name="cash-outline" size={size} color={color as string} />,
        }}
      />
    </Tabs>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({

    headerBtns: { flexDirection: 'row', alignItems: 'center' },
    headerBtn: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },

  });
}