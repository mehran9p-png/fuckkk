import type { MarketSnapshot } from '@/types/schemas';

export type AssetCategory =
  | 'cash'
  | 'usd'
  | 'gold'
  | 'crypto'
  | 'stocks'
  | 'real_estate'
  | 'bank_deposit'
  | 'fixed_income_fund';

export interface WealthAsset {
  id: string;
  name: string;
  category: AssetCategory;
  symbol: string | null;
  quantity: number;
  avg_buy_price: number | null;
  manual_unit_price: number | null;
  currency: 'IRT' | 'IRR' | 'USD' | 'USDT';
  valuation_mode: 'live_symbol' | 'manual';
  liquid: boolean;
}

export interface IncomeStream {
  id: string;
  name: string;
  monthly_amount: number;
  currency: 'IRT' | 'IRR' | 'USD';
  type: 'salary' | 'freelance' | 'dividend' | 'interest' | 'rent' | 'other';
}

export interface MonthlyExpense {
  id: string;
  category: string;
  monthly_budget: number;
  actual_amount: number;
  currency: 'IRT' | 'IRR' | 'USD';
  essential: boolean;
}

export interface DebtItem {
  id: string;
  name: string;
  balance: number;
  apr_pct: number;
  min_monthly_payment: number;
  currency: 'IRT' | 'IRR' | 'USD';
}

export interface FinancialGoal {
  id: string;
  name: string;
  target_amount: number;
  current_saved: number;
  currency: 'IRT' | 'IRR' | 'USD';
  target_date: string;
  priority: 'high' | 'medium' | 'low';
}

export function toIRT(amount: number, currency: 'IRT' | 'IRR' | 'USD' | 'USDT', usdToIrt: number): number {
  if (currency === 'IRT') return amount;
  if (currency === 'IRR') return amount / 10;
  return amount * usdToIrt;
}

const VOLATILITY_RISK_SCORE: Record<AssetCategory, number> = {
  cash: 1,
  bank_deposit: 2,
  fixed_income_fund: 5,
  usd: 15,
  gold: 22,
  real_estate: 25,
  stocks: 35,
  crypto: 65,
};

export interface WealthSummary {
  totalAssetsIRT: number;
  totalDebtsIRT: number;
  netWorthIRT: number;
  unrealizedPnLIRT: number;
  liquidAssetsIRT: number;
  monthlyIncomeIRT: number;
  monthlyExpenseIRT: number;
  essentialExpenseIRT: number;
  savingsRatePct: number;
  emergencyMonthsCovered: number;
  allocationByCategory: Array<{
    category: AssetCategory;
    valueIRT: number;
    weightPct: number;
    riskContributionPct: number;
  }>;
}

export function computeWealthSummary(
  assets: WealthAsset[],
  income: IncomeStream[],
  expenses: MonthlyExpense[],
  debts: DebtItem[],
  snapshot: MarketSnapshot | null
): WealthSummary {
  const usdToIrt = snapshot?.fx_rates.usd_to_irt || 72000;
  const liveMap = new Map((snapshot?.assets || []).map((a) => [a.symbol, a]));

  let totalAssetsIRT = 0;
  let unrealizedPnLIRT = 0;
  let liquidAssetsIRT = 0;
  const catTotals = new Map<AssetCategory, number>();

  for (const a of assets) {
    let unitPrice = a.manual_unit_price ?? 0;
    let unitCurrency = a.currency;
    if (a.valuation_mode === 'live_symbol' && a.symbol && liveMap.has(a.symbol)) {
      const live = liveMap.get(a.symbol)!;
      unitPrice = live.price;
      unitCurrency = live.currency;
    } else if (a.category === 'usd' && a.valuation_mode === 'live_symbol') {
      unitPrice = usdToIrt;
      unitCurrency = 'IRT';
    }
    const valueIRT = toIRT(unitPrice * a.quantity, unitCurrency, usdToIrt);
    totalAssetsIRT += valueIRT;
    if (a.liquid) liquidAssetsIRT += valueIRT;
    catTotals.set(a.category, (catTotals.get(a.category) || 0) + valueIRT);

    if (a.avg_buy_price != null && a.avg_buy_price > 0) {
      const costIRT = toIRT(a.avg_buy_price * a.quantity, a.currency, usdToIrt);
      unrealizedPnLIRT += valueIRT - costIRT;
    }
  }

  const totalDebtsIRT = debts.reduce((s, d) => s + toIRT(d.balance, d.currency, usdToIrt), 0);
  const netWorthIRT = totalAssetsIRT - totalDebtsIRT;
  const monthlyIncomeIRT = income.reduce((s, i) => s + toIRT(i.monthly_amount, i.currency, usdToIrt), 0);
  const monthlyExpenseIRT = expenses.reduce((s, e) => s + toIRT(e.actual_amount, e.currency, usdToIrt), 0);
  const essentialExpenseIRT = expenses
    .filter((e) => e.essential)
    .reduce((s, e) => s + toIRT(e.actual_amount, e.currency, usdToIrt), 0);

  const savingsRatePct =
    monthlyIncomeIRT > 0 ? ((monthlyIncomeIRT - monthlyExpenseIRT) / monthlyIncomeIRT) * 100 : 0;
  const emergencyMonthsCovered = essentialExpenseIRT > 0 ? liquidAssetsIRT / essentialExpenseIRT : 0;

  let totalWeightedRisk = 0;
  const rawCats = Array.from(catTotals.entries()).map(([category, valueIRT]) => {
    const weightPct = totalAssetsIRT > 0 ? (valueIRT / totalAssetsIRT) * 100 : 0;
    const weightedRisk = weightPct * VOLATILITY_RISK_SCORE[category];
    totalWeightedRisk += weightedRisk;
    return { category, valueIRT, weightPct, weightedRisk };
  });

  const allocationByCategory = rawCats
    .map((c) => ({
      category: c.category,
      valueIRT: Math.round(c.valueIRT),
      weightPct: Number(c.weightPct.toFixed(1)),
      riskContributionPct: totalWeightedRisk > 0 ? Number(((c.weightedRisk / totalWeightedRisk) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.valueIRT - a.valueIRT);

  return {
    totalAssetsIRT: Math.round(totalAssetsIRT),
    totalDebtsIRT: Math.round(totalDebtsIRT),
    netWorthIRT: Math.round(netWorthIRT),
    unrealizedPnLIRT: Math.round(unrealizedPnLIRT),
    liquidAssetsIRT: Math.round(liquidAssetsIRT),
    monthlyIncomeIRT: Math.round(monthlyIncomeIRT),
    monthlyExpenseIRT: Math.round(monthlyExpenseIRT),
    essentialExpenseIRT: Math.round(essentialExpenseIRT),
    savingsRatePct: Number(savingsRatePct.toFixed(1)),
    emergencyMonthsCovered: Number(emergencyMonthsCovered.toFixed(1)),
    allocationByCategory,
  };
}

export interface PayoffPlanResult {
  strategy: 'avalanche' | 'snowball';
  monthsToPayoff: number;
  totalInterestIRT: number;
}

export function simulateDebtPayoff(
  debts: DebtItem[],
  extraMonthlyPaymentIRT: number,
  strategy: 'avalanche' | 'snowball',
  usdToIrt = 72000
): PayoffPlanResult {
  const active = debts
    .map((d) => ({
      balance: toIRT(d.balance, d.currency, usdToIrt),
      monthlyRate: d.apr_pct / 100 / 12,
      minPay: toIRT(d.min_monthly_payment, d.currency, usdToIrt),
    }))
    .filter((d) => d.balance > 0);

  let months = 0;
  let totalInterest = 0;
  while (active.some((d) => d.balance > 1) && months < 600) {
    months += 1;
    let extra = extraMonthlyPaymentIRT;
    active.sort((a, b) => (strategy === 'avalanche' ? b.monthlyRate - a.monthlyRate : a.balance - b.balance));

    for (const d of active) {
      if (d.balance <= 0) continue;
      const interest = d.balance * d.monthlyRate;
      totalInterest += interest;
      d.balance += interest;
      const pay = Math.min(d.balance, d.minPay);
      d.balance -= pay;
    }
    for (const d of active) {
      if (extra <= 0 || d.balance <= 0) continue;
      const addPay = Math.min(d.balance, extra);
      d.balance -= addPay;
      extra -= addPay;
    }
  }
  return { strategy, monthsToPayoff: months, totalInterestIRT: Math.round(totalInterest) };
}
