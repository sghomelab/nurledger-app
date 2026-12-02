import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { Card } from '../src/components/Screen';
import { useT } from '../src/hooks/useT';
import {
  ensureBtPermission,
  isBluetoothOn,
  isThermalPrintingSupported,
  listPairedPrinters,
  type PairedPrinter,
} from '../src/hooks/useThermalPrinter';
import {
  clearBtPrinter,
  getBtPrinter,
  setBtPrinter,
  type BtPrinter,
} from '../src/repositories/uiSettingsRepository';
import { useTheme } from '../src/theme/ThemeContext';
import { fonts, radius, spacing, typography, type Palette } from '../src/theme/tokens';

/**
 * Bluetooth printer picker (issue #36, design BLUETOOTH-PRINTING D4/D5).
 *
 * Settings → Printers: pick a PAIRED Bluetooth thermal printer → receipts and
 * X/Z reports print to it as raw ESC/POS (no system dialog). No selection =
 * today's system print dialog — the D4 default, zero change for existing users.
 *
 * D5: the `BLUETOOTH_CONNECT` runtime request happens HERE, on open — the
 * only place in the app that touches Bluetooth. Pairing itself stays in the
 * system Bluetooth settings (the adapter only lists bonded devices).
 *
 * D3: iOS has no SPP API — the screen explains the limitation instead of
 * pretending (the system dialog remains the iOS path).
 */
export default function PrintersScreen() {
  const { t } = useT();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const supported = isThermalPrintingSupported();
  const [selected, setSelected] = useState<BtPrinter | null>(null);
  const [devices, setDevices] = useState<PairedPrinter[]>([]);
  const [btOn, setBtOn] = useState(false);
  const [permissionAsked, setPermissionAsked] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!supported) return;
    setBtOn(await isBluetoothOn());
    setDevices(await listPairedPrinters());
    setSelected(await getBtPrinter());
  }, [supported]);

  // D5: ask for BLUETOOTH_CONNECT the first time the picker opens, then load.
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    (async () => {
      await ensureBtPermission();
      if (cancelled) return;
      setPermissionAsked(true);
      await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [supported, refresh]);

  // Returning from system settings (pairing / enabling BT) re-syncs the list.
  useFocusEffect(
    useCallback(() => {
      if (supported && permissionAsked) void refresh();
    }, [supported, permissionAsked, refresh]),
  );

  const choose = async (p: PairedPrinter) => {
    setBusy(true);
    try {
      await setBtPrinter(p);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const useSystemDialog = async () => {
    setBusy(true);
    try {
      await clearBtPrinter();
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <Card>
          <View style={styles.iosRow}>
            <Ionicons name="phone-portrait-outline" size={22} color={colors.slate400} />
            <View style={styles.iosText}>
              <Text style={styles.iosTitle}>{t('printers.iosTitle')}</Text>
              <Text style={styles.iosBody}>{t('printers.iosBody')}</Text>
            </View>
          </View>
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
      {/* Current mode — D4: no selection = system dialog (today's behavior). */}
      <Card>
        <Text style={styles.sectionTitle}>{t('printers.currentTitle')}</Text>
        <View style={styles.modeRow}>
          <Ionicons
            name={selected ? 'bluetooth' : 'print-outline'}
            size={22}
            color={selected ? colors.primary : colors.slate500}
          />
          <View style={styles.modeText}>
            <Text style={styles.modeTitle}>
              {selected ? selected.name : t('printers.systemDialog')}
            </Text>
            <Text style={styles.modeSub}>
              {selected ? t('printers.thermalOn') : t('printers.systemDialogSub')}
            </Text>
          </View>
          {selected && (
            <Pressable onPress={() => void useSystemDialog()} hitSlop={8} disabled={busy}>
              <Text style={styles.link}>{t('printers.useSystem')}</Text>
            </Pressable>
          )}
        </View>
      </Card>

      {/* Paired devices — D5 lazy permission already requested on open. */}
      <Card>
        <View style={styles.headRow}>
          <Text style={styles.sectionTitle}>{t('printers.pairedTitle')}</Text>
          <Pressable onPress={() => void refresh()} hitSlop={8}>
            <Ionicons name="refresh" size={18} color={colors.primary} />
          </Pressable>
        </View>

        {!btOn && <Text style={styles.warn}>{t('printers.btOff')}</Text>}
        {btOn && devices.length === 0 && <Text style={styles.empty}>{t('printers.nonePaired')}</Text>}

        {devices.map((d) => {
          const isSel = selected?.address === d.address;
          return (
            <Pressable
              key={d.address}
              style={[styles.deviceRow, isSel && styles.deviceRowSel]}
              onPress={() => void choose(d)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ selected: isSel }}
            >
              <Ionicons
                name={isSel ? 'checkmark-circle' : 'bluetooth-outline'}
                size={20}
                color={isSel ? colors.primary : colors.slate500}
              />
              <View style={styles.deviceText}>
                <Text style={styles.deviceName}>{d.name}</Text>
                <Text style={styles.deviceAddr}>{d.address}</Text>
              </View>
            </Pressable>
          );
        })}

        <Text style={styles.hint}>{t('printers.pairHint')}</Text>
      </Card>

      {/* D3 — iOS path note (shown on Android too after a synced guide check). */}
      <View style={styles.footnoteRow}>
        <Ionicons name="information-circle-outline" size={14} color={colors.slate400} />
        <Text style={styles.footnote}>{t('printers.footnote')}</Text>
      </View>
    </ScrollView>
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
    sectionTitle: { fontFamily: fonts.sansSemiBold, fontSize: typography.caption, color: colors.slate700 },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    modeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
    modeText: { flex: 1, gap: 1 },
    modeTitle: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    modeSub: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400 },
    link: { fontFamily: fonts.sansSemiBold, fontSize: typography.caption, color: colors.primary },
    deviceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.control,
      borderWidth: 1,
      borderColor: colors.slate200,
      marginTop: spacing.xs,
    },
    deviceRowSel: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    deviceText: { flex: 1, gap: 1 },
    deviceName: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    deviceAddr: { fontFamily: fonts.mono, fontSize: typography.micro, color: colors.slate400 },
    warn: { fontFamily: fonts.sans, fontSize: typography.caption, color: colors.warningText, marginTop: spacing.sm },
    empty: { fontFamily: fonts.sans, fontSize: typography.caption, color: colors.slate400, marginTop: spacing.sm },
    hint: { fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400, marginTop: spacing.md, lineHeight: 16 },
    footnoteRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', paddingHorizontal: spacing.xs },
    footnote: { flex: 1, fontFamily: fonts.sans, fontSize: typography.micro, color: colors.slate400, lineHeight: 16 },
    iosRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
    iosText: { flex: 1, gap: spacing.xs },
    iosTitle: { fontFamily: fonts.sansSemiBold, fontSize: typography.body, color: colors.slate900 },
    iosBody: { fontFamily: fonts.sans, fontSize: typography.caption, color: colors.slate500, lineHeight: 19 },
  });
}
