import { describe, expect, it } from 'vitest';
import { getDefaultAssumptions, runIncomeFromCapitalSimulations } from '../incomeFromCapital';
import { simulateDebtPayoff } from '../wealthMath';
import { decryptBackup, encryptBackup } from '../../utils/cryptoBackup';

describe('Wealth, Income-from-Capital & Encrypted Backup', () => {
  it('produces deterministic Monte-Carlo projections with fixed seed', () => {
    const def = getDefaultAssumptions();
    const input = {
      investableCapitalIRT: 2_000_000_000,
      monthlySpendingTargetIRT: 30_000_000,
      inflationPct: def.inflationPct,
      horizonYears: 5,
      withdrawalRule: 'guardrail_dynamic' as const,
      runs: 200,
      seed: 42,
      assumptions: def.assumptions,
    };
    const r1 = runIncomeFromCapitalSimulations(input);
    const r2 = runIncomeFromCapitalSimulations(input);
    expect(r1).toHaveLength(3);
    expect(r1[0].percentilesRealEndingIRT.p50).toBe(r2[0].percentilesRealEndingIRT.p50);
    expect(r1[0].worstCaseDrawdownPct).toBeLessThanOrEqual(0);
  });

  it('Avalanche pays equal or less interest than Snowball', () => {
    const debts = [
      { id: 'd1', name: 'High APR', balance: 100_000_000, apr_pct: 36, min_monthly_payment: 4_000_000, currency: 'IRT' as const },
      { id: 'd2', name: 'Small Low APR', balance: 30_000_000, apr_pct: 12, min_monthly_payment: 1_500_000, currency: 'IRT' as const },
    ];
    const av = simulateDebtPayoff(debts, 5_000_000, 'avalanche');
    const sb = simulateDebtPayoff(debts, 5_000_000, 'snowball');
    expect(av.totalInterestIRT).toBeLessThanOrEqual(sb.totalInterestIRT);
  });

  it('encrypts and decrypts wealth backup with AES-256-GCM and rejects wrong password', async () => {
    const payload = JSON.stringify({ assets: [{ id: 'a1', name: 'Gold', quantity: 10 }] });
    const encrypted = await encryptBackup(payload, 'strong-pass-123');
    expect(encrypted).toContain('wmi-encrypted-backup-v1');
    expect(encrypted).not.toContain('Gold');
    const decrypted = await decryptBackup(encrypted, 'strong-pass-123');
    expect(decrypted).toBe(payload);
    await expect(decryptBackup(encrypted, 'wrong-pass-999')).rejects.toThrow();
  });
});
