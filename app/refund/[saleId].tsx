import { useT } from '../../src/hooks/useT';
import { useTopInset } from '../../src/hooks/useTopInset';
import type { MsgKey } from '../../src/i18n';
import { centeredColumn } from '../../src/lib/layout';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Alert,
  TextInput,
  Switch,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useOutlet } from '../../src/hooks/useAppData';
import { getRefundContext, createRefund, type RefundableLine } from '../../src/repositories/refundRepository';
import {
  REFUND_REASONS,
  lineFullRefundValues,
  validateRefundLine,
  type RefundLineInput,
  type RefundReason,
} from '../../src/lib/refund';
import { useGate } from '../../src/hooks/useGate';
import { formatMoney } from '../../src/lib/money';
import { NumberText } from '../../src/components/NumberText';
import { Chip } from '../../src/components/Chip';
import { PickerOverlay } from '../../src/components/PickerOverlay';
import { PinPrompt } from '../../src/components/PinPrompt';
import { getActiveUser, listActiveUsers } from '../../src/repositories/userRepository';
import { fonts, radius, spacing, typography, type Palette } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import type { AppUser } from '../../src/types';

const REASON_KEYS: Record<RefundReason, MsgKey> = {
  customer_return: 'refund.reasonCustomerReturn',
  wrong_item: 'refund.reasonWrongItem',
  damaged: 'refund.reasonDamaged',
  pricing_error: 'refund.reasonPricingError',
  order_mistake: 'refund.reasonOrderMistake',
  other: 'refund.reasonOther',
};

/** Per-line local edit state. */
interface LineState {
  /** Each items: units selected (0 = not refunded). */
  qty: number;
  /** Weighed items: grams, as typed ("" = not selected). */
  grams: string;
  restock: boolean;
}

/**
 * Refund a sale (FR-110/FR-111) — fully offline.
 *
 * Entry: Insights → sales history row. The sale is never mutated (ADR-002):
 * this writes an append-only refund record (+ per-line restock stock moves,
 * re-entering the FIFO layers at sale-time cost) and queues the sync op.
 * Gated: cashiers need the owner/manager PIN (FR-501, `refund` gate).
 */
export default function RefundScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { t } = useT();
  const topInset = useTopInset();
  const router = useRouter();
  const { saleId } = useLocalSearchParams<{ saleId: string }>();
  const { outlet } = useOutlet();
  const currency = outlet?.currency ?? 'SGD';

  const [ctx, setCtx] = useState<Awaited<ReturnType<typeof getRefundContext>> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [masterRestock, setMasterRestock] = useState(true);
  const [reason, setReason] = useState<RefundReason | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeUser, setActiveUser] = useState<AppUser | null>(null);
  const [users, setUsers] = useState<AppUser[] | null>(null);
  /** §6 + FR-501: shared gate state machine (own-PIN when the switch is ON). */
  const { gate, require: requireGate, onGateOk, onCancelGate } = useGate(activeUser);

  const load = useCallback(async () => {
    const c = saleId ? await getRefundContext(saleId) : null;
    setCtx(c);
    if (c) {
      const init: Record<string, LineState> = {};
      for (const l of c.lines) {
        init[l.saleLineId] = {
          qty: 0,
          grams: '',
          restock: true, // the master toggle (default ON) applies on change
        };
      }
      setLines(init);
      setMasterRestock(true);
    }
    setLoaded(true);
  }, [saleId]);

  useEffect(() => {
    void load();
    void Promise.all([getActiveUser(), listActiveUsers()]).then(([u, all]) => {
      setActiveUser(u);
      setUsers(all);
    });
  }, [load]);

  const setLineQty = (line: RefundableLine, qty: number) => {
    const remaining = line.qty - line.refundedQty;
    setLines((s) => {
      const next: Record<string, LineState> = { ...s };
      const cur = s[line.saleLineId] ?? { qty: 0, grams: '', restock: true };
      next[line.saleLineId] = { ...cur, qty: Math.max(0, Math.min(remaining, qty)) };
      return next;
    });
  };

  const setLineGrams = (line: RefundableLine, grams: string) => {
    // Digits only; clamped against the refundable remainder on submit/display.
    setLines((s) => {
      const next: Record<string, LineState> = { ...s };
      const cur = s[line.saleLineId] ?? { qty: 0, grams: '', restock: true };
      next[line.saleLineId] = { ...cur, grams: grams.replace(/\D/g, '') };
      return next;
    });
  };

  const applyMasterRestock = (on: boolean) => {
    setMasterRestock(on);
    setLines((s) => {
      const next: Record<string, LineState> = {};
      for (const k of Object.keys(s)) {
        const cur = s[k] ?? { qty: 0, grams: '', restock: true };
        next[k] = { ...cur, restock: on };
      }
      return next;
    });
  };

  // ---- live refund total (pure lib, same math the repository will execute) ----
  const totals = useMemo(() => {
    const empty = { totalMinor: 0, perLine: new Map<string, number>(), validCount: 0, invalidCount: 0 };
    if (!ctx) return empty;
    const fullValues = lineFullRefundValues(ctx.lines, ctx.totalMinor);
    const perLine = new Map<string, number>();
    let total = 0;
    let validCount = 0;
    let invalidCount = 0;
    ctx.lines.forEach((l, i) => {
      const st = lines[l.saleLineId];
      if (!st) return;
      const units = l.isWeighed ? (l.qtyG ?? 0) : l.qty;
      const already = l.isWeighed ? (l.refundedQtyG ?? 0) : l.refundedQty;
      const requested = l.isWeighed ? (st.grams === '' ? 0 : parseInt(st.grams, 10) || 0) : st.qty;
      if (requested <= 0) return; // "0 g" (or an untouched stepper) is NOT a selection
      const v = validateRefundLine(fullValues[i]!, units, already, requested);
      if (v.ok) {
        perLine.set(l.saleLineId, v.amountMinor);
        total += v.amountMinor;
        validCount += 1;
      } else {
        // Over the refundable remainder — never silently drop it: the CTA
        // stays disabled until the red grams input is corrected.
        invalidCount += 1;
      }
    });
    return { totalMinor: total, perLine, validCount, invalidCount };
  }, [ctx, lines]);

  // The label counts only lines that will actually be refunded (valid amounts).
  const selectedCount = totals.validCount;

  // A line counts as selected only when it holds a POSITIVE, VALID amount
  // ("0 g" is not a selection; over-the-remainder is invalid, not selected).
  // Otherwise the CTA would open the PIN prompt and then fail in `planRefund`.
  const canSubmit = totals.validCount > 0 && totals.invalidCount === 0 && reason !== null && !busy;

  const doRefund = async () => {
    if (!ctx || !reason) return;
    const inputs: RefundLineInput[] = [];
    for (const l of ctx.lines) {
      const st = lines[l.saleLineId];
      if (!st) continue;
      const qty = l.isWeighed ? 0 : st.qty;
      const qtyG = l.isWeighed ? (st.grams === '' ? 0 : parseInt(st.grams, 10) || 0) : null;
      if (qty <= 0 && (qtyG ?? 0) <= 0) continue;
      inputs.push({ saleLineId: l.saleLineId, qty, qtyG, restock: st.restock });
    }
    setBusy(true);
    try {
      const { totalMinor } = await createRefund({
        saleId: ctx.saleId,
        inputs,
        reasonCode: reason,
        masterRestock,
        userId: activeUser?.id ?? null,
      });
      Alert.alert(t('refund.refundComplete'), t('refund.refundedAmount', { amount: formatMoney(totalMinor, currency) }), [
        { text: t('common.ok'), onPress: () => router.back() },
      ]);
    } catch (e) {
      Alert.alert(t('refund.refundFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const requestRefund = () => {
    // FR-501 + §6: owner/manager act directly; cashier → own-PIN prompt
    // (switch ON) or the legacy owner/manager unlock (switch OFF).
    requireGate('refund', () => void doRefund());
  };

  if (loaded && !ctx) {
    return (
      <View style={styles.center}>
        <Ionicons name="checkmark-circle" size={40} color={colors.positive} />
        <Text style={styles.missing}>{t('refund.thisSaleHasNoRefundable')}</Text>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backText}>{t('importCsv.back')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!ctx) {
    return <View style={styles.center}><Text style={styles.missing}>{t('common.loading')}</Text></View>;
  }

  return (
    <View style={styles.wrap}>
      <ScrollView
        contentContainerStyle={[{ padding: spacing.lg, paddingBottom: 140 }, centeredColumn]}
        refreshControl={<RefreshControl refreshing={false} tintColor={colors.slate300} onRefresh={() => void load()} />}
      >
        <View style={[styles.header, { marginTop: topInset }]}>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel={t('importCsv.back')}>
            <Ionicons name="chevron-back" size={24} color={colors.slate700} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('refund.refundSale')}</Text>
            <Text style={styles.meta}>
              {new Date(ctx.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
            </Text>
          </View>
          <NumberText style={styles.saleTotal}>{formatMoney(ctx.totalMinor, currency)}</NumberText>
        </View>

        {/* Master restock toggle */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{t('refund.restockReturnedGoods')}</Text>
              <Text style={styles.hint}>{t('refund.refundedItemsGoBackTo')}</Text>
            </View>
            <Switch
              value={masterRestock}
              onValueChange={applyMasterRestock}
              trackColor={{ true: colors.positive, false: colors.slate300 }}
              accessibilityLabel={t('refund.restockReturnedGoods')}
            />
          </View>

          {/* Reason (required, FR-110) */}
          <Pressable style={styles.reasonBtn} onPress={() => setPickerVisible(true)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.reasonLabel}>{t('adjust.reason')}</Text>
              <Text style={reason ? styles.reasonValue : styles.reasonPlaceholder}>
                {reason ? t(REASON_KEYS[reason]) : t('refund.selectReason')}
              </Text>
            </View>
            <Ionicons name="chevron-down" size={18} color={colors.slate400} />
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>{t('poDetail.lines')}</Text>
        <View style={styles.card}>
          {ctx.lines.map((l, i) => {
            const st = lines[l.saleLineId];
            const remaining = l.isWeighed ? (l.qtyG ?? 0) - (l.refundedQtyG ?? 0) : l.qty - l.refundedQty;
            const requested = st ? (l.isWeighed ? (st.grams === '' ? 0 : parseInt(st.grams, 10) || 0) : st.qty) : 0;
            const overGrams = l.isWeighed && requested > remaining;
            const amount = totals.perLine.get(l.saleLineId) ?? 0;
            return (
              <View key={l.saleLineId} style={[styles.lineRow, i > 0 && styles.divider]}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                    <View style={{ flex: 1 }}>
                      {/* Wraps (issue #17): long names no longer truncate the product away. */}
                      <Text style={styles.lineName}>{l.name}</Text>
                      <Text style={styles.lineMeta}>
                        {l.sku} · {formatMoney(l.unitPriceMinor, currency)}
                        {l.isWeighed ? '/kg' : ''} · {t('refund.soldQty', { qty: l.isWeighed ? `${l.qtyG} g` : `${l.qty}` })}
                        {(l.refundedQty > 0 || (l.refundedQtyG ?? 0) > 0) &&
                          ` · ${t('refund.refundedQty', { qty: l.isWeighed ? `${l.refundedQtyG} g` : `${l.refundedQty}` })}`}
                      </Text>
                    </View>
                    {l.isWeighed && <Chip label={t('refund.weighed')} tone="warning" />}
                  </View>
                  {/* Per-line controls inline with the product (issue #17: they used to render
                      as a detached block below the card, so the stepper/checkbox could not be
                      matched to its product). */}
                  {l.isWeighed ? (
                    <View style={[styles.lineCtl, { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }]}>
                      <TextInput
                        style={[styles.gramsInput, overGrams && { borderColor: colors.danger }]}
                        value={st ? st.grams : ''}
                        onChangeText={(v) => setLineGrams(l, v)}
                        placeholder={`0 – ${remaining} g`}
                        placeholderTextColor={colors.slate400}
                        keyboardType="number-pad"
                      />
                      <Pressable style={styles.maxBtn} onPress={() => setLineGrams(l, String(remaining))}>
                        <Text style={styles.maxText}>{t('invDetail.max')}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={[styles.lineCtl, { flexDirection: 'row', alignItems: 'center', gap: spacing.md }]}>
                      <Pressable
                        style={[styles.stepBtn, (st?.qty ?? 0) === 0 && styles.stepBtnDisabled]}
                        onPress={() => setLineQty(l, (st?.qty ?? 0) - 1)}
                        disabled={(st?.qty ?? 0) === 0}
                        accessibilityLabel={t('refund.decrease', { name: l.name })}
                      >
                        <Ionicons name="remove" size={18} color={(st?.qty ?? 0) === 0 ? colors.slate300 : colors.slate700} />
                      </Pressable>
                      <NumberText style={styles.stepVal}>{st?.qty ?? 0}</NumberText>
                      <Pressable
                        style={[styles.stepBtn, (st?.qty ?? 0) >= remaining && styles.stepBtnDisabled]}
                        onPress={() => setLineQty(l, (st?.qty ?? 0) + 1)}
                        disabled={(st?.qty ?? 0) >= remaining}
                        accessibilityLabel={t('refund.increase', { name: l.name })}
                      >
                        <Ionicons name="add" size={18} color={(st?.qty ?? 0) >= remaining ? colors.slate300 : colors.slate700} />
                      </Pressable>
                      <Text style={styles.remaining}>{t('refund.ofLeft', { n: remaining })}</Text>
                    </View>
                  )}
                  <Pressable
                    style={styles.lineRestock}
                    onPress={() =>
                      setLines((s) => {
                        const next: Record<string, LineState> = { ...s };
                        const cur = s[l.saleLineId] ?? { qty: 0, grams: '', restock: true };
                        next[l.saleLineId] = { ...cur, restock: !cur.restock };
                        return next;
                      })
                    }
                  >
                    <Ionicons
                      name={st?.restock ? 'checkmark-circle' : 'ellipse-outline'}
                      size={16}
                      color={st?.restock ? colors.positive : colors.slate400}
                    />
                    <Text style={[styles.lineRestockText, !st?.restock && { color: colors.slate400 }]}>
                      {t('refund.restockThisLine')}
                    </Text>
                  </Pressable>
                </View>
                {requested > 0 && (
                  <NumberText style={[styles.lineAmount, overGrams && { color: colors.danger }]}>
                    {overGrams ? t('refund.tooMany') : formatMoney(amount, currency)}
                  </NumberText>
                )}
              </View>
            );
          })}
        </View>

        {/* Total + CTA */}
        <View style={[styles.totalCard, { marginTop: spacing.lg }]}>
          <Text style={styles.totalLabel}>{t('refund.refundTotal')}</Text>
          <NumberText style={styles.totalVal}>{formatMoney(totals.totalMinor, currency)}</NumberText>
          <Text style={styles.linesCount}>
            {t(selectedCount === 1 ? 'refund.linesOne' : 'refund.linesMany', { n: selectedCount })}
          </Text>
        </View>
      </ScrollView>

      <View style={styles.ctaBar}>
        <Pressable
          style={[styles.ctaBtn, !canSubmit && styles.ctaBtnDisabled]}
          onPress={requestRefund}
          disabled={!canSubmit}
        >
          <Text style={styles.ctaText}>
            {busy ? t('refund.refunding') : t('refund.refundAmount', { amount: formatMoney(totals.totalMinor, currency) })}
          </Text>
        </Pressable>
      </View>

      {pickerVisible && (
        <PickerOverlay
          title={t('refund.refundReason')}
          rows={REFUND_REASONS.map((r) => ({
            key: r,
            label: t(REASON_KEYS[r]),
            onPress: () => {
              setReason(r);
              setPickerVisible(false);
            },
          }))}
          onClose={() => setPickerVisible(false)}
        />
      )}

      {gate && (
        <PinPrompt
          visible
          action={gate.action}
          users={users ?? []}
          ownPin={gate.ownPin}
          onSuccess={onGateOk}
          onCancel={onCancelGate}
        />
      )}
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({

    wrap: { flex: 1, backgroundColor: colors.slate50 },
    center: {
      flex: 1,
      backgroundColor: colors.slate50,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      gap: spacing.md,
    },
    missing: { fontFamily: fonts.sans, fontSize: typography.body, color: colors.slate500, textAlign: 'center' },
    backBtn: {
      marginTop: spacing.sm,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.sm,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate300,
    },
    backText: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate700 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg },
    title: { fontFamily: fonts.sansBold, fontSize: typography.title, color: colors.slate900 },
    meta: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    saleTotal: { fontFamily: fonts.monoSemiBold, fontSize: typography.body, color: colors.slate900 },
    card: {
      backgroundColor: colors.white,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.slate200,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    rowBetween: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cardTitle: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    hint: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400, marginTop: 2 },
    reasonBtn: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate200,
      backgroundColor: colors.slate50,
    },
    reasonLabel: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    reasonValue: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    reasonPlaceholder: { fontFamily: fonts.sans, fontSize: typography.body, color: colors.slate400 },
    sectionTitle: {
      fontFamily: fonts.sansBold,
      fontSize: typography.micro,
      color: colors.slate500,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
    },
    lineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    divider: { borderTopWidth: 1, borderTopColor: colors.slate100 },
    lineName: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    lineMeta: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400, marginTop: 2 },
    lineAmount: { fontFamily: fonts.monoSemiBold, fontSize: typography.body, color: colors.slate900 },
    lineCtl: { marginTop: spacing.sm },
    gramsInput: {
      flex: 1,
      height: 44,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate300,
      paddingHorizontal: spacing.md,
      fontFamily: fonts.mono,
      fontSize: typography.body,
      color: colors.slate900,
      backgroundColor: colors.white,
    },
    maxBtn: {
      paddingHorizontal: spacing.md,
      height: 44,
      borderRadius: radius.control,
      backgroundColor: colors.slate100,
      alignItems: 'center',
      justifyContent: 'center',
    },
    maxText: { fontFamily: fonts.sansSemiBold, fontSize: typography.micro, color: colors.slate700 },
    stepBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.slate100,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepBtnDisabled: { opacity: 0.5 },
    stepVal: { fontFamily: fonts.monoSemiBold, fontSize: typography.body, color: colors.slate900, minWidth: 28, textAlign: 'center' },
    remaining: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    lineRestock: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    lineRestockText: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate700 },
    totalCard: {
      backgroundColor: colors.white,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.slate200,
      padding: spacing.lg,
      alignItems: 'center',
    },
    totalLabel: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    totalVal: { fontFamily: fonts.monoSemiBold, fontSize: typography.title, color: colors.slate900, marginVertical: 4 },
    linesCount: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    ctaBar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      padding: spacing.lg,
      backgroundColor: colors.white,
      borderTopWidth: 1,
      borderTopColor: colors.slate200,
    },
    ctaBtn: {
      height: 52,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ctaBtnDisabled: { opacity: 0.45 },
    ctaText: { fontFamily: fonts.sansBold, fontSize: typography.body, color: colors.white },

  });
}