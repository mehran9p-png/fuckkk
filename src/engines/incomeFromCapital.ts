import presetsJson from '../../config/wealth-presets.config.json';

export type RiskProfile = 'conservative' | 'balanced' | 'aggressive';
export type WithdrawalRule = 'yield_only' | 'fixed_real' | 'guardrail_dynamic';
export type SimAssetKey = 'bank_deposit' | 'fixed_income_fund' | 'gold' | 'stocks' | 'crypto';

export interface AssetAssumption {
  nominal_return_pct: number;
  volatility_pct: number;
  monthly_cash_yield_pct: number;
}

export interface SimulationInput {
  investableCapitalIRT: number;
  monthlySpendingTargetIRT: number;
  inflationPct: number;
  horizonYears: number;
  withdrawalRule: WithdrawalRule;
  runs: number;
  seed?: number;
  assumptions: Record<SimAssetKey, AssetAssumption>;
  currentWeightsPct?: Partial<Record<SimAssetKey, number>>;
}

export interface ScenarioSimulationResult {
  profile: RiskProfile;
  labelFa: string;
  allocationPct: Record<SimAssetKey, number>;
  expectedMonthlyCashYieldIRT: number;
  safeMonthlyRealWithdrawalIRT: number;
  spendingGapIRT: number;
  realWithdrawalRatePct: number;
  guardrailsRealPct: { floor: number; target: number; ceiling: number };
  worstCaseDrawdownPct: number;
  principalPreservationProbPct: number;
  percentilesRealEndingIRT: { p5: number; p25: number; p50: number; p75: number; p95: number };
  rebalanceActions: Array<{ asset: SimAssetKey; driftPct: number; deltaIRT: number; action: 'buy' | 'sell' }>;
  withdrawalGuidanceFa: string;
}

/** Deterministic PRNG (Mulberry32) so simulations are reproducible and testable. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[idx];
}

export function getDefaultAssumptions(): {
  asOf: string;
  inflationPct: number;
  assumptions: Record<SimAssetKey, AssetAssumption>;
} {
  const raw = presetsJson.asset_class_assumptions_annual;
  return {
    asOf: presetsJson.as_of,
    inflationPct: presetsJson.macro_assumptions.inflation_pct,
    assumptions: {
      bank_deposit: { ...raw.bank_deposit },
      fixed_income_fund: { ...raw.fixed_income_fund },
      gold: { ...raw.gold },
      stocks: { ...raw.stocks },
      crypto: { ...raw.crypto },
    },
  };
}

export function runIncomeFromCapitalSimulations(input: SimulationInput): ScenarioSimulationResult[] {
  const profiles: RiskProfile[] = ['conservative', 'balanced', 'aggressive'];
  const keys: SimAssetKey[] = ['bank_deposit', 'fixed_income_fund', 'gold', 'stocks', 'crypto'];
  const months = Math.max(12, input.horizonYears * 12);
  const monthlyInflation = Math.pow(1 + input.inflationPct / 100, 1 / 12) - 1;
  const driftThreshold = presetsJson.monte_carlo.rebalance_drift_threshold_pct;

  return profiles.map((profile, pIdx) => {
    const preset = presetsJson.scenarios[profile];
    const alloc = preset.allocation_pct as Record<SimAssetKey, number>;
    const guard = preset.real_withdrawal_guardrails_pct;

    // Weighted nominal annual return, volatility (simplified diagonal + 0.25 cross-corr), and cash yield
    let portNominalAnnual = 0;
    let portVarAnnual = 0;
    let monthlyYieldPct = 0;
    for (const k of keys) {
      const w = alloc[k] / 100;
      const a = input.assumptions[k];
      portNominalAnnual += w * (a.nominal_return_pct / 100);
      monthlyYieldPct += w * (a.monthly_cash_yield_pct / 100);
      portVarAnnual += Math.pow(w * (a.volatility_pct / 100), 2);
    }
    const portVolAnnual = Math.sqrt(portVarAnnual * 1.25);
    const muMonthly = Math.pow(1 + portNominalAnnual, 1 / 12) - 1;
    const sigmaMonthly = portVolAnnual / Math.sqrt(12);

    const rng = mulberry32((input.seed ?? 20261201) + pIdx * 997);
    const endingRealVals: number[] = [];
    const maxDrawdowns: number[] = [];
    let preservedCount = 0;

    for (let r = 0; r < input.runs; r++) {
      let nominalBal = input.investableCapitalIRT;
      let priceLevel = 1.0;
      let peakReal = input.investableCapitalIRT;
      let worstDD = 0;

      for (let m = 0; m < months; m++) {
        const ret = muMonthly + sigmaMonthly * randNormal(rng);
        nominalBal = Math.max(0, nominalBal * (1 + ret));
        priceLevel *= 1 + monthlyInflation;

        // Determine monthly withdrawal based on rule
        let withdrawal = 0;
        const currentReal = nominalBal / priceLevel;
        if (input.withdrawalRule === 'yield_only') {
          withdrawal = nominalBal * monthlyYieldPct;
        } else if (input.withdrawalRule === 'fixed_real') {
          withdrawal = input.monthlySpendingTargetIRT * priceLevel;
        } else {
          // guardrail_dynamic: cut spending 15% if real principal drops below 85% of initial
          const baseW = input.monthlySpendingTargetIRT * priceLevel;
          const capCeiling = (nominalBal * (guard.ceiling_real_withdrawal_pct / 100)) / 12;
          const adjusted = currentReal < input.investableCapitalIRT * 0.85 ? baseW * 0.85 : baseW;
          withdrawal = Math.min(adjusted, capCeiling);
        }

        nominalBal = Math.max(0, nominalBal - withdrawal);
        const postReal = nominalBal / priceLevel;
        if (postReal > peakReal) peakReal = postReal;
        const dd = peakReal > 0 ? ((postReal - peakReal) / peakReal) * 100 : -100;
        if (dd < worstDD) worstDD = dd;
      }

      const finalReal = nominalBal / priceLevel;
      endingRealVals.push(finalReal);
      maxDrawdowns.push(worstDD);
      if (finalReal >= input.investableCapitalIRT) preservedCount += 1;
    }

    endingRealVals.sort((a, b) => a - b);
    maxDrawdowns.sort((a, b) => a - b);

    const expectedMonthlyCashYieldIRT = Math.round(input.investableCapitalIRT * monthlyYieldPct);
    const safeMonthlyRealWithdrawalIRT = Math.round(
      (input.investableCapitalIRT * (guard.target_real_withdrawal_pct / 100)) / 12
    );
    const realWithdrawalRatePct =
      input.investableCapitalIRT > 0
        ? Number((((input.monthlySpendingTargetIRT * 12) / input.investableCapitalIRT) * 100).toFixed(2))
        : 0;

    // Rebalancing suggestions vs user's current portfolio weights
    const rebalanceActions: ScenarioSimulationResult['rebalanceActions'] = [];
    if (input.currentWeightsPct) {
      for (const k of keys) {
        const curW = input.currentWeightsPct[k] ?? 0;
        const targetW = alloc[k];
        const drift = Number((curW - targetW).toFixed(1));
        if (Math.abs(drift) >= driftThreshold) {
          rebalanceActions.push({
            asset: k,
            driftPct: drift,
            deltaIRT: Math.round((Math.abs(drift) / 100) * input.investableCapitalIRT),
            action: drift > 0 ? 'sell' : 'buy',
          });
        }
      }
    }

    const withdrawalGuidanceFa =
      `برای حفظ قدرت خرید اصل سرمایه، ابتدا هزینه‌های ماهانه را از جریان نقدی صندوق درآمد ثابت و سپرده (${expectedMonthlyCashYieldIRT.toLocaleString('fa-IR')} تومان) تأمین کنید. ` +
      `نرخ برداشت حقیقی ایمن این سبد حدود ${guard.target_real_withdrawal_pct}% سالانه (${safeMonthlyRealWithdrawalIRT.toLocaleString('fa-IR')} تومان/ماه به ارزش امروز) است؛ ` +
      `اگر ارزش حقیقی سبد بیش از ۱۵٪ افت کرد، برداشت را موقتاً به کف ${guard.floor_real_withdrawal_pct}% کاهش دهید و از فروش دارایی‌های پرنوسان در کف خودداری کنید.`;

    return {
      profile,
      labelFa: preset.label_fa,
      allocationPct: alloc,
      expectedMonthlyCashYieldIRT,
      safeMonthlyRealWithdrawalIRT,
      spendingGapIRT: Math.round(safeMonthlyRealWithdrawalIRT - input.monthlySpendingTargetIRT),
      realWithdrawalRatePct,
      guardrailsRealPct: {
        floor: guard.floor_real_withdrawal_pct,
        target: guard.target_real_withdrawal_pct,
        ceiling: guard.ceiling_real_withdrawal_pct,
      },
      worstCaseDrawdownPct: Number(percentile(maxDrawdowns, 5).toFixed(1)),
      principalPreservationProbPct: Number(((preservedCount / input.runs) * 100).toFixed(1)),
      percentilesRealEndingIRT: {
        p5: Math.round(percentile(endingRealVals, 5)),
        p25: Math.round(percentile(endingRealVals, 25)),
        p50: Math.round(percentile(endingRealVals, 50)),
        p75: Math.round(percentile(endingRealVals, 75)),
        p95: Math.round(percentile(endingRealVals, 95)),
      },
      rebalanceActions,
      withdrawalGuidanceFa,
    };
  });
}
