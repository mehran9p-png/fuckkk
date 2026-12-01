export type DisplayCurrency = 'IRT' | 'IRR' | 'USD';
export type Locale = 'fa-IR' | 'en-US';
export type HealthStatus = 'green' | 'yellow' | 'red';

export interface SourceHealth {
  source: string;
  status: HealthStatus;
  last_success_at: string | null;
  failures_count: number;
  fallback_used: boolean;
  error_message?: string | null;
}

export interface MarketAsset {
  symbol: string;
  name: string;
  name_fa?: string;
  market: 'crypto' | 'fx' | 'gold' | 'iran_stock' | 'iran_fund';
  price: number;
  currency: 'USD' | 'USDT' | 'IRT' | 'IRR';
  change_24h_pct: number | null;
  change_7d_pct?: number | null;
  change_30d_pct?: number | null;
  volume_24h?: number | null;
  high_24h?: number | null;
  low_24h?: number | null;
  stale_after_sec?: number;
  last_known_good: boolean;
  timestamp: string;
  source: string;
}

export interface MarketSnapshot {
  schema_version: string;
  generated_at: string;
  last_known_good: boolean;
  source_health: SourceHealth[];
  fx_rates: {
    usd_to_irt: number;
    usdt_to_irt: number;
    eur_to_irt?: number;
    updated_at: string;
  };
  assets: MarketAsset[];
}

export interface IranMetrics {
  real_buyer_power: number | null;
  real_seller_power: number | null;
  real_buyer_to_seller_ratio: number | null;
  real_money_flow_irt: number | null;
  legal_buy_share_pct: number | null;
  legal_sell_share_pct: number | null;
  pe_ratio: number | null;
  eps: number | null;
  pb_ratio: number | null;
  order_book_strength: number | null;
  volume_vs_30d_avg: number | null;
}

export interface AnalysisItem {
  symbol: string;
  timeframe: '1h' | '4h' | '1d' | '1w';
  regime: 'trending_up' | 'trending_down' | 'ranging' | 'high_volatility' | 'insufficient_data';
  data_points_used: number;
  indicators: Record<string, number | string | boolean | null>;
  derivatives?: {
    funding_rate: number | null;
    open_interest_usd: number | null;
    open_interest_change_24h_pct: number | null;
    long_short_ratio: number | null;
    liquidations_24h_usd: number | null;
  } | null;
  macro?: {
    dxy: number | null;
    us10y_yield_pct: number | null;
    btc_dominance_pct: number | null;
    fear_greed_index: number | null;
    global_liquidity_trend: string | null;
    iran_inflation_yoy_pct: number | null;
  } | null;
  iran?: IranMetrics | null;
  signal: {
    signal_type: string;
    bias: 'bullish' | 'neutral' | 'bearish';
    composite_score: number;
    confidence: number;
    entry_zone: { low: number; high: number } | null;
    stop_loss: number | null;
    targets: Array<{ label: string; price: number; r_multiple?: number | null }>;
    risk_reward: number | null;
    invalidation_level?: number | null;
    invalidation_text: string | null;
    historical_win_rate: number | null;
    sample_size: number;
    key_levels?: { support: number[]; resistance: number[] };
  };
}

export interface AnalysisSignalBatch {
  schema_version: string;
  generated_at: string;
  market_scope: 'crypto' | 'iran';
  disclaimer: string;
  correlation_matrix?: Record<string, Record<string, number>>;
  items: AnalysisItem[];
}

export interface BacktestTrackRecord {
  schema_version: string;
  generated_at: string;
  methodology_notes: string;
  by_signal_type: Array<{
    signal_type: string;
    market_scope: 'crypto' | 'iran';
    lookback_days: number;
    sample_size: number;
    win_rate: number;
    avg_win_pct: number;
    avg_loss_pct: number;
    profit_factor: number | null;
    max_drawdown_pct: number;
    expectancy_pct: number;
    fee_slippage_bps?: number;
    honesty_caveats: string[];
  }>;
  signal_log: Array<{
    id: string;
    issued_at: string;
    symbol: string;
    signal_type: string;
    bias: 'bullish' | 'neutral' | 'bearish';
    confidence?: number;
    entry_price: number;
    evaluated_at?: string | null;
    exit_price?: number | null;
    return_pct?: number | null;
    status: 'open' | 'hit_target' | 'stopped_out' | 'expired';
  }>;
}

export interface DailyAIAnalysis {
  schema_version: string;
  generated_at: string;
  model_id: string;
  language: 'fa' | 'en';
  market_scope: 'crypto' | 'iran' | 'combined';
  headline_fa: string;
  summary_fa: string;
  key_drivers: Array<{
    title_fa: string;
    explanation_fa: string;
    metric_ref: string;
    observed_value: number | string;
  }>;
  scenarios: {
    bull_case_fa: string;
    base_case_fa: string;
    bear_case_fa: string;
  };
  uncertainty_notes: string[];
  not_financial_advice_fa: string;
  code_injected?: {
    model_confidence: number;
    past_accuracy_ref: {
      win_rate: number | null;
      sample_size: number;
      lookback_days: number;
    };
  };
}

export interface NewsAndCalendar {
  schema_version: string;
  generated_at: string;
  news: Array<{
    id: string;
    title: string;
    source: string;
    url: string;
    published_at: string;
    sentiment_label: 'positive' | 'neutral' | 'negative';
    sentiment_score?: number;
    market_tags: string[];
  }>;
  calendar_events: Array<{
    id: string;
    title: string;
    country: string;
    impact: 'low' | 'medium' | 'high';
    scheduled_at: string;
    forecast?: string | null;
    previous?: string | null;
    actual?: string | null;
  }>;
}
