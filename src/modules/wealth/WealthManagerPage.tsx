import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Download, Plus, Trash2 } from 'lucide-react';
import { getDefaultAssumptions, runIncomeFromCapitalSimulations, type SimAssetKey, type WithdrawalRule } from '@/engines/incomeFromCapital';
import { computeWealthSummary, simulateDebtPayoff, type AssetCategory } from '@/engines/wealthMath';
import { useWealthStore } from '@/stores/wealthStore';
import type { MarketSnapshot } from '@/types/schemas';

export default function WealthManagerPage() {
  const { snapshot } = useOutletContext<{ snapshot: MarketSnapshot | null }>();
  const store = useWealthStore();
  const [tab, setTab] = useState<'overview' | 'income_engine' | 'ledger'>('overview');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetCat, setNewAssetCat] = useState<AssetCategory>('gold');
  const [newAssetQty, setNewAssetQty] = useState('1');
  const [newAssetPrice, setNewAssetPrice] = useState('4500000');
  const defaults = useMemo(() => getDefaultAssumptions(), []);

  useEffect(() => {
    if (!store.loaded) void store.hydrate();
  }, [store]);

  const summary = useMemo(
    () => computeWealthSummary(store.assets, store.income, store.expenses, store.debts, snapshot),
    [store.assets, store.income, store.expenses, store.debts, snapshot]
  );

  const currentWeights = useMemo(() => {
    const out: Partial<Record<SimAssetKey, number>> = {};
    for (const c of summary.allocationByCategory) {
      if (['bank_deposit', 'fixed_income_fund', 'gold', 'stocks', 'crypto'].includes(c.category)) {
        out[c.category as SimAssetKey] = c.weightPct;
      }
    }
    return out;
  }, [summary]);

  const simulations = useMemo(
    () =>
      runIncomeFromCapitalSimulations({
        investableCapitalIRT: store.simCapitalIRT,
        monthlySpendingTargetIRT: store.simMonthlySpendingIRT,
        inflationPct: store.simInflationPct,
        horizonYears: store.simHorizonYears,
        withdrawalRule: store.simRule,
        runs: 1000,
        assumptions: store.simAssumptions,
        currentWeightsPct: currentWeights,
      }),
    [store.simCapitalIRT, store.simMonthlySpendingIRT, store.simInflationPct, store.simHorizonYears, store.simRule, store.simAssumptions, currentWeights]
  );

  const avalanche = useMemo(() => simulateDebtPayoff(store.debts, 5_000_000, 'avalanche', snapshot?.fx_rates.usd_to_irt), [store.debts, snapshot]);
  const snowball = useMemo(() => simulateDebtPayoff(store.debts, 5_000_000, 'snowball', snapshot?.fx_rates.usd_to_irt), [store.debts, snapshot]);

  const handleExport = () => {
    const blob = new Blob([store.exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wealth-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">مدیریت ثروت و موتور درآمد از سرمایه</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { id: 'overview', label: 'نمای کلی و نقشه ریسک' },
            { id: 'income_engine', label: 'موتور درآمد از سرمایه (Monte-Carlo)' },
            { id: 'ledger', label: 'دارایی‌ها، بودجه و بدهی' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-xl px-3 py-2 font-semibold ${tab === t.id ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800'}`}
            >
              {t.label}
            </button>
          ))}
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700">
            <Download className="h-3.5 w-3.5" /> پشتیبان JSON
          </button>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div className="card">
          <div className="text-slate-500">ارزش خالص دارایی (تومان)</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{summary.netWorthIRT.toLocaleString('fa-IR')}</div>
        </div>
        <div className="card">
          <div className="text-slate-500">سود/زیان تحقق‌نیافته (P&amp;L)</div>
          <div className={`mt-1 text-xl font-bold tabular-nums ${summary.unrealizedPnLIRT >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {summary.unrealizedPnLIRT.toLocaleString('fa-IR')}
          </div>
        </div>
        <div className="card">
          <div className="text-slate-500">نرخ پس‌انداز ماهانه</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{summary.savingsRatePct}%</div>
        </div>
        <div className="card">
          <div className="text-slate-500">پوشش صندوق اضطراری</div>
          <div className={`mt-1 text-xl font-bold tabular-nums ${summary.emergencyMonthsCovered >= store.emergencyFundTargetMonths ? 'text-emerald-500' : 'text-amber-500'}`}>
            {summary.emergencyMonthsCovered} / {store.emergencyFundTargetMonths} ماه
          </div>
        </div>
      </div>

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card space-y-3">
            <h2 className="text-sm font-bold">تخصیص دارایی و نقشه حرارتی ریسک (Risk Heatmap)</h2>
            <div className="space-y-2 text-xs">
              {summary.allocationByCategory.map((c) => (
                <div key={c.category} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="flex justify-between font-semibold">
                    <span>{c.category}</span>
                    <span className="font-mono">{c.weightPct}% | سهم ریسک: {c.riskContributionPct}%</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className={`h-full ${c.riskContributionPct > 40 ? 'bg-rose-500' : c.riskContributionPct > 20 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      style={{ width: `${Math.min(100, c.riskContributionPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card space-y-3 text-xs">
            <h2 className="text-sm font-bold">برنامه‌ریز تسویه بدهی (Avalanche vs Snowball)</h2>
            {store.debts.length === 0 ? (
              <p className="text-slate-500">هیچ بدهی ثبت نشده است. در تب «دارایی‌ها، بودجه و بدهی» می‌توانید بدهی اضافه کنید.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-emerald-500/10 p-3">
                  <div className="font-bold">روش بهمنی (بهره بالاتر اول)</div>
                  <div className="mt-1">مدت: {avalanche.monthsToPayoff} ماه</div>
                  <div>کل بهره: {avalanche.totalInterestIRT.toLocaleString('fa-IR')} تومان</div>
                </div>
                <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
                  <div className="font-bold">روش گلوله برفی (مانده کمتر اول)</div>
                  <div className="mt-1">مدت: {snowball.monthsToPayoff} ماه</div>
                  <div>کل بهره: {snowball.totalInterestIRT.toLocaleString('fa-IR')} تومان</div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'income_engine' && (
        <div className="space-y-4">
          <div className="card space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">تنظیمات شبیه‌ساز درآمد از سرمایه (۱۰۰۰ اجرای مونت‌کارلو)</h2>
              <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-700 dark:text-amber-300">
                اعداد بازده و تورم صرفاً پیش‌فرض قابل ویرایش هستند (as_of: {defaults.asOf})
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1">
                <span>سرمایه قابل سرمایه‌گذاری (تومان)</span>
                <input
                  type="number"
                  value={store.simCapitalIRT}
                  onChange={(e) => store.updateSim({ simCapitalIRT: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 font-mono dark:border-slate-700"
                />
              </label>
              <label className="space-y-1">
                <span>هزینه ماهانه هدف (تومان)</span>
                <input
                  type="number"
                  value={store.simMonthlySpendingIRT}
                  onChange={(e) => store.updateSim({ simMonthlySpendingIRT: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 font-mono dark:border-slate-700"
                />
              </label>
              <label className="space-y-1">
                <span>تورم سالانه مفروض (%)</span>
                <input
                  type="number"
                  value={store.simInflationPct}
                  onChange={(e) => store.updateSim({ simInflationPct: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 font-mono dark:border-slate-700"
                />
              </label>
              <label className="space-y-1">
                <span>افق زمانی (سال)</span>
                <input
                  type="number"
                  min={1}
                  max={35}
                  value={store.simHorizonYears}
                  onChange={(e) => store.updateSim({ simHorizonYears: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 font-mono dark:border-slate-700"
                />
              </label>
              <label className="space-y-1">
                <span>قانون برداشت</span>
                <select
                  value={store.simRule}
                  onChange={(e) => store.updateSim({ simRule: e.target.value as WithdrawalRule })}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
                >
                  <option value="guardrail_dynamic">گاردریل پویا (حقیقی)</option>
                  <option value="fixed_real">ثابت تعدیل‌شده با تورم</option>
                  <option value="yield_only">فقط سود نقدی (Yield Only)</option>
                </select>
              </label>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {simulations.map((sim) => (
              <div key={sim.profile} className="card space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold">{sim.labelFa}</h3>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-emerald-600 dark:text-emerald-300">
                    حفظ اصل سرمایه: {sim.principalPreservationProbPct}%
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <div className="font-sans text-[11px] text-slate-500">جریان نقدی ماهانه</div>
                    <div className="font-bold">{sim.expectedMonthlyCashYieldIRT.toLocaleString('fa-IR')}</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <div className="font-sans text-[11px] text-slate-500">برداشت حقیقی ایمن</div>
                    <div className="font-bold">{sim.safeMonthlyRealWithdrawalIRT.toLocaleString('fa-IR')}</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <div className="font-sans text-[11px] text-slate-500">بدترین افت (P5 DD)</div>
                    <div className="font-bold text-rose-500">{sim.worstCaseDrawdownPct}%</div>
                  </div>
                  <div className="rounded-lg bg-slate-100 p-2 dark:bg-slate-800">
                    <div className="font-sans text-[11px] text-slate-500">میانه سرمایه پایانی (حقیقی)</div>
                    <div className="font-bold">{sim.percentilesRealEndingIRT.p50.toLocaleString('fa-IR')}</div>
                  </div>
                </div>
                <p className="leading-6 text-slate-600 dark:text-slate-400">{sim.withdrawalGuidanceFa}</p>
                {sim.rebalanceActions.length > 0 && (
                  <div className="rounded-xl border border-slate-200 p-2 dark:border-slate-800">
                    <div className="font-semibold mb-1">پیشنهاد بازتوازن (Rebalance):</div>
                    {sim.rebalanceActions.map((r) => (
                      <div key={r.asset} className="flex justify-between font-mono text-[11px]">
                        <span>{r.action === 'buy' ? 'خرید' : 'کاهش'} {r.asset}</span>
                        <span>{r.deltaIRT.toLocaleString('fa-IR')} تومان ({r.driftPct > 0 ? `+${r.driftPct}%` : `${r.driftPct}%`})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="card space-y-4 text-xs">
          <h2 className="text-sm font-bold">افزودن دارایی (ذخیره محلی در IndexedDB)</h2>
          <div className="grid gap-2 sm:grid-cols-5">
            <input value={newAssetName} onChange={(e) => setNewAssetName(e.target.value)} placeholder="نام دارایی" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700" />
            <select value={newAssetCat} onChange={(e) => setNewAssetCat(e.target.value as AssetCategory)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700">
              <option value="cash">نقد</option>
              <option value="bank_deposit">سپرده بانکی</option>
              <option value="fixed_income_fund">صندوق درآمد ثابت</option>
              <option value="usd">دلار</option>
              <option value="gold">طلا</option>
              <option value="stocks">سهام</option>
              <option value="crypto">رمزارز</option>
              <option value="real_estate">ملک</option>
            </select>
            <input type="number" value={newAssetQty} onChange={(e) => setNewAssetQty(e.target.value)} placeholder="تعداد" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700" />
            <input type="number" value={newAssetPrice} onChange={(e) => setNewAssetPrice(e.target.value)} placeholder="قیمت واحد (تومان)" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700" />
            <button
              type="button"
              onClick={() => {
                if (!newAssetName.trim()) return;
                store.addAsset({
                  name: newAssetName.trim(),
                  category: newAssetCat,
                  symbol: null,
                  quantity: Number(newAssetQty) || 1,
                  avg_buy_price: Number(newAssetPrice) || 0,
                  manual_unit_price: Number(newAssetPrice) || 0,
                  currency: 'IRT',
                  valuation_mode: 'manual',
                  liquid: newAssetCat !== 'real_estate',
                });
                setNewAssetName('');
              }}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> افزودن
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {store.assets.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2">
                <div>
                  <strong>{a.name}</strong> <span className="text-slate-500">({a.category})</span>
                </div>
                <div className="flex items-center gap-3 font-mono">
                  <span>{a.quantity} × {a.manual_unit_price?.toLocaleString('fa-IR') ?? 'Live'} {a.currency}</span>
                  <button type="button" onClick={() => store.removeAsset(a.id)} aria-label="Remove asset" className="text-rose-500">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
