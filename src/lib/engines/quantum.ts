import { QuantumPrediction, SignalVector } from '../../types/chokepoint';
import { TrainingSample } from './neural';

/**
 * 4-Qubit Variational Quantum Circuit (VQC) exact statevector simulator.
 * Qubit 0: Air cancellations
 * Qubit 1: Road congestion
 * Qubit 2: Weather severity
 * Qubit 3: Shipping lanes / port backlog
 *
 * Statevector layout: 16 basis states |q3 q2 q1 q0> stored as Float64Array pairs.
 */
export interface VqcParams {
  /** 2 layers x 4 qubits x 2 angles (RY, RZ) = 16 trainable angles */
  angles: number[];
  /** Linear readout scale & bias mapping <Z> observables -> [0, 1] surge */
  readoutWeights: [number, number, number, number];
  readoutBias: number;
}

const NUM_QUBITS = 4;
const STATE_SIZE = 1 << NUM_QUBITS; // 16

function sigmoid(x: number): number {
  const clamped = Math.max(-20, Math.min(20, x));
  return 1 / (1 + Math.exp(-clamped));
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

export function createInitialVqcParams(): VqcParams {
  return {
    angles: [
      // Layer 0 (RY, RZ for qubits 0..3): small coupling angles preserve base monotonic encoding
      0.14, 0.06, 0.11, -0.05, 0.12, 0.04, 0.13, -0.06,
      // Layer 1 (RY, RZ for qubits 0..3): gentle variational entanglement rotation
      -0.08, 0.05, 0.09, -0.04, -0.06, 0.03, 0.08, -0.05,
    ],
    readoutWeights: [-1.15, -0.92, -0.82, -0.96],
    readoutBias: 0.0,
  };
}

interface StateVector {
  re: Float64Array;
  im: Float64Array;
}

function makeZeroState(): StateVector {
  const re = new Float64Array(STATE_SIZE);
  const im = new Float64Array(STATE_SIZE);
  re[0] = 1.0;
  return { re, im };
}

function applyRy(sv: StateVector, qubit: number, theta: number): void {
  const half = theta / 2;
  const c = Math.cos(half);
  const s = Math.sin(half);
  const bit = 1 << qubit;

  for (let i = 0; i < STATE_SIZE; i++) {
    if ((i & bit) !== 0) continue;
    const j = i | bit;
    const r0 = sv.re[i];
    const i0 = sv.im[i];
    const r1 = sv.re[j];
    const i1 = sv.im[j];

    sv.re[i] = c * r0 - s * r1;
    sv.im[i] = c * i0 - s * i1;
    sv.re[j] = s * r0 + c * r1;
    sv.im[j] = s * i0 + c * i1;
  }
}

function applyRz(sv: StateVector, qubit: number, theta: number): void {
  const half = theta / 2;
  const c = Math.cos(half);
  const s = Math.sin(half);
  const bit = 1 << qubit;

  for (let i = 0; i < STATE_SIZE; i++) {
    const r = sv.re[i];
    const im = sv.im[i];
    if ((i & bit) === 0) {
      // e^{-i theta/2} = cos - i sin
      sv.re[i] = c * r + s * im;
      sv.im[i] = c * im - s * r;
    } else {
      // e^{+i theta/2} = cos + i sin
      sv.re[i] = c * r - s * im;
      sv.im[i] = c * im + s * r;
    }
  }
}

function applyCnot(sv: StateVector, control: number, target: number): void {
  const cBit = 1 << control;
  const tBit = 1 << target;
  for (let i = 0; i < STATE_SIZE; i++) {
    if ((i & cBit) !== 0 && (i & tBit) === 0) {
      const j = i | tBit;
      const tr = sv.re[i];
      const ti = sv.im[i];
      sv.re[i] = sv.re[j];
      sv.im[i] = sv.im[j];
      sv.re[j] = tr;
      sv.im[j] = ti;
    }
  }
}

/**
 * Executes the 4-qubit VQC:
 *   1. Angle encoding (RY + spillover RZ)
 *   2. Variational Layer 0 + CNOT ring (0->1->2->3->0)
 *   3. Variational Layer 1 + CNOT cross-links (0->2, 1->3)
 */
export function runVqcCircuit(params: VqcParams, signals: SignalVector): StateVector {
  const sv = makeZeroState();
  const features = [
    clamp01(signals.air),
    clamp01(signals.road),
    clamp01(signals.weather),
    clamp01(signals.shipping),
  ];
  const spillPhase = clamp01(signals.spillover) * Math.PI * 0.7;

  // Data angle encoding
  for (let q = 0; q < NUM_QUBITS; q++) {
    applyRy(sv, q, features[q] * Math.PI);
    applyRz(sv, q, (features[q] - 0.5) * spillPhase);
  }

  // Layer 0: variational rotations + nearest-neighbor ring entanglement
  for (let q = 0; q < NUM_QUBITS; q++) {
    applyRy(sv, q, params.angles[q * 2]);
    applyRz(sv, q, params.angles[q * 2 + 1]);
  }
  applyCnot(sv, 0, 1);
  applyRz(sv, 1, 0.24);
  applyCnot(sv, 0, 1);

  applyCnot(sv, 1, 2);
  applyRz(sv, 2, 0.22);
  applyCnot(sv, 1, 2);

  applyCnot(sv, 2, 3);
  applyRz(sv, 3, 0.25);
  applyCnot(sv, 2, 3);

  applyCnot(sv, 3, 0);
  applyRz(sv, 0, 0.22);
  applyCnot(sv, 3, 0);

  // Layer 1: second variational rotation block + cross-mode ZZ coupling
  for (let q = 0; q < NUM_QUBITS; q++) {
    applyRy(sv, q, params.angles[8 + q * 2]);
    applyRz(sv, q, params.angles[8 + q * 2 + 1]);
  }
  applyCnot(sv, 0, 2);
  applyRz(sv, 2, 0.18);
  applyCnot(sv, 0, 2);

  applyCnot(sv, 1, 3);
  applyRz(sv, 3, 0.18);
  applyCnot(sv, 1, 3);

  return sv;
}

export function getProbabilities(sv: StateVector): number[] {
  const probs = new Array<number>(STATE_SIZE);
  for (let i = 0; i < STATE_SIZE; i++) {
    probs[i] = sv.re[i] * sv.re[i] + sv.im[i] * sv.im[i];
  }
  return probs;
}

export function measurePauliZ(probs: number[]): [number, number, number, number] {
  const z: [number, number, number, number] = [0, 0, 0, 0];
  for (let q = 0; q < NUM_QUBITS; q++) {
    const bit = 1 << q;
    let exp = 0;
    for (let i = 0; i < STATE_SIZE; i++) {
      exp += (i & bit) === 0 ? probs[i] : -probs[i];
    }
    z[q] = exp;
  }
  return z;
}

/**
 * Computes normalized linear entanglement entropy across bipartition {Air, Road} | {Weather, Shipping}:
 *   S_L = (d/(d-1)) * (1 - Tr(rho_A^2)), where d = 4 for a 2-qubit subsystem.
 */
export function computeBipartiteEntanglement(sv: StateVector): number {
  // Subsystem A = bits 0,1 (size 4), Subsystem B = bits 2,3 (size 4)
  // rho_A[a, a'] = sum_b psi(b,a) * conj(psi(b,a'))
  let purity = 0;
  for (let a = 0; a < 4; a++) {
    for (let ap = 0; ap < 4; ap++) {
      let sumRe = 0;
      let sumIm = 0;
      for (let b = 0; b < 4; b++) {
        const idx = (b << 2) | a;
        const idxP = (b << 2) | ap;
        sumRe += sv.re[idx] * sv.re[idxP] + sv.im[idx] * sv.im[idxP];
        sumIm += sv.im[idx] * sv.re[idxP] - sv.re[idx] * sv.im[idxP];
      }
      purity += sumRe * sumRe + sumIm * sumIm;
    }
  }
  const linearEntropy = (4 / 3) * (1 - purity);
  return clamp01(linearEntropy);
}

/**
 * Computes 4x4 mode correlation/coupling strength matrix from connected correlator |<Z_i Z_j> - <Z_i><Z_j>|.
 */
function computeCouplingMatrix(
  probs: number[],
  pauliZ: [number, number, number, number],
): number[][] {
  const matrix: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < 4; j++) {
      const bitI = 1 << i;
      const bitJ = 1 << j;
      let zz = 0;
      for (let s = 0; s < STATE_SIZE; s++) {
        const signI = (s & bitI) === 0 ? 1 : -1;
        const signJ = (s & bitJ) === 0 ? 1 : -1;
        zz += signI * signJ * probs[s];
      }
      const corr = clamp01(Math.abs(zz - pauliZ[i] * pauliZ[j]));
      matrix[i][j] = Number(corr.toFixed(3));
      matrix[j][i] = Number(corr.toFixed(3));
    }
  }
  return matrix;
}

/**
 * Quantum-inspired scenario superposition with phase interference.
 * Reinforcing multimodal signals shift scenario phases toward alignment (constructive spike),
 * while contradicting signals dephase probabilities across competing futures.
 */
export function computeInterferenceScenarios(signals: SignalVector): {
  label: string;
  surgeLevel: number;
  probability: number;
  phaseRad: number;
}[] {
  const stressMean = (signals.air + signals.road + signals.weather + signals.shipping) / 4;
  const variance =
    (Math.pow(signals.air - stressMean, 2) +
      Math.pow(signals.road - stressMean, 2) +
      Math.pow(signals.weather - stressMean, 2) +
      Math.pow(signals.shipping - stressMean, 2)) /
    4;

  const scenarios = [
    {
      label: 'Baseline Flow',
      surgeLevel: 18,
      baseAmp: Math.max(0.15, 1.05 - stressMean * 1.15),
      phaseRad: (stressMean - 0.15) * Math.PI * 1.4,
    },
    {
      label: 'Weather Snap',
      surgeLevel: 44,
      baseAmp: 0.25 + signals.weather * 0.75,
      phaseRad: (signals.weather - signals.air) * Math.PI * 0.9,
    },
    {
      label: 'Air & Road Cascade',
      surgeLevel: 66,
      baseAmp: 0.22 + (signals.air * 0.52 + signals.road * 0.42),
      phaseRad: (signals.air - signals.road) * Math.PI * 0.85,
    },
    {
      label: 'Port Backlog Spill',
      surgeLevel: 79,
      baseAmp: 0.2 + (signals.shipping * 0.58 + signals.spillover * 0.38),
      phaseRad: (signals.shipping - signals.weather) * Math.PI * 0.75,
    },
    {
      label: 'Full Chokepoint Lock',
      surgeLevel: 94,
      baseAmp: 0.12 + stressMean * 0.95 * (1 - Math.min(0.6, variance * 1.8)),
      phaseRad: variance * Math.PI * 2.2,
    },
  ];

  // Add complex cross-interference from neighboring modes
  const rawWeights = scenarios.map((sc, idx) => {
    const prev = scenarios[(idx - 1 + scenarios.length) % scenarios.length];
    const re = sc.baseAmp * Math.cos(sc.phaseRad) + 0.22 * prev.baseAmp * Math.cos(prev.phaseRad);
    const im = sc.baseAmp * Math.sin(sc.phaseRad) + 0.22 * prev.baseAmp * Math.sin(prev.phaseRad);
    return Math.max(0.002, re * re + im * im);
  });

  const sum = rawWeights.reduce((acc, v) => acc + v, 0);
  return scenarios.map((sc, idx) => ({
    label: sc.label,
    surgeLevel: sc.surgeLevel,
    probability: Number((rawWeights[idx] / sum).toFixed(4)),
    phaseRad: Number(sc.phaseRad.toFixed(3)),
  }));
}

function forwardVqcOut(params: VqcParams, signals: SignalVector): {
  raw: number;
  sv: StateVector;
  probs: number[];
  pauliZ: [number, number, number, number];
} {
  const sv = runVqcCircuit(params, signals);
  const probs = getProbabilities(sv);
  const pauliZ = measurePauliZ(probs);
  let logit = params.readoutBias;
  for (let q = 0; q < NUM_QUBITS; q++) {
    logit += params.readoutWeights[q] * pauliZ[q];
  }
  return { raw: sigmoid(logit), sv, probs, pauliZ };
}

export function evaluateVqcMetrics(
  params: VqcParams,
  samples: TrainingSample[],
): { mse: number; mae: number } {
  let mse = 0;
  let mae = 0;
  for (const s of samples) {
    const pred = forwardVqcOut(params, {
      air: s.input[0],
      road: s.input[1],
      weather: s.input[2],
      shipping: s.input[3],
      spillover: s.input[4],
    }).raw;
    const err = pred - s.target;
    mse += err * err;
    mae += Math.abs(err);
  }
  const n = Math.max(1, samples.length);
  return { mse: mse / n, mae: mae / n };
}

/**
 * Trains the VQC using exact parameter-shift rule on a subset of samples per epoch
 * so browser training finishes rapidly while genuinely descending MSE loss.
 */
export function trainVqcEpochs(
  params: VqcParams,
  samples: TrainingSample[],
  epochs: number,
  learningRate = 0.085,
): { params: VqcParams; lossHistory: number[]; mae: number } {
  const next: VqcParams = {
    angles: [...params.angles],
    readoutWeights: [...params.readoutWeights] as [number, number, number, number],
    readoutBias: params.readoutBias,
  };
  const lossHistory: number[] = [];
  const batch = samples.slice(0, Math.min(20, samples.length));
  const shift = Math.PI / 2;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradAngles = new Float64Array(next.angles.length);
    const gradW = new Float64Array(4);
    let gradB = 0;

    for (const s of batch) {
      const sig: SignalVector = {
        air: s.input[0],
        road: s.input[1],
        weather: s.input[2],
        shipping: s.input[3],
        spillover: s.input[4],
      };
      const base = forwardVqcOut(next, sig);
      const dOut = (2 * (base.raw - s.target) * base.raw * (1 - base.raw)) / batch.length;

      for (let q = 0; q < 4; q++) {
        gradW[q] += dOut * base.pauliZ[q];
      }
      gradB += dOut;

      // Exact parameter-shift gradient wrt variational circuit angles
      for (let k = 0; k < next.angles.length; k++) {
        const orig = next.angles[k];
        next.angles[k] = orig + shift;
        const plusZ = measurePauliZ(getProbabilities(runVqcCircuit(next, sig)));
        next.angles[k] = orig - shift;
        const minusZ = measurePauliZ(getProbabilities(runVqcCircuit(next, sig)));
        next.angles[k] = orig;

        let dLogit = 0;
        for (let q = 0; q < 4; q++) {
          dLogit += next.readoutWeights[q] * 0.5 * (plusZ[q] - minusZ[q]);
        }
        gradAngles[k] += dOut * dLogit;
      }
    }

    for (let k = 0; k < next.angles.length; k++) {
      next.angles[k] -= learningRate * gradAngles[k];
    }
    for (let q = 0; q < 4; q++) {
      next.readoutWeights[q] -= learningRate * 1.4 * gradW[q];
    }
    next.readoutBias -= learningRate * 1.4 * gradB;

    const { mse } = evaluateVqcMetrics(next, samples);
    lossHistory.push(Number(mse.toFixed(5)));
  }

  const finalMetrics = evaluateVqcMetrics(next, samples);
  return { params: next, lossHistory, mae: finalMetrics.mae };
}

export function predictQuantum(
  params: VqcParams,
  signals: SignalVector,
): QuantumPrediction {
  const { raw, sv, probs, pauliZ } = forwardVqcOut(params, signals);
  const entanglementEntropy = computeBipartiteEntanglement(sv);
  const couplingMatrix = computeCouplingMatrix(probs, pauliZ);
  const interferenceScenarios = computeInterferenceScenarios(signals);

  // Incorporate expectation shift from interference superposition into horizon projection
  const interferenceMean =
    interferenceScenarios.reduce((sum, s) => sum + s.surgeLevel * s.probability, 0) / 100;
  const blended = clamp01(0.72 * raw + 0.28 * interferenceMean);

  return {
    score: Math.round(blended * 1000) / 10,
    raw: blended,
    pauliZ: pauliZ.map((v) => Number(v.toFixed(3))) as [number, number, number, number],
    entanglementEntropy: Number(entanglementEntropy.toFixed(3)),
    probabilities: probs.map((p) => Number(p.toFixed(4))),
    couplingMatrix,
    interferenceScenarios,
    horizon: {
      h1: Math.round(Math.min(1, blended * (1.02 + 0.1 * entanglementEntropy)) * 1000) / 10,
      h6: Math.round(Math.min(1, blended * (1.05 + 0.11 * signals.weather)) * 1000) / 10,
      h24: Math.round(Math.min(1, blended * (0.76 + 0.28 * signals.shipping + 0.08 * entanglementEntropy)) * 1000) / 10,
      h72: Math.round(Math.min(1, blended * (0.5 + 0.34 * signals.shipping)) * 1000) / 10,
    },
  };
}
