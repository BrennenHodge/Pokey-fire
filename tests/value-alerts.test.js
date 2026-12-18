import { describe, expect, it } from 'vitest';
import { evaluateAlerts } from '../src/value/alerts';

const prices = {
  'base1-4': { variants: [{ key: 'tp-1-holofoil', legacyKeys: ['holofoil'], price: 350 }, { key: 'tp-2-holofoil', legacyKeys: [], price: 900 }] },
  'base1-5': { variants: [{ key: 'tp-3-holofoil', legacyKeys: [], price: null }] },
};
const alert = (patch) => ({ id: 'a1', cardId: 'base1-4', variant: 'tp-1-holofoil', direction: 'above', target: 300, firedAt: null, ...patch });
const at = '2026-12-06T12:00:00.000Z';

describe('evaluateAlerts', () => {
  it('fires when the price reaches the target, in either direction', () => {
    expect(evaluateAlerts([alert()], prices, { at })).toEqual([alert({ firedAt: at, firedPrice: 350 })]);
    expect(evaluateAlerts([alert({ target: 350 })], prices)).toHaveLength(1);
    expect(evaluateAlerts([alert({ target: 351 })], prices)).toHaveLength(0);
    expect(evaluateAlerts([alert({ direction: 'below', target: 350 })], prices)).toHaveLength(1);
    expect(evaluateAlerts([alert({ direction: 'below', target: 349 })], prices)).toHaveLength(0);
  });

  it('checks only the printing it was set on, under its old or new key', () => {
    expect(evaluateAlerts([alert({ target: 500 })], prices)).toHaveLength(0);
    expect(evaluateAlerts([alert({ variant: 'holofoil' })], prices)).toHaveLength(1);
    expect(evaluateAlerts([alert({ variant: 'tp-99-normal' })], prices)).toHaveLength(0);
  });

  it('stays quiet about what sellers ask, unless that was all there was when it was set', () => {
    const asking = { 'base1-4': { variants: [{ key: 'tp-1-holofoil', price: 350, basis: 'low' }] } };
    expect(evaluateAlerts([alert({ basis: 'market' }), alert()], asking)).toEqual([]);
    expect(evaluateAlerts([alert({ basis: 'mid' })], asking)).toHaveLength(1);
  });

  it('stays quiet without a price, and after it has fired', () => {
    expect(evaluateAlerts([alert({ cardId: 'base1-5', variant: 'tp-3-holofoil', direction: 'below' }), alert({ cardId: 'gone' })], prices)).toEqual([]);
    expect(evaluateAlerts([alert({ firedAt: at })], prices)).toEqual([]);
  });
});
