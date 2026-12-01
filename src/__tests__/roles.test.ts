/**
 * Role gate matrix (FR-500): who can act directly, who can unlock with a PIN.
 */

import { canUnlock, GATE_ACTION_LABELS, gateDecision, PERSONAL_PIN_ACTIONS, roleCanAct, roleRank, type GateAction } from '../lib/roles';
import type { AppUser } from '../types';

function user(role: AppUser['role'], pinHash: string | null = null): AppUser {
  return { id: 'u-' + role, name: role, role, pinHash, active: true, createdAt: 0 };
}

const ALL_ACTIONS: GateAction[] = ['discount', 'price_override', 'stock_adjust', 'close_shift', 'store_settings'];

describe('roleCanAct', () => {
  it('owner and manager pass every M4 gate directly', () => {
    for (const action of ALL_ACTIONS) {
      expect(roleCanAct('owner', action)).toBe(true);
      expect(roleCanAct('manager', action)).toBe(true);
    }
  });

  it('cashier passes nothing (sell + own shift are not gated actions)', () => {
    for (const action of ALL_ACTIONS) {
      expect(roleCanAct('cashier', action)).toBe(false);
    }
  });
});

describe('roleRank', () => {
  it('orders owner > manager > cashier', () => {
    expect(roleRank('owner')).toBeGreaterThan(roleRank('manager'));
    expect(roleRank('manager')).toBeGreaterThan(roleRank('cashier'));
  });
});

describe('canUnlock', () => {
  it('owner/manager WITH a pin can unlock gates', () => {
    expect(canUnlock(user('owner', 's:0123456789abcdef:abcdef'))).toBe(true);
    expect(canUnlock(user('manager', 's:0123456789abcdef:abcdef'))).toBe(true);
  });

  it('owner/manager WITHOUT a pin cannot unlock (no PIN set)', () => {
    expect(canUnlock(user('owner', null))).toBe(false);
    expect(canUnlock(user('manager', null))).toBe(false);
  });

  it('cashier can never unlock', () => {
    expect(canUnlock(user('cashier', 's:0123456789abcdef:abcdef'))).toBe(false);
  });
});

describe('GATE_ACTION_LABELS', () => {
  it('covers every gated action with a human label', () => {
    for (const action of ALL_ACTIONS) {
      expect(GATE_ACTION_LABELS[action]).toBeTruthy();
    }
  });
});

describe('PIN hardening: switching up / adding / changing PIN', () => {
  const owner = user('owner', 's:0123456789abcdef:abcdef');
  const manager = user('manager', 's:0123456789abcdef:abcdef');
  const cashier = user('cashier');
  const { switchRankNeeded, addUserRankNeeded, changePinRankNeeded } = require('../lib/roles');

  it('cashier cannot switch to manager/owner without a PIN of that rank', () => {
    expect(switchRankNeeded(cashier, manager)).toBe(1);
    expect(switchRankNeeded(cashier, owner)).toBe(2);
  });
  it('manager needs the owner PIN to become owner, but not to go to manager/cashier', () => {
    expect(switchRankNeeded(manager, owner)).toBe(2);
    expect(switchRankNeeded(manager, manager)).toBe(0);
    expect(switchRankNeeded(manager, cashier)).toBe(0);
  });
  it('owner switches freely; no active user is treated as cashier', () => {
    expect(switchRankNeeded(owner, manager)).toBe(0);
    expect(switchRankNeeded(owner, cashier)).toBe(0);
    expect(switchRankNeeded(null, owner)).toBe(2);
  });
  it('cannot mint a role above your own without a PIN of that rank', () => {
    expect(addUserRankNeeded(cashier, 'cashier')).toBe(0);
    expect(addUserRankNeeded(cashier, 'manager')).toBe(1);
    expect(addUserRankNeeded(cashier, 'owner')).toBe(2);
    expect(addUserRankNeeded(manager, 'owner')).toBe(2);
    expect(addUserRankNeeded(owner, 'owner')).toBe(0);
  });
  it('changing a PIN always needs an unlocker; owner PIN only for the owner', () => {
    expect(changePinRankNeeded(cashier)).toBe(1);
    expect(changePinRankNeeded(manager)).toBe(1);
    expect(changePinRankNeeded(owner)).toBe(2);
  });
});

describe('gateDecision (§6 personal-PIN switch, design CASHIER-PIN-GATE D3)', () => {
  const SCOPE: GateAction[] = ['refund', 'price_override', 'discount'];
  const NON_SCOPE: GateAction[] = [
    'stock_adjust',
    'close_shift',
    'store_settings',
    'stocktake_apply',
    'switch_user',
    'add_user',
    'change_pin',
  ];

  it('covers exactly refund, price_override and discount (Mas O3 answer)', () => {
    expect([...PERSONAL_PIN_ACTIONS].sort()).toEqual(['discount', 'price_override', 'refund']);
    for (const action of PERSONAL_PIN_ACTIONS) expect(SCOPE).toContain(action);
  });

  it('owner and manager are always direct — switch on/off, PIN or not (O4)', () => {
    for (const on of [true, false]) {
      for (const has of [true, false]) {
        expect(gateDecision('owner', 'refund', on, has)).toBe('direct');
        expect(gateDecision('owner', 'discount', on, has)).toBe('direct');
        expect(gateDecision('manager', 'price_override', on, has)).toBe('direct');
      }
    }
  });

  it('switch OFF → cashier gets the legacy owner/manager unlock (1.2.0 byte-identical)', () => {
    for (const action of SCOPE) {
      expect(gateDecision('cashier', action, false, true)).toBe('unlock');
      expect(gateDecision('cashier', action, false, false)).toBe('unlock');
    }
  });

  it('switch ON + scope + cashier WITH a PIN → own PIN only', () => {
    for (const action of SCOPE) {
      expect(gateDecision('cashier', action, true, true)).toBe('own_pin');
    }
  });

  it('switch ON + scope + cashier WITHOUT a PIN → blocked (O2)', () => {
    for (const action of SCOPE) {
      expect(gateDecision('cashier', action, true, false)).toBe('blocked');
    }
  });

  it('switch ON never changes non-scope actions (still owner/manager unlock)', () => {
    for (const action of NON_SCOPE) {
      expect(gateDecision('cashier', action, true, true)).toBe('unlock');
      expect(gateDecision('cashier', action, true, false)).toBe('unlock');
    }
  });
});
