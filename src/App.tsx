import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HUBS } from './data/hubs';
import {
  appendAuditEntry,
  KeyringConfig,
  serializeChainJsonl,
  verifyAuditChainJsonl,
} from './lib/engines/audit';
import {
  buildTrainingCorpus,
  createInitialMlpWeights,
  MlpWeights,
  predictClassical,
  trainMlpEpochs,
} from './lib/engines/neural';
import {
  computeModeAdjustedScore,
  computeTippingPoint,
  solveQuboAnnealing,
} from './lib/engines/physics';
import {
  createInitialVqcParams,
  predictQuantum,
  trainVqcEpochs,
  VqcParams,
} from './lib/engines/quantum';
import {
  computePredictedStateBusiness,
  computeStateBusinessScores,
} from './lib/engines/stateBusiness';
import {
  AuditEntry,
  AuditVerifyReport,
  BusinessMode,
  ClassicalPrediction,
  ForecastHorizon,
  LiveFeedPayload,
  LiveFlightsPayload,
  LiveVesselsPayload,
  ModelTrainingState,
  QuantumPrediction,
  SignalLayer,
  SignalVector,
  TippingPointResult,
  ViewTab,
} from './types/chokepoint';
import { AuditView } from './components/AuditView';
import { OptimizerView } from './components/OptimizerView';
import { OverviewView } from './components/OverviewView';
import { PredictorsView } from './components/PredictorsView';
import { StocksView } from './components/StocksView';
import { TopBar } from './components/TopBar';

const TRAINING_CORPUS = buildTrainingCorpus(72);

function makeInitialTrainedModels(): {
  mlp: MlpWeights;
  vqc: VqcParams;
  training: ModelTrainingState;
} {
  const mlpRes = trainMlpEpochs(createInitialMlpWeights(1337), TRAINING_CORPUS, 16, 0.1);
  const vqcRes = trainVqcEpochs(createInitialVqcParams(), TRAINING_CORPUS, 16, 0.28);
  return {
    mlp: mlpRes.weights,
    vqc: vqcRes.params,
    training: {
      epochs: 16,
      classicalLossHistory: mlpRes.lossHistory,
      quantumLossHistory: vqcRes.lossHistory,
      classicalMae: mlpRes.mae,
      quantumMae: vqcRes.mae,
      lastTrainedAt: null,
    },
  };
}

const DEFAULT_SIGNAL: SignalVector = {
  air: 0.2,
  road: 0.45,
  weather: 0.2,
  shipping: 0.42,
  spillover: 0.3,
};

const INITIAL_KEYRING: KeyringConfig = {
  activeKeyId: 'k1-2026q4',
  activeSecret: 'quickpoint-demo-active-hmac-key-v1',
  previousKeys: [],
};

export default function App() {
  const [activeView, setActiveView] = useState<ViewTab>('overview');
  const [businessMode, setBusinessMode] = useState<BusinessMode>('all');
  const [selectedHubId, setSelectedHubId] = useState<string>('nyc');
  const [selectedStateAbbr, setSelectedStateAbbr] = useState<string | null>(null);
  const [activeLayers, setActiveLayers] = useState<Record<SignalLayer, boolean>>({
    heatmap: true,
    satellite: true,
    radar: true,
    air: true,
    airports: true,
    flights: true,
    boats: true,
    road: true,
    weather: true,
    shipping: true,
    capitals: true,
    cities: true,
  });
  const [forecastHorizon, setForecastHorizon] = useState<ForecastHorizon>('h6');

  // Live feed state
  const [feed, setFeed] = useState<LiveFeedPayload | null>(null);
  const [flights, setFlights] = useState<LiveFlightsPayload | null>(null);
  const [vessels, setVessels] = useState<LiveVesselsPayload | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  // What-If overrides per selected hub
  const [signalOverrides, setSignalOverrides] = useState<Partial<SignalVector> | null>(null);

  // Trained neural + quantum models
  const initialModelsRef = useRef<ReturnType<typeof makeInitialTrainedModels> | null>(null);
  if (!initialModelsRef.current) {
    initialModelsRef.current = makeInitialTrainedModels();
  }
  const [mlpWeights, setMlpWeights] = useState<MlpWeights>(initialModelsRef.current.mlp);
  const [vqcParams, setVqcParams] = useState<VqcParams>(initialModelsRef.current.vqc);
  const [training, setTraining] = useState<ModelTrainingState>(initialModelsRef.current.training);
  const [isTraining, setIsTraining] = useState<boolean>(false);

  // QUBO optimizer controls
  const [quboBudget, setQuboBudget] = useState<number>(95);
  const [quboSynergy, setQuboSynergy] = useState<number>(1.0);
  const [quboSeed, setQuboSeed] = useState<number>(4096);

  // HMAC-SHA-256 audit chain state
  const [keyring, setKeyring] = useState<KeyringConfig>(INITIAL_KEYRING);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [strictKeyed, setStrictKeyed] = useState<boolean>(true);
  const [verifyReport, setVerifyReport] = useState<AuditVerifyReport | null>(null);
  const keyRotationCounter = useRef<number>(1);
  const auditInitialized = useRef<boolean>(false);

  const activeJsonl = useMemo(
    () => serializeChainJsonl(auditEntries),
    [auditEntries],
  );

  const runVerification = useCallback(
    async (jsonlToCheck: string, ring: KeyringConfig, strict: boolean) => {
      const report = await verifyAuditChainJsonl(jsonlToCheck, {
        activeKey: { keyId: ring.activeKeyId, secret: ring.activeSecret },
        previousKeys: ring.previousKeys,
        strictKeyed: strict,
      });
      setVerifyReport(report);
    },
    [],
  );

  const [overviewAutoRefresh, setOverviewAutoRefresh] = useState<boolean>(true);
  const [overviewCountdown, setOverviewCountdown] = useState<number>(3);
  const [overviewSyncCount, setOverviewSyncCount] = useState<number>(0);

  const loadFeeds = useCallback(
    async (force = false, silent = false) => {
      if (!silent) setIsLoadingFeed(true);
      setFeedError(null);
      try {
        const res = await fetch(`/api/feeds${force ? '?force=1' : ''}`);
        if (!res.ok) {
          throw new Error(`Feed endpoint returned HTTP ${res.status}`);
        }
        const payload = (await res.json()) as LiveFeedPayload;
        setFeed(payload);

        // Append tamper-evident ingest snapshot to audit chain
        const peakEntry = HUBS.reduce((best, h) => {
          const s = payload.observations[h.id]?.signals;
          const total = s ? s.air + s.road + s.weather + s.shipping : 0;
          return total > best.total ? { id: h.id, total } : best;
        }, { id: 'nyc', total: -1 });

        setAuditEntries((prev) => {
          // Initialize asynchronously outside setState for clean crypto
          void (async () => {
            if (!auditInitialized.current) {
              auditInitialized.current = true;
              const e0 = await appendAuditEntry(
                [],
                {
                  event_type: 'ingest_snapshot',
                  hub_id: peakEntry.id,
                  summary: `Live feed sync (${payload.feedMode}, ${payload.faaDelayCount} FAA delays)`,
                  payload: {
                    feed_mode: payload.feedMode,
                    faa_delays: payload.faaDelayCount,
                    open_meteo: payload.sources.openMeteo,
                    marine: payload.sources.openMeteoMarine,
                  },
                },
                INITIAL_KEYRING,
              );
              const e1 = await appendAuditEntry(
                [e0],
                {
                  event_type: 'model_forecast',
                  hub_id: peakEntry.id,
                  summary: 'Initial hybrid MLP + 4-qubit VQC forecast batch',
                  payload: {
                    hubs: HUBS.length,
                    epochs: 16,
                    strict_keyed: true,
                  },
                },
                INITIAL_KEYRING,
              );
              const seeded = [e0, e1];
              setAuditEntries(seeded);
              await runVerification(serializeChainJsonl(seeded), INITIAL_KEYRING, true);
            } else if (force) {
              const nextEntry = await appendAuditEntry(
                prev,
                {
                  event_type: 'ingest_snapshot',
                  hub_id: peakEntry.id,
                  summary: `Manual refresh (${payload.feedMode}, ${payload.faaDelayCount} FAA delays)`,
                  payload: {
                    feed_mode: payload.feedMode,
                    faa_delays: payload.faaDelayCount,
                  },
                },
                keyring,
              );
              const updated = [...prev, nextEntry];
              setAuditEntries(updated);
              await runVerification(serializeChainJsonl(updated), keyring, strictKeyed);
            }
          })();
          return prev;
        });
        setOverviewSyncCount((c) => c + 1);
      } catch (err) {
        if (!silent) {
          setFeedError(
            err instanceof Error ? err.message : 'Unable to reach live feeds server.',
          );
        }
      } finally {
        if (!silent) setIsLoadingFeed(false);
      }
    },
    [keyring, runVerification, strictKeyed],
  );

  const loadFlights = useCallback(async (force = false) => {
    try {
      const res = await fetch(`/api/flights${force ? '?force=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as LiveFlightsPayload;
      setFlights(data);
    } catch {
      // Non-fatal: keep previous aircraft snapshot if transient failure occurs
    }
  }, []);

  const loadVessels = useCallback(async (force = false) => {
    try {
      const res = await fetch(`/api/vessels${force ? '?force=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as LiveVesselsPayload;
      setVessels(data);
    } catch {
      // Non-fatal: keep previous vessel snapshot if transient failure occurs
    }
  }, []);

  useEffect(() => {
    void loadFeeds(false);
    void loadFlights(false);
    void loadVessels(false);
    // Only fetch automatically once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Active 3-second auto-refresh on Overview (server caches safely protect upstream APIs)
  useEffect(() => {
    if (activeView !== 'overview' || !overviewAutoRefresh) return;
    const tickTimer = window.setInterval(() => {
      setOverviewCountdown((prev) => {
        if (prev <= 1) {
          void loadFeeds(false, true);
          void loadFlights(false);
          void loadVessels(false);
          return 3;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tickTimer);
  }, [activeView, overviewAutoRefresh, loadFeeds, loadFlights, loadVessels]);

  // Re-verify automatically when strictKeyed changes
  useEffect(() => {
    if (activeJsonl.trim().length > 0) {
      void runVerification(activeJsonl, keyring, strictKeyed);
    }
  }, [strictKeyed, activeJsonl, keyring, runVerification]);

  // Compute predictions across all hubs
  const { signalsMap, classicalPreds, quantumPreds, ensembleScores, modeScores, tippingPoints } =
    useMemo(() => {
      const sMap: Record<string, SignalVector> = {};
      const cMap: Record<string, ClassicalPrediction> = {};
      const qMap: Record<string, QuantumPrediction> = {};
      const eMap: Record<string, number> = {};
      const mMap: Record<string, number> = {};
      const tMap: Record<string, TippingPointResult> = {};

      for (const hub of HUBS) {
        const sig = feed?.observations[hub.id]?.signals ?? {
          ...DEFAULT_SIGNAL,
          road: hub.baseRoadStress,
          shipping: hub.baseShippingStress,
        };
        sMap[hub.id] = sig;
        const c = predictClassical(mlpWeights, sig);
        const q = predictQuantum(vqcParams, sig);
        const ens = (c.score + q.score) / 2;
        cMap[hub.id] = c;
        qMap[hub.id] = q;
        eMap[hub.id] = ens;
        mMap[hub.id] = computeModeAdjustedScore(hub, ens, sig, businessMode);
        tMap[hub.id] = computeTippingPoint(sig, q.entanglementEntropy);
      }
      return {
        signalsMap: sMap,
        classicalPreds: cMap,
        quantumPreds: qMap,
        ensembleScores: eMap,
        modeScores: mMap,
        tippingPoints: tMap,
      };
    }, [businessMode, feed, mlpWeights, vqcParams]);

  const stateBusiness = useMemo(
    () =>
      computeStateBusinessScores(
        ensembleScores,
        feed?.observations ?? {},
        feed?.regionalWeather ?? [],
        businessMode,
      ),
    [businessMode, ensembleScores, feed],
  );

  const predictedStateBusiness = useMemo(
    () =>
      computePredictedStateBusiness(
        stateBusiness,
        classicalPreds,
        quantumPreds,
        forecastHorizon,
        businessMode,
      ),
    [businessMode, classicalPreds, forecastHorizon, quantumPreds, stateBusiness],
  );

  // Selected hub live & What-If predictor calculations
  const selectedLiveSignals = signalsMap[selectedHubId] ?? DEFAULT_SIGNAL;
  const effectiveSignals: SignalVector = useMemo(
    () => ({
      ...selectedLiveSignals,
      ...(signalOverrides ?? {}),
    }),
    [selectedLiveSignals, signalOverrides],
  );
  const selectedClassical = useMemo(
    () => predictClassical(mlpWeights, effectiveSignals),
    [mlpWeights, effectiveSignals],
  );
  const selectedQuantum = useMemo(
    () => predictQuantum(vqcParams, effectiveSignals),
    [vqcParams, effectiveSignals],
  );
  const selectedTipping = useMemo(
    () => computeTippingPoint(effectiveSignals, selectedQuantum.entanglementEntropy),
    [effectiveSignals, selectedQuantum.entanglementEntropy],
  );

  // QUBO optimal allocation
  const quboSolution = useMemo(
    () =>
      solveQuboAnnealing(
        HUBS,
        ensembleScores,
        signalsMap,
        quboBudget,
        businessMode,
        quboSynergy,
        quboSeed,
      ),
    [businessMode, ensembleScores, quboBudget, quboSeed, quboSynergy, signalsMap],
  );

  const handleToggleLayer = (layer: SignalLayer) => {
    setActiveLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const handleSelectHub = (hubId: string) => {
    setSelectedHubId(hubId);
    setSignalOverrides(null);
  };

  const handleTrainModels = async () => {
    setIsTraining(true);
    // Allow React to paint training indicator before running epochs
    await new Promise((r) => setTimeout(r, 30));
    const mlpNext = trainMlpEpochs(mlpWeights, TRAINING_CORPUS, 12, 0.085);
    const vqcNext = trainVqcEpochs(vqcParams, TRAINING_CORPUS, 12, 0.24);
    setMlpWeights(mlpNext.weights);
    setVqcParams(vqcNext.params);
    setTraining((prev) => ({
      epochs: prev.epochs + 12,
      classicalLossHistory: [...prev.classicalLossHistory, ...mlpNext.lossHistory].slice(-48),
      quantumLossHistory: [...prev.quantumLossHistory, ...vqcNext.lossHistory].slice(-48),
      classicalMae: mlpNext.mae,
      quantumMae: vqcNext.mae,
      lastTrainedAt: new Date().toISOString(),
    }));
    setIsTraining(false);

    const entry = await appendAuditEntry(
      auditEntries,
      {
        event_type: 'model_retrain',
        hub_id: selectedHubId,
        summary: `Retrained MLP & VQC (+12 ep), MAE ${(mlpNext.mae * 100).toFixed(2)}% / ${(vqcNext.mae * 100).toFixed(2)}%`,
        payload: {
          mlp_mae: Number(mlpNext.mae.toFixed(4)),
          vqc_mae: Number(vqcNext.mae.toFixed(4)),
        },
      },
      keyring,
    );
    setAuditEntries((prev) => [...prev, entry]);
  };

  const handleRunAnnealing = async () => {
    const nextSeed = quboSeed + 17;
    setQuboSeed(nextSeed);
    const nextSol = solveQuboAnnealing(
      HUBS,
      ensembleScores,
      signalsMap,
      quboBudget,
      businessMode,
      quboSynergy,
      nextSeed,
    );
    const entry = await appendAuditEntry(
      auditEntries,
      {
        event_type: 'qubo_allocation',
        hub_id: nextSol.selectedIds.join(',') || 'none',
        summary: `QUBO allocation (${businessMode}, $${quboBudget}k, J=${quboSynergy.toFixed(1)}×): ${nextSol.selectedIds.length} hubs, $${nextSol.totalCost}k used`,
        payload: {
          mode: businessMode,
          budget_k: quboBudget,
          synergy_weight: Number(quboSynergy.toFixed(2)),
          selected_count: nextSol.selectedIds.length,
          total_cost_k: nextSol.totalCost,
          expected_lift: nextSol.expectedLift,
          synergy_bonus: nextSol.synergyBonus,
          final_energy: nextSol.finalEnergy,
          exact_verified: nextSol.exactVerified,
          seed: nextSeed,
        },
      },
      keyring,
    );
    setAuditEntries((prev) => [...prev, entry]);
  };

  const handleRotateKey = async () => {
    keyRotationCounter.current += 1;
    const nextKeyId = `k${keyRotationCounter.current}-2026q4`;
    const nextSecret = `quickpoint-rotated-secret-v${keyRotationCounter.current}-${Date.now().toString(36)}`;
    const nextRing: KeyringConfig = {
      activeKeyId: nextKeyId,
      activeSecret: nextSecret,
      previousKeys: [
        { keyId: keyring.activeKeyId, secret: keyring.activeSecret },
        ...keyring.previousKeys,
      ],
    };
    const entry = await appendAuditEntry(
      auditEntries,
      {
        event_type: 'key_rotation',
        hub_id: 'system',
        summary: `Rotated signing key from ${keyring.activeKeyId} to ${nextKeyId}`,
        payload: { previous_key: keyring.activeKeyId, new_key: nextKeyId },
      },
      nextRing,
    );
    const updated = [...auditEntries, entry];
    setKeyring(nextRing);
    setAuditEntries(updated);
    await runVerification(serializeChainJsonl(updated), nextRing, strictKeyed);
  };

  return (
    <div className="min-h-screen bg-[#0B1018] text-slate-100">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onRefreshLive={() => {
          setOverviewCountdown(3);
          void loadFeeds(true, false);
          void loadFlights(true);
          void loadVessels(true);
        }}
        isRefreshing={isLoadingFeed}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {activeView === 'overview' && (
          <OverviewView
            feed={feed}
            flights={flights}
            vessels={vessels}
            isLoading={isLoadingFeed}
            error={feedError}
            businessMode={businessMode}
            onChangeMode={setBusinessMode}
            forecastHorizon={forecastHorizon}
            onChangeForecastHorizon={setForecastHorizon}
            selectedHubId={selectedHubId}
            onSelectHub={handleSelectHub}
            selectedStateAbbr={selectedStateAbbr}
            onSelectState={setSelectedStateAbbr}
            stateBusiness={stateBusiness}
            predictedStateBusiness={predictedStateBusiness}
            activeLayers={activeLayers}
            onToggleLayer={handleToggleLayer}
            classicalPreds={classicalPreds}
            quantumPreds={quantumPreds}
            modeScores={modeScores}
            tippingPoints={tippingPoints}
            autoRefresh={overviewAutoRefresh}
            countdown={overviewCountdown}
            syncCount={overviewSyncCount}
            onToggleAutoRefresh={() => setOverviewAutoRefresh((v) => !v)}
            onOpenPredictors={() => setActiveView('predictors')}
          />
        )}

        {activeView === 'predictors' && (
          <PredictorsView
            selectedHubId={selectedHubId}
            onSelectHub={handleSelectHub}
            signals={effectiveSignals}
            liveSignals={selectedLiveSignals}
            hasOverrides={signalOverrides !== null}
            onUpdateSignal={(key, val) =>
              setSignalOverrides((prev) => ({ ...(prev ?? {}), [key]: val }))
            }
            onResetSignals={() => setSignalOverrides(null)}
            classical={selectedClassical}
            quantum={selectedQuantum}
            tipping={selectedTipping}
            training={training}
            isTraining={isTraining}
            onTrainModels={() => void handleTrainModels()}
          />
        )}

        {activeView === 'optimizer' && (
          <OptimizerView
            budget={quboBudget}
            onChangeBudget={setQuboBudget}
            synergyWeight={quboSynergy}
            onChangeSynergy={setQuboSynergy}
            businessMode={businessMode}
            onChangeMode={setBusinessMode}
            solution={quboSolution}
            onRunAnnealing={() => void handleRunAnnealing()}
          />
        )}

        {activeView === 'stocks' && (
          <StocksView signalsMap={signalsMap} />
        )}

        {activeView === 'audit' && (
          <AuditView
            entries={auditEntries}
            jsonlText={activeJsonl}
            keyring={keyring}
            strictKeyed={strictKeyed}
            onToggleStrictKeyed={() => setStrictKeyed((s) => !s)}
            verifyReport={verifyReport}
            onVerify={() => void runVerification(activeJsonl, keyring, strictKeyed)}
            onRotateKey={() => void handleRotateKey()}
          />
        )}
      </main>
    </div>
  );
}
