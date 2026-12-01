import Dexie, { type Table } from 'dexie';
import { create } from 'zustand';
import type { DebtItem, FinancialGoal, IncomeStream, MonthlyExpense, WealthAsset } from '@/engines/wealthMath';
import { getDefaultAssumptions, type AssetAssumption, type SimAssetKey, type WithdrawalRule } from '@/engines/incomeFromCapital';
import { decryptBackup, encryptBackup } from '@/utils/cryptoBackup';

interface WealthRecord {
  id: string;
  payload: string;
  updated_at: string;
}

class WealthDB extends Dexie {
  profiles!: Table<WealthRecord, string>;
  constructor() {
    super('WealthMarketIntelDB');
    this.version(1).stores({ profiles: 'id, updated_at' });
  }
}

const db = new WealthDB();
const PROFILE_KEY = 'default_wealth_profile';
const defaults = getDefaultAssumptions();

export interface WealthState {
  loaded: boolean;
  assets: WealthAsset[];
  income: IncomeStream[];
  expenses: MonthlyExpense[];
  debts: DebtItem[];
  goals: FinancialGoal[];
  emergencyFundTargetMonths: number;
  simCapitalIRT: number;
  simMonthlySpendingIRT: number;
  simInflationPct: number;
  simHorizonYears: number;
  simRule: WithdrawalRule;
  simAssumptions: Record<SimAssetKey, AssetAssumption>;
  hydrate: () => Promise<void>;
  saveAll: () => Promise<void>;
  loadDemoSample: () => void;
  resetAll: () => Promise<void>;
  setEmergencyFundTargetMonths: (months: number) => void;
  addAsset: (a: Omit<WealthAsset, 'id'>) => void;
  updateAsset: (id: string, patch: Partial<Omit<WealthAsset, 'id'>>) => void;
  removeAsset: (id: string) => void;
  addIncome: (i: Omit<IncomeStream, 'id'>) => void;
  removeIncome: (id: string) => void;
  addExpense: (e: Omit<MonthlyExpense, 'id'>) => void;
  updateExpense: (id: string, patch: Partial<Omit<MonthlyExpense, 'id'>>) => void;
  removeExpense: (id: string) => void;
  addDebt: (d: Omit<DebtItem, 'id'>) => void;
  removeDebt: (id: string) => void;
  addGoal: (g: Omit<FinancialGoal, 'id'>) => void;
  updateGoal: (id: string, patch: Partial<Omit<FinancialGoal, 'id'>>) => void;
  removeGoal: (id: string) => void;
  updateSim: (patch: Partial<Pick<WealthState, 'simCapitalIRT' | 'simMonthlySpendingIRT' | 'simInflationPct' | 'simHorizonYears' | 'simRule' | 'simAssumptions'>>) => void;
  exportJson: () => string;
  exportEncryptedBackup: (password: string) => Promise<string>;
  importJson: (raw: string, password?: string) => Promise<void>;
}

function validateImportedProfile(parsed: unknown): asserts parsed is Record<string, unknown> {
  if (!parsed || typeof parsed !== 'object') throw new Error('Backup JSON must be an object.');
  const obj = parsed as Record<string, unknown>;
  for (const key of ['assets', 'income', 'expenses', 'debts', 'goals']) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) {
      throw new Error(`Invalid backup format: '${key}' must be an array.`);
    }
  }
}

export const useWealthStore = create<WealthState>((set, get) => ({
  loaded: false,
  // Clean empty initial state — zero fabricated user financial data
  assets: [],
  income: [],
  expenses: [],
  debts: [],
  goals: [],
  emergencyFundTargetMonths: 6,
  simCapitalIRT: 0,
  simMonthlySpendingIRT: 0,
  simInflationPct: defaults.inflationPct,
  simHorizonYears: 10,
  simRule: 'guardrail_dynamic',
  simAssumptions: defaults.assumptions,

  hydrate: async () => {
    try {
      const rec = await db.profiles.get(PROFILE_KEY);
      if (rec) {
        const parsed = JSON.parse(rec.payload);
        validateImportedProfile(parsed);
        set({ ...parsed, loaded: true });
        return;
      }
    } catch {
      // Keep clean empty state if IndexedDB is unavailable or empty
    }
    set({ loaded: true });
  },

  saveAll: async () => {
    const s = get();
    const payload = JSON.stringify({
      assets: s.assets,
      income: s.income,
      expenses: s.expenses,
      debts: s.debts,
      goals: s.goals,
      emergencyFundTargetMonths: s.emergencyFundTargetMonths,
      simCapitalIRT: s.simCapitalIRT,
      simMonthlySpendingIRT: s.simMonthlySpendingIRT,
      simInflationPct: s.simInflationPct,
      simHorizonYears: s.simHorizonYears,
      simRule: s.simRule,
      simAssumptions: s.simAssumptions,
    });
    await db.profiles.put({ id: PROFILE_KEY, payload, updated_at: new Date().toISOString() });
  },

  loadDemoSample: () => {
    set({
      assets: [
        { id: 'demo_a1', name: 'صندوق درآمد ثابت (نمونه)', category: 'fixed_income_fund', symbol: null, quantity: 1, avg_buy_price: 500_000_000, manual_unit_price: 500_000_000, currency: 'IRT', valuation_mode: 'manual', liquid: true },
        { id: 'demo_a2', name: 'طلای ۱۸ عیار (نمونه)', category: 'gold', symbol: 'GOLD_18K', quantity: 50, avg_buy_price: 4_200_000, manual_unit_price: 4_500_000, currency: 'IRT', valuation_mode: 'live_symbol', liquid: true },
        { id: 'demo_a3', name: 'بیت‌کوین (نمونه)', category: 'crypto', symbol: 'BTC', quantity: 0.05, avg_buy_price: 75000, manual_unit_price: 95000, currency: 'USD', valuation_mode: 'live_symbol', liquid: true },
      ],
      income: [{ id: 'demo_i1', name: 'حقوق ماهانه (نمونه)', monthly_amount: 45_000_000, currency: 'IRT', type: 'salary' }],
      expenses: [
        { id: 'demo_e1', category: 'مسکن و خوراک', monthly_budget: 25_000_000, actual_amount: 24_000_000, currency: 'IRT', essential: true },
        { id: 'demo_e2', category: 'متفرقه', monthly_budget: 8_000_000, actual_amount: 7_500_000, currency: 'IRT', essential: false },
      ],
      debts: [],
      goals: [{ id: 'demo_g1', name: 'صندوق اضطراری ۶ ماهه', target_amount: 150_000_000, current_saved: 120_000_000, currency: 'IRT', target_date: '2027-06-01', priority: 'high' }],
      simCapitalIRT: 2_000_000_000,
      simMonthlySpendingIRT: 35_000_000,
    });
    void get().saveAll();
  },

  resetAll: async () => {
    set({
      assets: [],
      income: [],
      expenses: [],
      debts: [],
      goals: [],
      emergencyFundTargetMonths: 6,
      simCapitalIRT: 0,
      simMonthlySpendingIRT: 0,
      simInflationPct: defaults.inflationPct,
      simHorizonYears: 10,
      simRule: 'guardrail_dynamic',
      simAssumptions: defaults.assumptions,
    });
    await db.profiles.delete(PROFILE_KEY);
  },

  setEmergencyFundTargetMonths: (months) => {
    set({ emergencyFundTargetMonths: Math.max(1, Math.min(36, Math.round(months))) });
    void get().saveAll();
  },

  addAsset: (a) => {
    set({ assets: [...get().assets, { ...a, id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }] });
    void get().saveAll();
  },
  updateAsset: (id, patch) => {
    set({ assets: get().assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
    void get().saveAll();
  },
  removeAsset: (id) => {
    set({ assets: get().assets.filter((a) => a.id !== id) });
    void get().saveAll();
  },

  addIncome: (i) => {
    set({ income: [...get().income, { ...i, id: `i_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }] });
    void get().saveAll();
  },
  removeIncome: (id) => {
    set({ income: get().income.filter((i) => i.id !== id) });
    void get().saveAll();
  },

  addExpense: (e) => {
    set({ expenses: [...get().expenses, { ...e, id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }] });
    void get().saveAll();
  },
  updateExpense: (id, patch) => {
    set({ expenses: get().expenses.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
    void get().saveAll();
  },
  removeExpense: (id) => {
    set({ expenses: get().expenses.filter((e) => e.id !== id) });
    void get().saveAll();
  },

  addDebt: (d) => {
    set({ debts: [...get().debts, { ...d, id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }] });
    void get().saveAll();
  },
  removeDebt: (id) => {
    set({ debts: get().debts.filter((d) => d.id !== id) });
    void get().saveAll();
  },

  addGoal: (g) => {
    set({ goals: [...get().goals, { ...g, id: `g_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }] });
    void get().saveAll();
  },
  updateGoal: (id, patch) => {
    set({ goals: get().goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
    void get().saveAll();
  },
  removeGoal: (id) => {
    set({ goals: get().goals.filter((g) => g.id !== id) });
    void get().saveAll();
  },

  updateSim: (patch) => {
    set(patch);
    void get().saveAll();
  },

  exportJson: () => {
    const s = get();
    return JSON.stringify(
      {
        schema_version: '1.0.0',
        exported_at: new Date().toISOString(),
        emergencyFundTargetMonths: s.emergencyFundTargetMonths,
        assets: s.assets,
        income: s.income,
        expenses: s.expenses,
        debts: s.debts,
        goals: s.goals,
        simCapitalIRT: s.simCapitalIRT,
        simMonthlySpendingIRT: s.simMonthlySpendingIRT,
        simInflationPct: s.simInflationPct,
        simHorizonYears: s.simHorizonYears,
        simRule: s.simRule,
        simAssumptions: s.simAssumptions,
      },
      null,
      2
    );
  },

  exportEncryptedBackup: async (password: string) => {
    return encryptBackup(get().exportJson(), password);
  },

  importJson: async (raw: string, password?: string) => {
    const firstPass = JSON.parse(raw) as Record<string, unknown>;
    let dataObj: Record<string, unknown> = firstPass;
    if (firstPass.format === 'wmi-encrypted-backup-v1') {
      if (!password) throw new Error('Password is required to decrypt this backup.');
      const plain = await decryptBackup(raw, password);
      dataObj = JSON.parse(plain) as Record<string, unknown>;
    }
    validateImportedProfile(dataObj);
    set({
      assets: (dataObj.assets as WealthAsset[]) || [],
      income: (dataObj.income as IncomeStream[]) || [],
      expenses: (dataObj.expenses as MonthlyExpense[]) || [],
      debts: (dataObj.debts as DebtItem[]) || [],
      goals: (dataObj.goals as FinancialGoal[]) || [],
      ...(typeof dataObj.emergencyFundTargetMonths === 'number'
        ? { emergencyFundTargetMonths: dataObj.emergencyFundTargetMonths }
        : {}),
    });
    await get().saveAll();
  },
}));
