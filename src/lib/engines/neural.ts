import { ClassicalPrediction, SignalVector } from '../../types/chokepoint';

export interface TrainingSample {
  input: [number, number, number, number, number]; // [air, road, weather, shipping, spillover]
  target: number; // 0..1 true surge intensity
}

export interface MlpWeights {
  w1: number[][]; // 10 x 5
  b1: number[]; // 10
  w2: number[]; // 10
  b2: number;
}

const INPUT_DIM = 5;
const HIDDEN_DIM = 10;

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function sigmoid(x: number): number {
  const clamped = Math.max(-20, Math.min(20, x));
  return 1 / (1 + Math.exp(-clamped));
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/**
 * Generates a deterministic multimodal chokepoint training corpus encoding
 * compounding disruption dynamics (air x weather, shipping x road, spillover).
 */
export function buildTrainingCorpus(count = 72): TrainingSample[] {
  const rng = seededRandom(20261229);
  const samples: TrainingSample[] = [];
  for (let i = 0; i < count; i++) {
    const air = rng();
    const road = rng();
    const weather = rng();
    const shipping = rng();
    const spillover = clamp01(0.35 * air + 0.3 * road + 0.2 * shipping + 0.15 * rng());

    // Nonlinear compounding surge function: bottlenecks amplify each other
    const linear =
      0.27 * air + 0.22 * road + 0.18 * weather + 0.21 * shipping + 0.12 * spillover;
    const airWeatherSynergy = 0.26 * air * weather;
    const portRoadSynergy = 0.24 * shipping * road;
    const tripleLock = 0.16 * air * road * shipping;
    const logit = (linear + airWeatherSynergy + portRoadSynergy + tripleLock - 0.56) * 4.2;
    const noise = (rng() - 0.5) * 0.035;
    const target = clamp01(sigmoid(logit) + noise);

    samples.push({
      input: [air, road, weather, shipping, spillover],
      target,
    });
  }
  return samples;
}

export function createInitialMlpWeights(seed = 1337): MlpWeights {
  const rng = seededRandom(seed);
  const scale1 = Math.sqrt(2 / (INPUT_DIM + HIDDEN_DIM));
  const w1 = Array.from({ length: HIDDEN_DIM }, () =>
    Array.from({ length: INPUT_DIM }, () => (rng() * 2 - 1) * scale1 * 1.4),
  );
  const b1 = Array.from({ length: HIDDEN_DIM }, () => (rng() * 2 - 1) * 0.15);
  const w2 = Array.from({ length: HIDDEN_DIM }, () => (rng() * 2 - 1) * 0.55);
  return { w1, b1, w2, b2: 0.0 };
}

function forwardRaw(
  weights: MlpWeights,
  x: [number, number, number, number, number],
): { hidden: number[]; out: number } {
  const hidden = new Array<number>(HIDDEN_DIM);
  for (let h = 0; h < HIDDEN_DIM; h++) {
    let sum = weights.b1[h];
    for (let j = 0; j < INPUT_DIM; j++) {
      sum += weights.w1[h][j] * x[j];
    }
    hidden[h] = Math.tanh(sum);
  }
  let outSum = weights.b2;
  for (let h = 0; h < HIDDEN_DIM; h++) {
    outSum += weights.w2[h] * hidden[h];
  }
  return { hidden, out: sigmoid(outSum) };
}

export function evaluateMlpMetrics(
  weights: MlpWeights,
  samples: TrainingSample[],
): { mse: number; mae: number } {
  let mse = 0;
  let mae = 0;
  for (const s of samples) {
    const pred = forwardRaw(weights, s.input).out;
    const err = pred - s.target;
    mse += err * err;
    mae += Math.abs(err);
  }
  const n = Math.max(1, samples.length);
  return { mse: mse / n, mae: mae / n };
}

export function cloneMlpWeights(weights: MlpWeights): MlpWeights {
  return {
    w1: weights.w1.map((row) => [...row]),
    b1: [...weights.b1],
    w2: [...weights.w2],
    b2: weights.b2,
  };
}

/**
 * Runs SGD backpropagation epochs on the training corpus.
 */
export function trainMlpEpochs(
  weights: MlpWeights,
  samples: TrainingSample[],
  epochs: number,
  learningRate = 0.09,
): { weights: MlpWeights; lossHistory: number[]; mae: number } {
  const next = cloneMlpWeights(weights);
  const lossHistory: number[] = [];

  for (let epoch = 0; epoch < epochs; epoch++) {
    for (const s of samples) {
      const { hidden, out } = forwardRaw(next, s.input);
      // dL/dout * dout/dz for MSE loss (out - target)^2
      const dOut = 2 * (out - s.target) * out * (1 - out);

      const oldW2 = [...next.w2];
      for (let h = 0; h < HIDDEN_DIM; h++) {
        next.w2[h] -= learningRate * dOut * hidden[h];
      }
      next.b2 -= learningRate * dOut;

      for (let h = 0; h < HIDDEN_DIM; h++) {
        const dHidden = dOut * oldW2[h] * (1 - hidden[h] * hidden[h]);
        for (let j = 0; j < INPUT_DIM; j++) {
          next.w1[h][j] -= learningRate * dHidden * s.input[j];
        }
        next.b1[h] -= learningRate * dHidden;
      }
    }
    const { mse } = evaluateMlpMetrics(next, samples);
    lossHistory.push(Number(mse.toFixed(5)));
  }

  const finalMetrics = evaluateMlpMetrics(next, samples);
  return { weights: next, lossHistory, mae: finalMetrics.mae };
}

export function predictClassical(
  weights: MlpWeights,
  signals: SignalVector,
): ClassicalPrediction {
  const x: [number, number, number, number, number] = [
    clamp01(signals.air),
    clamp01(signals.road),
    clamp01(signals.weather),
    clamp01(signals.shipping),
    clamp01(signals.spillover),
  ];

  const { out } = forwardRaw(weights, x);

  // Finite-difference feature attributions anchored against calm baseline
  const baseline = forwardRaw(weights, [0.1, 0.1, 0.1, 0.1, 0.1]).out;
  const contribAir = Math.max(0, out - forwardRaw(weights, [0.1, x[1], x[2], x[3], x[4]]).out);
  const contribRoad = Math.max(0, out - forwardRaw(weights, [x[0], 0.1, x[2], x[3], x[4]]).out);
  const contribWeather = Math.max(0, out - forwardRaw(weights, [x[0], x[1], 0.1, x[3], x[4]]).out);
  const contribShipping = Math.max(0, out - forwardRaw(weights, [x[0], x[1], x[2], 0.1, x[4]]).out);
  const contribSpill = Math.max(0, out - forwardRaw(weights, [x[0], x[1], x[2], x[3], 0.1]).out);
  const totalContrib =
    contribAir + contribRoad + contribWeather + contribShipping + contribSpill || 1;

  // Horizon evolution: air/road spike fast (+1h..+6h), shipping spills over slower (+24h..+72h)
  const fastPeak = Math.min(1, out * (1.03 + 0.14 * signals.air + 0.08 * signals.road));
  const midPeak = Math.min(1, out * (1.0 + 0.12 * signals.weather + 0.1 * signals.spillover));
  const slowPeak = Math.min(
    1,
    Math.max(0.08, out * (0.72 + 0.34 * signals.shipping + 0.16 * signals.spillover)),
  );
  const tail = Math.min(
    1,
    Math.max(0.05, out * (0.48 + 0.38 * signals.shipping + 0.08 * signals.weather)),
  );

  // Confidence lowers slightly when weather variance & disagreement between modes are extreme
  const modeSpread =
    Math.max(signals.air, signals.road, signals.weather, signals.shipping) -
    Math.min(signals.air, signals.road, signals.weather, signals.shipping);
  const confidence = clamp01(0.91 - 0.18 * modeSpread - 0.1 * Math.abs(out - baseline - 0.35));

  return {
    score: Math.round(out * 1000) / 10,
    raw: out,
    confidence: Math.round(confidence * 100) / 100,
    horizon: {
      h1: Math.round(fastPeak * 1000) / 10,
      h6: Math.round(midPeak * 1000) / 10,
      h24: Math.round(slowPeak * 1000) / 10,
      h72: Math.round(tail * 1000) / 10,
    },
    attributions: {
      air: Math.round((contribAir / totalContrib) * 100),
      road: Math.round((contribRoad / totalContrib) * 100),
      weather: Math.round((contribWeather / totalContrib) * 100),
      shipping: Math.round((contribShipping / totalContrib) * 100),
      spillover: Math.round((contribSpill / totalContrib) * 100),
    },
  };
}
