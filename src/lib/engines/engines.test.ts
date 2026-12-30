import test from 'node:test';
import assert from 'node:assert/strict';
import { HUBS } from '../../data/hubs';
import {
  buildTrainingCorpus,
  createInitialMlpWeights,
  evaluateMlpMetrics,
  predictClassical,
  trainMlpEpochs,
} from './neural';
import {
  computeBipartiteEntanglement,
  computeInterferenceScenarios,
  createInitialVqcParams,
  evaluateVqcMetrics,
  getProbabilities,
  predictQuantum,
  runVqcCircuit,
  trainVqcEpochs,
} from './quantum';
import {
  computeModeAdjustedScore,
  computeTippingPoint,
  propagateSpillover,
  solveQuboAnnealing,
} from './physics';
import {
  appendAuditEntry,
  KeyringConfig,
  serializeChainJsonl,
  verifyAuditChainJsonl,
} from './audit';
import { SignalVector } from '../../types/chokepoint';

test('classical MLP trains down MSE loss and responds monotonically to disruption', () => {
  const corpus = buildTrainingCorpus(64);
  const init = createInitialMlpWeights(42);
  const before = evaluateMlpMetrics(init, corpus);
  const trained = trainMlpEpochs(init, corpus, 18, 0.1);
  const after = evaluateMlpMetrics(trained.weights, corpus);
  assert.ok(after.mse < before.mse, `expected MSE drop (${after.mse} < ${before.mse})`);

  const calm = predictClassical(trained.weights, {
    air: 0.05,
    road: 0.1,
    weather: 0.05,
    shipping: 0.08,
    spillover: 0.05,
  });
  const severe = predictClassical(trained.weights, {
    air: 0.9,
    road: 0.85,
    weather: 0.9,
    shipping: 0.88,
    spillover: 0.8,
  });
  assert.ok(severe.score > calm.score + 30, `severe (${severe.score}) should far exceed calm (${calm.score})`);
});

test('4-qubit VQC preserves unit probability norm and entanglement entropy bounds', () => {
  const params = createInitialVqcParams();
  const signals: SignalVector = {
    air: 0.68,
    road: 0.72,
    weather: 0.54,
    shipping: 0.81,
    spillover: 0.62,
  };
  const sv = runVqcCircuit(params, signals);
  const probs = getProbabilities(sv);
  const normSum = probs.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(normSum - 1) < 1e-6, `statevector norm sum should be 1, got ${normSum}`);

  const entropy = computeBipartiteEntanglement(sv);
  assert.ok(entropy >= 0 && entropy <= 1.0001, `entanglement entropy out of range: ${entropy}`);

  const scenarios = computeInterferenceScenarios(signals);
  const scenProbSum = scenarios.reduce((a, s) => a + s.probability, 0);
  assert.ok(Math.abs(scenProbSum - 1) < 1e-2, `interference probs must normalize, got ${scenProbSum}`);
});

test('4-qubit VQC parameter-shift training improves MSE loss', () => {
  const corpus = buildTrainingCorpus(32);
  const init = createInitialVqcParams();
  const before = evaluateVqcMetrics(init, corpus);
  const trained = trainVqcEpochs(init, corpus, 6, 0.14);
  const after = evaluateVqcMetrics(trained.params, corpus);
  assert.ok(after.mse <= before.mse, `expected VQC MSE not to worsen (${after.mse} <= ${before.mse})`);

  const calmPred = predictQuantum(trained.params, {
    air: 0.05,
    road: 0.1,
    weather: 0.05,
    shipping: 0.08,
    spillover: 0.05,
  });
  const severePred = predictQuantum(trained.params, {
    air: 0.9,
    road: 0.85,
    weather: 0.9,
    shipping: 0.88,
    spillover: 0.8,
  });
  assert.ok(
    severePred.score > calmPred.score + 25,
    `expected VQC severe (${severePred.score}) to exceed calm (${calmPred.score}) by >25`,
  );
  assert.equal(severePred.probabilities.length, 16);
  assert.equal(severePred.couplingMatrix.length, 4);
});

test('tipping point phase and QUBO optimizer satisfy constraints and ordering', () => {
  const low = computeTippingPoint({ air: 0.1, road: 0.2, weather: 0.1, shipping: 0.1, spillover: 0.1 });
  const high = computeTippingPoint({ air: 0.9, road: 0.85, weather: 0.8, shipping: 0.92, spillover: 0.85 });
  assert.equal(low.phase, 'Laminar');
  assert.equal(high.phase, 'Cascading Gridlock');
  assert.ok(high.orderParameter > low.orderParameter);

  const rawSignals: Record<string, SignalVector> = Object.fromEntries(
    HUBS.map((h) => [
      h.id,
      {
        air: h.id === 'nyc' || h.id === 'sfo' ? 0.85 : 0.25,
        road: h.baseRoadStress,
        weather: h.id === 'sfo' ? 0.8 : 0.2,
        shipping: h.baseShippingStress,
        spillover: 0,
      },
    ]),
  );
  const propagated = propagateSpillover(HUBS, rawSignals);
  assert.ok(propagated.lax.spillover > 0);

  const scores = Object.fromEntries(
    HUBS.map((h) => [h.id, h.id === 'nyc' || h.id === 'sfo' || h.id === 'lax' ? 88 : 34]),
  );
  const freightScore = computeModeAdjustedScore(HUBS[1], 80, propagated.lax, 'freight');
  assert.ok(freightScore > 0);

  const sol = solveQuboAnnealing(HUBS, scores, propagated, 70, 'all', 1.0, 42);
  assert.ok(sol.totalCost <= 70, `QUBO totalCost ${sol.totalCost} exceeded budget 70`);
  assert.ok(sol.selectedIds.length >= 2);
  assert.equal(sol.exactVerified, true);
  assert.equal(
    sol.finalEnergy,
    sol.energyHistory[sol.energyHistory.length - 1],
    'finalEnergy must match last point of energyHistory',
  );

  // Verify feasible init, monotonic history, exact optimality, and synergy sum across tight & wide configs
  for (const budget of [25, 50, 70, 95, 140, 200]) {
    for (const mode of ['all', 'freight', 'rideshare'] as const) {
      for (const synergy of [0, 1.0, 2.0]) {
        const res = solveQuboAnnealing(HUBS, scores, propagated, budget, mode, synergy, 4096);
        assert.ok(res.totalCost <= budget, `Budget ${budget} exceeded (${res.totalCost})`);
        assert.equal(res.exactVerified, true);
        assert.equal(res.finalEnergy, res.energyHistory[res.energyHistory.length - 1]);
        for (let i = 1; i < res.energyHistory.length; i++) {
          assert.ok(
            res.energyHistory[i] <= res.energyHistory[i - 1] + 1e-6,
            `energyHistory must be non-increasing: ${res.energyHistory[i - 1]} -> ${res.energyHistory[i]}`,
          );
        }
        const sumSynShare = res.allocations.reduce((acc, a) => acc + a.synergyContribution, 0);
        assert.ok(
          Math.abs(sumSynShare - res.synergyBonus) <= 0.25,
          `Synergy share sum (${sumSynShare}) must match synergyBonus (${res.synergyBonus})`,
        );
      }
    }
  }
});

test('HMAC-SHA-256 audit chain enforces rotation, strict-keyed, tamper, and exit codes 0-4', async () => {
  const k1: KeyringConfig = { activeKeyId: 'k1-2026q3', activeSecret: 'secret-alpha-111', previousKeys: [] };
  const e0 = await appendAuditEntry(
    [],
    {
      event_type: 'ingest_snapshot',
      hub_id: 'nyc',
      summary: 'Live Open-Meteo & FAA ingest',
      payload: { air: 0.42, weather: 0.31, shipping: 0.52 },
      timestamp: '2026-12-29T16:00:00Z',
    },
    k1,
  );

  // Rotate to k2 while keeping k1 in previousKeys
  const k2: KeyringConfig = {
    activeKeyId: 'k2-2026q4',
    activeSecret: 'secret-beta-222',
    previousKeys: [{ keyId: 'k1-2026q3', secret: 'secret-alpha-111' }],
  };
  const e1 = await appendAuditEntry(
    [e0],
    {
      event_type: 'model_forecast',
      hub_id: 'sfo',
      summary: 'VQC forecast recorded',
      payload: { score: 78.4, mode: 'all' },
      timestamp: '2026-12-29T16:05:00Z',
    },
    k2,
  );

  const jsonl = serializeChainJsonl([e0, e1]);

  // Valid rotation passes with exit code 0 and active+retired summary
  const ok = await verifyAuditChainJsonl(jsonl, {
    activeKey: { keyId: k2.activeKeyId, secret: k2.activeSecret },
    previousKeys: k2.previousKeys,
    strictKeyed: true,
  });
  assert.equal(ok.exitCode, 0);
  assert.equal(ok.keySummary.length, 2);
  assert.equal(ok.keySummary.find((r) => r.keyId === 'k1-2026q3')?.status, 'retired');
  assert.equal(ok.keySummary.find((r) => r.keyId === 'k2-2026q4')?.status, 'active');

  // Missing retired key fails closed (exit 1)
  const missingOld = await verifyAuditChainJsonl(jsonl, {
    activeKey: { keyId: k2.activeKeyId, secret: k2.activeSecret },
    previousKeys: [],
    strictKeyed: true,
  });
  assert.equal(missingOld.exitCode, 1);

  // Tampered payload fails (exit 1)
  const tampered = JSON.parse(JSON.stringify([e0, e1]));
  tampered[1].payload.score = 12.1;
  const tamperRes = await verifyAuditChainJsonl(serializeChainJsonl(tampered), {
    activeKey: { keyId: k2.activeKeyId, secret: k2.activeSecret },
    previousKeys: k2.previousKeys,
    strictKeyed: true,
  });
  assert.equal(tamperRes.exitCode, 1);

  // Unkeyed entry rejected under --strict-keyed (exit 1), allowed when not strict (exit 0)
  const e2Unkeyed = await appendAuditEntry(
    [e0, e1],
    {
      event_type: 'ingest_snapshot',
      hub_id: 'ord',
      summary: 'Unkeyed legacy entry',
      payload: { air: 0.2 },
      unkeyed: true,
    },
    k2,
  );
  const mixedJsonl = serializeChainJsonl([e0, e1, e2Unkeyed]);
  const strictFail = await verifyAuditChainJsonl(mixedJsonl, {
    activeKey: { keyId: k2.activeKeyId, secret: k2.activeSecret },
    previousKeys: k2.previousKeys,
    strictKeyed: true,
  });
  assert.equal(strictFail.exitCode, 1);

  const nonStrictOk = await verifyAuditChainJsonl(mixedJsonl, {
    activeKey: { keyId: k2.activeKeyId, secret: k2.activeSecret },
    previousKeys: k2.previousKeys,
    strictKeyed: false,
  });
  assert.equal(nonStrictOk.exitCode, 0);

  // Empty input -> exit 3, malformed JSONL -> exit 4
  assert.equal(
    (await verifyAuditChainJsonl('   ', { strictKeyed: false })).exitCode,
    3,
  );
  assert.equal(
    (await verifyAuditChainJsonl('{"seq":0, broken', { strictKeyed: false })).exitCode,
    4,
  );
});

test('stateBusiness scores all 50 states + DC (incl. AK & HI), ranks descending, and reacts to live surge', async () => {
  const { businessColor, computeStateBusinessScores, normalizeAlaskaRing } = await import('./stateBusiness');

  const calmScores: Record<string, number> = Object.fromEntries(HUBS.map((h) => [h.id, 25]));
  const baseline = computeStateBusinessScores(calmScores, {}, [], 'all');

  assert.equal(baseline.ranked.length, 51);
  assert.ok(baseline.byAbbr.AK, 'expected Alaska (AK) in stateBusiness');
  assert.ok(baseline.byAbbr.HI, 'expected Hawaii (HI) in stateBusiness');
  for (let i = 0; i < baseline.ranked.length; i += 1) {
    assert.equal(baseline.ranked[i].rank, i + 1);
    if (i > 0) {
      assert.ok(baseline.ranked[i - 1].score >= baseline.ranked[i].score);
    }
  }
  assert.ok(baseline.byAbbr.CA.score > baseline.byAbbr.WY.score);
  assert.ok(baseline.byAbbr.TX.score > baseline.byAbbr.MT.score);

  const surgeScores: Record<string, number> = {
    ...calmScores,
    sfo: 94,
    lax: 92,
  };
  const surged = computeStateBusinessScores(surgeScores, {}, [], 'all');
  assert.ok(
    surged.byAbbr.CA.score > baseline.byAbbr.CA.score + 8,
    `expected CA surge lift (${surged.byAbbr.CA.score} vs ${baseline.byAbbr.CA.score})`,
  );

  const lowHex = businessColor(baseline.minScore, baseline.minScore, baseline.maxScore);
  const highHex = businessColor(baseline.maxScore, baseline.minScore, baseline.maxScore);
  assert.match(lowHex, /^#[0-9a-f]{6}$/i);
  assert.match(highHex, /^#[0-9a-f]{6}$/i);
  assert.notEqual(lowHex, highHex);

  // Alaska Aleutian antimeridian normalization prevents horizontal world-spanning stripes
  const normalized = normalizeAlaskaRing([
    [-178.5, 51.8],
    [179.2, 51.9],
    [172.5, 52.9],
  ]);
  assert.deepEqual(normalized, [
    [-178.5, 51.8],
    [-180.8, 51.9],
    [-187.5, 52.9],
  ]);
});

test('computePredictedStateBusiness forecasts all 51 jurisdictions across h6/h24/h72 horizons', async () => {
  const {
    computePredictedStateBusiness,
    computeStateBusinessScores,
    predictedBusinessColor,
  } = await import('./stateBusiness');

  const calmScores: Record<string, number> = Object.fromEntries(HUBS.map((h) => [h.id, 30]));
  const current = computeStateBusinessScores(calmScores, {}, [], 'all');
  const mlp = trainMlpEpochs(createInitialMlpWeights(7), buildTrainingCorpus(32), 6, 0.1).weights;
  const vqc = createInitialVqcParams();

  const classicalPreds = Object.fromEntries(
    HUBS.map((h) => [
      h.id,
      predictClassical(mlp, { air: 0.45, road: h.baseRoadStress, weather: 0.35, shipping: h.baseShippingStress, spillover: 0.4 }),
    ]),
  );
  const quantumPreds = Object.fromEntries(
    HUBS.map((h) => [
      h.id,
      predictQuantum(vqc, { air: 0.45, road: h.baseRoadStress, weather: 0.35, shipping: h.baseShippingStress, spillover: 0.4 }),
    ]),
  );

  for (const horizon of ['h6', 'h24', 'h72'] as const) {
    const res = computePredictedStateBusiness(current, classicalPreds, quantumPreds, horizon, 'all');
    assert.equal(res.ranked.length, 51);
    assert.ok(res.byAbbr.AK);
    assert.ok(res.byAbbr.HI);
    for (let i = 0; i < res.ranked.length; i += 1) {
      assert.equal(res.ranked[i].rank, i + 1);
      assert.equal(res.ranked[i].horizon, horizon);
      if (i > 0) {
        assert.ok(res.ranked[i - 1].score >= res.ranked[i].score);
      }
      const expectedDelta = Number((res.ranked[i].score - res.ranked[i].currentScore).toFixed(1));
      assert.equal(res.ranked[i].delta, expectedDelta);
    }
    const lowHex = predictedBusinessColor(res.minScore, res.minScore, res.maxScore);
    const highHex = predictedBusinessColor(res.maxScore, res.minScore, res.maxScore);
    assert.match(lowHex, /^#[0-9a-f]{6}$/i);
    assert.match(highHex, /^#[0-9a-f]{6}$/i);
    assert.notEqual(lowHex, highHex);
  }
});

test('vessels engine classifies AIS codes, parses Open Waters GeoJSON, and samples evenly across regions', async () => {
  const { classifyAisVesselType, parseOpenWatersFeatures, sampleVesselsEvenly } = await import('./vessels');

  assert.equal(classifyAisVesselType(70).category, 'cargo');
  assert.equal(classifyAisVesselType(82).category, 'tanker');
  assert.equal(classifyAisVesselType(60).category, 'passenger');
  assert.equal(classifyAisVesselType(31).category, 'tug');
  assert.equal(classifyAisVesselType(30).category, 'fishing');
  assert.equal(classifyAisVesselType(37).category, 'sailing');

  const parsed = parseOpenWatersFeatures(
    [
      {
        geometry: { type: 'Point', coordinates: [-149.9, 61.22] },
        properties: { mmsi: 367000111, name: 'ALASKA STAR', type: 70, sog: 12.4, cog: 375, length: 185, destination: 'ANCHORAGE' },
      },
      {
        geometry: { type: 'Point', coordinates: [999, 21.3] },
        properties: { mmsi: 999999999 },
      },
      {
        geometry: { type: 'Point', coordinates: [-157.87, 21.31] },
        properties: { mmsi: 367000222, name: 'MAUI EXPRESS', type: 60, sog: 18.2, cog: -15, length: 92 },
      },
    ],
    'Anchorage / Alaska',
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].category, 'cargo');
  assert.equal(parsed[0].headingDeg, 15);
  assert.equal(parsed[1].headingDeg, 345);

  const synthetic = [
    ...Array.from({ length: 10 }, (_, i) => ({
      ...parsed[0],
      mmsi: `ak-${i}`,
      region: 'Anchorage / Alaska',
      speedKt: i,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      ...parsed[1],
      mmsi: `hi-${i}`,
      region: 'Honolulu / Hawaii',
      speedKt: i + 1,
    })),
  ];
  const sampled = sampleVesselsEvenly(synthetic, 6);
  assert.equal(sampled.length, 6);
  assert.equal(sampled.filter((v) => v.region === 'Anchorage / Alaska').length, 3);
  assert.equal(sampled.filter((v) => v.region === 'Honolulu / Hawaii').length, 3);
});

test('stocks engine parses Yahoo chart JSON and classifies rise/fall momentum with disruption sensitivity', async () => {
  const { averageDisruptionSignals, computeStockPrediction, parseYahooChart, TRACKED_STOCKS } =
    await import('./stocks');

  const dalDef = TRACKED_STOCKS.find((s) => s.symbol === 'DAL')!;
  const risingQuote = parseYahooChart(dalDef, {
    chart: {
      result: [
        {
          meta: {
            symbol: 'DAL',
            regularMarketPrice: 86.4,
            previousClose: 83.2,
            regularMarketDayHigh: 86.6,
            regularMarketDayLow: 83.1,
            regularMarketVolume: 2450000,
            regularMarketTime: 1798641000,
            currency: 'USD',
          },
          indicators: {
            quote: [{ close: [81.0, 81.8, 82.5, 83.2, 84.1, 84.9, 85.7, 86.4] }],
          },
        },
      ],
    },
  });
  assert.ok(risingQuote);
  assert.equal(risingQuote.symbol, 'DAL');
  assert.ok(risingQuote.changePct > 3);

  const calmDisruption = averageDisruptionSignals({
    nyc: { air: 0.1, road: 0.25, weather: 0.1, shipping: 0.2, spillover: 0.1 },
  });
  const risePred = computeStockPrediction(risingQuote, calmDisruption);
  assert.equal(risePred.signal, 'RISE');
  assert.ok(risePred.expectedReturnPct > 0);
  assert.ok(risePred.confidence >= 42 && risePred.confidence <= 95);

  const fallingQuote = {
    ...risingQuote,
    price: 79.1,
    change: -4.1,
    changePct: -4.93,
    dayHigh: 84.0,
    dayLow: 79.0,
    sparkline: [85.0, 84.4, 83.5, 82.8, 81.9, 80.7, 79.8, 79.1],
  };
  const severeDisruption = averageDisruptionSignals({
    nyc: { air: 0.9, road: 0.85, weather: 0.85, shipping: 0.8, spillover: 0.7 },
  });
  const fallPred = computeStockPrediction(fallingQuote, severeDisruption);
  assert.equal(fallPred.signal, 'FALL');
  assert.ok(fallPred.expectedReturnPct < 0);
  assert.ok(fallPred.disruptionImpact < 0, 'airlines should see negative impact under severe air/weather delays');

  assert.equal(parseYahooChart(dalDef, {}), null);
});



