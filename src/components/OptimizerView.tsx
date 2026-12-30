import { Play } from 'lucide-react';
import { BusinessMode, QuboSolution } from '../types/chokepoint';

interface OptimizerViewProps {
  budget: number;
  onChangeBudget: (val: number) => void;
  synergyWeight: number;
  onChangeSynergy: (val: number) => void;
  businessMode: BusinessMode;
  onChangeMode: (mode: BusinessMode) => void;
  solution: QuboSolution;
  onRunAnnealing: () => void;
}

const MODE_OPTIONS: { id: BusinessMode; label: string }[] = [
  { id: 'all', label: 'All Modes' },
  { id: 'rideshare', label: 'Rideshare' },
  { id: 'freight', label: 'Freight' },
  { id: 'hospitality', label: 'Hospitality' },
  { id: 'retail', label: 'Retail' },
];

export function OptimizerView({
  budget,
  onChangeBudget,
  synergyWeight,
  onChangeSynergy,
  businessMode,
  onChangeMode,
  solution,
  onRunAnnealing,
}: OptimizerViewProps) {
  const minE = Math.min(...solution.energyHistory);
  const maxE = Math.max(...solution.energyHistory, minE + 1);
  const span = Math.max(1, maxE - minE);
  const width = 460;
  const height = 150;
  const padL = 42;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const denom = Math.max(1, solution.energyHistory.length - 1);

  const energyPath = solution.energyHistory
    .map((e, i) => {
      const x = padL + (i / denom) * plotW;
      const y = padT + plotH - ((e - minE) / span) * plotH;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl text-balance">
            QUBO Resource Allocation Optimizer
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Simulated quantum annealing chooses which hubs to staff or deploy under budget and spillover synergy
          </p>
        </div>

        <button
          type="button"
          onClick={onRunAnnealing}
          className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          Run Annealing
        </button>
      </div>

      {/* Controls & Energy Curve */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <section className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-5">
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-medium text-slate-300">
                Target Business Vertical
              </div>
              <div
                role="group"
                aria-label="Target business vertical"
                className="flex flex-wrap gap-1 rounded-md bg-slate-900/90 p-1"
              >
                {MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={businessMode === opt.id}
                    onClick={() => onChangeMode(opt.id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      businessMode === opt.id
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between text-xs">
                <label htmlFor="qubo-budget" className="font-medium text-slate-200">
                  Deployment Budget
                </label>
                <span className="font-mono text-slate-100 tabular-nums">
                  ${budget}k
                </span>
              </div>
              <input
                id="qubo-budget"
                type="range"
                min={25}
                max={200}
                step={5}
                value={budget}
                onChange={(e) => onChangeBudget(Number(e.target.value))}
                className="choke-slider mt-2 w-full"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                <span>$25k</span>
                <span>$200k</span>
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between text-xs">
                <label htmlFor="qubo-synergy" className="font-medium text-slate-200">
                  Neighbor Spillover Coupling (J_ij)
                </label>
                <span className="font-mono text-slate-100 tabular-nums">
                  {synergyWeight.toFixed(1)}×
                </span>
              </div>
              <input
                id="qubo-synergy"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={synergyWeight}
                onChange={(e) => onChangeSynergy(Number(e.target.value))}
                className="choke-slider mt-2 w-full"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                <span>Independent (0×)</span>
                <span>Strong cascade (2.0×)</span>
              </div>
            </div>
          </div>

          <p className="mt-5 border-t border-slate-800/80 pt-3 font-mono text-[11px] text-slate-400">
            H(x) = −Σ vᵢxᵢ − Σ Jᵢⱼxᵢxⱼ + λ·max(0, cost − B)²
          </p>
        </section>

        <section className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0F1622] p-5 lg:col-span-7">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Annealing Hamiltonian Convergence
              </h2>
              <p className="text-xs text-slate-400">
                4 annealing replicas across 60 sweeps
                {solution.exactVerified
                  ? solution.annealerMatchedExact
                    ? ' · Exact optimum matched'
                    : ' · Refined to exact optimum'
                  : ''}
              </p>
            </div>
            <span className="font-mono text-xs text-cyan-300 tabular-nums">
              Ground energy {solution.finalEnergy.toFixed(1)}
            </span>
          </div>

          <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full h-auto" role="img">
            {[0, 0.5, 1].map((t) => {
              const y = padT + plotH * t;
              const val = maxE - t * span;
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
                    {val.toFixed(0)}
                  </text>
                </g>
              );
            })}
            <path d={energyPath} fill="none" stroke="#06B6D4" strokeWidth="2.2" />
            <text
              x={padL}
              y={height - 8}
              className="fill-slate-500 text-[9px]"
              style={{ fontFamily: 'IBM Plex Mono, monospace' }}
            >
              Sweep 0 (high Γ)
            </text>
            <text
              x={width - padR}
              y={height - 8}
              textAnchor="end"
              className="fill-slate-500 text-[9px]"
              style={{ fontFamily: 'IBM Plex Mono, monospace' }}
            >
              Sweep 60 (frozen)
            </text>
          </svg>

          {/* 3-metric solution summary */}
          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-800/80 pt-4 text-xs">
            <div>
              <div className="text-slate-400">Selected Hubs</div>
              <div className="mt-0.5 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                {solution.selectedIds.length} / {solution.allocations.length}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Budget Used</div>
              <div className="mt-0.5 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                ${solution.totalCost}k / ${solution.budget}k
              </div>
            </div>
            <div>
              <div className="text-slate-400">Capture + Synergy</div>
              <div className="mt-0.5 font-mono text-xl font-semibold text-cyan-300 tabular-nums">
                {(solution.expectedLift + solution.synergyBonus).toFixed(1)}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Allocation Matrix */}
      <section className="rounded-lg border border-slate-800 bg-[#0F1622]">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Optimal Hub Deployment Plan
          </h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            Synergy bonus: +{solution.synergyBonus.toFixed(1)} pts
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pl-4 pr-3 font-medium">Hub</th>
                <th className="px-3 py-2.5 font-medium">Decision (xᵢ)</th>
                <th className="px-3 py-2.5 text-right font-medium">Cost</th>
                <th className="px-3 py-2.5 text-right font-medium">Raw Surge</th>
                <th className="px-3 py-2.5 text-right font-medium">Mode Value</th>
                <th
                  className="px-3 py-2.5 text-right font-medium"
                  title="Half of each active neighbor edge bonus; column sums to headline Synergy bonus"
                >
                  Synergy Share
                </th>
                <th className="py-2.5 pl-3 pr-4 text-right font-medium">Value / $k</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {solution.allocations.map((row) => (
                <tr
                  key={row.hubId}
                  className={row.selected ? 'bg-cyan-500/8' : 'text-slate-400'}
                >
                  <td className="py-2.5 pl-4 pr-3">
                    <span className={row.selected ? 'font-medium text-slate-100' : 'text-slate-300'}>
                      {row.hubName}
                    </span>{' '}
                    <span className="font-mono text-[11px] text-slate-500">
                      {row.code}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {row.selected ? (
                      <span className="font-semibold text-cyan-300">Deploy (1)</span>
                    ) : (
                      <span className="text-slate-500">Hold (0)</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    ${row.cost}k
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.surgeScore.toFixed(1)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.modeScore.toFixed(1)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-cyan-400 tabular-nums">
                    {row.synergyContribution > 0 ? `+${row.synergyContribution.toFixed(1)}` : '0.0'}
                  </td>
                  <td className="py-2.5 pl-3 pr-4 text-right font-mono tabular-nums">
                    {row.efficiency.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
