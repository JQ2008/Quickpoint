export type BusinessMode = 'all' | 'rideshare' | 'freight' | 'hospitality' | 'retail';
export type ViewTab = 'overview' | 'predictors' | 'optimizer' | 'audit';
export type SignalLayer = 'air' | 'road' | 'weather' | 'shipping';

export interface SignalVector {
  /** Normalized 0..1 air cancellation/delay disruption score */
  air: number;
  /** Normalized 0..1 road/corridor congestion score */
  road: number;
  /** Normalized 0..1 weather severity score */
  weather: number;
  /** Normalized 0..1 shipping lane / port backlog score */
  shipping: number;
  /** Normalized 0..1 neighbor spillover intensity */
  spillover: number;
}

export interface HubDefinition {
  id: string;
  code: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  /** Optional coastal/port coordinate for live marine wave telemetry */
  marineLat?: number;
  marineLon?: number;
  isPort: boolean;
  airportCode: string;
  portName?: string;
  corridorName: string;
  /** Baseline road congestion (0..1) when weather/air are calm */
  baseRoadStress: number;
  /** Baseline shipping/freight backlog (0..1) when sea state is calm */
  baseShippingStress: number;
  /** Base deployment unit cost in thousands USD for QUBO allocation */
  deployCost: number;
  /** Demand capture multiplier by business vertical */
  modeAffinity: Record<Exclude<BusinessMode, 'all'>, number>;
  /** Neighbor hub IDs that receive cascading spillover */
  neighbors: string[];
}

export interface LiveWeatherReading {
  tempC: number;
  windKmh: number;
  gustsKmh: number;
  precipMm: number;
  weatherCode: number;
  conditionLabel: string;
}

export interface LiveMarineReading {
  waveHeightM: number;
  wavePeriodS: number;
}

export interface LiveAirDelay {
  type: 'Ground Stop' | 'Ground Delay' | 'Arrival/Departure Delay' | 'Closure' | 'Normal';
  reason: string;
  avgMinutes: number;
  maxMinutes: number;
}

export interface WeatherAlert {
  id: string;
  event: string;
  severity: string;
  areaDesc: string;
  headline: string;
}

export interface HubLiveObservation {
  hubId: string;
  weather: LiveWeatherReading;
  marine: LiveMarineReading | null;
  airDelay: LiveAirDelay;
  signals: SignalVector;
  weatherSource: 'open-meteo-live' | 'baseline-model';
  marineSource: 'open-meteo-marine-live' | 'inland-freight-model' | 'baseline-model';
  airSource: 'faa-nas-live' | 'baseline-model';
  roadSource: 'corridor-physics-model';
}

export interface LiveFeedPayload {
  fetchedAt: string;
  feedMode: 'live' | 'partial' | 'fallback';
  sources: {
    openMeteo: 'ok' | 'degraded' | 'unavailable';
    openMeteoMarine: 'ok' | 'degraded' | 'unavailable';
    faaNas: 'ok' | 'degraded' | 'unavailable';
    nwsAlerts: 'ok' | 'degraded' | 'unavailable';
  };
  observations: Record<string, HubLiveObservation>;
  alerts: WeatherAlert[];
  faaDelayCount: number;
  notes: string[];
}

export interface ClassicalPrediction {
  score: number; // 0..100
  raw: number; // 0..1
  confidence: number; // 0..1
  horizon: {
    h1: number;
    h6: number;
    h24: number;
    h72: number;
  };
  attributions: {
    air: number;
    road: number;
    weather: number;
    shipping: number;
    spillover: number;
  };
}

export interface QuantumPrediction {
  score: number; // 0..100
  raw: number; // 0..1
  pauliZ: [number, number, number, number];
  entanglementEntropy: number; // 0..1 normalized bipartite entropy
  probabilities: number[]; // length 16 for |0000> .. |1111>
  couplingMatrix: number[][]; // 4x4 mode coupling strength
  interferenceScenarios: {
    label: string;
    surgeLevel: number;
    probability: number;
    phaseRad: number;
  }[];
  horizon: {
    h1: number;
    h6: number;
    h24: number;
    h72: number;
  };
}

export interface TippingPointResult {
  orderParameter: number; // 0..1 network coupling/load
  criticalThreshold: number; // typically ~0.64
  phase: 'Laminar' | 'Approaching Critical' | 'Cascading Gridlock';
  leadTimeHours: number;
  curve: { load: number; cascadeRisk: number }[];
}

export interface ModelTrainingState {
  epochs: number;
  classicalLossHistory: number[];
  quantumLossHistory: number[];
  classicalMae: number;
  quantumMae: number;
  lastTrainedAt: string | null;
}

export interface QuboSolution {
  selectedIds: string[];
  totalCost: number;
  budget: number;
  expectedLift: number;
  synergyBonus: number;
  finalEnergy: number;
  energyHistory: number[];
  allocations: {
    hubId: string;
    hubName: string;
    code: string;
    selected: boolean;
    cost: number;
    surgeScore: number;
    modeScore: number;
    synergyContribution: number;
    efficiency: number;
  }[];
}

export interface AuditEntry {
  seq: number;
  timestamp: string;
  event_type: 'ingest_snapshot' | 'model_forecast' | 'model_retrain' | 'qubo_allocation' | 'key_rotation';
  hub_id: string;
  summary: string;
  payload: Record<string, string | number | boolean>;
  alg: 'hmac-sha256' | 'sha256';
  key_id?: string;
  prev_hash: string;
  mac: string;
}

export interface KeySummaryRow {
  keyId: string;
  status: 'active' | 'retired' | '<unkeyed>';
  count: number;
}

export interface AuditVerifyReport {
  exitCode: 0 | 1 | 2 | 3 | 4;
  status: 'verified' | 'failed' | 'usage_error' | 'input_error' | 'malformed_jsonl';
  stderr: string;
  checkedEntries: number;
  strictKeyed: boolean;
  keySummary: KeySummaryRow[];
  firstFailedSeq: number | null;
}
