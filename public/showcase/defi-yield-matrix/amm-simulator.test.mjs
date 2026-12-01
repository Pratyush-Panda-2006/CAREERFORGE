import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConstantProductAMMSimulator } from './amm-simulator.js';

describe('ConstantProductAMMSimulator', () => {
  it('mints initial and proportional LP shares and burns liquidity accurately', () => {
    const amm = new ConstantProductAMMSimulator({ feeRate: 0.003 });
    const lp1 = amm.addLiquidity('ALICE', 100, 10000);
    // sqrt(100 * 10000) = 1000
    assert.equal(lp1.mintedShares, 1000);
    assert.equal(amm.getSpotPrice('ETH'), 100);

    // BOB provides skewed amounts (50 ETH, 9000 USDC); pool accepts 50 ETH + 5000 USDC and refunds 4000 USDC
    const lp2 = amm.addLiquidity('BOB', 50, 9000);
    assert.equal(lp2.usedA, 50);
    assert.equal(lp2.usedB, 5000);
    assert.equal(lp2.refundB, 4000);
    assert.equal(lp2.mintedShares, 500);

    const removed = amm.removeLiquidity('BOB', 500);
    assert.equal(removed.amountA, 50);
    assert.equal(removed.amountB, 5000);
    assert.equal(removed.remainingShares, 0);
  });

  it('preserves constant-product invariant k_after >= k_before under fee-bearing swaps', () => {
    const amm = new ConstantProductAMMSimulator({
      initialReserveA: 100,
      initialReserveB: 200000,
      feeRate: 0.003
    });

    const kBefore = amm.getInvariantK();
    const res = amm.executeSwap('ETH', 10, 15);
    const kAfter = amm.getInvariantK();

    assert.equal(res.kInvariantPreserved, true);
    assert.ok(kAfter > kBefore);
    assert.ok(res.amountOut > 0);
    assert.equal(res.feeAmount, 0.03);
  });

  it('exhibits strictly increasing price impact with larger swap sizes', () => {
    const amm = new ConstantProductAMMSimulator({
      initialReserveA: 100,
      initialReserveB: 200000,
      feeRate: 0.003
    });

    const smallQuote = amm.quoteSwap('ETH', 1);
    const largeQuote = amm.quoteSwap('ETH', 25);

    assert.ok(largeQuote.priceImpactPct > smallQuote.priceImpactPct);
    assert.ok(largeQuote.executionPrice < smallQuote.executionPrice);
    // Non-mutating quote must leave reserves untouched
    assert.equal(amm.reserveA, 100);
    assert.equal(amm.reserveB, 200000);
  });

  it('enforces slippage tolerance guard and blocks excessive price impact swaps', () => {
    const amm = new ConstantProductAMMSimulator({
      initialReserveA: 50,
      initialReserveB: 100000,
      feeRate: 0.003
    });

    // Swapping 20 ETH into a 50 ETH pool causes > 28% impact -> blocked by 2% maxSlippage
    assert.throws(() => amm.executeSwap('ETH', 20, 2.0), /Slippage tolerance exceeded/);
    assert.equal(amm.reserveA, 50);
  });

  it('aligns spot price with external oracle during arbitrage simulation and accrues LP fees', () => {
    const amm = new ConstantProductAMMSimulator({
      initialReserveA: 100,
      initialReserveB: 200000, // 2000 USDC/ETH
      feeRate: 0.003
    });

    const arb = amm.simulateArbitrageToExternalPrice(2400);
    assert.equal(arb.arbitragePossible, true);
    assert.equal(arb.direction, 'USDC -> ETH');
    assert.ok(Math.abs(arb.spotPriceAfter - 2400) < 15);
    assert.ok(arb.feeEarned > 0);
    assert.ok(arb.impermanentLossPct > 0);
  });

  it('rejects invalid inputs, negative quantities, and excessive share burns', () => {
    const amm = new ConstantProductAMMSimulator({
      initialReserveA: 10,
      initialReserveB: 1000
    });

    assert.throws(() => amm.quoteSwap('ETH', 0), RangeError);
    assert.throws(() => amm.quoteSwap('ETH', -5), RangeError);
    assert.throws(() => amm.quoteSwap('BTC', 5), Error);
    assert.throws(() => amm.removeLiquidity('GENESIS_LP', 999999), RangeError);
  });
});
