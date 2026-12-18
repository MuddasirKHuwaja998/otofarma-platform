import { describe, expect, it } from 'vitest';
import { buyProgress, buyStepOf, nextBuyMove, previousBuyStatus } from './buying.js';

describe('the simple buying path', () => {
  it('reads Miko statuses as six steps with one next move', () => {
    expect(buyStepOf('new')).toBe('registration');
    expect(buyStepOf('negotiation')).toBe('evaluation');
    expect(buyStepOf('mandate_sent')).toBe('mandate');
    expect(buyStepOf('acquisition_completed')).toBe('welcome');
    expect(buyStepOf('suspended')).toBe('outside');
    expect(nextBuyMove('new')).toBe('evaluation');
    expect(nextBuyMove('financial_review')).toBe('agreement_approved');
    expect(nextBuyMove('agreement_approved')).toBe('complete');
    expect(nextBuyMove('closed')).toBeNull();
    expect(previousBuyStatus('new')).toBeNull();
    expect(previousBuyStatus('contacted')).toBe('evaluation');
    expect(buyProgress('new')).toBeGreaterThan(0);
    expect(buyProgress('affiliation_completed')).toBe(1);
  });
});
