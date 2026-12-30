import { Play, RotateCcw } from 'lucide-react';
import { HUBS } from '../data/hubs';
import {
  ClassicalPrediction,
  ModelTrainingState,
  QuantumPrediction,
  SignalVector,
  TippingPointResult,
} from '../types/chokepoint';

interface PredictorsViewProps {
  selectedHubId: string;
  onSelectHub: (hubId: string) => void;
  signals: SignalVector;
  liveSignals: SignalVector;
  hasOverrides: boolean;
  onUpdateSignal: (key: keyof SignalVector, value: number) => void;
  onResetSignals: () => void;
  classical: ClassicalPrediction;
  quantum: QuantumPrediction;
  tipping: TippingPointResult;
  training: ModelTrainingState;
  isTraining: boolean;
  onTrainModels: () => void;
}

const MODE_NAMES = ['Air', 'Road', 'Weather', 'Shipping'];

function LineChartSvg({
  series,
  labels,
  maxY,
  height = 148,
  yUnit = '',
}: {
  series: { label: string; color: string; values: number[]; dashed?: boolean }[];
  labels: string[];
  maxY: number;
  height?: number;
  yUnit?: string;
}) {
  const width = 440;
  const padL = 36;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const denom = Math.max(1, labels.length - 1);
  const safeMax = Math.max(0.0001, maxY);

  const toX = (i: number) => padL + (i / denom) * plotW;
  const toY = (v: number) => padT + plotH - (Math.min(safeMax, Math.max(0, v)) / safeMax) * plotH;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img">
      {[0, 0.5, 1].map((t) => {
        const y = padT + plotH * (1 - t);
        const val = safeMax * t;
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1E293B" strokeWidth="1" />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              className="fill-slate-500 text-[9px]"
              style={{ fontFamily: 'IBM Plex Mono, monospace' }}
            >
              {safeMax <= 1 ? val.toFixed(2) : Math.round(val)}
              {yUnit}
            </text>
          </g>
        );
      })}
      {labels.map((lbl, i) => {
        if (labels.length > 6 && i % Math.ceil(labels.length / 5) !== 0 && i !== labels.length - 1) {
          return null;
        }
        return (
          <text
            key={`${lbl}-${i}`}
            x={toX(i)}
            y={height - 8}
            textAnchor="middle"
            className="fill-slate-500 text-[9px]"
            style={{ fontFamily: 'IBM Plex Mono, monospace' }}
          >
            {lbl}
          </text>
        );
      })}
      {series.map((s) => {
        if (s.values.length === 0) return null;
        const d = s.values
          .map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`)
          .join(' ');
        return (
          <g key={s.label}>
            <path
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeDasharray={s.dashed ? '5 4' : undefined}
            />
            {s.values.length <= 6 &&
              s.values.map((v, i) => (
                <circle key={i} cx={toX(i)} cy={toY(v)} r="3" fill={s.color} />
              ))}
          </g>
        );
      })}
    </svg>
  );
}

export function PredictorsView({
  selectedHubId,
  onSelectHub,
  signals,
  liveSignals,
  hasOverrides,
  onUpdateSignal,
  onResetSignals,
  classical,
  quantum,
  tipping,
  training,
  isTraining,
  onTrainModels,
}: PredictorsViewProps) {
  const ensemble = (classical.score + quantum.score) / 2;
  const delta = quantum.score - classical.score;
  const maxLoss = Math.max(
    0.04,
    ...training.classicalLossHistory,
    ...training.quantumLossHistory,
  );
  const lossLabels = training.classicalLossHistory.map((_, idx) => `E${idx + 1}`);
  const maxProb = Math.max(0.1, ...quantum.probabilities);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl text-balance">
            Classical NN vs. Quantum VQC Predictors
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            5-10-1 MLP &amp; simulated 4-qubit statevector circuit
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            Synthetic disruption corpus
            <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
            {training.epochs} epochs trained
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="sr-only" htmlFor="predictor-hub-select">
            Select hub
          </label>
          <select
            id="predictor-hub-select"
            value={selectedHubId}
            onChange={(e) => onSelectHub(e.target.value)}
            className="rounded-md border border-slate-700 bg-[#0F1622] px-3 py-1.5 text-xs font-medium text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
          >
            {HUBS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.code} — {h.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onTrainModels}
            disabled={isTraining}
            className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-400 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {isTraining ? 'Training...' : 'Train Models (+12 Epochs)'}
          </button>
        </div>
      </div>

      {/* Main split: What-If Controls + Prediction Stage */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left parameter column */}
        <section
          aria-label="What-if disruption simulator"
          className="rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                What-If Disruption Inputs
              </h2>
              <p className="text-xs text-slate-400">
                {hasOverrides ? 'Manual scenario active' : 'Synced to live hub signals'}
              </p>
            </div>
            <button
              type="button"
              onClick={onResetSignals}
              disabled={!hasOverrides}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </button>
          </div>

          <div className="mt-4 space-y-4">
            {(
              [
                { key: 'air', label: 'Air Cancellations & Delays', qubit: 'q0' },
                { key: 'road', label: 'Road & Freight Congestion', qubit: 'q1' },
                { key: 'weather', label: 'Weather Severity', qubit: 'q2' },
                { key: 'shipping', label: 'Shipping Lane / Port Backlog', qubit: 'q3' },
                { key: 'spillover', label: 'Neighbor Hub Spillover', qubit: 'RZ' },
              ] as const
            ).map((item) => {
              const pct = Math.round(signals[item.key] * 100);
              const livePct = Math.round(liveSignals[item.key] * 100);
              return (
                <div key={item.key}>
                  <div className="flex items-baseline justify-between text-xs">
                    <label
                      htmlFor={`slider-${item.key}`}
                      className="font-medium text-slate-200"
                    >
                      {item.label}{' '}
                      <span className="font-mono text-[10px] text-slate-500">
                        ({item.qubit})
                      </span>
                    </label>
                    <span className="font-mono text-slate-100 tabular-nums">
                      {pct}%
                    </span>
                  </div>
                  <input
                    id={`slider-${item.key}`}
                    type="range"
                    min={0}
                    max={100}
                    value={pct}
                    onChange={(e) =>
                      onUpdateSignal(item.key, Number(e.target.value) / 100)
                    }
                    className="choke-slider mt-2 w-full"
                  />
                  <div className="mt-0.5 flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                    <span>0%</span>
                    <span>Live: {livePct}%</span>
                    <span>100%</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Percolation / Tipping-Point readout */}
          <div className="mt-5 border-t border-slate-800/80 pt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-slate-300">
                Percolation Phase State
              </span>
              <span
                className={`font-mono text-xs font-semibold ${
                  tipping.phase === 'Cascading Gridlock'
                    ? 'text-rose-400'
                    : tipping.phase === 'Approaching Critical'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {tipping.phase}
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between text-xs text-slate-400">
              <span>Order param p = {tipping.orderParameter.toFixed(3)}</span>
              <span className="font-mono tabular-nums">
                Est. lead {tipping.leadTimeHours}h
              </span>
            </div>
            <div className="mt-2">
              <LineChartSvg
                height={110}
                maxY={100}
                yUnit="%"
                labels={tipping.curve.map((pt) => pt.load.toFixed(2))}
                series={[
                  {
                    label: 'Cascade Risk',
                    color: '#F59E0B',
                    values: tipping.curve.map((pt) => pt.cascadeRisk),
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* Right prediction comparison stage */}
        <div className="space-y-5 lg:col-span-8">
          {/* Head-to-head 3-metric comparison strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <div className="text-xs text-slate-400">Classical MLP (5-10-1)</div>
              <div className="mt-1 font-mono text-3xl font-semibold text-slate-100 tabular-nums">
                {classical.score.toFixed(1)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                MAE {(training.classicalMae * 100).toFixed(2)} pts · Conf {(classical.confidence * 100).toFixed(0)}%
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <div className="text-xs text-slate-400">4-Qubit VQC (Hybrid QNN)</div>
              <div className="mt-1 font-mono text-3xl font-semibold text-cyan-300 tabular-nums">
                {quantum.score.toFixed(1)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                MAE {(training.quantumMae * 100).toFixed(2)} pts · Entropy S={quantum.entanglementEntropy.toFixed(3)}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <div className="text-xs text-slate-400">Hybrid Consensus</div>
              <div className="mt-1 font-mono text-3xl font-semibold text-slate-100 tabular-nums">
                {ensemble.toFixed(1)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                VQC − MLP: {delta >= 0 ? '+' : ''}
                {delta.toFixed(1)} pts
              </div>
            </div>
          </div>

          {/* Forecast horizon + Training loss curves */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  Surge Horizon Forecast
                </h2>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-0.5 w-3 bg-slate-300" aria-hidden="true" /> MLP
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-0.5 w-3 bg-cyan-400" aria-hidden="true" /> VQC
                  </span>
                </div>
              </div>
              <div className="mt-3">
                <LineChartSvg
                  maxY={100}
                  labels={['+1h', '+6h', '+24h', '+72h']}
                  series={[
                    {
                      label: 'Classical MLP',
                      color: '#CBD5E1',
                      values: [
                        classical.horizon.h1,
                        classical.horizon.h6,
                        classical.horizon.h24,
                        classical.horizon.h72,
                      ],
                    },
                    {
                      label: 'Quantum VQC',
                      color: '#06B6D4',
                      dashed: true,
                      values: [
                        quantum.horizon.h1,
                        quantum.horizon.h6,
                        quantum.horizon.h24,
                        quantum.horizon.h72,
                      ],
                    },
                  ]}
                />
              </div>
            </section>

            <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  Training MSE Loss Curve
                </h2>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {training.lastTrainedAt
                    ? `Updated ${new Date(training.lastTrainedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                    : 'Pre-trained baseline'}
                </span>
              </div>
              <div className="mt-3">
                <LineChartSvg
                  maxY={maxLoss}
                  labels={lossLabels.length ? lossLabels : ['E1']}
                  series={[
                    {
                      label: 'Classical MSE',
                      color: '#CBD5E1',
                      values: training.classicalLossHistory,
                    },
                    {
                      label: 'Quantum VQC MSE',
                      color: '#06B6D4',
                      values: training.quantumLossHistory,
                    },
                  ]}
                />
              </div>
            </section>
          </div>

          {/* 16-state quantum probability spectrum */}
          <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                4-Qubit Statevector Probabilities (|q₃q₂q₁q₀⟩)
              </h2>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                ⟨Z⟩ = [{quantum.pauliZ.map((z) => z.toFixed(2)).join(', ')}]
              </span>
            </div>
            <div
              data-testid="quantum-spectrum"
              className="mt-4 grid grid-cols-8 gap-1.5 sm:grid-cols-16"
            >
              {quantum.probabilities.map((p, idx) => {
                const label = idx.toString(2).padStart(4, '0');
                const hPct = Math.max(3, Math.round((p / maxProb) * 100));
                return (
                  <div key={label} className="flex flex-col items-center gap-1">
                    <div className="flex h-20 w-full items-end rounded-sm bg-slate-900/90 p-0.5">
                      <div
                        className="w-full rounded-sm bg-cyan-500/85 transition-all duration-200"
                        style={{ height: `${hPct}%` }}
                        title={`|${label}⟩: ${(p * 100).toFixed(2)}%`}
                      />
                    </div>
                    <span className="font-mono text-[9px] text-slate-500 tabular-nums">
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Bottom row: Interference superposition + 4x4 entanglement matrix */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <h2 className="text-sm font-semibold text-slate-100">
                Scenario Interference Superposition
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Complex-amplitude probability density across competing disruption futures
              </p>
              <div className="mt-4 space-y-2.5">
                {quantum.interferenceScenarios.map((sc) => {
                  const pct = Math.round(sc.probability * 1000) / 10;
                  return (
                    <div key={sc.label} className="space-y-1">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-slate-200">
                          {sc.label}{' '}
                          <span className="font-mono text-[10px] text-slate-500">
                            (φ={sc.phaseRad.toFixed(2)} rad)
                          </span>
                        </span>
                        <span className="font-mono text-cyan-300 tabular-nums">
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-cyan-500 transition-all duration-200"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-lg border border-slate-800 bg-[#0F1622] p-4">
              <h2 className="text-sm font-semibold text-slate-100">
                Mode Entanglement &amp; Coupling Matrix
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Connected correlator |⟨ZᵢZⱼ⟩ − ⟨Zᵢ⟩⟨Zⱼ⟩| across encoded signal qubits
              </p>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-separate border-spacing-1 text-center font-mono text-xs tabular-nums">
                  <thead>
                    <tr>
                      <th className="w-16" />
                      {MODE_NAMES.map((name) => (
                        <th key={name} className="pb-1 text-[11px] font-medium text-slate-400">
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {quantum.couplingMatrix.map((row, i) => (
                      <tr key={MODE_NAMES[i]}>
                        <th className="pr-2 text-right text-[11px] font-medium text-slate-400">
                          {MODE_NAMES[i]}
                        </th>
                        {row.map((val, j) => {
                          const alpha = i === j ? 0.14 : Math.min(0.85, 0.08 + val * 0.9);
                          return (
                            <td
                              key={`${i}-${j}`}
                              className="rounded py-2.5 text-slate-100"
                              style={{
                                backgroundColor:
                                  i === j
                                    ? `rgba(148, 163, 184, ${alpha})`
                                    : `rgba(6, 182, 212, ${alpha})`,
                              }}
                            >
                              {val.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 text-[11px] text-slate-500">
                MLP Feature Attribution: Air {classical.attributions.air}% · Road{' '}
                {classical.attributions.road}% · Weather {classical.attributions.weather}% ·
                Shipping {classical.attributions.shipping}%
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
