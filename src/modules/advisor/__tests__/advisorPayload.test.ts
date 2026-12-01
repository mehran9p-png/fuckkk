import { describe, expect, it } from 'vitest';
import { buildAdvisorPayload } from '../advisorPayload';

const mockSummary = {
  totalAssetsIRT: 1_500_000_000,
  totalDebtsIRT: 100_000_000,
  netWorthIRT: 1_400_000_000,
  unrealizedPnLIRT: 200_000_000,
  liquidAssetsIRT: 800_000_000,
  monthlyIncomeIRT: 60_000_000,
  monthlyExpenseIRT: 40_000_000,
  essentialExpenseIRT: 25_000_000,
  savingsRatePct: 33.3,
  emergencyMonthsCovered: 32.0,
  allocationByCategory: [
    { category: 'gold' as const, valueIRT: 900_000_000, weightPct: 60.0, riskContributionPct: 70.0 },
    { category: 'fixed_income_fund' as const, valueIRT: 600_000_000, weightPct: 40.0, riskContributionPct: 30.0 },
  ],
};

describe('buildAdvisorPayload privacy defaults', () => {
  it('omits all raw IRT amounts by default (aggregated_ratios_only)', () => {
    const out = buildAdvisorPayload({
      summary: mockSummary,
      emergencyTargetMonths: 6,
      simCapitalIRT: 1_400_000_000,
      simMonthlySpendingIRT: 30_000_000,
      simulations: [],
      briefs: { crypto: null, iran: null },
      includeDetailedAmounts: false,
    });
    expect(out.privacy_mode).toBe('aggregated_ratios_only');
    expect(out.wealth_overview.detailed_amounts_irt).toBeUndefined();
    const raw = JSON.stringify(out);
    expect(raw).not.toContain('1500000000');
    expect(raw).not.toContain('1400000000');
    expect(out.wealth_overview.allocation_weights_pct.gold).toBe(60);
    expect(out.wealth_overview.has_debts).toBe(true);
  });

  it('includes detailed amounts only when explicitly opted in', () => {
    const out = buildAdvisorPayload({
      summary: mockSummary,
      emergencyTargetMonths: 6,
      simCapitalIRT: 1_400_000_000,
      simMonthlySpendingIRT: 30_000_000,
      simulations: [],
      briefs: { crypto: null, iran: null },
      includeDetailedAmounts: true,
    });
    expect(out.privacy_mode).toBe('detailed_amounts_opt_in');
    expect(out.wealth_overview.detailed_amounts_irt?.net_worth_irt).toBe(1_400_000_000);
  });
});
