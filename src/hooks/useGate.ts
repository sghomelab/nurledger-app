/**
 * Shared PIN-gate state machine (FR-500 + §6 personal-PIN hardening,
 * design CASHIER-PIN-GATE D3/D4).
 *
 * One hook serves every screen that gates an action behind a PinPrompt
 * (Sell register, refund, product reprice), so the §6 behavior lives in
 * exactly one place:
 *   - switch OFF / non-scope action → legacy owner/manager unlock (1.2.0)
 *   - switch ON + refund/price_override/discount + cashier with a PIN →
 *     THEIR OWN PIN only, then a `pin_confirm` audit event (method 'pin',
 *     detail = the gate action) before the action runs
 *   - switch ON + scope action + cashier without a PIN → blocked alert
 *   - owner/manager → always direct, never prompted (O4)
 */

import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { gateDecision, type GateAction } from '../lib/roles';
import { appendSecurityEvent } from '../repositories/securityRepository';
import { getCashierPinOnGates } from '../repositories/uiSettingsRepository';
import { useT } from './useT';
import type { AppUser } from '../types';

export interface GateState {
  action: GateAction;
  onOk: () => void;
  /** Set when the decision was `own_pin` — PinPrompt accepts only this user. */
  ownPin: AppUser | null;
}

export interface GateApi {
  /** The active gate to render a PinPrompt for (null = none). */
  gate: GateState | null;
  /** Run `job` directly when permitted, prompt when not, alert when blocked. */
  require: (action: GateAction, job: () => void) => void;
  /** PinPrompt onSuccess — logs `pin_confirm` (own-PIN mode) then runs the job. */
  onGateOk: (unlocker: AppUser) => void;
  /** PinPrompt onCancel. */
  onCancelGate: () => void;
}

export function useGate(active: AppUser | null | undefined): GateApi {
  const { t } = useT();
  // Design default is ON (Mas O1) — start there so a tap before the async
  // read resolves still behaves per the shipped default.
  const [personalPinOn, setPersonalPinOn] = useState(true);
  const [gate, setGate] = useState<GateState | null>(null);

  // Re-read on FOCUS (not just mount): the switch lives in the pushed
  // Settings screen — returning must pick up a changed value (same pattern
  // as receiptWidth/emailAsk in the Sell tab).
  useFocusEffect(
    useCallback(() => {
      void getCashierPinOnGates().then(setPersonalPinOn);
    }, []),
  );

  const require = useCallback(
    (action: GateAction, job: () => void) => {
      const role = active?.role ?? null;
      const mode =
        active && role
          ? gateDecision(role, action, personalPinOn, active.pinHash !== null)
          : 'unlock'; // no active user → legacy unlock prompt (1.2.0 behavior)
      if (mode === 'direct') {
        job();
        return;
      }
      if (mode === 'blocked') {
        Alert.alert(t('gate.blockedTitle'), t('gate.blockedMsg'));
        return;
      }
      setGate({ action, onOk: job, ownPin: mode === 'own_pin' && active ? active : null });
    },
    [active, personalPinOn, t],
  );

  const onGateOk = useCallback(
    (unlocker: AppUser) => {
      const g = gate;
      setGate(null);
      if (!g) return;
      if (g.ownPin) {
        // D4: prove personal confirmation in the tamper-evident chain before
        // the action runs; an audit failure must not swallow the action.
        void appendSecurityEvent({
          user_id: unlocker.id,
          event_type: 'pin_confirm',
          method: 'pin',
          detail: g.action,
        })
          .then(() => g.onOk())
          .catch(() => g.onOk());
      } else {
        g.onOk();
      }
    },
    [gate],
  );

  const onCancelGate = useCallback(() => setGate(null), []);

  return { gate, require, onGateOk, onCancelGate };
}
