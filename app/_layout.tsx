import { AppFrame } from '../src/components/AppFrame';
import { LockScreen } from '../src/components/security/LockScreen';
import { AppState, Pressable, Text, View } from 'react-native';
import { Stack, useNavigationContainerRef } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { loadFonts } from '../src/fonts';
import { getDb } from '../src/db/database';
import { isFirstRunPending, onFirstRunStateChange } from '../src/db/firstRun';
import { FirstRunScreen } from '../src/components/FirstRunScreen';
import { OnboardingCarousel } from '../src/components/OnboardingCarousel';
import { useT } from '../src/hooks/useT';
import { checkIdle, touch, useSecurity } from '../src/hooks/useSecurity';
import { ThemeProvider, useTheme } from '../src/theme/ThemeContext';
import { useHeaderOptions } from '../src/theme/useHeaderOptions';
import { colors, fonts } from '../src/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * Root layout — brand fonts + DB bootstrap gate the UI.
 * Offline-first: no network involvement on startup (spec §4.2 rule 1).
 *
 * First-run gate: a fresh install has no `seeded_v1` flag until the owner
 * chooses on the FirstRunScreen (sample data vs empty start —
 * src/db/firstRun.ts). While the choice is pending the tabs are not rendered
 * at all; a Settings → "Reset all data" wipes the flag and the subscription
 * below re-shows the same screen.
 */
export default function RootLayout() {
  const { t } = useT();
  // null = still bootstrapping (splash up); true = first-run choice pending.
  const [firstRunPending, setFirstRunPending] = useState<boolean | null>(null);
  // Issue #31: onboarding carousel shown before FirstRunScreen while the
  // first-run gate is pending. Component state only (D1 — no DB flag); a
  // factory reset re-arms firstRunPending and this branch remounts fresh.
  const [introSeen, setIntroSeen] = useState(false);

  const [bootFailed, setBootFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    (async () => {
      try {
        await loadFonts();
        const db = await getDb();
        const pending = await isFirstRunPending(db);
        if (cancelled) return;
        setFirstRunPending(pending);
        // Re-gate on first-run state changes (factory reset from Settings).
        unsubscribe = onFirstRunStateChange(async () => {
          const d = await getDb();
          const pending = await isFirstRunPending(d);
          // Issue #31 O4 (default: re-show): a factory reset re-arms the
          // gate — restart the intro too, not just the choice screen.
          if (pending) setIntroSeen(false);
          setFirstRunPending(pending);
        });
        // Unmounted while awaiting → drop the listener we just added.
        if (cancelled) unsubscribe();
      } catch {
        // A failed bootstrap used to leave a permanent blank screen.
        if (!cancelled) setBootFailed(true);
      } finally {
        await SplashScreen.hideAsync().catch(() => {});
      }
    })();
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [attempt]);

  if (bootFailed) {
    // Pre-provider screen — always the light palette (issue #22). Pin the
    // status bar to dark-on-light for the same reason as FirstRunScreen
    // (userInterfaceStyle is "automatic").
    return (
      <>
        <StatusBar style="dark" />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.slate50 }}>
        <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: colors.slate900, textAlign: 'center' }}>
          {t('app.bootFailed')}
        </Text>
        <Pressable
          style={{ marginTop: 16, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, backgroundColor: colors.primary }}
          onPress={() => {
            setBootFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          <Text style={{ fontFamily: fonts.sansBold, color: colors.white }}>{t('app.retry')}</Text>
        </Pressable>
        </View>
      </>
    );
  }
  if (firstRunPending === null) return null; // splash still covering
  if (firstRunPending) {
    // Pre-provider screens with the light palette — pin the status bar to
    // dark-on-light so it stays legible when the iOS device is in dark mode
    // (app.json userInterfaceStyle is "automatic").
    //
    // Issue #31 (D1): the onboarding carousel stages INSIDE the existing
    // `seeded_v1` gate — no new DB flag. Stage state is component state:
    // carousel → (Get started) → FirstRunScreen. A factory reset re-arms
    // `firstRunPending`, remounting this branch at the carousel (O4 default:
    // the intro re-shows, consistent with the choice screen).
    return (
      <>
        <StatusBar style="dark" />
        {introSeen ? (
          <FirstRunScreen />
        ) : (
          <OnboardingCarousel onDone={() => setIntroSeen(true)} />
        )}
      </>
    );
  }

  // The provider mounts only after the DB is ready: the theme choice lives in
  // the `settings` table (issue #22), and this app is offline-first.
  return (
    <ThemeProvider>
      <MainStack />
    </ThemeProvider>
  );
}

function MainStack() {
  const { t } = useT();
  const { isDark, colors } = useTheme();
  const headerOptions = useHeaderOptions();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppFrame>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.slate50 } }}>
        {/* Non-tab screens live outside the (tabs) group — header + back button. */}
        <Stack.Screen name="inventory/new" options={{ ...headerOptions, title: t('nav.newProduct') }} />
        <Stack.Screen name="inventory/[id]" options={{ ...headerOptions, title: t('nav.product') }} />
        <Stack.Screen name="inventory/edit" options={{ ...headerOptions, title: t('nav.editProduct') }} />
        <Stack.Screen name="po" options={{ ...headerOptions, title: t('nav.purchaseOrders') }} />
        <Stack.Screen name="po/new" options={{ ...headerOptions, title: t('nav.newPo') }} />
        <Stack.Screen name="po/[id]" options={{ ...headerOptions, title: t('nav.po') }} />
        <Stack.Screen name="settings" options={{ ...headerOptions, title: t('settings.title') }} />
        <Stack.Screen name="cloud-setup" options={{ ...headerOptions, title: t('cloudsetup.title') }} />
        <Stack.Screen name="printers" options={{ ...headerOptions, title: t('printers.title') }} />
        <Stack.Screen name="sale/[id]" options={{ ...headerOptions, title: t('nav.sale') }} />
        <Stack.Screen name="refund-picker" options={{ ...headerOptions, title: t('refund.pickerTitle') }} />
      </Stack>
      </AppFrame>
      <SecurityGate />
    </>
  );
}

/**
 * Register security gate (issue #26 design §5): loads the security config
 * once at boot, runs the idle auto-lock watchdog on a 15s tick (cheap: one
 * subtraction), treats every navigation change as an interaction (timer
 * reset), and mounts the full-screen LockScreen above the whole app when
 * locked. In-screen register actions (Sell tab) call touch() directly.
 */
const IDLE_WATCHDOG_MS = 15_000;

function SecurityGate() {
  const { locked, lockReason, storePinSet, reload } = useSecurity();
  const navRef = useNavigationContainerRef();

  useEffect(() => {
    void reload();
    const id = setInterval(() => checkIdle(), IDLE_WATCHDOG_MS);
    return () => clearInterval(id);
  }, [reload]);

  // Any screen/tab change = an interaction → reset the idle clock.
  useEffect(() => {
    const unsub = navRef.current?.addListener('state', () => touch());
    return () => {
      unsub?.();
    };
  }, [navRef]);

  // App foregrounded → re-evaluate the idle clock immediately. JS timers are
  // paused while backgrounded, so without this a long background stint would
  // leave the register unlocked until the next 15s tick (M7).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') checkIdle();
    });
    return () => sub.remove();
  }, []);

  if (!locked) return null; // unmounts the instant a PIN is accepted

  return (
    <LockScreen locked={locked} lockReason={lockReason} storePinSet={storePinSet} onUnlocked={() => {}} />
  );
}
