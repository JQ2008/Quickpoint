import { useMemo } from 'react';
import { HUBS, SHIPPING_LANES } from '../data/hubs';
import {
  HubDefinition,
  HubLiveObservation,
  SignalLayer,
} from '../types/chokepoint';

interface CorridorMapProps {
  observations: Record<string, HubLiveObservation>;
  scores: Record<string, number>;
  selectedHubId: string;
  onSelectHub: (hubId: string) => void;
  activeLayers: Record<SignalLayer, boolean>;
  onToggleLayer: (layer: SignalLayer) => void;
}

const VIEW_W = 900;
const VIEW_H = 500;
const MIN_LON = -129;
const MAX_LON = -65;
const MIN_LAT = 22.5;
const MAX_LAT = 50.5;

function project(lon: number, lat: number): [number, number] {
  const x = ((lon - MIN_LON) / (MAX_LON - MIN_LON)) * VIEW_W;
  const y = ((MAX_LAT - lat) / (MAX_LAT - MIN_LAT)) * VIEW_H;
  return [x, y];
}

// Simplified clean continental US outline polygon [lon, lat]
const US_OUTLINE: [number, number][] = [
  [-124.7, 48.3], [-122.7, 48.9], [-117.0, 49.0], [-104.0, 49.0], [-95.1, 49.0],
  [-92.2, 48.0], [-89.4, 47.9], [-84.8, 46.5], [-82.5, 45.8], [-82.4, 42.9],
  [-79.0, 43.3], [-76.0, 44.1], [-74.8, 45.0], [-71.5, 45.0], [-67.0, 47.2],
  [-67.0, 44.8], [-70.1, 43.6], [-70.0, 41.9], [-71.9, 41.2], [-73.9, 40.6],
  [-74.1, 39.2], [-75.5, 38.4], [-75.9, 36.6], [-76.6, 34.7], [-79.2, 33.2],
  [-81.1, 31.6], [-80.4, 28.4], [-80.1, 25.3], [-81.3, 25.2], [-82.6, 27.6],
  [-83.8, 29.8], [-87.5, 30.3], [-89.2, 29.1], [-93.8, 29.7], [-96.8, 28.0],
  [-97.2, 25.9], [-99.4, 27.5], [-103.0, 29.0], [-106.5, 31.8], [-111.1, 31.3],
  [-114.8, 32.5], [-117.1, 32.5], [-118.4, 33.7], [-120.6, 34.5], [-122.5, 37.7],
  [-124.4, 40.5], [-124.5, 43.4], [-124.1, 46.2],
];

const LAYER_LABELS: { id: SignalLayer; label: string }[] = [
  { id: 'air', label: 'Air' },
  { id: 'road', label: 'Roads' },
  { id: 'weather', label: 'Weather' },
  { id: 'shipping', label: 'Shipping' },
];

function scoreTone(score: number): string {
  if (score >= 70) return '#F43F5E'; // critical crimson
  if (score >= 48) return '#F59E0B'; // elevated amber
  return '#06B6D4'; // nominal cyan
}

export function CorridorMap({
  observations,
  scores,
  selectedHubId,
  onSelectHub,
  activeLayers,
  onToggleLayer,
}: CorridorMapProps) {
  const landPath = useMemo(() => {
    return (
      US_OUTLINE.map(([lon, lat], idx) => {
        const [x, y] = project(lon, lat);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ') + ' Z'
    );
  }, []);

  const roadCorridors = useMemo(() => {
    const seen = new Set<string>();
    const pairs: { a: HubDefinition; b: HubDefinition }[] = [];
    for (const h of HUBS) {
      for (const nId of h.neighbors) {
        const key = [h.id, nId].sort().join('--');
        if (seen.has(key)) continue;
        seen.add(key);
        const nb = HUBS.find((item) => item.id === nId);
        if (nb) pairs.push({ a: h, b: nb });
      }
    }
    return pairs;
  }, []);

  const graticuleLons = [-120, -110, -100, -90, -80, -70];
  const graticuleLats = [25, 30, 35, 40, 45];

  return (
    <section
      aria-label="North America multimodal corridor map"
      className="flex h-full flex-col rounded-lg border border-slate-800 bg-[#0F1622]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Multimodal Corridor Map
          </h2>
          <p className="text-xs text-slate-400">
            10 hubs · Select any marker to inspect signals and forecast
          </p>
        </div>

        <div
          role="group"
          aria-label="Toggle map signal layers"
          className="flex items-center gap-1 rounded-md bg-slate-900/90 p-1"
        >
          {LAYER_LABELS.map((layer) => {
            const on = activeLayers[layer.id];
            return (
              <button
                key={layer.id}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleLayer(layer.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  on
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {layer.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative flex-1 min-h-[210px] sm:min-h-[340px] w-full overflow-hidden">
        <svg
          data-testid="corridor-map-svg"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="h-full w-full select-none"
          role="img"
          aria-label="Interactive map of US air, road, weather, and shipping chokepoints"
        >
          {/* Ocean backdrop */}
          <rect width={VIEW_W} height={VIEW_H} fill="#0B111B" />

          {/* Subtle lat/lon graticule */}
          {graticuleLons.map((lon) => {
            const [x] = project(lon, 35);
            return (
              <line
                key={`lon-${lon}`}
                x1={x}
                y1={0}
                x2={x}
                y2={VIEW_H}
                stroke="#182234"
                strokeWidth="1"
              />
            );
          })}
          {graticuleLats.map((lat) => {
            const [, y] = project(-95, lat);
            return (
              <line
                key={`lat-${lat}`}
                x1={0}
                y1={y}
                x2={VIEW_W}
                y2={y}
                stroke="#182234"
                strokeWidth="1"
              />
            );
          })}

          {/* Continental US silhouette */}
          <path
            d={landPath}
            fill="#141E2E"
            stroke="#28354A"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />

          {/* Layer: Shipping Lanes */}
          {activeLayers.shipping &&
            SHIPPING_LANES.map((lane) => {
              const d = lane.points
                .map(([lon, lat], idx) => {
                  const [x, y] = project(lon, lat);
                  return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <path
                  key={lane.id}
                  d={d}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeOpacity="0.65"
                  strokeDasharray="6 5"
                />
              );
            })}

          {/* Layer: Road & Freight Corridors */}
          {activeLayers.road &&
            roadCorridors.map(({ a, b }) => {
              const [x1, y1] = project(a.lon, a.lat);
              const [x2, y2] = project(b.lon, b.lat);
              const roadStress =
                ((observations[a.id]?.signals.road ?? a.baseRoadStress) +
                  (observations[b.id]?.signals.road ?? b.baseRoadStress)) /
                2;
              const stroke =
                roadStress >= 0.72
                  ? '#F43F5E'
                  : roadStress >= 0.56
                    ? '#F59E0B'
                    : '#475569';
              return (
                <line
                  key={`${a.id}-${b.id}`}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={roadStress >= 0.7 ? 2.2 : 1.3}
                  strokeOpacity={roadStress >= 0.7 ? 0.72 : 0.45}
                />
              );
            })}

          {/* Layer: Weather severity halos */}
          {activeLayers.weather &&
            HUBS.map((hub) => {
              const obs = observations[hub.id];
              const w = obs?.signals.weather ?? 0;
              if (w < 0.14) return null;
              const [x, y] = project(hub.lon, hub.lat);
              const r = 18 + w * 44;
              return (
                <circle
                  key={`wx-${hub.id}`}
                  cx={x}
                  cy={y}
                  r={r}
                  fill={w >= 0.5 ? '#F59E0B' : '#06B6D4'}
                  fillOpacity={Math.min(0.24, 0.08 + w * 0.2)}
                />
              );
            })}

          {/* Interactive Hub Markers */}
          {HUBS.map((hub) => {
            const [x, y] = project(hub.lon, hub.lat);
            const score = scores[hub.id] ?? 0;
            const obs = observations[hub.id];
            const isSelected = hub.id === selectedHubId;
            const color = scoreTone(score);
            const hasAirDelay =
              activeLayers.air && obs && obs.airDelay.type !== 'Normal';
            const outerR = 10 + (score / 100) * 10;
            const labelOffsetY =
              hub.id === 'sav' ? outerR + 13 : -outerR - 6;
            const scoreOffsetY =
              hub.id === 'sav' ? outerR + 24 : outerR + 12;

            return (
              <g
                key={hub.id}
                transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}
                onClick={() => onSelectHub(hub.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectHub(hub.id);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label={`${hub.name}, surge score ${score.toFixed(1)}`}
                aria-pressed={isSelected}
                className="cursor-pointer focus:outline-none"
              >
                {/* Surge radius ring */}
                <circle
                  r={outerR}
                  fill={color}
                  fillOpacity={isSelected ? 0.28 : 0.14}
                  stroke={color}
                  strokeWidth={isSelected ? 2 : 1}
                  strokeOpacity={isSelected ? 0.95 : 0.55}
                />

                {/* Air delay outer diamond outline */}
                {hasAirDelay && (
                  <rect
                    x={-11}
                    y={-11}
                    width={22}
                    height={22}
                    rx={3}
                    fill="none"
                    stroke="#F43F5E"
                    strokeWidth="1.5"
                    transform="rotate(45)"
                  />
                )}

                {/* Core marker dot */}
                <circle
                  r={isSelected ? 5.5 : 4.2}
                  fill={isSelected ? '#F8FAFC' : color}
                  stroke="#0B1018"
                  strokeWidth="1.5"
                />

                {/* Label & tabular score */}
                <text
                  y={labelOffsetY}
                  textAnchor="middle"
                  className="fill-slate-200 text-[11px] font-semibold"
                  style={{ fontFamily: 'IBM Plex Mono, monospace' }}
                >
                  {hub.airportCode}
                </text>
                <text
                  y={scoreOffsetY}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px]"
                  style={{ fontFamily: 'IBM Plex Mono, monospace' }}
                >
                  {score.toFixed(0)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact legend row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 px-4 py-2.5 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-500" aria-hidden="true" />
            Nominal (&lt;48)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
            Elevated (48–69)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
            Critical (70+)
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          Dashed blue: Shipping lanes · Diamond: Active FAA delay
        </span>
      </div>
    </section>
  );
}
