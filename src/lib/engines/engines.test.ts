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
