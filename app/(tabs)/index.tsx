import { ModalFrame } from '../../src/components/ModalFrame';
import { useCallback, useMemo, useState, type ComponentProps } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Alert, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCart } from '../../src/hooks/useCart';
import { useProducts } from '../../src/hooks/useAppData';
import { useShift, useUsers } from '../../src/hooks/useShift';
import { useSync } from '../../src/hooks/useSync';
import { useT } from '../../src/hooks/useT';
import { printRowsThermal } from '../../src/hooks/useThermalPrinter';
import { useLayout } from '../../src/hooks/useLayout';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { QuickChips } from '../../src/components/register/QuickChips';
import { CartLineRow } from '../../src/components/register/CartLineRow';
import { TotalsBlock } from '../../src/components/register/TotalsBlock';
import { PaymentSheet } from '../../src/components/register/PaymentSheet';
import { ReceiptView } from '../../src/components/register/ReceiptView';
import { EmailReceiptSheet } from '../../src/components/register/EmailReceiptSheet';
import { BarcodeScanner } from '../../src/components/BarcodeScanner';
import { MoneyPrompt } from '../../src/components/register/MoneyPrompt';
import { PinPrompt } from '../../src/components/PinPrompt';
import { IdentityPrompt } from '../../src/components/security/IdentityPrompt';
import { NumberText } from '../../src/components/NumberText';
import { formatMoney } from '../../src/lib/money';
import { layoutReceipt, receiptDataFrom, renderReceiptHtml } from '../../src/lib/receipt';
import { formatWeight, linePriceForWeight, parseWeightToG } from '../../src/lib/weighed';
import { roleCanAct, type GateAction } from '../../src/lib/roles';
import { getDeviceId } from '../../src/repositories/shiftRepository';
import { appendSecurityEvent } from '../../src/repositories/securityRepository';
import { authenticateRegister, touch } from '../../src/hooks/useSecurity';
import { getEmailReceipts, getReceiptWidth, type ReceiptWidthSetting, type SaleReceipt } from '../../src/repositories/saleRepository';
import { fonts, radius, spacing, typography, type Palette } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/ThemeContext';
import type { PaymentAllocation, ProductWithStock } from '../../src/types';

type PromptState =
  | { kind: 'order' }
  | { kind: 'price'; key: string }
  | { kind: 'discount'; key: string }
  | { kind: 'openshift' };

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Tab 1 — POS Register (M2 core loop).
 *
 * Scan (manual + BT/USB wedge; camera FR-100 deferred — see SPEC-DEVIATION)
 * → cart (qty, price adjust, per-line + order discount) → live totals with
 * FIFO margin (FR-321) → payment (cash/card/mobile/split, FR-107) → receipt
 * (FR-109). The whole loop runs on local SQLite — the network never blocks a
 * sale (offline-first rule 1). Every cart mutation is persisted (NFR-3), so a
 * kill mid-sale survives relaunch.
 */
export default function SellTab() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const cart = useCart();
  const { products, reload } = useProducts();
  const { active, users, reload: reloadUsers } = useUsers();
  const shift = useShift();
  const { t } = useT();
  const layout = useLayout();

  const [barcode, setBarcode] = useState('');
  const [search, setSearch] = useState('');
  const [payVisible, setPayVisible] = useState(false);
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [changeMinor, setChangeMinor] = useState(0);
  /** Issue #30: share-in-flight guard (PDF render + share sheet). */
  const [sharing, setSharing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [gate, setGate] = useState<{ action: GateAction; onOk: () => void } | null>(null);
  /** M5 (FR-103): weighed-item weight prompt (pre-filled from the scale barcode). */
  const [weigh, setWeigh] = useState<{ product: ProductWithStock; text: string } | null>(null);
  /** Camera barcode scanner (issues #10/#11/#12). */
  const [scanVisible, setScanVisible] = useState(false);
  /** Email-receipt sheet (issue #19): auto-offered when enabled in Settings. */
  const [emailReceipt, setEmailReceipt] = useState<SaleReceipt | null>(null);

  // M5 (FR-503): sync status for the banner + receipt width for the receipt.
  const sync = useSync();
  const [receiptWidth, setReceiptWidthState] = useState<ReceiptWidthSetting>('80mm');
  const [emailAsk, setEmailAsk] = useState(false);
  // Issue #26 design §5: proof of identity before opening a shift from the
  // Sell tab (same gate as the Shift tab — this path would bypass it).
  const [identity, setIdentity] = useState<{ title: string; subtitle: string | null; onPin: (pin: string) => void } | null>(null);
  // Reload on FOCUS (not just mount): both are changed in Settings, which is a
  // pushed screen — returning to this tab must pick up the new values.
  useFocusEffect(
    useCallback(() => {
      void getReceiptWidth().then(setReceiptWidthState);
      void getEmailReceipts().then(setEmailAsk);
    }, []),
  );

  const currency = cart.currency;
  const { lines, totals, orderDiscountMinor } = cart;

  // M4 (FR-200/FR-500): register is locked unless a shift is open. The active
  // user is the cashier; a shift must exist before anything can be charged.
  const shiftOpen = shift.open !== null;

  /**
   * FR-503 sync banner: one compact line under the scan row.
   *  - offline device (no BYO connection): nothing — purely local operation.
   *  - connected + sync ON: Syncing… / N queued / Synced / error.
   *  - connected + sync OFF + backlog: “N ops queued · Sync off”.
   */
  const syncBanner = useMemo<{ icon: ComponentProps<typeof Ionicons>['name']; color: string; bg: string; text: string; onPress?: () => void } | null>(() => {
    if (!sync.connected) return null;
    // Server-rejected records need a human decision — highest priority, tappable.
    if (sync.quarantined > 0) {
      return {
        icon: 'alert-circle-outline', color: colors.danger, bg: colors.dangerSoft,
        text: t('sync.rejected', { n: sync.quarantined }),
        onPress: () => router.push('/settings'),
      };
    }
    if (sync.enabled) {
      if (sync.syncing) return { icon: 'sync-outline', color: colors.warningText, bg: colors.warningSoft, text: t('sync.syncing') };
      if (sync.pending > 0) {
        return { icon: 'cloud-upload-outline', color: colors.warningText, bg: colors.warningSoft, text: t('sync.queuedAuto', { n: sync.pending }) };
      }
      if (sync.lastError) {
        return { icon: 'warning-outline', color: colors.danger, bg: colors.dangerSoft, text: t('sync.error', { err: sync.lastError }) };
      }
      return sync.lastSyncedAt
        ? { icon: 'cloud-done-outline', color: colors.positive, bg: colors.primarySoft, text: t('sync.synced', { time: new Date(sync.lastSyncedAt).toLocaleTimeString() }) }
        : { icon: 'cloud-outline', color: colors.slate500, bg: colors.slate100, text: t('sync.connected') };
    }
    if (sync.pending > 0) {
      return { icon: 'cloud-offline-outline', color: colors.warningText, bg: colors.warningSoft, text: t('sync.queuedOff', { n: sync.pending }) };
    }
    return null;
  }, [sync.connected, sync.enabled, sync.syncing, sync.pending, sync.quarantined, sync.lastError, sync.lastSyncedAt, t]);

  /**
   * PIN gate (FR-500 / DEV-003): run `job` directly when the active user's role
   * permits the action; otherwise prompt for an owner/manager unlock PIN.
   * Single-action — the unlock never persists.
   */
  const requireGate = useCallback(
    (action: GateAction, job: () => void) => {
      if (active && roleCanAct(active.role, action)) {
        job();
        return;
      }
      setGate({ action, onOk: job });
    },
    [active],
  );

  const onGateOk = useCallback(() => {
    const g = gate;
    setGate(null);
    g?.onOk();
  }, [gate]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = products ?? [];
    if (!q) return all;
    return all.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode ?? '').includes(q),
    );
  }, [products, search]);

  /** Barcode entry (FR-101) + keyboard wedge (FR-102): Enter submits; the field
   *  keeps focus (blurOnSubmit=false) so a wedge can fire scan after scan.
   *  Camera scans pass the decoded code directly (issues #10/#11/#12).
   *  Blocked while the register is locked (no open shift — FR-200). */
  const submitBarcode = useCallback(async (codeArg?: string) => {
    touch(); // issue #26: register activity resets the idle auto-lock clock
    const code = (codeArg ?? barcode).trim();
    if (!code) return;
    if (codeArg === undefined) setBarcode('');
    if (!shiftOpen) {
      Alert.alert(t('sell.registerLocked'), t('sell.registerLockedSell'));
      return;
    }
    try {
      const r = await cart.addByBarcode(code);
      // M5 (FR-104): scale barcode → open the weight prompt, pre-filled with
      // the weight the parser extracted from the barcode tail.
      if (r.needsWeight) {
        const { product, weightG } = r.needsWeight;
        setWeigh({ product, text: (weightG / 1000).toString() });
      }
    } catch (e) {
      Alert.alert(t('sell.scanFailed'), errMsg(e));
    }
  }, [barcode, cart, shiftOpen]);

  const pickProduct = useCallback(
    async (p: ProductWithStock) => {
      touch(); // issue #26: register activity
      if (!shiftOpen) {
        Alert.alert(t('sell.registerLocked'), t('sell.registerLockedSell'));
        return;
      }
      // M5 (FR-103): weighed products go through the weight prompt, not a
      // plain qty-1 add.
      if (p.isWeighed) {
        setWeigh({ product: p, text: '' });
        return;
      }
      try {
        await cart.addProduct(p);
      } catch (e) {
        Alert.alert(t('sell.couldNotAdd'), errMsg(e));
      }
    },
    [cart, shiftOpen],
  );

  const bumpQty = useCallback(
    async (key: string, current: number, delta: number) => {
      touch(); // issue #26: register activity
      try {
        await cart.setQty(key, current + delta);
      } catch (e) {
        Alert.alert(t('sell.quantity'), errMsg(e));
      }
    },
    [cart],
  );

  /** M5 (FR-103): confirm the weight prompt → add the weighed line. */
  const confirmWeigh = useCallback(async () => {
    touch(); // issue #26: register activity
    if (!weigh) return;
    const g = parseWeightToG(weigh.text);
    if (g == null) {
      Alert.alert(t('sell.invalidWeight'), t('sell.invalidWeightMsg'));
      return;
    }
    const product = weigh.product;
    setWeigh(null);
    try {
      await cart.addWeighed(product, g);
    } catch (e) {
      Alert.alert(t('sell.couldNotAdd'), errMsg(e));
    }
  }, [weigh, cart]);

  const canCharge = cart.loaded && !cart.busy && lines.length > 0 && shiftOpen;

  /** Live grams for the weight prompt (valid kg string → grams, else null). */
  const weighG = weigh ? parseWeightToG(weigh.text) : null;

  const onCharge = useCallback(() => {
    touch(); // issue #26: register activity
    if (!canCharge) return;
    if (!shiftOpen) {
      Alert.alert(t('sell.registerLocked'), t('sell.registerLockedPay'));
      return;
    }
    Keyboard.dismiss();
    setPayVisible(true);
  }, [canCharge, shiftOpen]);

  const onPaymentComplete = useCallback(
    async (payments: PaymentAllocation[], change: number) => {
      setPayVisible(false);
      try {
        // M4: attribute the sale to the cashier at the register + the open shift.
        const r = await cart.charge(payments, {
          cashierId: active?.id ?? null,
          shiftId: shift.open?.id ?? null,
        });
        setChangeMinor(change);
        setReceipt(r);
        // Issue #19: when enabled in Settings, offer to email the receipt right
        // after payment (the customer is still there).
        if (emailAsk) setEmailReceipt(r);
        void reload(); // stock changed — refresh the product list (stock levels, chips)
      } catch (e) {
        Alert.alert(t('sell.saleFailed'), errMsg(e));
      }
    },
    [cart, reload, active, shift.open, emailAsk],
  );

  /** Issue #30: share the receipt as a PDF (rendered on-device via expo-print,
   * then handed to the system share sheet — same `ReceiptRow[]` source as the
   * on-screen view, so what the customer gets is exactly what was shown). */
  const shareReceipt = useCallback(async () => {
    if (!receipt || sharing) return;
    setSharing(true);
    try {
      const data = receiptDataFrom(receipt, {
        outletName: cart.outlet?.name ?? 'NURLEDGER',
        cashierName: users?.find((u) => u.id === receipt.sale.cashierId)?.name ?? null,
        locale: cart.outlet?.locale ?? null,
        currency,
        changeMinor,
      });
      const file = await Print.printToFileAsync({ html: renderReceiptHtml(layoutReceipt(data, receiptWidth)) });
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error('Sharing is not available on this device');
      }
      await Sharing.shareAsync(file.uri, {
        dialogTitle: t('receipt.shareTitle'),
        mimeType: 'application/pdf',
      });
    } catch (e) {
      Alert.alert(t('receipt.shareFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      setSharing(false);
    }
  }, [receipt, sharing, cart.outlet, users, currency, changeMinor, receiptWidth, t]);

  /** Issue #27: print the receipt via the system print dialog (same HTML
   *  rendering as the on-screen view and the PDF share — what the customer
   *  sees is exactly what gets printed). Issue #36: when a Bluetooth thermal
   *  printer is selected in Settings → Printers, the SAME rows go out as
   *  raw ESC/POS instead; no selection (or iOS) keeps this dialog (D4). */
  const printReceipt = useCallback(async () => {
    if (!receipt || printing) return;
    setPrinting(true);
    try {
      const data = receiptDataFrom(receipt, {
        outletName: cart.outlet?.name ?? 'NURLEDGER',
        cashierName: users?.find((u) => u.id === receipt.sale.cashierId)?.name ?? null,
        locale: cart.outlet?.locale ?? null,
        currency,
        changeMinor,
      });
      const rows = layoutReceipt(data, receiptWidth);
      const thermal = await printRowsThermal(rows, receiptWidth);
      if (thermal.outcome === 'failed') {
        Alert.alert(t('receipt.printFailed'), thermal.error);
        return;
      }
      if (thermal.outcome === 'not-configured') {
        await Print.printAsync({ html: renderReceiptHtml(rows) });
      }
    } catch (e) {
      Alert.alert(t('receipt.printFailed'), e instanceof Error ? e.message : String(e));
    } finally {
      setPrinting(false);
    }
  }, [receipt, printing, cart.outlet, users, currency, changeMinor, receiptWidth, t]);

  const promptLine =
    prompt !== null && (prompt.kind === 'price' || prompt.kind === 'discount')
      ? lines.find((l) => l.key === prompt.key)
      : undefined;
  const promptInitial =
    prompt?.kind === 'order'
      ? orderDiscountMinor
      : prompt?.kind === 'price'
        ? (promptLine?.unitPriceMinor ?? 0)
        : prompt?.kind === 'discount'
          ? (promptLine?.discountMinor ?? 0)
          : 0;

  /** FR-200: open the shift from the locked register (float prompt). */
  const doOpenShift = useCallback(
    async (floatMinor: number) => {
      try {
        await shift.openShift({
          outletId: cart.outlet!.id,
          deviceId: await getDeviceId(),
          cashierId: active?.id ?? null,
          floatMinor,
        });
        // Issue #26: audit the shift start, attributed to the identity the
        // register is running as (the gated flow refreshed the active user
        // before the float prompt was shown).
        await appendSecurityEvent({ user_id: active?.id ?? null, event_type: 'shift_start', method: 'system' });
      } catch (e) {
        Alert.alert(t('sell.couldNotOpenShift'), errMsg(e));
      }
    },
    [shift, cart.outlet, active],
  );

  /** Issue #26 design §5: opening a shift needs proof of identity when the
   *  active user has a PIN — the float prompt only comes up after the PIN
   *  resolves (and the active user is refreshed, so the shift is attributed
   *  to the identity the PIN actually proved). */
  const requestOpenShift = useCallback(() => {
    if (active?.pinHash != null) {
      setIdentity({
        title: t('sell.openShift'),
        subtitle: active.name,
        onPin: (pin) => {
          void (async () => {
            setIdentity(null);
            const res = await authenticateRegister(pin, 'switch');
            if (!res) return;
            await reloadUsers();
            setPrompt({ kind: 'openshift' });
          })();
        },
      });
      return;
    }
    setPrompt({ kind: 'openshift' });
  }, [active, t, reloadUsers]);

  const onPromptSave = useCallback(
    (minor: number) => {
      if (!prompt) return;
      setPrompt(null);
      if (prompt.kind === 'openshift') {
        void doOpenShift(minor);
        return;
      }
      const job =
        prompt.kind === 'order'
          ? () => cart.setOrderDiscount(minor)
          : prompt.kind === 'price'
            ? () => cart.setLinePrice(prompt.key, minor)
            : () => cart.setLineDiscount(prompt.key, minor);
      job().catch((e) => Alert.alert(t('sell.error'), errMsg(e)));
    },
    [prompt, cart, doOpenShift],
  );

  // Tablet: catalogue (scan, search, product grid) on the left, order on the right.
  const topSection = (
    <>
      {/* Scan row — keyboard-wedge / typed barcode + camera scanner (issues #10/#11/#12) */}
      <View style={styles.scanRow}>
        <View style={styles.scanBox}>
          <Ionicons name="barcode-outline" size={18} color={colors.primary} />
          <TextInput
            style={styles.scanInput}
            value={barcode}
            onChangeText={setBarcode}
            onSubmitEditing={() => void submitBarcode()}
            placeholder={t('sell.scanPlaceholder')}
            placeholderTextColor={colors.slate400}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="done"
            blurOnSubmit={false}
          />
        </View>
        <Pressable
          style={styles.scanCamBtn}
          onPress={() => setScanVisible(true)}
          accessibilityRole="button"
          accessibilityLabel={t('scan.title')}
        >
          <Ionicons name="camera" size={20} color={colors.primary} />
        </Pressable>
      </View>

      {/* M5 (FR-503): sync status banner (replaces the old "offline queue" hint) */}
      {syncBanner && (
        <Pressable
          style={[styles.pendingBanner, { backgroundColor: syncBanner.bg }]}
          onPress={syncBanner.onPress}
          disabled={!syncBanner.onPress}
          accessibilityRole={syncBanner.onPress ? 'button' : undefined}
        >
          <Ionicons name={syncBanner.icon} size={14} color={syncBanner.color} />
          <Text style={[styles.pendingText, { color: syncBanner.color }]} numberOfLines={1}>
            {syncBanner.text}
          </Text>
        </Pressable>
      )}

      {/* M4 (FR-200): register locked until a shift is open */}
      {!shiftOpen && (
        <View style={styles.lockBanner}>
          <Ionicons name="lock-closed" size={16} color={colors.danger} />
          <Text style={styles.lockText}>
            {t('sell.lockBanner')}
          </Text>
          <Pressable style={styles.lockBtn} onPress={requestOpenShift} hitSlop={6}>
            <Text style={styles.lockBtnText}>{t('sell.openShift')}</Text>
          </Pressable>
        </View>
      )}

      {/* Product search → quick chips (manual add path, FR-101) */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={15} color={colors.slate400} />
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder={t('sell.searchPlaceholder')}
          placeholderTextColor={colors.slate400}
          autoCorrect={false}
          autoCapitalize="none"
        />
      </View>
      <QuickChips products={filtered} onPick={(p) => void pickProduct(p)} grid={layout.twoPane} />

    </>
  );
  const cartSection = (
    <>
      {/* Current Order cart */}
      <View style={styles.cartCard}>
        <View style={styles.cartHead}>
          <Text style={styles.cartTitle}>{t('sell.currentOrder')}</Text>
          <View style={styles.cartHeadRight}>
            {lines.length > 0 && (
              <NumberText style={styles.cartCount}>
                {t(totals.unitCount === 1 ? 'sell.itemsOne' : 'sell.itemsMany', { n: totals.unitCount })}
              </NumberText>
            )}
            {lines.length > 0 && (
              <Pressable onPress={() => void cart.clear().catch((e) => Alert.alert(t('sell.error'), errMsg(e)))} hitSlop={8}>
                <Text style={styles.clearText}>{t('sell.clear')}</Text>
              </Pressable>
            )}
          </View>
        </View>

        {lines.length === 0 ? (
          <View style={styles.cartEmpty}>
            <Ionicons name="cart-outline" size={34} color={colors.slate300} />
            <Text style={styles.cartEmptyText}>
              {t('sell.cartEmpty')}
            </Text>
          </View>
        ) : (
          <ScrollView>
            {lines.map((l) => (
              <CartLineRow
                key={l.key}
                line={l}
                currency={currency}
                onQty={(d) => void bumpQty(l.key, l.qty, d)}
                onRemove={() => void cart.removeLine(l.key).catch((e) => Alert.alert(t('sell.error'), errMsg(e)))}
                onSetPrice={() => requireGate('price_override', () => setPrompt({ kind: 'price', key: l.key }))}
                onSetDiscount={() => requireGate('discount', () => setPrompt({ kind: 'discount', key: l.key }))}
              />
            ))}
          </ScrollView>
        )}
      </View>

      {/* Order-level discount (FR-105) — PIN-gated for cashiers (FR-500) */}
      <Pressable
        style={[styles.orderDiscRow, lines.length === 0 && { opacity: 0.45 }]}
        onPress={() => requireGate('discount', () => setPrompt({ kind: 'order' }))}
        disabled={lines.length === 0}
      >
        <Text style={styles.orderDiscLabel}>{t('sell.orderDiscount')}</Text>
        <NumberText style={orderDiscountMinor > 0 ? { color: colors.positive } : { color: colors.slate400 }}>
          {orderDiscountMinor > 0 ? `−${formatMoney(orderDiscountMinor, currency)}` : t('common.add')}
        </NumberText>
      </Pressable>

      <TotalsBlock totals={totals} currency={currency} />

      {/* CHARGE — prototype primary CTA */}
      <Pressable style={[styles.chargeBtn, !canCharge && styles.chargeBtnDisabled]} onPress={onCharge} disabled={!canCharge}>
        <Text style={styles.chargeText}>
          {canCharge ? t('sell.chargeAmount', { amount: formatMoney(totals.totalMinor, currency) }) : cart.busy ? t('sell.processing') : t('sell.charge')}
        </Text>
      </Pressable>

    </>
  );

  return (
    <View style={styles.wrap}>
      {layout.twoPane ? (
        <View style={styles.twoPane}>
          <View style={styles.paneCatalogue}>{topSection}</View>
          <View style={[styles.paneCart, { width: layout.cartPaneWidth }]}>{cartSection}</View>
        </View>
      ) : (
        <>
          {topSection}
          {cartSection}
        </>
      )}

      {/* Payment sheet (FR-107) — methods localized by outlet (FR-601) */}
      <Modal visible={payVisible} animationType="slide" onRequestClose={() => setPayVisible(false)}>
        <ModalFrame>
          <PaymentSheet
            totalMinor={totals.totalMinor}
            currency={currency}
            locale={cart.outlet?.locale ?? null}
            onClose={() => setPayVisible(false)}
            onComplete={(p, c) => void onPaymentComplete(p, c)}
          />
        </ModalFrame>
      </Modal>

      {/* On-screen receipt (FR-109) — rendered via the shared template engine */}
      <Modal visible={receipt !== null} animationType="slide" onRequestClose={() => setReceipt(null)}>
        {receipt && (
          <ModalFrame>
          <ReceiptView
            receipt={receipt}
            currency={currency}
            changeMinor={changeMinor}
            outletName={cart.outlet?.name ?? 'NURLEDGER'}
            cashierName={users?.find((u) => u.id === receipt.sale.cashierId)?.name ?? null}
            locale={cart.outlet?.locale ?? null}
            width={receiptWidth}
            onPrint={() => void printReceipt()}
            onEmail={() => setEmailReceipt(receipt)}
            onShare={() => void shareReceipt()}
            onDone={() => setReceipt(null)}
          />
          </ModalFrame>
        )}
      </Modal>

      {/* Email receipt (issue #19) — manual entry or QR-scan the customer's
          email, then hands a pre-filled draft to the device mail app. */}
      <Modal visible={emailReceipt !== null} animationType="slide" onRequestClose={() => setEmailReceipt(null)}>
        {emailReceipt && (
          <EmailReceiptSheet
            receipt={emailReceipt}
            currency={currency}
            outletName={cart.outlet?.name ?? 'NURLEDGER'}
            onClose={() => setEmailReceipt(null)}
          />
        )}
      </Modal>

      {/* Camera barcode scanner (issues #10/#11/#12) */}
      <Modal visible={scanVisible} animationType="fade" onRequestClose={() => setScanVisible(false)}>
        {scanVisible && (
          <BarcodeScanner
            onClose={() => setScanVisible(false)}
            onScanned={(code) => {
              setScanVisible(false);
              void submitBarcode(code);
            }}
          />
        )}
      </Modal>

      {/* M5 (FR-103): weighed-item weight prompt (scale pre-fill or manual kg) */}
      <Modal visible={weigh !== null} animationType="slide" onRequestClose={() => setWeigh(null)}>
        {weigh && (
          <ModalFrame>
          <View style={styles.weighWrap}>
            <Text style={styles.weighTitle}>{t('sell.weighTitle', { name: weigh.product.name })}</Text>
            <Text style={styles.weighSub}>
              {t('sell.weighSub', { stock: formatWeight(weigh.product.stockQty), price: formatMoney(weigh.product.priceMinor, currency) })}
            </Text>
            <View style={styles.weighFieldRow}>
              <TextInput
                style={styles.weighInput}
                value={weigh.text}
                onChangeText={(t) => setWeigh({ ...weigh, text: t })}
                keyboardType="decimal-pad"
                placeholder="0.000"
                autoFocus
                autoCorrect={false}
                maxLength={8}
              />
              <Text style={styles.weighUnit}>kg</Text>
            </View>
            {weighG != null && weighG > 0 && (
              <View style={styles.weighPreview}>
                <Text style={styles.weighPreviewLabel}>
                  {t('sell.weighLine', { weight: formatWeight(weighG) })}
                </Text>
                <NumberText style={styles.weighPreviewValue}>
                  {formatMoney(linePriceForWeight(weigh.product.priceMinor, weighG), currency)}
                </NumberText>
              </View>
            )}
            <View style={styles.weighActions}>
              <Pressable style={styles.weighCancel} onPress={() => setWeigh(null)}>
                <Text style={styles.weighCancelText}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                style={[styles.weighOk, (weighG == null || weighG <= 0) && { opacity: 0.45 }]}
                onPress={() => void confirmWeigh()}
                disabled={weighG == null || weighG <= 0}
              >
                <Text style={styles.weighOkText}>{t('sell.weighAdd')}</Text>
              </Pressable>
            </View>
          </View>
          </ModalFrame>
        )}
      </Modal>

      {/* Money prompt: order discount / line price / line discount (FR-105) / shift float (FR-200) */}
      {prompt && (
        <MoneyPrompt
          title={
            prompt.kind === 'openshift'
              ? t('sell.openShiftFloat')
              : prompt.kind === 'order'
                ? t('sell.orderDiscount')
                : `${t(prompt.kind === 'price' ? 'sell.promptPrice' : 'sell.promptDiscount')} — ${promptLine?.name ?? ''}`
          }
          currency={currency}
          initialMinor={promptInitial}
          onSave={onPromptSave}
          onCancel={() => setPrompt(null)}
        />
      )}

      {/* PIN gate (FR-500) — discount / price override for cashiers */}
      {gate && (
        <PinPrompt
          visible
          action={gate.action}
          users={users ?? []}
          onSuccess={onGateOk}
          onCancel={() => setGate(null)}
        />
      )}

      {/* Issue #26 design §5: proof of identity before opening a shift */}
      {identity && (
        <IdentityPrompt
          visible
          title={identity.title}
          subtitle={identity.subtitle}
          onSuccess={identity.onPin}
          onCancel={() => setIdentity(null)}
        />
      )}
    </View>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({

    wrap: { flex: 1, backgroundColor: colors.slate50 },
    twoPane: { flex: 1, flexDirection: 'row' },
    paneCatalogue: { flex: 1, minWidth: 0 },
    paneCart: { borderLeftWidth: 1, borderLeftColor: colors.slate200, paddingBottom: spacing.md },
    scanRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    scanBox: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.white,
      borderWidth: 1.5,
      borderColor: colors.primary,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
      height: 48,
    },
    scanInput: { flex: 1, fontFamily: fonts.monoMedium, fontSize: typography.body + 1, color: colors.slate900 },
    scanCamBtn: {
      width: 48,
      height: 48,
      borderRadius: radius.control,
      borderWidth: 1.5,
      borderColor: colors.primary,
      backgroundColor: colors.white,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pendingBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      backgroundColor: colors.warningSoft,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    pendingText: { flex: 1, fontFamily: fonts.sansMedium, fontSize: typography.caption, color: colors.warningText },
    lockBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
    },
    lockText: { flex: 1, fontFamily: fonts.sansMedium, fontSize: typography.caption, color: colors.danger },
    lockBtn: {
      backgroundColor: colors.danger,
      borderRadius: radius.chip,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
    },
    lockBtnText: { fontFamily: fonts.sansBold, fontSize: typography.caption, color: colors.white },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      backgroundColor: colors.white,
      borderWidth: 1,
      borderColor: colors.slate200,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
      height: 40,
    },
    searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: typography.body, color: colors.slate900, paddingVertical: 0 },
    cartCard: {
      flex: 1,
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      backgroundColor: colors.white,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.slate200,
      paddingTop: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    cartHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingBottom: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.slate100,
    },
    cartTitle: { fontFamily: fonts.sansBold, fontSize: typography.heading, color: colors.slate900 },
    cartHeadRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cartCount: { fontSize: typography.caption, color: colors.slate500 },
    clearText: { fontFamily: fonts.sansSemiBold, fontSize: typography.caption, color: colors.slate400 },
    cartEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
    cartEmptyText: {
      fontFamily: fonts.sans,
      fontSize: typography.caption,
      color: colors.slate400,
      textAlign: 'center',
      maxWidth: 220,
      lineHeight: 18,
    },
    orderDiscRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginHorizontal: spacing.lg,
      marginTop: spacing.sm,
      paddingVertical: spacing.sm,
    },
    orderDiscLabel: { fontFamily: fonts.sans, fontSize: typography.body, color: colors.slate500 },
    chargeBtn: {
      margin: spacing.lg,
      marginBottom: spacing.md,
      height: 58,
      borderRadius: radius.control,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chargeBtnDisabled: { opacity: 0.45 },
    chargeText: { fontFamily: fonts.sansBold, fontSize: typography.title, color: colors.white, letterSpacing: 0.5 },
    weighWrap: { flex: 1, backgroundColor: colors.slate50, padding: spacing.lg, gap: spacing.md },
    weighTitle: { fontFamily: fonts.sansBold, fontSize: typography.title, color: colors.slate900 },
    weighSub: { fontFamily: fonts.sans, fontSize: typography.caption, color: colors.slate500 },
    weighFieldRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.white,
      borderWidth: 1.5,
      borderColor: colors.primary,
      borderRadius: radius.control,
      paddingHorizontal: spacing.md,
    },
    weighInput: { flex: 1, fontFamily: fonts.monoSemiBold, fontSize: 30, color: colors.slate900, paddingVertical: spacing.sm, textAlign: 'right' },
    weighUnit: { fontFamily: fonts.sansBold, fontSize: 18, color: colors.slate400 },
    weighPreview: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.white,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate200,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    weighPreviewLabel: { fontFamily: fonts.sansMedium, fontSize: typography.body, color: colors.slate500 },
    weighPreviewValue: { fontFamily: fonts.monoSemiBold, fontSize: 22, color: colors.slate900 },
    weighActions: { flexDirection: 'row', gap: spacing.md, marginTop: 'auto' },
    weighCancel: {
      flex: 1,
      height: 54,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate300,
      backgroundColor: colors.white,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weighCancelText: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate700 },
    weighOk: {
      flex: 2,
      height: 54,
      borderRadius: radius.control,
      backgroundColor: colors.positive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    weighOkText: { fontFamily: fonts.sansBold, fontSize: typography.body, color: colors.white },

  });
}