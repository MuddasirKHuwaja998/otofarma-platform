import { describe, expect, it } from 'vitest';
import { RESERVATION_STATUSES } from './care.js';
import { deliveryStage, DELIVERY_STAGE_STATUSES, DELIVERY_STAGES, devicesOf, earConfig, isDeliveryDelayed, saleStage, SERIAL_PATTERN } from './sales.js';

describe('sales register rules', () => {
  it('keeps reservations, confirmed sales and cancelled contracts apart', () => {
    expect(saleStage('draft')).toBeNull();
    expect(['submitted', 'under_review', 'docs_required'].map(saleStage)).toEqual(['reserved', 'reserved', 'reserved']);
    expect(['approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery', 'delivered'].every((s) => saleStage(s) === 'confirmed')).toBe(true);
    expect(saleStage('cancelled')).toBe('cancelled');
  });

  it('gives every reservation status exactly one sale stage, apart from drafts', () => {
    for (const s of RESERVATION_STATUSES) expect(s === 'draft' ? saleStage(s) === null : saleStage(s) !== null).toBe(true);
  });

  it('counts a binaural kit as two hearing aids', () => {
    expect(devicesOf('right')).toBe(1);
    expect(devicesOf('left')).toBe(1);
    expect(devicesOf('both')).toBe(2);
    expect(devicesOf(null)).toBe(0);
  });

  it('works out the ears a contract covers', () => {
    expect(earConfig(['right'])).toBe('right');
    expect(earConfig(['left'])).toBe('left');
    expect(earConfig(['right', 'left'])).toBe('both');
    expect(earConfig(['both'])).toBe('both');
    expect(earConfig([null])).toBeNull();
  });
});

describe('delivery rules', () => {
  it('has a delivery stage only once head office has approved', () => {
    expect(deliveryStage('submitted')).toBeNull();
    expect(deliveryStage('approved')).toBe('awaiting_production');
    expect(deliveryStage('payment_pending')).toBe('awaiting_production');
    expect(deliveryStage('ready_to_ship')).toBe('in_production');
    expect(deliveryStage('ready_for_delivery')).toBe('ready');
    expect(deliveryStage('cancelled')).toBeNull();
  });

  it('maps stages and statuses both ways', () => {
    for (const stage of DELIVERY_STAGES) for (const s of DELIVERY_STAGE_STATUSES[stage]) expect(deliveryStage(s)).toBe(stage);
  });

  it('flags a late delivery only while the hearing aids are still on their way', () => {
    expect(isDeliveryDelayed('shipped', '2026-12-01', '2026-12-09')).toBe(true);
    expect(isDeliveryDelayed('in_production', '2026-12-01', '2026-12-09')).toBe(true);
    expect(isDeliveryDelayed('ready_for_delivery', '2026-12-01', '2026-12-09')).toBe(false);
    expect(isDeliveryDelayed('shipped', '2026-12-09', '2026-12-09')).toBe(false);
    expect(isDeliveryDelayed('delivered', '2026-12-01', '2026-12-09')).toBe(false);
    expect(isDeliveryDelayed('cancelled', '2026-12-01', '2026-12-09')).toBe(false);
    expect(isDeliveryDelayed('in_production', null, '2026-12-09')).toBe(false);
  });

  it('accepts usual serial numbers and refuses junk', () => {
    for (const s of ['2316A0457', 'SN-24 00812', 'RX/7781.22']) expect(SERIAL_PATTERN.test(s)).toBe(true);
    for (const s of ['', 'x', '-123', '<script>', 'a'.repeat(41)]) expect(SERIAL_PATTERN.test(s)).toBe(false);
  });
});
