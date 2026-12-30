import {
  BusinessMode,
  HubDefinition,
  QuboSolution,
  SignalVector,
  TippingPointResult,
} from '../../types/chokepoint';

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/**
 * Computes spillover coupling across connected hub neighbors.
 */
export function propagateSpillover(
  hubs: HubDefinition[],
  baseSignals: Record<string, SignalVector>,
): Record<string, SignalVector> {
  const result: Record<string, SignalVector> = {};
  for (const hub of hubs) {
    const own = baseSignals[hub.id];
    if (!own) continue;
    const neighborStress =
      hub.neighbors.length === 0
        ? 0
        : hub.neighbors.reduce((acc, nId) => {
            const ns = baseSignals[nId];
            if (!ns) return acc;
            return acc + (ns.air * 0.3 + ns.road * 0.25 + ns.weather * 0.2 + ns.shipping * 0.25);
          }, 0) / hub.neighbors.length;
    result[hub.id] = {
      ...own,
      spillover: clamp01(neighborStress),
    };
  }
  return result;
}

/**
 * Weights a composite surge score by target business mode.
 */
export function computeModeAdjustedScore(
  hub: HubDefinition,
  rawSurgeScore: number,
  signals: SignalVector,
  mode: BusinessMode,
): number {
  if (mode === 'all') {
    return Math.round(rawSurgeScore * 10) / 10;
  }
  const affinity = hub.modeAffinity[mode];
  const modeBias =
    mode === 'rideshare'
      ? 0.52 * signals.air + 0.32 * signals.road + 0.16 * signals.weather
      : mode === 'freight'
        ? 0.5 * signals.shipping + 0.32 * signals.road + 0.18 * signals.spillover
        : mode === 'hospitality'
          ? 0.54 * signals.air + 0.3 * signals.weather + 0.16 * signals.road
          : 0.35 * signals.road + 0.25 * signals.air + 0.2 * signals.weather + 0.2 * signals.shipping;

  const adjusted = rawSurgeScore * (0.62 + 0.38 * affinity) * (0.78 + 0.44 * modeBias);
  return Math.round(Math.min(100, adjusted) * 10) / 10;
}

/**
 * Ising / Percolation phase-transition score detecting sudden cascading gridlock.
 */
export function computeTippingPoint(
  signals: SignalVector,
  entanglementEntropy = 0.35,
): TippingPointResult {
  const criticalThreshold = 0.64;
  // Coupled order parameter amplifies when multiple modes stress simultaneously
  const rawLoad =
    0.29 * signals.air +
    0.26 * signals.road +
    0.21 * signals.weather +
    0.24 * signals.shipping;
  const couplingBoost = 0.14 * signals.spillover + 0.08 * entanglementEntropy;
  const orderParameter = clamp01(rawLoad + couplingBoost);

  const cascade = (load: number) => 1 / (1 + Math.exp(-(load - criticalThreshold) * 13.5));

  const curve = Array.from({ length: 17 }, (_, i) => {
    const load = Number((i * 0.0625).toFixed(3));
    return {
      load,
      cascadeRisk: Number((cascade(load) * 100).toFixed(1)),
    };
  });

  const phase: TippingPointResult['phase'] =
    orderParameter >= criticalThreshold
      ? 'Cascading Gridlock'
      : orderParameter >= criticalThreshold - 0.14
        ? 'Approaching Critical'
        : 'Laminar';

  const gap = Math.max(0, criticalThreshold - orderParameter);
  const leadTimeHours =
    phase === 'Cascading Gridlock'
      ? 0.5
      : Number(Math.max(1.0, Math.min(24, gap * 42)).toFixed(1));

  return {
    orderParameter: Number(orderParameter.toFixed(3)),
    criticalThreshold,
    phase,
    leadTimeHours,
    curve,
  };
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/**
 * QUBO / Simulated Quantum Annealing optimizer for deploying limited fleet,
 * crew, or inventory units across surging multimodal hubs.
 *
 * Objective to minimize:
 *   H(x) = -sum_i (value_i * x_i) - sum_{i<j} (J_ij * x_i * x_j) + penalty * max(0, cost(x) - B)^2
 */
export function solveQuboAnnealing(
  hubs: HubDefinition[],
  surgeScores: Record<string, number>,
  signals: Record<string, SignalVector>,
  budget: number,
  mode: BusinessMode,
  synergyWeight = 1.0,
  seed = 4096,
): QuboSolution {
  const n = hubs.length;
  const rng = seededRandom(seed);

  const values = hubs.map((h) => {
    const s = surgeScores[h.id] ?? 0;
    const sig = signals[h.id] ?? { air: 0, road: 0, weather: 0, shipping: 0, spillover: 0 };
    return computeModeAdjustedScore(h, s, sig, mode);
  });
  const costs = hubs.map((h) => h.deployCost);

  // Pairwise spillover synergy matrix J_ij for neighboring hubs
  const J: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (hubs[i].neighbors.includes(hubs[j].id)) {
        const syn = synergyWeight * 0.14 * (values[i] + values[j]) * 0.5;
        J[i][j] = syn;
        J[j][i] = syn;
      }
    }
  }

  const penaltyStrength = 0.85;

  const evalEnergy = (x: number[]) => {
    let linear = 0;
    let totalCost = 0;
    for (let i = 0; i < n; i++) {
      if (x[i]) {
        linear -= values[i];
        totalCost += costs[i];
      }
    }
    let quad = 0;
    for (let i = 0; i < n; i++) {
      if (!x[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (x[j]) quad -= J[i][j];
      }
    }
    const overBudget = Math.max(0, totalCost - budget);
    // Soft preference to utilize available budget efficiently without exceeding it
    const penalty = penaltyStrength * overBudget * overBudget;
    return linear + quad + penalty;
  };

  const stateCost = (x: number[]) => {
    let total = 0;
    for (let i = 0; i < n; i++) {
      if (x[i]) total += costs[i];
    }
    return total;
  };

  // Simulated Quantum Annealing with transverse-field tunneling across 4 replicas
  const replicas: number[][] = Array.from({ length: 4 }, () =>
    Array.from({ length: n }, () => (rng() > 0.65 ? 1 : 0)),
  );

  // Start strictly from the best FEASIBLE state (empty allocation is always feasible for budget >= 0)
  let bestState = new Array(n).fill(0);
  let bestEnergy = evalEnergy(bestState);
  for (const rep of replicas) {
    if (stateCost(rep) <= budget) {
      const e = evalEnergy(rep);
      if (e < bestEnergy) {
        bestEnergy = e;
        bestState = [...rep];
      }
    }
  }
  const energyHistory: number[] = [];

  const steps = 60;
  for (let step = 0; step < steps; step++) {
    const progress = step / (steps - 1);
    const temp = Math.max(0.4, 28 * Math.pow(0.015, progress));
    const gamma = Math.max(0.05, 2.4 * (1 - progress)); // transverse field schedule

    for (let r = 0; r < replicas.length; r++) {
      const state = replicas[r];
      const currentE = evalEnergy(state);

      // Single-spin flip proposal
      const flipIdx = Math.floor(rng() * n);
      state[flipIdx] = state[flipIdx] ? 0 : 1;
      const candE = evalEnergy(state);
      const dE = candE - currentE;

      // Transverse-field tunneling acceptance
      const tunnelProb = Math.min(1, Math.exp(-dE / temp) + 0.08 * Math.tanh(gamma / 2) * (dE < 18 ? 1 : 0));
      if (dE > 0 && rng() >= tunnelProb) {
        state[flipIdx] = state[flipIdx] ? 0 : 1;
      }

      // Occasional 2-hub quantum swap move to escape local minima
      if (rng() < 0.35) {
        const a = Math.floor(rng() * n);
        const b = Math.floor(rng() * n);
        if (a !== b && state[a] !== state[b]) {
          const prevSwapE = evalEnergy(state);
          const tmp = state[a];
          state[a] = state[b];
          state[b] = tmp;
          const nextSwapE = evalEnergy(state);
          if (nextSwapE > prevSwapE && rng() >= Math.exp(-(nextSwapE - prevSwapE) / temp)) {
            state[b] = state[a];
            state[a] = tmp;
          }
        }
      }

      const finalReplicaE = evalEnergy(state);
      if (finalReplicaE < bestEnergy && stateCost(state) <= budget) {
        bestEnergy = finalReplicaE;
        bestState = [...state];
      }
    }

    if (step % 2 === 0 || step === steps - 1) {
      energyHistory.push(Number(bestEnergy.toFixed(2)));
    }
  }

  // Exact feasible branch-and-bound verification for small hub networks (n <= 16)
  let exactVerified = false;
  let annealerMatchedExact = true;
  if (n <= 16) {
    exactVerified = true;
    let exactBestEnergy = evalEnergy(new Array(n).fill(0));
    let exactBestState = new Array(n).fill(0);
    const work = new Array(n).fill(0);

    const search = (idx: number, accCost: number) => {
      if (idx === n) {
        const e = evalEnergy(work);
        if (e < exactBestEnergy) {
          exactBestEnergy = e;
          exactBestState = [...work];
        }
        return;
      }
      // Branch: hold (0)
      work[idx] = 0;
      search(idx + 1, accCost);
      // Branch: deploy (1) if within budget
      const nextCost = accCost + costs[idx];
      if (nextCost <= budget) {
        work[idx] = 1;
        search(idx + 1, nextCost);
      }
      work[idx] = 0;
    };

    search(0, 0);

    if (exactBestEnergy < bestEnergy - 1e-6) {
      annealerMatchedExact = false;
      bestState = exactBestState;
      bestEnergy = exactBestEnergy;
      energyHistory[energyHistory.length - 1] = Number(bestEnergy.toFixed(2));
    }
  }

  const runningCost = stateCost(bestState);

  // Compute exact final metrics
  let expectedLift = 0;
  let synergyBonus = 0;
  for (let i = 0; i < n; i++) {
    if (!bestState[i]) continue;
    expectedLift += values[i];
    for (let j = i + 1; j < n; j++) {
      if (bestState[j]) {
        synergyBonus += J[i][j];
      }
    }
  }

  const allocations = hubs
    .map((hub, idx) => {
      // Attribute half of each active neighbor edge so the column sums to headline synergyBonus
      let synShare = 0;
      if (bestState[idx]) {
        for (let j = 0; j < n; j++) {
          if (j !== idx && bestState[j]) {
            synShare += J[idx][j] * 0.5;
          }
        }
      }
      return {
        hubId: hub.id,
        hubName: hub.name,
        code: hub.code,
        selected: bestState[idx] === 1,
        cost: costs[idx],
        surgeScore: Number((surgeScores[hub.id] ?? 0).toFixed(1)),
        modeScore: values[idx],
        synergyContribution: Number(synShare.toFixed(1)),
        efficiency: Number((values[idx] / Math.max(1, costs[idx])).toFixed(2)),
      };
    })
    .sort((a, b) => Number(b.selected) - Number(a.selected) || b.modeScore - a.modeScore);

  return {
    selectedIds: allocations.filter((a) => a.selected).map((a) => a.hubId),
    totalCost: runningCost,
    budget,
    expectedLift: Number(expectedLift.toFixed(1)),
    synergyBonus: Number(synergyBonus.toFixed(1)),
    finalEnergy: Number(evalEnergy(bestState).toFixed(2)),
    energyHistory,
    exactVerified,
    annealerMatchedExact,
    allocations,
  };
}
