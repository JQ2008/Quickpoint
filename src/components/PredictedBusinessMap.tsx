import { useMemo, useState } from 'react';
import { geoAlbersUsa, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import statesAtlas from 'us-atlas/states-10m.json';
import { EXCLUDED_FIPS, STATE_ABBR_BY_FIPS } from '../data/geoData';
import { PREDICTED_COLOR_STOPS, predictedBusinessColor } from '../lib/engines/stateBusiness';
import {
  BusinessMode,
  ForecastHorizon,
  PredictedStateBusiness,
} from '../types/chokepoint';

interface PredictedBusinessMapProps {
  predicted: {
    byAbbr: Record<string, PredictedStateBusiness>;
    ranked: PredictedStateBusiness[];
    minScore: number;
    maxScore: number;
  };
  horizon: ForecastHorizon;
  onChangeHorizon: (h: ForecastHorizon) => void;
  businessMode: BusinessMode;
  selectedStateAbbr: string | null;
  onSelectState: (abbr: string | null) => void;
}

const HORIZON_OPTIONS: { id: ForecastHorizon; label: string }[] = [
  { id: 'h6', label: '+6h Forecast' },
  { id: 'h24', label: '+24h Forecast' },
  { id: 'h72', label: '+72h Forecast' },
];

const SVG_W = 975;
const SVG_H = 610;

interface RenderedState {
  fips: string;
  abbr: string;
  d: string;
  centroid: [number, number] | null;
  area: number;
}

const LABEL_OFFSETS: Record<string, [number, number]> = {
  FL: [12, 6],
  LA: [-6, 0],
  MI: [10, 14],
  AK: [0, -2],
  HI: [0, -14],
  CA: [-6, 6],
  NY: [6, 0],
  ID: [0, 10],
  VA: [6, 4],
  NC: [6, 2],
};

function formatDelta(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}`;
}

export function PredictedBusinessMap({
  predicted,
  horizon,
  onChangeHorizon,
  businessMode,
  selectedStateAbbr,
  onSelectState,
}: PredictedBusinessMapProps) {
  const [hoveredAbbr, setHoveredAbbr] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const statesRendered = useMemo<RenderedState[]>(() => {
    const topo = statesAtlas as unknown as Topology<{ states: GeometryCollection }>;
    const fc = feature(topo, topo.objects.states) as FeatureCollection<Geometry>;
    const filteredFeatures: Feature<Geometry>[] = fc.features.filter((f) => {
      const fips = String(f.id ?? '').padStart(2, '0');
      return !EXCLUDED_FIPS.has(fips) && Boolean(STATE_ABBR_BY_FIPS[fips]);
    });
    const collection: FeatureCollection<Geometry> = {
      type: 'FeatureCollection',
      features: filteredFeatures,
    };

    const projection = geoAlbersUsa().fitExtent(
      [
        [16, 16],
        [SVG_W - 16, SVG_H - 16],
      ],
      collection,
    );
    const pathGen = geoPath(projection);

    const out: RenderedState[] = [];
    for (const f of filteredFeatures) {
      const fips = String(f.id ?? '').padStart(2, '0');
      const abbr = STATE_ABBR_BY_FIPS[fips];
      const d = pathGen(f);
      if (!abbr || !d) continue;
      const rawCentroid = pathGen.centroid(f);
      const centroid =
        Number.isFinite(rawCentroid[0]) && Number.isFinite(rawCentroid[1])
          ? (rawCentroid as [number, number])
          : null;
      const area = pathGen.area(f);
      out.push({ fips, abbr, d, centroid, area });
    }
    return out;
  }, []);

  const hoveredState = hoveredAbbr ? predicted.byAbbr[hoveredAbbr] : null;
  const gradientCss = `linear-gradient(90deg, ${PREDICTED_COLOR_STOPS.map(
    (s) => `${s.hex} ${Math.round(s.t * 100)}%`,
  ).join(', ')})`;

  const avgDelta = useMemo(() => {
    if (predicted.ranked.length === 0) return 0;
    const sum = predicted.ranked.reduce((acc, s) => acc + s.delta, 0);
    return sum / predicted.ranked.length;
  }, [predicted.ranked]);

  const topGainer = useMemo(() => {
    if (predicted.ranked.length === 0) return null;
    return predicted.ranked.reduce((best, s) => (s.delta > best.delta ? s : best), predicted.ranked[0]);
  }, [predicted.ranked]);

  const topPredicted = predicted.ranked.slice(0, 5);
  const lowestPredicted = [...predicted.ranked].slice(-5).reverse();
  const biggestMovers = useMemo(() => {
    return [...predicted.ranked]
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 3);
  }, [predicted.ranked]);

  return (
    <section
      aria-label="Predicted business activity map across all 50 states and DC"
      className="rounded-lg border border-slate-800 bg-[#0F1622]"
    >
      {/* Header + Forecast Horizon Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3.5 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-slate-100">
              Predicted Business Map
            </h2>
            <span className="font-mono text-[11px] text-slate-400">
              All 50 states + DC · Alaska &amp; Hawaii included
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            Separate forecast heatmap powered by the hybrid MLP + 4-qubit VQC ensemble ({businessMode})
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            Avg shift{' '}
            <span
              className={`font-mono tabular-nums ${
                avgDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatDelta(avgDelta)}
            </span>
            {topGainer && (
              <>
                <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                {topGainer.delta >= 0 ? 'Strongest riser:' : 'Smallest drop:'}{' '}
                <span className="font-medium text-slate-200">{topGainer.name}</span>{' '}
                <span
                  className={`font-mono tabular-nums ${
                    topGainer.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatDelta(topGainer.delta)}
                </span>
              </>
            )}
          </p>
        </div>

        <div
          role="group"
          aria-label="Select forecast horizon"
          className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-[#0B1018] p-1"
        >
          {HORIZON_OPTIONS.map((opt) => {
            const active = horizon === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeHorizon(opt.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
                  active
                    ? 'bg-violet-500/20 text-violet-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main SVG Choropleth Stage */}
      <div className="grid grid-cols-1 gap-0 lg:grid-cols-12">
        <div
          className="relative bg-[#0B1018] p-3 sm:p-4 lg:col-span-9"
          onMouseLeave={() => {
            setHoveredAbbr(null);
            setPointer(null);
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setPointer({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
              w: rect.width,
              h: rect.height,
            });
          }}
        >
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label={`Predicted US business intensity heatmap at ${horizon} including Alaska and Hawaii`}
            className="h-auto w-full max-h-[470px] select-none"
          >
            {/* Subtle framing dividers for Alaska & Hawaii insets */}
            <g aria-hidden="true" opacity="0.4">
              <line x1="16" y1="442" x2="226" y2="442" stroke="#334155" strokeDasharray="3 4" strokeWidth="1" />
              <line x1="226" y1="442" x2="226" y2="596" stroke="#334155" strokeDasharray="3 4" strokeWidth="1" />
              <line x1="226" y1="494" x2="356" y2="494" stroke="#334155" strokeDasharray="3 4" strokeWidth="1" />
              <line x1="356" y1="494" x2="356" y2="596" stroke="#334155" strokeDasharray="3 4" strokeWidth="1" />
            </g>

            {/* State polygons */}
            <g>
              {statesRendered.map((st) => {
                const info = predicted.byAbbr[st.abbr];
                if (!info) return null;
                const fill = predictedBusinessColor(
                  info.score,
                  predicted.minScore,
                  predicted.maxScore,
                );
                const isSelected = selectedStateAbbr === st.abbr;
                const isHovered = hoveredAbbr === st.abbr;

                return (
                  <path
                    key={st.fips}
                    d={st.d}
                    fill={fill}
                    fillOpacity={isHovered ? 0.98 : isSelected ? 0.96 : 0.88}
                    stroke={isSelected ? '#38BDF8' : isHovered ? '#F8FAFC' : '#0B1018'}
                    strokeWidth={isSelected ? 2.6 : isHovered ? 1.8 : 0.9}
                    strokeLinejoin="round"
                    className="cursor-pointer transition-[fill,fill-opacity,stroke] duration-200 focus:outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`${info.name}: predicted rank ${info.rank}, score ${info.score.toFixed(1)}, shift ${formatDelta(info.delta)}`}
                    onMouseEnter={() => setHoveredAbbr(st.abbr)}
                    onFocus={() => setHoveredAbbr(st.abbr)}
                    onBlur={() => setHoveredAbbr(null)}
                    onClick={() => onSelectState(isSelected ? null : st.abbr)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectState(isSelected ? null : st.abbr);
                      }
                    }}
                  />
                );
              })}
            </g>

            {/* Crisp state abbreviation labels on states large enough to read cleanly */}
            <g aria-hidden="true" className="pointer-events-none">
              {statesRendered.map((st) => {
                if (!st.centroid) return null;
                const alwaysShow = st.abbr === 'AK' || st.abbr === 'HI';
                if (!alwaysShow && st.area < 850) return null;
                const [ox, oy] = LABEL_OFFSETS[st.abbr] ?? [0, 0];
                const info = predicted.byAbbr[st.abbr];
                return (
                  <g key={`lbl-${st.abbr}`} transform={`translate(${st.centroid[0] + ox}, ${st.centroid[1] + oy})`}>
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={st.abbr === 'AK' ? '13' : st.abbr === 'HI' ? '11' : st.area > 3500 ? '11.5' : '9.5'}
                      fontWeight="700"
                      fill="#F8FAFC"
                      stroke="#0B1018"
                      strokeWidth="2.8"
                      paintOrder="stroke"
                      opacity="0.92"
                    >
                      {st.abbr}
                    </text>
                    {info && (alwaysShow || st.area > 2200) && (
                      <text
                        y={st.abbr === 'AK' ? 14 : 11.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="9"
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        fill="#E2E8F0"
                        stroke="#0B1018"
                        strokeWidth="2.5"
                        paintOrder="stroke"
                        opacity="0.9"
                      >
                        {info.score.toFixed(0)}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Distinct color scale legend */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/70 pt-2.5 text-[11px] text-slate-400">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-slate-300 tabular-nums">
                Low {predicted.minScore.toFixed(1)}
              </span>
              <span
                aria-hidden="true"
                className="h-2.5 w-36 rounded-sm sm:w-48"
                style={{ background: gradientCss }}
              />
              <span className="font-mono text-slate-300 tabular-nums">
                High {predicted.maxScore.toFixed(1)}
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              Click any state (including AK &amp; HI) to zoom in on the roadmap above
            </span>
          </div>

          {/* Hover Tooltip */}
          {hoveredState && pointer && (
            <div
              role="status"
              className="pointer-events-none absolute z-20 w-56 rounded-md border border-slate-600/90 bg-[#0F172A]/95 p-2.5 text-xs text-slate-100 shadow-xl"
              style={{
                left: pointer.x > pointer.w * 0.62 ? Math.max(8, pointer.x - 236) : Math.min(pointer.w - 232, pointer.x + 14),
                top: pointer.y > pointer.h * 0.62 ? Math.max(8, pointer.y - 138) : Math.min(pointer.h - 140, pointer.y + 14),
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">{hoveredState.name}</span>
                <span className="font-mono text-[10px] text-violet-300">
                  #{hoveredState.rank} / {predicted.ranked.length}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2 border-b border-slate-700/80 pb-1.5">
                <span className="font-mono text-lg font-semibold text-white tabular-nums">
                  {hoveredState.score.toFixed(1)}
                </span>
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    hoveredState.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatDelta(hoveredState.delta)} vs now
                </span>
              </div>
              <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-300">
                <div className="flex justify-between">
                  <span className="text-slate-400">Current → {horizon.toUpperCase()}</span>
                  <span className="font-mono tabular-nums">
                    {hoveredState.currentScore.toFixed(1)} → {hoveredState.score.toFixed(1)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">MLP / VQC</span>
                  <span className="font-mono tabular-nums">
                    {hoveredState.mlpScore.toFixed(1)} / {hoveredState.vqcScore.toFixed(1)}
                  </span>
                </div>
                {hoveredState.weatherTempC !== null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Weather</span>
                    <span className="truncate text-slate-200">
                      {hoveredState.weatherTempC}°C {hoveredState.weatherCondition ?? ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Nearest hub</span>
                  <span className="font-mono text-cyan-300">{hoveredState.nearestHubCode}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right rail: Highest, Biggest Shifts, and Lowest Predicted ranking lists */}
        <div className="flex flex-col justify-between gap-4 border-t border-slate-800/80 p-4 lg:col-span-3 lg:border-l lg:border-t-0">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-rose-300">
                Highest Predicted 5
              </h3>
              <span className="font-mono text-[10px] text-slate-500">{horizon.toUpperCase()}</span>
            </div>
            <div className="space-y-1.5">
              {topPredicted.map((st) => {
                const active = selectedStateAbbr === st.abbr;
                return (
                  <button
                    key={`top-${st.abbr}`}
                    type="button"
                    onClick={() => onSelectState(active ? null : st.abbr)}
                    className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-800 bg-[#0B1018] text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: predictedBusinessColor(
                            st.score,
                            predicted.minScore,
                            predicted.maxScore,
                          ),
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">
                        #{st.rank} {st.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-100">{st.score.toFixed(1)}</span>
                      <span
                        className={`ml-1.5 text-[10px] ${
                          st.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatDelta(st.delta)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-y border-slate-800/70 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-teal-300">
                Biggest Shifts
              </h3>
              <span className="font-mono text-[10px] text-slate-500">vs current</span>
            </div>
            <div className="space-y-1">
              {biggestMovers.map((st) => {
                const active = selectedStateAbbr === st.abbr;
                return (
                  <button
                    key={`move-${st.abbr}`}
                    type="button"
                    onClick={() => onSelectState(active ? null : st.abbr)}
                    className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-1 text-left text-xs transition-colors ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-800/80 bg-[#0B1018]/70 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="truncate font-medium">{st.name}</span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-400">{st.currentScore.toFixed(0)}→{st.score.toFixed(0)}</span>
                      <span
                        className={`ml-1.5 font-semibold ${
                          st.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatDelta(st.delta)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-indigo-300">
                Lowest Predicted 5
              </h3>
              <span className="font-mono text-[10px] text-slate-500">Click to zoom</span>
            </div>
            <div className="space-y-1.5">
              {lowestPredicted.map((st) => {
                const active = selectedStateAbbr === st.abbr;
                return (
                  <button
                    key={`low-${st.abbr}`}
                    type="button"
                    onClick={() => onSelectState(active ? null : st.abbr)}
                    className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/15 text-white'
                        : 'border-slate-800 bg-[#0B1018] text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: predictedBusinessColor(
                            st.score,
                            predicted.minScore,
                            predicted.maxScore,
                          ),
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium">
                        #{st.rank} {st.name}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-100">{st.score.toFixed(1)}</span>
                      <span
                        className={`ml-1.5 text-[10px] ${
                          st.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatDelta(st.delta)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
