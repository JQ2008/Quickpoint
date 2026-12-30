import { SignalVector, StockQuote, StockSector, StockSignal } from '../../types/chokepoint';

export interface TrackedStockDef {
  symbol: string;
  name: string;
  sector: StockSector;
}

export const TRACKED_STOCKS: TrackedStockDef[] = [
  { symbol: 'DAL', name: 'Delta Air Lines', sector: 'Airlines' },
  { symbol: 'UAL', name: 'United Airlines', sector: 'Airlines' },
  { symbol: 'LUV', name: 'Southwest Airlines', sector: 'Airlines' },
  { symbol: 'FDX', name: 'FedEx Corp.', sector: 'Freight' },
  { symbol: 'UPS', name: 'United Parcel Service', sector: 'Freight' },
  { symbol: 'EXPD', name: 'Expeditors Intl.', sector: 'Freight' },
  { symbol: 'MATX', name: 'Matson Shipping', sector: 'Rail & Ocean' },
  { symbol: 'UNP', name: 'Union Pacific', sector: 'Rail & Ocean' },
  { symbol: 'CSX', name: 'CSX Corp.', sector: 'Rail & Ocean' },
  { symbol: 'UBER', name: 'Uber Technologies', sector: 'Mobility' },
  { symbol: 'LYFT', name: 'Lyft Inc.', sector: 'Mobility' },
  { symbol: 'MAR', name: 'Marriott Intl.', sector: 'Hospitality' },
  { symbol: 'XOM', name: 'Exxon Mobil', sector: 'Energy' },
  { symbol: 'WMT', name: 'Walmart Inc.', sector: 'Retail' },
  { symbol: 'AMZN', name: 'Amazon.com', sector: 'Retail' },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF', sector: 'Benchmark' },
];

export interface YahooChartResponse {
  chart?: {
    result?: {
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        currency?: string;
        regularMarketPrice?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        regularMarketTime?: number;
        regularMarketChangePercent?: number;
      };
      indicators?: {
        quote?: {
          close?: (number | null)[];
        }[];
      };
    }[];
  };
}

export interface StockPrediction {
  signal: StockSignal;
  confidence: number; // 0..99
  expectedReturnPct: number; // short-horizon expected % move
  momentumScore: number; // -100..+100
  rangePosition: number; // 0..1 position between day low and high
  disruptionImpact: number; // -100..+100 effect from live Chokepoint signals
  volatilityPct: number;
  rationale: string;
}

export interface SectorDisruptionSnapshot {
  air: number;
  road: number;
  weather: number;
  shipping: number;
}

export function averageDisruptionSignals(signalsMap: Record<string, SignalVector>): SectorDisruptionSnapshot {
  const vals = Object.values(signalsMap);
  if (vals.length === 0) {
    return { air: 0.2, road: 0.4, weather: 0.2, shipping: 0.35 };
  }
  const n = vals.length;
  let air = 0;
  let road = 0;
  let weather = 0;
  let shipping = 0;
  for (const s of vals) {
    air += s.air;
    road += s.road;
    weather += s.weather;
    shipping += s.shipping;
  }
  return {
    air: air / n,
    road: road / n,
    weather: weather / n,
    shipping: shipping / n,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function parseYahooChart(
  def: TrackedStockDef,
  payload: YahooChartResponse,
  fallbackSparkline: number[] = [],
): StockQuote | null {
  const res = payload?.chart?.result?.[0];
  const meta = res?.meta;
  if (!meta) return null;

  const price = meta.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;

  const prev =
    typeof meta.previousClose === 'number' && Number.isFinite(meta.previousClose) && meta.previousClose > 0
      ? meta.previousClose
      : typeof meta.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose) && meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : price;

  const change = Number((price - prev).toFixed(2));
  const changePct =
    typeof meta.regularMarketChangePercent === 'number' && Number.isFinite(meta.regularMarketChangePercent)
      ? Number(meta.regularMarketChangePercent.toFixed(2))
      : Number((((price - prev) / Math.max(0.01, prev)) * 100).toFixed(2));

  const dayHigh =
    typeof meta.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh)
      ? Number(Math.max(meta.regularMarketDayHigh, price).toFixed(2))
      : price;
  const dayLow =
    typeof meta.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow)
      ? Number(Math.min(meta.regularMarketDayLow, price).toFixed(2))
      : price;

  const volume =
    typeof meta.regularMarketVolume === 'number' && Number.isFinite(meta.regularMarketVolume)
      ? Math.round(meta.regularMarketVolume)
      : 0;

  const marketTime =
    typeof meta.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime)
      ? new Date(meta.regularMarketTime * 1000).toISOString()
      : new Date().toISOString();

  const rawCloses = res?.indicators?.quote?.[0]?.close ?? [];
  const cleanCloses = rawCloses
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c) && c > 0)
    .map((c) => Number(c.toFixed(2)));

  let sparkline = cleanCloses.length >= 6 ? cleanCloses : fallbackSparkline;
  if (sparkline.length === 0) sparkline = [prev, price];
  // Append latest live tick cleanly so the sparkline reflects live 3s updates
  if (sparkline.length > 0 && Math.abs(sparkline[sparkline.length - 1] - price) > 0.001) {
    sparkline = [...sparkline.slice(-47), Number(price.toFixed(2))];
  }

  return {
    symbol: def.symbol,
    name: def.name,
    sector: def.sector,
    price: Number(price.toFixed(2)),
    previousClose: Number(prev.toFixed(2)),
    change,
    changePct,
    dayHigh,
    dayLow,
    volume,
    marketTime,
    currency: meta.currency ?? 'USD',
    sparkline,
  };
}

/**
 * Computes a transparent rise/hold/fall prediction from live market momentum, intraday range
 * strength, trend slope, volatility, and live Chokepoint sector disruption signals.
 */
export function computeStockPrediction(
  quote: StockQuote,
  disruption: SectorDisruptionSnapshot,
): StockPrediction {
  const span = Math.max(0.01, quote.dayHigh - quote.dayLow);
  const hasRange = quote.dayHigh - quote.dayLow > 0.005;
  const rangePosition = hasRange ? clamp((quote.price - quote.dayLow) / span, 0, 1) : 0.5;

  // Trend slope across the sparkline window (comparing recent quarter vs earlier quarter)
  const s = quote.sparkline;
  let trendPct = quote.changePct;
  let volatilityPct = Math.abs(quote.changePct);
  if (s.length >= 6) {
    const qLen = Math.max(2, Math.floor(s.length / 4));
    const earlyAvg = s.slice(0, qLen).reduce((a, b) => a + b, 0) / qLen;
    const recentAvg = s.slice(-qLen).reduce((a, b) => a + b, 0) / qLen;
    trendPct = ((recentAvg - earlyAvg) / Math.max(0.01, earlyAvg)) * 100;

    // Mean absolute step change as lightweight volatility proxy
    let stepSum = 0;
    for (let i = 1; i < s.length; i += 1) {
      stepSum += Math.abs((s[i] - s[i - 1]) / Math.max(0.01, s[i - 1])) * 100;
    }
    volatilityPct = Number((stepSum / (s.length - 1)).toFixed(2));
  }

  // Short-term acceleration: last point vs 4 samples back
  let shortAccelPct = 0;
  if (s.length >= 5) {
    const base = s[s.length - 5];
    shortAccelPct = ((s[s.length - 1] - base) / Math.max(0.01, base)) * 100;
  }

  // Live Chokepoint disruption effect by sector (air delays hurt airlines, help mobility surge, etc.)
  let disruptionRaw = 0;
  let disruptionReason = 'neutral corridor conditions';
  switch (quote.sector) {
    case 'Airlines':
      disruptionRaw = -(disruption.air * 0.65 + disruption.weather * 0.35 - 0.25) * 40;
      disruptionReason =
        disruption.air > 0.35
          ? 'elevated FAA/air delays pressuring airlines'
          : 'smooth national air operations supporting airlines';
      break;
    case 'Freight':
      disruptionRaw = (disruption.shipping * 0.45 + disruption.road * 0.25 - 0.32) * 28;
      disruptionReason =
        disruption.shipping > 0.4
          ? 'tight port/freight capacity supporting pricing power'
          : 'steady parcel & freight corridor flow';
      break;
    case 'Rail & Ocean':
      disruptionRaw = (disruption.shipping * 0.55 - disruption.weather * 0.22 - 0.22) * 32;
      disruptionReason =
        disruption.shipping > 0.4
          ? 'high port backlog lifting carrier rate momentum'
          : 'normal coastal and rail throughput';
      break;
    case 'Mobility':
      disruptionRaw = (disruption.air * 0.4 + disruption.weather * 0.4 + disruption.road * 0.2 - 0.28) * 38;
      disruptionReason =
        disruption.air > 0.35 || disruption.weather > 0.35
          ? 'flight/weather disruptions driving rideshare surge'
          : 'baseline urban mobility demand';
      break;
    case 'Hospitality':
      disruptionRaw = (disruption.air * 0.35 - disruption.weather * 0.3 - 0.2) * 26;
      disruptionReason =
        disruption.weather > 0.45 ? 'severe weather tempering travel bookings' : 'steady lodging demand';
      break;
    case 'Energy':
      disruptionRaw = (disruption.weather * 0.35 + disruption.shipping * 0.35 - 0.24) * 24;
      disruptionReason =
        disruption.weather > 0.4 ? 'storm/marine disruption supporting energy' : 'stable energy supply corridors';
      break;
    case 'Retail':
      disruptionRaw = -(disruption.weather * 0.4 + disruption.shipping * 0.2 - 0.22) * 22;
      disruptionReason =
        disruption.weather > 0.45 ? 'severe weather slowing retail foot traffic' : 'normal consumer logistics';
      break;
    default:
      disruptionRaw = -(disruption.air * 0.2 + disruption.weather * 0.25 + disruption.shipping * 0.15 - 0.25) * 20;
      disruptionReason = 'broad macro & corridor pressure';
      break;
  }
  const disruptionImpact = Math.round(clamp(disruptionRaw, -45, 45));

  // Combined directional momentum score (-100..+100)
  const dayFactor = clamp(quote.changePct * 16, -42, 42);
  const trendFactor = clamp(trendPct * 9, -30, 30);
  const rangeFactor = (rangePosition - 0.5) * 34;
  const accelFactor = clamp(shortAccelPct * 18, -18, 18);

  const momentumScore = Math.round(
    clamp(dayFactor * 0.36 + trendFactor * 0.28 + rangeFactor * 0.2 + accelFactor * 0.16 + disruptionImpact * 0.34, -100, 100),
  );

  let signal: StockSignal = 'HOLD';
  if (momentumScore >= 10) signal = 'RISE';
  else if (momentumScore <= -10) signal = 'FALL';

  const expectedReturnPct = Number(clamp(momentumScore * 0.032 + quote.changePct * 0.18, -4.5, 4.5).toFixed(2));
  const confidence = Math.round(clamp(48 + Math.abs(momentumScore) * 0.52 - volatilityPct * 8, 42, 95));

  const verb = signal === 'RISE' ? 'Bullish' : signal === 'FALL' ? 'Bearish' : 'Neutral';
  const rangeText = hasRange ? `${Math.round(rangePosition * 100)}% of day range` : 'early session range';
  const rationale = `${verb} momentum (${momentumScore > 0 ? '+' : ''}${momentumScore}), trading at ${rangeText}, with ${disruptionReason}.`;

  return {
    signal,
    confidence,
    expectedReturnPct,
    momentumScore,
    rangePosition: Number(rangePosition.toFixed(2)),
    disruptionImpact,
    volatilityPct,
    rationale,
  };
}
