import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../src/components/Screen';
import { NumberText } from '../src/components/NumberText';
import { useT } from '../src/hooks/useT';
import { useShift } from '../src/hooks/useShift';
import { useOutlet } from '../src/hooks/useAppData';
import { getRecentSalesForRefund, type RefundPickerSale } from '../src/repositories/insightsRepository';
import { startOfToday } from '../src/lib/kpi';
import { formatMoney } from '../src/lib/money';
import { paymentMethodLabel } from '../src/lib/receipt';
import { useTheme } from '../src/theme/ThemeContext';
import { fonts, radius, spacing, typography, type Palette } from '../src/theme/tokens';

/**
 * Recent-sales picker for the short refund path (issue #20, design D2/O1).
 *
 * Scope: the current shift's sales when a shift is open, else today's (O2
 * default), newest first, capped at 20. Search matches the receipt number
 * (the 8-char uuid prefix shown on receipts).
 *
 * This screen NEVER refunds — a row pushes the existing /sale/[id] detail,
 * which shows the full basket and the explicit Refund sale button (D3:
 * context before the money moves). The `refund` gate fires one screen later,
 * exactly as in the Insights path (D5).
 */
export default function RefundPicker() {
  const { t } = useT();
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { open, reload: reloadShift } = useShift();
  const { outlet } = useOutlet();

  const [rows, setRows] = useState<RefundPickerSale[] | null>(null);
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(
    async (q: string) => {
      // O2: current shift's sales, falling back to today when no shift is open.
      const scope = open ? { shiftId: open.id, fromMs: 0 } : { shiftId: null, fromMs: startOfToday() };
      const list = await getRecentSalesForRefund(scope, q);
      setRows(list);
      setLoaded(true);
    },
    [open],
  );

  // Search re-queries as you type (local SQLite — no debounce needed).
  // `load` depends on the open shift, and useShift reloads on focus, so a
  // refocus that changes the scope re-runs this effect automatically.
  useEffect(() => {
    void load(search);
  }, [load, search]);

  const currency = outlet?.currency ?? 'SGD';
  const locale = outlet?.locale ?? null;

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      {/* Scope + search (receipt number) */}
      <View style={styles.scopeRow}>
        <Ionicons name="time-outline" size={14} color={colors.slate400} />
        <Text style={styles.scopeText}>
          {open ? t('refund.pickerScopeShift') : t('refund.pickerScopeToday')}
        </Text>
      </View>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={15} color={colors.slate400} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t('refund.pickerSearch')}
          placeholderTextColor={colors.slate400}
          autoCorrect={false}
          autoCapitalize="characters"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityLabel={t('refund.pickerClear')}>
            <Ionicons name="close-circle" size={16} color={colors.slate400} />
          </Pressable>
        )}
      </View>

      {!loaded ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : rows === null || rows.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="receipt-outline" size={40} color={colors.slate300} />
          <Text style={styles.empty}>{search ? t('refund.pickerNoMatch') : t('refund.pickerEmpty')}</Text>
        </View>
      ) : (
        <Card>
          {rows.map((s) => (
            <Pressable
              key={s.id}
              style={styles.saleRow}
              onPress={() => router.push(`/sale/${s.id}`)}
              accessibilityHint={t('insights.openSaleHint')}
            >
              <View style={{ flex: 1 }}>
                {/* Receipt # first: it's what the search box matches, so the
                    user can confirm the row is the one they typed. */}
                <Text style={styles.rowReceipt} numberOfLines={1}>
                  #{s.uuid.slice(0, 8).toUpperCase()}
                </Text>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {new Date(s.createdAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {s.cashierName ? ` · ${s.cashierName}` : ''}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={2}>{s.products ?? '—'}</Text>
                {s.methods && (
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {s.methods
                      .split('+')
                      .map((m) => paymentMethodLabel(m, locale))
                      .join(' + ')}
                    {' · '}
                    {t('refund.pickerLines', { n: s.itemCount })}
                  </Text>
                )}
              </View>
              <NumberText style={styles.rowTotal}>{formatMoney(s.totalMinor, currency)}</NumberText>
              <Ionicons name="chevron-forward" size={16} color={colors.slate300} />
            </Pressable>
          ))}
        </Card>
      )}

      <Text style={styles.footnote}>{t('refund.pickerFootnote')}</Text>
    </ScrollView>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
    center: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
    empty: { fontFamily: fonts.sans, fontSize: typography.body, color: colors.slate400, textAlign: 'center' },
    scopeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    scopeText: { fontFamily: fonts.sansSemiBold, fontSize: typography.caption, color: colors.slate500 },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: colors.slate200,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
      height: 40,
    },
    searchInput: { flex: 1, fontFamily: fonts.mono, fontSize: typography.body, color: colors.slate900, paddingVertical: 0 },
    saleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.slate100,
    },
    rowReceipt: { fontFamily: fonts.mono, fontSize: typography.micro, color: colors.slate500, marginBottom: 1 },
    rowTitle: { fontFamily: fonts.sansSemiBold, fontSize: typography.caption, color: colors.slate900 },
    rowMeta: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400, marginTop: 1 },
    rowTotal: { fontFamily: fonts.mono, fontSize: typography.caption, color: colors.slate900 },
    footnote: {
      fontFamily: fonts.sans,
      fontSize: typography.micro,
      color: colors.slate400,
      textAlign: 'center',
      marginTop: spacing.xs,
    },
  });
}
