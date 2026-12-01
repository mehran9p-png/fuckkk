import type { ScenarioSimulationResult } from '@/engines/incomeFromCapital';
import type { WealthSummary } from '@/engines/wealthMath';
import type { DailyAIAnalysis } from '@/types/schemas';

export interface AdvisorOutboundPayload {
  privacy_mode: 'aggregated_ratios_only' | 'detailed_amounts_opt_in';
  wealth_overview: {
    allocation_weights_pct: Record<string, number>;
    risk_contributions_pct: Record<string, number>;
    savings_rate_pct: number;
    emergency_fund_months_covered: number;
    emergency_fund_target_months: number;
    has_debts: boolean;
    detailed_amounts_irt?: {
      net_worth_irt: number;
      total_assets_irt: number;
      total_debts_irt: number;
      monthly_income_irt: number;
      monthly_expense_irt: number;
      sim_investable_capital_irt: number;
      sim_monthly_spending_target_irt: number;
    };
  };
  income_scenarios: Array<{
    profile: string;
    real_withdrawal_rate_pct: number;
    guardrail_target_real_pct: number;
    principal_preservation_prob_pct: number;
    worst_case_drawdown_pct: number;
    safe_monthly_real_withdrawal_irt?: number;
  }>;
  market_brief_headlines: {
    crypto: string | null;
    iran: string | null;
  };
}

export function buildAdvisorPayload(params: {
  summary: WealthSummary;
  emergencyTargetMonths: number;
  simCapitalIRT: number;
  simMonthlySpendingIRT: number;
  simulations: ScenarioSimulationResult[];
  briefs: { crypto: DailyAIAnalysis | null; iran: DailyAIAnalysis | null };
  includeDetailedAmounts: boolean;
}): AdvisorOutboundPayload {
  const { summary, emergencyTargetMonths, simCapitalIRT, simMonthlySpendingIRT, simulations, briefs, includeDetailedAmounts } = params;

  const allocation_weights_pct: Record<string, number> = {};
  const risk_contributions_pct: Record<string, number> = {};
  for (const row of summary.allocationByCategory) {
    allocation_weights_pct[row.category] = row.weightPct;
    risk_contributions_pct[row.category] = row.riskContributionPct;
  }

  const wealth_overview: AdvisorOutboundPayload['wealth_overview'] = {
    allocation_weights_pct,
    risk_contributions_pct,
    savings_rate_pct: summary.savingsRatePct,
    emergency_fund_months_covered: summary.emergencyMonthsCovered,
    emergency_fund_target_months: emergencyTargetMonths,
    has_debts: summary.totalDebtsIRT > 0,
  };

  if (includeDetailedAmounts) {
    wealth_overview.detailed_amounts_irt = {
      net_worth_irt: summary.netWorthIRT,
      total_assets_irt: summary.totalAssetsIRT,
      total_debts_irt: summary.totalDebtsIRT,
      monthly_income_irt: summary.monthlyIncomeIRT,
      monthly_expense_irt: summary.monthlyExpenseIRT,
      sim_investable_capital_irt: simCapitalIRT,
      sim_monthly_spending_target_irt: simMonthlySpendingIRT,
    };
  }

  const income_scenarios = simulations.map((s) => ({
    profile: s.profile,
    real_withdrawal_rate_pct: s.realWithdrawalRatePct,
    guardrail_target_real_pct: s.guardrailsRealPct.target,
    principal_preservation_prob_pct: s.principalPreservationProbPct,
    worst_case_drawdown_pct: s.worstCaseDrawdownPct,
    ...(includeDetailedAmounts ? { safe_monthly_real_withdrawal_irt: s.safeMonthlyRealWithdrawalIRT } : {}),
  }));

  return {
    privacy_mode: includeDetailedAmounts ? 'detailed_amounts_opt_in' : 'aggregated_ratios_only',
    wealth_overview,
    income_scenarios,
    market_brief_headlines: {
      crypto: briefs.crypto?.headline_fa ?? null,
      iran: briefs.iran?.headline_fa ?? null,
    },
  };
}
