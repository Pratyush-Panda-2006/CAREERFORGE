/**
 * ConstantProductAMMSimulator
 * Autonomous client-side Automated Market Maker (x * y = k) swap routing,
 * slippage protection, multi-LP share accounting, and oracle arbitrage engine.
 */

class ConstantProductAMMSimulator {
  constructor(options = {}) {
    this.tokenA = options.tokenA || 'ETH';
    this.tokenB = options.tokenB || 'USDC';
    const feeRate = options.feeRate !== undefined ? Number(options.feeRate) : 0.003;
    if (!Number.isFinite(feeRate) || feeRate < 0 || feeRate >= 0.5) {
      throw new RangeError('feeRate must be finite in [0, 0.5)');
    }
    this.feeRate = feeRate;

    this.reserveA = 0;
    this.reserveB = 0;
    this.totalShares = 0;
    this.lpBalances = new Map();
    this.accruedFeesA = 0;
    this.accruedFeesB = 0;
    this.swapHistory = [];

    if (options.initialReserveA > 0 && options.initialReserveB > 0) {
      this.addLiquidity('GENESIS_LP', options.initialReserveA, options.initialReserveB);
    }
  }

  static assertPositiveFinite(val, name) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      throw new RangeError(`${name} must be a positive finite number`);
    }
  }

  getInvariantK() {
    return this.reserveA * this.reserveB;
  }

  getSpotPrice(baseToken = this.tokenA) {
    if (this.reserveA <= 0 || this.reserveB <= 0) {
      throw new Error('Pool has insufficient liquidity');
    }
    if (baseToken === this.tokenA) {
      return this.reserveB / this.reserveA;
    }
    if (baseToken === this.tokenB) {
      return this.reserveA / this.reserveB;
    }
    throw new Error(`Unknown token: ${baseToken}`);
  }

  /**
   * Adds dual-sided liquidity and mints proportional LP shares.
   */
  addLiquidity(providerId, amountA, amountB) {
    if (!providerId || typeof providerId !== 'string') {
      throw new Error('providerId must be a non-empty string');
    }
    ConstantProductAMMSimulator.assertPositiveFinite(amountA, 'amountA');
    ConstantProductAMMSimulator.assertPositiveFinite(amountB, 'amountB');

    let usedA = amountA;
    let usedB = amountB;
    let mintedShares = 0;

    if (this.totalShares === 0) {
      mintedShares = Math.sqrt(amountA * amountB);
    } else {
      const shareRatioA = amountA / this.reserveA;
      const shareRatioB = amountB / this.reserveB;
      if (shareRatioA <= shareRatioB) {
        usedA = amountA;
        usedB = amountA * (this.reserveB / this.reserveA);
        mintedShares = shareRatioA * this.totalShares;
      } else {
        usedB = amountB;
        usedA = amountB * (this.reserveA / this.reserveB);
        mintedShares = shareRatioB * this.totalShares;
      }
    }

    this.reserveA += usedA;
    this.reserveB += usedB;
    this.totalShares += mintedShares;
    this.lpBalances.set(providerId, (this.lpBalances.get(providerId) || 0) + mintedShares);

    return {
      providerId,
      mintedShares: Number(mintedShares.toFixed(6)),
      usedA: Number(usedA.toFixed(6)),
      usedB: Number(usedB.toFixed(6)),
      refundA: Number((amountA - usedA).toFixed(6)),
      refundB: Number((amountB - usedB).toFixed(6)),
      poolSharePct: Number(((this.lpBalances.get(providerId) / this.totalShares) * 100).toFixed(4))
    };
  }

  /**
   * Burns LP shares and withdraws proportional token reserves (including accrued fees).
   */
  removeLiquidity(providerId, sharesToBurn) {
    ConstantProductAMMSimulator.assertPositiveFinite(sharesToBurn, 'sharesToBurn');
    const held = this.lpBalances.get(providerId) || 0;
    if (sharesToBurn > held + 1e-9) {
      throw new RangeError(`Insufficient LP shares for ${providerId}: held ${held}, requested ${sharesToBurn}`);
    }
    const burn = Math.min(sharesToBurn, held);
    const fraction = burn / this.totalShares;

    const amountA = this.reserveA * fraction;
    const amountB = this.reserveB * fraction;

    this.reserveA -= amountA;
    this.reserveB -= amountB;
    this.totalShares -= burn;
    const remaining = held - burn;
    if (remaining <= 1e-12) {
      this.lpBalances.delete(providerId);
    } else {
      this.lpBalances.set(providerId, remaining);
    }

    return {
      providerId,
      burnedShares: Number(burn.toFixed(6)),
      amountA: Number(amountA.toFixed(6)),
      amountB: Number(amountB.toFixed(6)),
      remainingShares: Number(Math.max(0, remaining).toFixed(6))
    };
  }

  /**
   * Quotes a constant-product swap without mutating pool reserves.
   */
  quoteSwap(inputToken, amountIn) {
    ConstantProductAMMSimulator.assertPositiveFinite(amountIn, 'amountIn');
    if (this.reserveA <= 0 || this.reserveB <= 0) {
      throw new Error('Pool has no liquidity');
    }

    const isAtoB = inputToken === this.tokenA;
    if (!isAtoB && inputToken !== this.tokenB) {
      throw new Error(`Unsupported inputToken: ${inputToken}`);
    }

    const resIn = isAtoB ? this.reserveA : this.reserveB;
    const resOut = isAtoB ? this.reserveB : this.reserveA;
    const outputToken = isAtoB ? this.tokenB : this.tokenA;

    const feeAmount = amountIn * this.feeRate;
    const amountInAfterFee = amountIn - feeAmount;
    const amountOut = (resOut * amountInAfterFee) / (resIn + amountInAfterFee);

    const newResIn = resIn + amountIn;
    const newResOut = resOut - amountOut;

    const spotPriceBefore = resOut / resIn;
    const spotPriceAfter = newResOut / newResIn;
    const executionPrice = amountOut / amountIn;
    const idealOutputNoImpact = amountIn * spotPriceBefore;
    const priceImpactPct = ((idealOutputNoImpact - amountOut) / idealOutputNoImpact) * 100;

    return {
      inputToken,
      outputToken,
      amountIn: Number(amountIn.toFixed(6)),
      feeAmount: Number(feeAmount.toFixed(6)),
      amountOut: Number(amountOut.toFixed(6)),
      spotPriceBefore: Number(spotPriceBefore.toFixed(6)),
      spotPriceAfter: Number(spotPriceAfter.toFixed(6)),
      executionPrice: Number(executionPrice.toFixed(6)),
      priceImpactPct: Number(priceImpactPct.toFixed(4)),
      kBefore: Number((resIn * resOut).toFixed(4)),
      kAfter: Number((newResIn * newResOut).toFixed(4))
    };
  }

  /**
   * Executes a swap against the pool, enforcing slippage tolerance & k-invariant monotonicity.
   */
  executeSwap(inputToken, amountIn, maxSlippagePct = 2.0) {
    if (!Number.isFinite(maxSlippagePct) || maxSlippagePct < 0) {
      throw new RangeError('maxSlippagePct must be a non-negative finite number');
    }
    const quote = this.quoteSwap(inputToken, amountIn);
    if (quote.priceImpactPct > maxSlippagePct) {
      throw new Error(
        `Slippage tolerance exceeded: impact ${quote.priceImpactPct.toFixed(2)}% > limit ${maxSlippagePct.toFixed(2)}%`
      );
    }

    const kBefore = this.getInvariantK();
    if (inputToken === this.tokenA) {
      this.reserveA += amountIn;
      this.reserveB -= quote.amountOut;
      this.accruedFeesA += quote.feeAmount;
    } else {
      this.reserveB += amountIn;
      this.reserveA -= quote.amountOut;
      this.accruedFeesB += quote.feeAmount;
    }

    const kAfter = this.getInvariantK();
    if (kAfter + 1e-6 < kBefore) {
      throw new Error('Constant product invariant violated');
    }

    this.swapHistory.push({
      ...quote,
      timestamp: new Date().toISOString()
    });

    return {
      ...quote,
      reserveAAfter: Number(this.reserveA.toFixed(6)),
      reserveBAfter: Number(this.reserveB.toFixed(6)),
      kInvariantPreserved: kAfter >= kBefore - 1e-6
    };
  }

  /**
   * Computes optimal arbitrage trade to align pool spot price with an external oracle price (TokenB per TokenA).
   */
  simulateArbitrageToExternalPrice(targetPriceBPerA) {
    ConstantProductAMMSimulator.assertPositiveFinite(targetPriceBPerA, 'targetPriceBPerA');
    const currentPrice = this.getSpotPrice(this.tokenA);
    const ratioChange = targetPriceBPerA / currentPrice;
    const impermanentLossPct = Math.abs((2 * Math.sqrt(ratioChange)) / (1 + ratioChange) - 1) * 100;

    if (Math.abs(targetPriceBPerA - currentPrice) / currentPrice < this.feeRate) {
      return {
        arbitragePossible: false,
        reason: 'Price spread inside fee no-arbitrage band',
        spotPriceBefore: Number(currentPrice.toFixed(6)),
        spotPriceAfter: Number(currentPrice.toFixed(6)),
        impermanentLossPct: Number(impermanentLossPct.toFixed(4))
      };
    }

    const gamma = 1 - this.feeRate;
    const k = this.getInvariantK();
    let tradeResult;

    if (targetPriceBPerA < currentPrice) {
      // Pool ETH is overpriced -> sell ETH (tokenA) into pool until newPrice ~ targetPrice
      // Target post-trade reserveA_ideal = sqrt(k / targetPrice)
      const targetResA = Math.sqrt(k / targetPriceBPerA);
      const rawDeltaA = Math.max(0, (targetResA - this.reserveA) / gamma);
      tradeResult = this.executeSwap(this.tokenA, rawDeltaA, 100);
    } else {
      // Pool ETH is underpriced -> sell USDC (tokenB) into pool
      const targetResB = Math.sqrt(k * targetPriceBPerA);
      const rawDeltaB = Math.max(0, (targetResB - this.reserveB) / gamma);
      tradeResult = this.executeSwap(this.tokenB, rawDeltaB, 100);
    }

    return {
      arbitragePossible: true,
      direction: tradeResult.inputToken === this.tokenA ? `${this.tokenA} -> ${this.tokenB}` : `${this.tokenB} -> ${this.tokenA}`,
      tradeAmountIn: tradeResult.amountIn,
      tradeAmountOut: tradeResult.amountOut,
      feeEarned: tradeResult.feeAmount,
      spotPriceBefore: Number(currentPrice.toFixed(6)),
      spotPriceAfter: Number(this.getSpotPrice(this.tokenA).toFixed(6)),
      impermanentLossPct: Number(impermanentLossPct.toFixed(4))
    };
  }

  getPoolSnapshot() {
    const providers = Array.from(this.lpBalances.entries()).map(([id, shares]) => ({
      providerId: id,
      shares: Number(shares.toFixed(4)),
      sharePct: this.totalShares > 0 ? Number(((shares / this.totalShares) * 100).toFixed(2)) : 0
    }));

    return {
      tokenA: this.tokenA,
      tokenB: this.tokenB,
      reserveA: Number(this.reserveA.toFixed(4)),
      reserveB: Number(this.reserveB.toFixed(4)),
      spotPriceBPerA: this.reserveA > 0 ? Number(this.getSpotPrice(this.tokenA).toFixed(4)) : 0,
      invariantK: Number(this.getInvariantK().toFixed(2)),
      accruedFeesA: Number(this.accruedFeesA.toFixed(6)),
      accruedFeesB: Number(this.accruedFeesB.toFixed(6)),
      providers
    };
  }

  initUI(containerId = 'amm-simulator-container') {
    const root = document.getElementById(containerId);
    if (!root) return;

    const pool = new ConstantProductAMMSimulator({
      tokenA: 'ETH',
      tokenB: 'USDC',
      feeRate: 0.003,
      initialReserveA: 100,
      initialReserveB: 250000
    });

    const render = (statusMsg = 'Pool initialized @ 2,500 USDC/ETH') => {
      const snap = pool.getPoolSnapshot();
      const amountIn = Number(document.getElementById('swap-amount-input')?.value || 5);
      const dir = document.getElementById('swap-dir-select')?.value || 'ETH';
      const maxSlip = Number(document.getElementById('slippage-input')?.value || 10);

      let quote;
      try {
        quote = pool.quoteSwap(dir, amountIn);
      } catch {
        quote = null;
      }

      document.getElementById('metric-spot-price').textContent = `${snap.spotPriceBPerA.toFixed(2)} USDC`;
      document.getElementById('metric-reserves').textContent = `${snap.reserveA.toFixed(2)} ETH / ${snap.reserveB.toFixed(0)} USDC`;
      document.getElementById('metric-k-val').textContent = snap.invariantK.toLocaleString();
      document.getElementById('metric-impact-val').textContent = quote ? `${quote.priceImpactPct.toFixed(3)}%` : '--';
      document.getElementById('amm-status-banner').textContent = `${statusMsg}${quote && quote.priceImpactPct > maxSlip ? ' | ⚠️ Exceeds Slippage Guard' : ''}`;

      const canvas = document.getElementById('amm-curve-canvas');
      if (canvas && canvas.getContext) {
        const ctx = canvas.getContext('2d');
        const W = canvas.width;
        const H = canvas.height;
        ctx.fillStyle = '#070b14';
        ctx.fillRect(0, 0, W, H);

        const k = pool.getInvariantK();
        const maxX = snap.reserveA * 2.5;
        const maxY = snap.reserveB * 2.5;

        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        let started = false;
        for (let i = 10; i <= W - 20; i += 4) {
          const xVal = (i / W) * maxX;
          const yVal = k / xVal;
          const py = H - (yVal / maxY) * H;
          if (py >= 5 && py <= H - 5) {
            if (!started) {
              ctx.moveTo(i, py);
              started = true;
            } else {
              ctx.lineTo(i, py);
            }
          }
        }
        ctx.stroke();

        // Plot current reserve point
        const curX = (snap.reserveA / maxX) * W;
        const curY = H - (snap.reserveB / maxY) * H;
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(curX, curY, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    document.getElementById('exec-swap-btn')?.addEventListener('click', () => {
      const amountIn = Number(document.getElementById('swap-amount-input')?.value || 5);
      const dir = document.getElementById('swap-dir-select')?.value || 'ETH';
      const maxSlip = Number(document.getElementById('slippage-input')?.value || 10);
      try {
        const res = pool.executeSwap(dir, amountIn, maxSlip);
        render(`Executed swap: ${res.amountIn} ${res.inputToken} -> ${res.amountOut} ${res.outputToken}`);
      } catch (err) {
        render(`Blocked: ${err.message}`);
      }
    });

    document.getElementById('swap-amount-input')?.addEventListener('input', () => render('Quote updated'));
    document.getElementById('swap-dir-select')?.addEventListener('change', () => render('Direction updated'));
    render();
  }
}

if (typeof window !== 'undefined') {
  window.ConstantProductAMMSimulator = ConstantProductAMMSimulator;
  window.addEventListener('DOMContentLoaded', () => {
    const autoRoot = document.getElementById('amm-simulator-container');
    if (autoRoot) {
      const uiPool = new ConstantProductAMMSimulator();
      uiPool.initUI();
    }
  });
}

export { ConstantProductAMMSimulator };
