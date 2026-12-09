import { describe, expect, it } from 'vitest';
import { commissionStatusFor, computeCommissions, lineValues, specificity, unitsOf, type CommissionContractInput, type CommissionRuleInput } from './commissions.js';

const SHOP = 'shop-1';
const OTHER = 'shop-2';
const rule = (over: Partial<CommissionRuleInput>): CommissionRuleInput => ({
  id: over.id ?? 'r',
  name: over.name ?? 'Rule',
  kind: 'percent',
  value: 1000,
  base: 'net',
  products: 'hearing_aids',
  itemId: null,
  locationId: null,
  eligibility: 'delivered',
  validFrom: null,
  validTo: null,
  promo: false,
  active: true,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});
// A pair of hearing aids at 1,040 € each (VAT 4% included) and four domes at 3 € (VAT 22%), with a 208 € discount.
const contract: CommissionContractInput = {
  locationId: SHOP,
  contractDate: '2026-06-15',
  subtotalCents: 2 * 104000 + 4 * 300,
  discountCents: 20800,
  lines: [
    { id: 'l1', kind: 'hearing_aid', itemId: 'diva', side: 'right', quantity: 1, unitCents: 104000, vatRate: 4, name: 'DIVA R' },
    { id: 'l2', kind: 'hearing_aid', itemId: 'diva', side: 'left', quantity: 1, unitCents: 104000, vatRate: 4, name: 'DIVA L' },
    { id: 'l3', kind: 'accessory', itemId: 'dome', side: null, quantity: 4, unitCents: 300, vatRate: 22, name: 'Dome' },
  ],
};

describe('commission calculation', () => {
  it('shares the discount across lines in proportion and takes VAT out for the net value', () => {
    const v = lineValues(contract);
    expect(v.reduce((s, x) => s + x.gross, 0)).toBe(contract.subtotalCents - contract.discountCents);
    // 104000 − 10,340 share (rounded) = 93,660 gross → 90,058 net at 4%
    expect(v[0]).toEqual({ gross: 93660, net: 90058 });
    expect(v[2]!.net).toBe(Math.round(v[2]!.gross / 1.22));
    // A price entered "VAT included" has no rate: 4% for hearing aids and 22% for the rest.
    const noRate = lineValues({ subtotalCents: 104000 + 1220, discountCents: 0, lines: [{ ...contract.lines[0]!, vatRate: null }, { ...contract.lines[2]!, quantity: 1, unitCents: 1220, vatRate: null }] });
    expect(noRate.map((x) => x.net)).toEqual([100000, 1000]);
  });

  it('counts a binaural kit as two hearing aids and accessories by the piece', () => {
    expect(unitsOf({ kind: 'hearing_aid', side: 'both', quantity: 1 })).toBe(2);
    expect(unitsOf({ kind: 'hearing_aid', side: 'right', quantity: 1 })).toBe(1);
    expect(unitsOf({ kind: 'accessory', side: null, quantity: 4 })).toBe(4);
  });

  it('applies a percentage on the net value and a fixed amount per unit', () => {
    const pct = computeCommissions(contract, [rule({ id: 'p', value: 1000 })]);
    expect(pct).toHaveLength(1);
    expect(pct[0]).toMatchObject({ ruleId: 'p', units: 2, amountCents: Math.round(90058 / 10) * 2 });
    const fixed = computeCommissions(contract, [rule({ id: 'f', kind: 'fixed', value: 5000, products: 'all' })]);
    expect(fixed[0]).toMatchObject({ units: 6, amountCents: 6 * 5000 });
  });

  it('prefers the facility agreement and the product over broader rules, and adds promotions on top', () => {
    const rules = [
      rule({ id: 'network', value: 1000 }),
      rule({ id: 'shop', value: 1200, locationId: SHOP }),
      rule({ id: 'other-shop', value: 3000, locationId: OTHER }),
      rule({ id: 'diva', kind: 'fixed', value: 15000, products: 'item', itemId: 'diva' }),
      rule({ id: 'promo', kind: 'fixed', value: 2500, promo: true, validFrom: '2026-06-01', validTo: '2026-06-30' }),
      rule({ id: 'old-promo', kind: 'fixed', value: 9900, promo: true, validTo: '2026-05-31' }),
    ];
    const out = computeCommissions(contract, rules);
    expect(out.map((r) => r.ruleId).sort()).toEqual(['promo', 'shop']);
    expect(specificity(rules[1]!)).toBeGreaterThan(specificity(rules[3]!));
    expect(out.find((r) => r.ruleId === 'promo')!.amountCents).toBe(5000);
    // Without the shop agreement, the product rule beats the network one.
    const noShop = computeCommissions(contract, rules.filter((r) => r.id !== 'shop'));
    expect(noShop.map((r) => r.ruleId).sort()).toEqual(['diva', 'promo']);
  });

  it('ignores inactive rules and contracts outside the dates, and the newest wins a tie', () => {
    expect(computeCommissions(contract, [rule({ active: false })])).toEqual([]);
    expect(computeCommissions(contract, [rule({ validFrom: '2026-07-01' })])).toEqual([]);
    const tie = computeCommissions(contract, [rule({ id: 'a', value: 500, createdAt: '2026-01-01' }), rule({ id: 'b', value: 700, createdAt: '2026-03-01' })]);
    expect(tie.map((r) => r.ruleId)).toEqual(['b']);
  });

  it('gives settled lines no second standard commission, but still adds promotions', () => {
    const rules = [rule({ id: 'std', value: 1000 }), rule({ id: 'promo', kind: 'fixed', value: 1000, promo: true })];
    const out = computeCommissions(contract, rules, new Set(['l1']));
    expect(out.find((r) => r.ruleId === 'std')!.lines.map((l) => l.lineId)).toEqual(['l2']);
    expect(out.find((r) => r.ruleId === 'promo')!.units).toBe(2);
  });
});

describe('commission status', () => {
  it('follows the contract and the eligibility condition', () => {
    expect(commissionStatusFor('submitted', 'delivered', 'unpaid')).toBe('estimated');
    expect(commissionStatusFor('in_production', 'delivered', 'unpaid')).toBe('pending');
    expect(commissionStatusFor('delivered', 'delivered', 'unpaid')).toBe('accrued');
    expect(commissionStatusFor('delivered', 'delivered_paid', 'deposit')).toBe('pending');
    expect(commissionStatusFor('delivered', 'delivered_paid', 'paid')).toBe('accrued');
    expect(commissionStatusFor('approved', 'approved', 'unpaid')).toBe('accrued');
    expect(commissionStatusFor('cancelled', 'delivered', 'paid')).toBe('cancelled');
    expect(commissionStatusFor('draft', 'delivered', 'paid')).toBeNull();
  });
});
