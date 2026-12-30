import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  Pause,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  averageDisruptionSignals,
  computeStockPrediction,
  StockPrediction,
} from '../lib/engines/stocks';
import {
  LiveStocksPayload,
  SignalVector,
  StockQuote,
  StockSector,
} from '../types/chokepoint';

interface StocksViewProps {
  signalsMap: Record<string, SignalVector>;
}

const SECTOR_FILTERS: ('All' | StockSector)[] = [
  'All',
  'Airlines',
  'Freight',
  'Rail & Ocean',
  'Mobility',
  'Hospitality',
  'Energy',
  'Retail',
  'Benchmark',
];

const AUTO_REFRESH_SEC = 3;

function MiniSparkline({
  points,
  positive,
  width = 88,
  height = 26,
}: {
  points: number[];
  positive: boolean;
  width?: number;
  height?: number;
}) {
  if (points.length < 2) {
    return <span className="font-mono text-[10px] text-slate-600">—</span>;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(0.01, max - min);
  const stepX = width / (points.length - 1);
  const d = points
    .map((p, i) => {
      const x = i * stepX;
      const y = height - 3 - ((p - min) / span) * (height - 6);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke = positive ? '#34D399' : '#FB7185';
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible"
      aria-hidden="true"
    >
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function LargeTrendChart({ points, positive }: { points: number[]; positive: boolean }) {
  const w = 520;
  const h = 150;
  if (points.length < 2) {
    return (
      <div className="flex h-[150px] items-center justify-center rounded border border-slate-800 bg-[#0B1018] text-xs text-slate-500">
        Waiting for intraday history…
      </div>
    );
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(0.01, max - min);
  const padY = 12;
  const stepX = (w - 16) / (points.length - 1);
  const coords = points.map((p, i) => ({
    x: 8 + i * stepX,
    y: h - padY - ((p - min) / span) * (h - padY * 2),
  }));
  const lineD = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
  const areaD = `${lineD} L${coords[coords.length - 1].x.toFixed(1)},${h - 4} L${coords[0].x.toFixed(1)},${h - 4} Z`;
  const stroke = positive ? '#10B981' : '#F43F5E';
  const fill = positive ? 'rgba(16,185,129,0.12)' : 'rgba(244,63,94,0.12)';
  const last = coords[coords.length - 1];

  return (
    <div className="rounded border border-slate-800 bg-[#0B1018] p-2">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[150px] w-full" role="img" aria-label="Stock recent price trend chart">
        <line x1="8" y1={padY} x2={w - 8} y2={padY} stroke="#1E293B" strokeDasharray="3 4" />
        <line x1="8" y1={h / 2} x2={w - 8} y2={h / 2} stroke="#1E293B" strokeDasharray="3 4" />
        <line x1="8" y1={h - padY} x2={w - 8} y2={h - padY} stroke="#1E293B" strokeDasharray="3 4" />
        <path d={areaD} fill={fill} />
        <path d={lineD} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={last.x} cy={last.y} r="3.5" fill={stroke} stroke="#0B1018" strokeWidth="1.5" />
      </svg>
      <div className="mt-1 flex items-center justify-between px-1 font-mono text-[10px] text-slate-500 tabular-nums">
        <span>Low ${min.toFixed(2)}</span>
        <span>5-day trend + live ticks</span>
        <span>High ${max.toFixed(2)}</span>
      </div>
    </div>
  );
}

function signalBadge(pred: StockPrediction) {
  if (pred.signal === 'RISE') {
    return {
      label: 'RISE',
      cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      icon: ArrowUpRight,
    };
  }
  if (pred.signal === 'FALL') {
    return {
      label: 'FALL',
      cls: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      icon: ArrowDownRight,
    };
  }
  return {
    label: 'HOLD',
    cls: 'border-slate-600/60 bg-slate-800/80 text-slate-300',
    icon: Minus,
  };
}

export function StocksView({ signalsMap }: StocksViewProps) {
  const [payload, setPayload] = useState<LiveStocksPayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [countdown, setCountdown] = useState<number>(AUTO_REFRESH_SEC);
  const [refreshCount, setRefreshCount] = useState<number>(0);
  const [sectorFilter, setSectorFilter] = useState<'All' | StockSector>('All');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('DAL');
  const [sortBy, setSortBy] = useState<'momentum' | 'changePct' | 'price'>('momentum');
  const [tickFlash, setTickFlash] = useState<Record<string, 'up' | 'down'>>({});

  const prevPricesRef = useRef<Record<string, number>>({});
  const inFlightRef = useRef<boolean>(false);

  const fetchStocks = useCallback(async (force = false) => {
    if (inFlightRef.current && !force) return;
    inFlightRef.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/stocks${force ? '?force=1' : ''}`);
      if (!res.ok) throw new Error(`Stocks endpoint returned HTTP ${res.status}`);
      const data = (await res.json()) as LiveStocksPayload;

      // Detect per-ticker live tick moves for subtle flash feedback
      const nextFlash: Record<string, 'up' | 'down'> = {};
      for (const q of data.quotes) {
        const prev = prevPricesRef.current[q.symbol];
        if (typeof prev === 'number' && Math.abs(q.price - prev) >= 0.005) {
          nextFlash[q.symbol] = q.price > prev ? 'up' : 'down';
        }
        prevPricesRef.current[q.symbol] = q.price;
      }
      if (Object.keys(nextFlash).length > 0) {
        setTickFlash(nextFlash);
        window.setTimeout(() => setTickFlash({}), 850);
      }

      setPayload(data);
      setRefreshCount((c) => c + 1);
      setCountdown(AUTO_REFRESH_SEC);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live stock quotes.');
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, []);

  // Initial fetch
  useEffect(() => {
    void fetchStocks(false);
  }, [fetchStocks]);

  // Active 3-second auto refresh + ticking countdown
  useEffect(() => {
    if (!autoRefresh) return;
    const tickTimer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void fetchStocks(false);
          return AUTO_REFRESH_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tickTimer);
  }, [autoRefresh, fetchStocks]);

  const disruption = useMemo(() => averageDisruptionSignals(signalsMap), [signalsMap]);

  const enriched = useMemo(() => {
    const quotes = payload?.quotes ?? [];
    return quotes.map((quote) => ({
      quote,
      pred: computeStockPrediction(quote, disruption),
    }));
  }, [disruption, payload]);

  const filtered = useMemo(() => {
    const list =
      sectorFilter === 'All'
        ? enriched
        : enriched.filter((item) => item.quote.sector === sectorFilter);
    return [...list].sort((a, b) => {
      if (sortBy === 'changePct') return b.quote.changePct - a.quote.changePct;
      if (sortBy === 'price') return b.quote.price - a.quote.price;
      return b.pred.momentumScore - a.pred.momentumScore;
    });
  }, [enriched, sectorFilter, sortBy]);

  const riserCount = enriched.filter((e) => e.pred.signal === 'RISE').length;
  const fallCount = enriched.filter((e) => e.pred.signal === 'FALL').length;
  const topRise = useMemo(() => {
    if (enriched.length === 0) return null;
    return [...enriched].sort((a, b) => b.pred.momentumScore - a.pred.momentumScore)[0];
  }, [enriched]);
  const topFall = useMemo(() => {
    if (enriched.length === 0) return null;
    return [...enriched].sort((a, b) => a.pred.momentumScore - b.pred.momentumScore)[0];
  }, [enriched]);

  const selectedItem =
    enriched.find((e) => e.quote.symbol === selectedSymbol) ?? enriched[0] ?? null;

  const formatVolume = (vol: number): string => {
    if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
    if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
    return String(vol);
  };

  return (
    <div className="space-y-6">
      {/* Header + Auto 3s & Manual Refresh Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl">
            Live Stocks &amp; Rise/Fall Predictor
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Free live market quotes linked with Quickpoint disruption signals
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            {payload
              ? `Updated ${new Date(payload.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'Connecting to live quotes'}
            {refreshCount > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                {refreshCount} sync{refreshCount === 1 ? '' : 's'}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={autoRefresh}
            onClick={() => {
              setAutoRefresh((on) => {
                if (!on) setCountdown(AUTO_REFRESH_SEC);
                return !on;
              });
            }}
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              autoRefresh
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-700 bg-[#0F1622] text-slate-300 hover:border-slate-500'
            }`}
          >
            {autoRefresh ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="font-mono tabular-nums">
              {autoRefresh ? `Auto 3s (${countdown}s)` : 'Auto Paused'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void fetchStocks(true)}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh Now
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-900/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"
        >
          {error}
        </div>
      )}

      {/* 4-KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Predicted Risers</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
              {riserCount}
            </span>
            <span className="text-xs text-slate-500">of {enriched.length}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Momentum score ≥ +10</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Predicted Falls</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-rose-400 tabular-nums">
              {fallCount}
            </span>
            <span className="text-xs text-slate-500">of {enriched.length}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Momentum score ≤ −10</div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Strongest Rise Call</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-100">
              {topRise?.quote.symbol ?? '—'}
            </span>
            {topRise && (
              <span className="font-mono text-xs text-emerald-400 tabular-nums">
                {topRise.pred.expectedReturnPct >= 0 ? '+' : ''}
                {topRise.pred.expectedReturnPct.toFixed(2)}%
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {topRise ? `${topRise.pred.confidence}% conf · ${topRise.quote.name}` : 'Loading'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Strongest Fall Call</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-100">
              {topFall?.quote.symbol ?? '—'}
            </span>
            {topFall && (
              <span className="font-mono text-xs text-rose-400 tabular-nums">
                {topFall.pred.expectedReturnPct >= 0 ? '+' : ''}
                {topFall.pred.expectedReturnPct.toFixed(2)}%
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {topFall ? `${topFall.pred.confidence}% conf · ${topFall.quote.name}` : 'Loading'}
          </div>
        </div>
      </div>

      {/* Main 2-column split: Live Table + Selected Stock Predictor Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        <section className="rounded-lg border border-slate-800 bg-[#0F1622] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3">
            <div className="flex flex-wrap items-center gap-1">
              {SECTOR_FILTERS.map((sec) => {
                const active = sectorFilter === sec;
                return (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSectorFilter(sec)}
                    className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sec}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>Sort:</span>
              <select
                aria-label="Sort stocks by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'momentum' | 'changePct' | 'price')}
                className="rounded border border-slate-700 bg-[#0B1018] px-2 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                <option value="momentum">Prediction</option>
                <option value="changePct">Day %</option>
                <option value="price">Price</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 pl-4 pr-3 font-medium">Ticker</th>
                  <th className="px-3 py-2.5 text-right font-medium">Price</th>
                  <th className="px-3 py-2.5 text-right font-medium">Day Change</th>
                  <th className="px-3 py-2.5 text-center font-medium">5D Trend</th>
                  <th className="px-3 py-2.5 text-center font-medium">Forecast</th>
                  <th className="px-3 py-2.5 text-right font-medium">Est. Move</th>
                  <th className="py-2.5 pl-3 pr-4 text-right font-medium">Conf</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      {isLoading ? 'Loading live Yahoo Finance quotes…' : 'No live stock quotes available right now.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map(({ quote, pred }) => {
                    const badge = signalBadge(pred);
                    const Icon = badge.icon;
                    const active = selectedItem?.quote.symbol === quote.symbol;
                    const flash = tickFlash[quote.symbol];
                    const upDay = quote.changePct >= 0;

                    return (
                      <tr
                        key={quote.symbol}
                        onClick={() => setSelectedSymbol(quote.symbol)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-100">{quote.symbol}</span>
                            <span className="text-[10px] text-slate-500">{quote.sector}</span>
                          </div>
                          <div className="truncate text-[11px] text-slate-400">{quote.name}</div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums transition-colors duration-300 ${
                            flash === 'up'
                              ? 'text-emerald-300'
                              : flash === 'down'
                                ? 'text-rose-300'
                                : 'text-slate-100'
                          }`}
                        >
                          ${quote.price.toFixed(2)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                            upDay ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {upDay ? '+' : ''}
                          {quote.change.toFixed(2)} ({upDay ? '+' : ''}
                          {quote.changePct.toFixed(2)}%)
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="inline-flex justify-center">
                            <MiniSparkline points={quote.sparkline} positive={upDay} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.cls}`}
                          >
                            <Icon className="h-3 w-3" aria-hidden="true" />
                            {badge.label}
                          </span>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                            pred.expectedReturnPct > 0
                              ? 'text-emerald-400'
                              : pred.expectedReturnPct < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {pred.expectedReturnPct > 0 ? '+' : ''}
                          {pred.expectedReturnPct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right font-mono text-slate-300 tabular-nums">
                          {pred.confidence}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-800/70 px-4 py-2 text-[11px] text-slate-500">
            Informational model based on live public quotes and Quickpoint disruption signals — not financial advice.
          </div>
        </section>

        {/* Right inspector for selected stock */}
        <aside
          aria-label={selectedItem ? `Prediction details for ${selectedItem.quote.symbol}` : 'Stock details'}
          className="rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-4 space-y-4"
        >
          {selectedItem ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs text-slate-400">{selectedItem.quote.sector}</div>
                  <h2 className="text-lg font-semibold text-slate-100">
                    {selectedItem.quote.symbol} · {selectedItem.quote.name}
                  </h2>
                </div>
                {(() => {
                  const badge = signalBadge(selectedItem.pred);
                  const Icon = badge.icon;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold shrink-0 ${badge.cls}`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {badge.label}
                    </span>
                  );
                })()}
              </div>

              <div className="flex items-baseline gap-3 border-b border-slate-800/80 pb-3">
                <span className="font-mono text-3xl font-semibold text-slate-50 tabular-nums">
                  ${selectedItem.quote.price.toFixed(2)}
                </span>
                <span
                  className={`font-mono text-sm tabular-nums ${
                    selectedItem.quote.changePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {selectedItem.quote.changePct >= 0 ? '+' : ''}
                  {selectedItem.quote.change.toFixed(2)} ({selectedItem.quote.changePct >= 0 ? '+' : ''}
                  {selectedItem.quote.changePct.toFixed(2)}%)
                </span>
              </div>

              <LargeTrendChart
                points={selectedItem.quote.sparkline}
                positive={selectedItem.quote.changePct >= 0}
              />

              <p className="text-xs leading-relaxed text-slate-300">
                {selectedItem.pred.rationale}
              </p>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3 text-xs">
                <div>
                  <span className="text-slate-500">Momentum Score</span>
                  <div
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      selectedItem.pred.momentumScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {selectedItem.pred.momentumScore > 0 ? '+' : ''}
                    {selectedItem.pred.momentumScore}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Disruption Effect</span>
                  <div
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      selectedItem.pred.disruptionImpact >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {selectedItem.pred.disruptionImpact > 0 ? '+' : ''}
                    {selectedItem.pred.disruptionImpact}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Day Range</span>
                  <div className="font-mono text-slate-200 tabular-nums">
                    ${selectedItem.quote.dayLow.toFixed(2)} – ${selectedItem.quote.dayHigh.toFixed(2)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Volume</span>
                  <div className="font-mono text-slate-200 tabular-nums">
                    {formatVolume(selectedItem.quote.volume)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Prev Close</span>
                  <div className="font-mono text-slate-200 tabular-nums">
                    ${selectedItem.quote.previousClose.toFixed(2)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Volatility</span>
                  <div className="font-mono text-slate-200 tabular-nums">
                    {selectedItem.pred.volatilityPct.toFixed(2)}%
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">
              Select a stock row to inspect its rise/fall forecast.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
