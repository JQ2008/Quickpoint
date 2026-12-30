import { ArrowRight, AlertTriangle, Pause, Play } from 'lucide-react';
import { HUBS } from '../data/hubs';
import { businessColor } from '../lib/engines/stateBusiness';
import {
  BusinessMode,
  ClassicalPrediction,
  ForecastHorizon,
  HubLiveObservation,
  LiveFeedPayload,
  LiveFlightsPayload,
  LiveVesselsPayload,
  PredictedStateBusiness,
  QuantumPrediction,
  SignalLayer,
  StateBusinessScore,
  TippingPointResult,
} from '../types/chokepoint';
import { CorridorMap } from './CorridorMap';
import { PredictedBusinessMap } from './PredictedBusinessMap';

interface OverviewViewProps {
  feed: LiveFeedPayload | null;
  flights: LiveFlightsPayload | null;
  vessels: LiveVesselsPayload | null;
  isLoading: boolean;
  error: string | null;
  businessMode: BusinessMode;
  onChangeMode: (mode: BusinessMode) => void;
  forecastHorizon: ForecastHorizon;
  onChangeForecastHorizon: (horizon: ForecastHorizon) => void;
  selectedHubId: string;
  onSelectHub: (hubId: string) => void;
  selectedStateAbbr: string | null;
  onSelectState: (abbr: string | null) => void;
  stateBusiness: {
    byAbbr: Record<string, StateBusinessScore>;
    ranked: StateBusinessScore[];
    minScore: number;
    maxScore: number;
  };
  predictedStateBusiness: {
    byAbbr: Record<string, PredictedStateBusiness>;
    ranked: PredictedStateBusiness[];
    minScore: number;
    maxScore: number;
  };
  activeLayers: Record<SignalLayer, boolean>;
  onToggleLayer: (layer: SignalLayer) => void;
  classicalPreds: Record<string, ClassicalPrediction>;
  quantumPreds: Record<string, QuantumPrediction>;
  modeScores: Record<string, number>;
  tippingPoints: Record<string, TippingPointResult>;
  autoRefresh: boolean;
  countdown: number;
  syncCount: number;
  onToggleAutoRefresh: () => void;
  onOpenPredictors: () => void;
}

const MODE_OPTIONS: { id: BusinessMode; label: string }[] = [
  { id: 'all', label: 'All Modes' },
  { id: 'rideshare', label: 'Rideshare' },
  { id: 'freight', label: 'Freight' },
  { id: 'hospitality', label: 'Hospitality' },
  { id: 'retail', label: 'Retail' },
];

function statusLabel(score: number): { text: string; cls: string } {
  if (score >= 70) return { text: 'Critical', cls: 'text-rose-400' };
  if (score >= 48) return { text: 'Elevated', cls: 'text-amber-400' };
  return { text: 'Nominal', cls: 'text-emerald-400' };
}

export function OverviewView({
  feed,
  flights,
  vessels,
  isLoading,
  error,
  businessMode,
  onChangeMode,
  forecastHorizon,
  onChangeForecastHorizon,
  selectedHubId,
  onSelectHub,
  selectedStateAbbr,
  onSelectState,
  stateBusiness,
  predictedStateBusiness,
  activeLayers,
  onToggleLayer,
  classicalPreds,
  quantumPreds,
  modeScores,
  tippingPoints,
  autoRefresh,
  countdown,
  syncCount,
  onToggleAutoRefresh,
  onOpenPredictors,
}: OverviewViewProps) {
  const observations = feed?.observations ?? {};
  const selectedHub = HUBS.find((h) => h.id === selectedHubId) ?? HUBS[0];
  const selectedObs: HubLiveObservation | undefined = observations[selectedHub.id];
  const selectedC = classicalPreds[selectedHub.id];
  const selectedQ = quantumPreds[selectedHub.id];
  const selectedTip = tippingPoints[selectedHub.id];
  const selectedModeScore = modeScores[selectedHub.id] ?? 0;

  const ranked = [...HUBS].sort((a, b) => (modeScores[b.id] ?? 0) - (modeScores[a.id] ?? 0));
  const peakHub = ranked[0];
  const peakScore = peakHub ? modeScores[peakHub.id] ?? 0 : 0;

  const maxWave = Math.max(
    0,
    ...HUBS.map((h) => observations[h.id]?.marine?.waveHeightM ?? 0),
  );
  const tippingCount = HUBS.filter(
    (h) => tippingPoints[h.id]?.phase !== 'Laminar',
  ).length;
  const activeFaaCount = feed?.faaDelayCount ?? 0;

  const formatSource = (val: string | undefined) => {
    if (!val) return 'Loading';
    if (val === 'open-meteo-live') return 'Open-Meteo live';
    if (val === 'open-meteo-marine-live') return 'Open-Meteo Marine live';
    if (val === 'faa-nas-live') return 'FAA NAS live';
    if (val === 'inland-freight-model') return 'Inland rail model';
    if (val === 'corridor-physics-model') return 'Corridor physics';
    return 'Baseline model';
  };

  return (
    <div className="space-y-6">
      {/* Context strip */}
      <div className="flex flex-wrap items-end justify-between gap-4 xl:flex-nowrap">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl text-balance">
            Multimodal Demand &amp; Disruption Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            50 states + DC
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            {feed
              ? `Synced ${new Date(feed.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'Syncing feeds'}
            {syncCount > 0 && (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                {`${syncCount} ${syncCount === 1 ? 'sync' : 'syncs'}`}
              </>
            )}
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            {feed?.feedMode === 'live'
              ? 'Live'
              : feed?.feedMode === 'partial'
                ? 'Live + baseline'
                : 'Baseline'}
            {flights?.source === 'adsb-lol-live' && (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                {`${flights.totalObserved.toLocaleString()} flights`}
              </>
            )}
            {vessels?.source === 'openwaters-ais-live' && (
              <>
                <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                {`${vessels.totalObserved.toLocaleString()} boats`}
              </>
            )}
          </p>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:shrink-0">
          <button
            type="button"
            aria-pressed={autoRefresh}
            onClick={onToggleAutoRefresh}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              autoRefresh
                ? 'border-emerald-700/70 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-900/40'
                : 'border-slate-700 bg-[#0F1622] text-slate-300 hover:bg-slate-800'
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

          {/* Interactive business mode segmented control */}
          <div
            role="group"
            aria-label="Filter scores by business vertical"
            className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-[#0F1622] p-1"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = businessMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeMode(opt.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-900/70 bg-rose-950/40 px-4 py-3 text-sm text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Main 2-column split: Map stage + Selected Hub Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 min-h-[520px]">
          <CorridorMap
            observations={observations}
            faaDelays={feed?.faaDelays ?? {}}
            regionalWeather={feed?.regionalWeather ?? []}
            flights={flights}
            vessels={vessels}
            scores={modeScores}
            businessMode={businessMode}
            stateBusiness={stateBusiness}
            selectedHubId={selectedHubId}
            onSelectHub={onSelectHub}
            selectedStateAbbr={selectedStateAbbr}
            onSelectState={onSelectState}
            activeLayers={activeLayers}
            onToggleLayer={onToggleLayer}
          />
        </div>

        <aside
          aria-label={`Selected hub details for ${selectedHub.name}`}
          className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-4"
        >
          {isLoading && !selectedObs ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-5 w-2/3 rounded bg-slate-800" />
              <div className="h-10 w-1/2 rounded bg-slate-800" />
              <div className="space-y-2.5 pt-4">
                <div className="h-4 w-full rounded bg-slate-800" />
                <div className="h-4 w-5/6 rounded bg-slate-800" />
                <div className="h-4 w-4/5 rounded bg-slate-800" />
                <div className="h-4 w-3/4 rounded bg-slate-800" />
              </div>
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-slate-400">
                      {selectedHub.code} · {selectedHub.region}
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-slate-100">
                      {selectedHub.name}
                    </h2>
                  </div>
                  <span
                    className={`font-mono text-xs font-medium ${statusLabel(selectedModeScore).cls}`}
                  >
                    {statusLabel(selectedModeScore).text}
                  </span>
                </div>

                {/* Primary surge readout */}
                <div className="mt-4 flex items-baseline gap-3 border-b border-slate-800/80 pb-4">
                  <span className="font-mono text-4xl font-semibold tracking-tight text-slate-50 tabular-nums">
                    {selectedModeScore.toFixed(1)}
                  </span>
                  <div className="text-xs text-slate-400">
                    <div>Surge score ({businessMode})</div>
                    <div className="font-mono text-slate-300 tabular-nums">
                      MLP {selectedC?.score.toFixed(1) ?? '—'} · VQC {selectedQ?.score.toFixed(1) ?? '—'}
                    </div>
                  </div>
                </div>

                {/* Signal Breakdown bars */}
                <div className="mt-4 space-y-3">
                  {[
                    {
                      label: 'Air Delays',
                      val: selectedObs?.signals.air ?? 0,
                      detail:
                        selectedObs && selectedObs.airDelay.type !== 'Normal'
                          ? `${selectedObs.airDelay.type} (${selectedObs.airDelay.avgMinutes}m)`
                          : 'Normal ops',
                      src: formatSource(selectedObs?.airSource),
                    },
                    {
                      label: 'Road Congestion',
                      val: selectedObs?.signals.road ?? 0,
                      detail: selectedHub.corridorName,
                      src: formatSource(selectedObs?.roadSource),
                    },
                    {
                      label: 'Weather Severity',
                      val: selectedObs?.signals.weather ?? 0,
                      detail: selectedObs
                        ? `${selectedObs.weather.conditionLabel}, ${selectedObs.weather.tempC}°C, gust ${selectedObs.weather.gustsKmh} km/h`
                        : '—',
                      src: formatSource(selectedObs?.weatherSource),
                    },
                    {
                      label: selectedHub.isPort ? 'Shipping / Port' : 'Inland Freight',
                      val: selectedObs?.signals.shipping ?? 0,
                      detail: selectedObs?.marine
                        ? `Wave ${selectedObs.marine.waveHeightM} m · ${selectedObs.marine.wavePeriodS} s`
                        : selectedHub.portName ?? 'Rail intermodal load',
                      src: formatSource(selectedObs?.marineSource),
                    },
                  ].map((item) => {
                    const pct = Math.round(item.val * 100);
                    const barColor =
                      pct >= 70
                        ? 'bg-rose-500'
                        : pct >= 48
                          ? 'bg-amber-500'
                          : 'bg-cyan-500';
                    return (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium text-slate-200">{item.label}</span>
                          <span className="font-mono text-slate-300 tabular-nums">{pct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span className="truncate">{item.detail}</span>
                          <span className="shrink-0 text-slate-500">{item.src}</span>
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-800/80 pt-4">
                <div className="text-xs text-slate-400">
                  Phase:{' '}
                  <span className="font-medium text-slate-200">
                    {selectedTip?.phase ?? '—'}
                  </span>
                  {selectedQ && (
                    <span className="ml-2 font-mono text-cyan-400 tabular-nums">
                      S={selectedQ.entanglementEntropy.toFixed(2)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenPredictors}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 whitespace-nowrap shrink-0 hover:text-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded"
                >
                  Inspect models
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Full-width 4-metric strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Peak Surge Hub</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {peakScore.toFixed(1)}
            </span>
            <span className="font-mono text-xs text-cyan-400">
              {peakHub?.airportCode ?? '—'}
            </span>
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {peakHub?.name ?? 'Loading'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Active FAA Delays</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {activeFaaCount}
            </span>
            <span className="text-xs text-slate-400">airports</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {feed?.sources.faaNas === 'ok' ? 'FAA NAS live XML' : 'Baseline fallback'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Max Port Wave Height</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {maxWave.toFixed(2)}
            </span>
            <span className="font-mono text-xs text-slate-400">m</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {feed?.sources.openMeteoMarine === 'ok'
              ? 'Open-Meteo Marine live'
              : 'Coastal baseline'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="text-xs text-slate-400">Near Tipping Point</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {tippingCount}
            </span>
            <span className="text-xs text-slate-400">of {HUBS.length} hubs</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Percolation threshold p_c = 0.64
          </div>
        </div>
      </div>

      {/* Live NWS alerts if present */}
      {feed && feed.alerts.length > 0 && (
        <section
          aria-label="Active severe weather alerts"
          className="rounded-lg border border-amber-900/60 bg-[#151412] px-4 py-3.5"
        >
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Active Severe NOAA/NWS Alerts ({feed.alerts.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {feed.alerts.slice(0, 3).map((alert) => (
              <div key={alert.id} className="text-xs">
                <div className="font-medium text-slate-200">{alert.event}</div>
                <div className="truncate text-slate-400">{alert.areaDesc}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Separate Predicted Business Map (all 50 states + DC incl. AK & HI) */}
      <PredictedBusinessMap
        predicted={predictedStateBusiness}
        horizon={forecastHorizon}
        onChangeHorizon={onChangeForecastHorizon}
        businessMode={businessMode}
        selectedStateAbbr={selectedStateAbbr}
        onSelectState={(abbr) => {
          onSelectState(abbr);
          if (abbr) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
      />

      {/* Highest vs Lowest Business States quick-jump strip */}
      <section
        aria-label="State business activity ranking"
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-200">
              Highest Business States ({businessMode})
            </h2>
            <span className="font-mono text-[10px] text-rose-300">Click to zoom</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {stateBusiness.ranked.slice(0, 6).map((st) => {
              const active = selectedStateAbbr === st.abbr;
              return (
                <button
                  key={st.abbr}
                  type="button"
                  onClick={() => onSelectState(st.abbr)}
                  className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/15 text-white'
                      : 'border-slate-700/80 bg-slate-900/80 text-slate-200 hover:border-slate-500'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: businessColor(
                        st.score,
                        stateBusiness.minScore,
                        stateBusiness.maxScore,
                      ),
                    }}
                    aria-hidden="true"
                  />
                  <span className="font-medium">
                    #{st.rank} {st.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {st.score.toFixed(1)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0F1622] px-4 py-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-200">
              Lowest Business States ({businessMode})
            </h2>
            <span className="font-mono text-[10px] text-blue-300">Click to zoom</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[...stateBusiness.ranked]
              .slice(-6)
              .reverse()
              .map((st) => {
                const active = selectedStateAbbr === st.abbr;
                return (
                  <button
                    key={st.abbr}
                    type="button"
                    onClick={() => onSelectState(st.abbr)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs transition-colors ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-700/80 bg-slate-900/80 text-slate-200 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: businessColor(
                          st.score,
                          stateBusiness.minScore,
                          stateBusiness.maxScore,
                        ),
                      }}
                      aria-hidden="true"
                    />
                    <span className="font-medium">
                      #{st.rank} {st.name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {st.score.toFixed(1)}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      </section>

      {/* Ranked Chokepoint Leaderboard Table */}
      <section className="rounded-lg border border-slate-800 bg-[#0F1622]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Ranked Opportunity Leaderboard
          </h2>
          <span className="text-xs text-slate-400">
            Ensemble surge forecast · sorted by {businessMode === 'all' ? 'all-mode' : businessMode} score
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pl-4 pr-3 font-medium">Hub</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Air</th>
                <th className="px-3 py-2.5 text-right font-medium">Road</th>
                <th className="px-3 py-2.5 text-right font-medium">Weather</th>
                <th className="px-3 py-2.5 text-right font-medium">Shipping</th>
                <th className="px-3 py-2.5 text-right font-medium">MLP</th>
                <th className="px-3 py-2.5 text-right font-medium">VQC</th>
                <th className="px-3 py-2.5 text-right font-medium">Surge (+6h)</th>
                <th className="py-2.5 pl-3 pr-4 text-right font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {ranked.map((hub) => {
                const obs = observations[hub.id];
                const c = classicalPreds[hub.id];
                const q = quantumPreds[hub.id];
                const score = modeScores[hub.id] ?? 0;
                const st = statusLabel(score);
                const selected = hub.id === selectedHubId;
                const h6 = c && q ? (c.horizon.h6 + q.horizon.h6) / 2 : 0;

                return (
                  <tr
                    key={hub.id}
                    onClick={() => onSelectHub(hub.id)}
                    className={`cursor-pointer transition-colors ${
                      selected ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-3">
                      <div className="font-medium text-slate-100">{hub.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {hub.code} · {hub.region}
                      </div>
                    </td>
                    <td className={`px-3 py-2.5 font-medium ${st.cls}`}>{st.text}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {obs ? `${Math.round(obs.signals.air * 100)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {obs ? `${Math.round(obs.signals.road * 100)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {obs ? `${Math.round(obs.signals.weather * 100)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {obs ? `${Math.round(obs.signals.shipping * 100)}%` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {c ? c.score.toFixed(1) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-cyan-300 tabular-nums">
                      {q ? q.score.toFixed(1) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {h6.toFixed(1)}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-mono text-sm font-semibold text-slate-50 tabular-nums">
                      {score.toFixed(1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
