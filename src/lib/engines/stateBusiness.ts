import { STATE_ABBR_BY_FIPS } from '../../data/geoData';
import { HUBS } from '../../data/hubs';
import {
  BusinessMode,
  ClassicalPrediction,
  ForecastHorizon,
  HubLiveObservation,
  PredictedStateBusiness,
  QuantumPrediction,
  RegionalWeatherPoint,
  StateBusinessScore,
} from '../../types/chokepoint';

interface StateProfile {
  name: string;
  lat: number;
  lon: number;
  /** Baseline business/logistics activity intensity (0..100) per mode */
  base: number;
  rideshare: number;
  freight: number;
  hospitality: number;
  retail: number;
}

/** Economic & multimodal corridor activity baseline for all 50 US states + DC */
export const STATE_PROFILES: Record<string, StateProfile> = {
  CA: { name: 'California', lat: 36.77, lon: -119.42, base: 92, rideshare: 95, freight: 94, hospitality: 93, retail: 96 },
  TX: { name: 'Texas', lat: 31.48, lon: -99.33, base: 86, rideshare: 84, freight: 95, hospitality: 80, retail: 89 },
  NY: { name: 'New York', lat: 42.95, lon: -75.53, base: 85, rideshare: 96, freight: 78, hospitality: 94, retail: 88 },
  FL: { name: 'Florida', lat: 28.13, lon: -81.63, base: 81, rideshare: 82, freight: 74, hospitality: 96, retail: 84 },
  IL: { name: 'Illinois', lat: 40.06, lon: -89.2, base: 74, rideshare: 76, freight: 88, hospitality: 70, retail: 74 },
  GA: { name: 'Georgia', lat: 32.64, lon: -83.44, base: 73, rideshare: 73, freight: 86, hospitality: 72, retail: 74 },
  PA: { name: 'Pennsylvania', lat: 40.87, lon: -77.79, base: 69, rideshare: 66, freight: 77, hospitality: 64, retail: 70 },
  OH: { name: 'Ohio', lat: 40.29, lon: -82.79, base: 67, rideshare: 61, freight: 81, hospitality: 56, retail: 68 },
  NJ: { name: 'New Jersey', lat: 40.14, lon: -74.66, base: 76, rideshare: 82, freight: 85, hospitality: 68, retail: 77 },
  WA: { name: 'Washington', lat: 47.38, lon: -120.45, base: 72, rideshare: 75, freight: 78, hospitality: 71, retail: 73 },
  NC: { name: 'North Carolina', lat: 35.56, lon: -79.39, base: 67, rideshare: 64, freight: 72, hospitality: 66, retail: 68 },
  VA: { name: 'Virginia', lat: 37.52, lon: -78.85, base: 66, rideshare: 68, freight: 70, hospitality: 65, retail: 66 },
  MA: { name: 'Massachusetts', lat: 42.26, lon: -71.81, base: 71, rideshare: 81, freight: 62, hospitality: 78, retail: 72 },
  MI: { name: 'Michigan', lat: 44.35, lon: -85.41, base: 61, rideshare: 58, freight: 73, hospitality: 52, retail: 62 },
  AZ: { name: 'Arizona', lat: 34.27, lon: -111.66, base: 64, rideshare: 63, freight: 66, hospitality: 72, retail: 63 },
  TN: { name: 'Tennessee', lat: 35.86, lon: -86.35, base: 65, rideshare: 62, freight: 79, hospitality: 70, retail: 64 },
  IN: { name: 'Indiana', lat: 39.89, lon: -86.28, base: 59, rideshare: 50, freight: 77, hospitality: 49, retail: 58 },
  CO: { name: 'Colorado', lat: 38.99, lon: -105.55, base: 64, rideshare: 69, freight: 60, hospitality: 76, retail: 63 },
  MD: { name: 'Maryland', lat: 39.05, lon: -76.79, base: 63, rideshare: 70, freight: 66, hospitality: 62, retail: 64 },
  MO: { name: 'Missouri', lat: 38.36, lon: -92.46, base: 58, rideshare: 54, freight: 72, hospitality: 53, retail: 57 },
  MN: { name: 'Minnesota', lat: 46.28, lon: -94.3, base: 58, rideshare: 56, freight: 64, hospitality: 51, retail: 60 },
  WI: { name: 'Wisconsin', lat: 44.62, lon: -89.99, base: 53, rideshare: 49, freight: 62, hospitality: 50, retail: 54 },
  SC: { name: 'South Carolina', lat: 33.91, lon: -80.89, base: 56, rideshare: 50, freight: 65, hospitality: 63, retail: 55 },
  LA: { name: 'Louisiana', lat: 31.07, lon: -92.0, base: 58, rideshare: 56, freight: 71, hospitality: 67, retail: 52 },
  AL: { name: 'Alabama', lat: 32.78, lon: -86.83, base: 51, rideshare: 44, freight: 62, hospitality: 46, retail: 50 },
  KY: { name: 'Kentucky', lat: 37.53, lon: -85.3, base: 53, rideshare: 45, freight: 71, hospitality: 46, retail: 49 },
  OR: { name: 'Oregon', lat: 43.93, lon: -120.56, base: 57, rideshare: 58, freight: 61, hospitality: 60, retail: 56 },
  OK: { name: 'Oklahoma', lat: 35.59, lon: -97.49, base: 50, rideshare: 45, freight: 60, hospitality: 43, retail: 48 },
  NV: { name: 'Nevada', lat: 39.33, lon: -116.63, base: 65, rideshare: 78, freight: 54, hospitality: 92, retail: 60 },
  UT: { name: 'Utah', lat: 39.31, lon: -111.67, base: 56, rideshare: 54, freight: 60, hospitality: 62, retail: 57 },
  CT: { name: 'Connecticut', lat: 41.62, lon: -72.73, base: 62, rideshare: 66, freight: 61, hospitality: 56, retail: 64 },
  DC: { name: 'District of Columbia', lat: 38.91, lon: -77.04, base: 78, rideshare: 92, freight: 48, hospitality: 88, retail: 74 },
  IA: { name: 'Iowa', lat: 42.07, lon: -93.5, base: 44, rideshare: 34, freight: 57, hospitality: 35, retail: 43 },
  AR: { name: 'Arkansas', lat: 34.89, lon: -92.44, base: 45, rideshare: 36, freight: 61, hospitality: 38, retail: 44 },
  KS: { name: 'Kansas', lat: 38.49, lon: -98.38, base: 44, rideshare: 35, freight: 58, hospitality: 34, retail: 42 },
  MS: { name: 'Mississippi', lat: 32.74, lon: -89.67, base: 41, rideshare: 33, freight: 52, hospitality: 37, retail: 39 },
  NE: { name: 'Nebraska', lat: 41.54, lon: -99.8, base: 43, rideshare: 34, freight: 58, hospitality: 34, retail: 41 },
  NM: { name: 'New Mexico', lat: 34.41, lon: -106.11, base: 43, rideshare: 37, freight: 50, hospitality: 49, retail: 41 },
  ID: { name: 'Idaho', lat: 44.35, lon: -114.61, base: 40, rideshare: 34, freight: 45, hospitality: 44, retail: 40 },
  WV: { name: 'West Virginia', lat: 38.64, lon: -80.62, base: 36, rideshare: 28, freight: 46, hospitality: 33, retail: 34 },
  NH: { name: 'New Hampshire', lat: 43.68, lon: -71.58, base: 48, rideshare: 44, freight: 43, hospitality: 54, retail: 52 },
  ME: { name: 'Maine', lat: 45.37, lon: -69.24, base: 40, rideshare: 32, freight: 39, hospitality: 53, retail: 39 },
  RI: { name: 'Rhode Island', lat: 41.68, lon: -71.56, base: 52, rideshare: 58, freight: 45, hospitality: 57, retail: 50 },
  DE: { name: 'Delaware', lat: 38.99, lon: -75.51, base: 54, rideshare: 50, freight: 59, hospitality: 49, retail: 57 },
  MT: { name: 'Montana', lat: 47.05, lon: -109.63, base: 31, rideshare: 25, freight: 36, hospitality: 41, retail: 30 },
  ND: { name: 'North Dakota', lat: 47.45, lon: -100.47, base: 30, rideshare: 22, freight: 42, hospitality: 26, retail: 28 },
  SD: { name: 'South Dakota', lat: 44.44, lon: -100.23, base: 32, rideshare: 23, freight: 39, hospitality: 36, retail: 31 },
  VT: { name: 'Vermont', lat: 44.07, lon: -72.66, base: 34, rideshare: 29, freight: 31, hospitality: 48, retail: 33 },
  WY: { name: 'Wyoming', lat: 42.99, lon: -107.55, base: 27, rideshare: 19, freight: 39, hospitality: 37, retail: 24 },
  AK: { name: 'Alaska', lat: 64.20, lon: -149.49, base: 42, rideshare: 34, freight: 64, hospitality: 49, retail: 36 },
  HI: { name: 'Hawaii', lat: 20.89, lon: -156.98, base: 56, rideshare: 62, freight: 48, hospitality: 91, retail: 54 },
};

const FIPS_BY_ABBR: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_ABBR_BY_FIPS).map(([fips, abbr]) => [abbr, fips]),
);

export const BUSINESS_COLOR_STOPS: { t: number; hex: string; label: string }[] = [
  { t: 0.0, hex: '#1D4ED8', label: 'Lowest' },
  { t: 0.25, hex: '#0891B2', label: 'Low' },
  { t: 0.5, hex: '#10B981', label: 'Moderate' },
  { t: 0.72, hex: '#F59E0B', label: 'High' },
  { t: 0.88, hex: '#F97316', label: 'Very High' },
  { t: 1.0, hex: '#EF4444', label: 'Highest' },
];

/** Distinct purple-teal-gold-coral ramp for the separate Predicted Business map */
export const PREDICTED_COLOR_STOPS: { t: number; hex: string; label: string }[] = [
  { t: 0.0, hex: '#1E3A8A', label: 'Lowest' },
  { t: 0.24, hex: '#6D28D9', label: 'Low' },
  { t: 0.5, hex: '#0D9488', label: 'Moderate' },
  { t: 0.74, hex: '#EAB308', label: 'High' },
  { t: 1.0, hex: '#F43F5E', label: 'Highest' },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

function interpolateStops(
  stops: { t: number; hex: string }[],
  score: number,
  minScore: number,
  maxScore: number,
): string {
  const span = Math.max(1, maxScore - minScore);
  const t = Math.max(0, Math.min(1, (score - minScore) / span));

  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a.t && t <= b.t) {
      const local = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const [r1, g1, b1] = hexToRgb(a.hex);
      const [r2, g2, b2] = hexToRgb(b.hex);
      return rgbToHex(r1 + (r2 - r1) * local, g1 + (g2 - g1) * local, b1 + (b2 - b1) * local);
    }
  }
  return stops[stops.length - 1].hex;
}

/** Smoothly interpolate a state's score onto the lowest (blue) -> highest (red) business ramp */
export function businessColor(score: number, minScore: number, maxScore: number): string {
  return interpolateStops(BUSINESS_COLOR_STOPS, score, minScore, maxScore);
}

/** Distinct color ramp for the separate Predicted Business choropleth */
export function predictedBusinessColor(score: number, minScore: number, maxScore: number): string {
  return interpolateStops(PREDICTED_COLOR_STOPS, score, minScore, maxScore);
}

/**
 * Shift positive longitudes (> 0) in Alaska Aleutian rings to negative western coordinates
 * so Leaflet does not draw wrap-around horizontal stripes across the world map.
 */
export function normalizeAlaskaRing(ring: number[][]): number[][] {
  return ring.map((coord) => (coord[0] > 0 ? [coord[0] - 360, coord[1]] : coord));
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function clampScore(x: number): number {
  return Math.max(0, Math.min(100, Number(x.toFixed(1))));
}

function tierForRank(rank: number, total: number): StateBusinessScore['tier'] {
  const pct = rank / Math.max(1, total);
  if (pct <= 0.18) return 'Highest';
  if (pct <= 0.45) return 'High';
  if (pct <= 0.75) return 'Moderate';
  return 'Low';
}

export function computeStateBusinessScores(
  hubEnsembleScores: Record<string, number>,
  observations: Record<string, HubLiveObservation>,
  regionalWeather: RegionalWeatherPoint[],
  activeMode: BusinessMode,
): {
  byAbbr: Record<string, StateBusinessScore>;
  ranked: StateBusinessScore[];
  minScore: number;
  maxScore: number;
} {
  const draft: Omit<StateBusinessScore, 'rank' | 'tier'>[] = [];

  for (const [abbr, prof] of Object.entries(STATE_PROFILES)) {
    const fips = FIPS_BY_ABBR[abbr] ?? '';

    // Find nearest hub & weighted spillover from all live hubs
    let nearestHub = HUBS[0];
    let nearestDist = Infinity;
    let weightedHubLift = 0;
    let weightSum = 0;

    for (const hub of HUBS) {
      const d = haversineKm(prof.lat, prof.lon, hub.lat, hub.lon);
      if (d < nearestDist) {
        nearestDist = d;
        nearestHub = hub;
      }
      const w = Math.exp(-(d * d) / (2 * 620 * 620));
      weightedHubLift += (hubEnsembleScores[hub.id] ?? 35) * w;
      weightSum += w;
    }
    const localHubScore = weightSum > 0 ? weightedHubLift / weightSum : 35;

    // Weather reading from hub observation inside state or nearest weather anchor
    const matchingWx = regionalWeather.find((w) => w.state === abbr);
    const nearestHubObs = nearestDist < 360 ? observations[nearestHub.id] : undefined;
    const weatherTempC = matchingWx?.tempC ?? nearestHubObs?.weather.tempC ?? null;
    const weatherCondition = matchingWx?.conditionLabel ?? nearestHubObs?.weather.conditionLabel ?? null;
    const weatherSeverity = matchingWx?.severity ?? nearestHubObs?.signals.weather ?? 0;

    // Blend state economic/corridor baseline with live hub surge & weather adjustment
    const hubDelta = (localHubScore - 35) * 0.34;
    const wxRideshareBoost = weatherSeverity * 7.5;
    const wxHospitalityBoost = weatherSeverity * 4.5;
    const wxFreightAdjustment = weatherSeverity * 3.8;
    const wxRetailAdjustment = -weatherSeverity * 3.2;

    const modeScores: Record<BusinessMode, number> = {
      all: clampScore(prof.base * 0.72 + localHubScore * 0.28 + hubDelta * 0.35 + weatherSeverity * 3.2),
      rideshare: clampScore(prof.rideshare * 0.7 + localHubScore * 0.3 + hubDelta * 0.4 + wxRideshareBoost),
      freight: clampScore(prof.freight * 0.74 + localHubScore * 0.26 + hubDelta * 0.32 + wxFreightAdjustment),
      hospitality: clampScore(prof.hospitality * 0.74 + localHubScore * 0.26 + hubDelta * 0.35 + wxHospitalityBoost),
      retail: clampScore(prof.retail * 0.76 + localHubScore * 0.24 + hubDelta * 0.24 + wxRetailAdjustment),
    };

    draft.push({
      abbr,
      name: prof.name,
      fips,
      score: modeScores[activeMode],
      modeScores,
      weatherTempC,
      weatherCondition,
      weatherSeverity,
      nearestHubId: nearestHub.id,
      nearestHubCode: nearestHub.airportCode,
      nearestHubName: nearestHub.name,
      nearestHubDistanceKm: Math.round(nearestDist),
      economicBase: prof.base,
    });
  }

  draft.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  const ranked: StateBusinessScore[] = draft.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    tier: tierForRank(idx + 1, draft.length),
  }));

  const byAbbr: Record<string, StateBusinessScore> = {};
  for (const row of ranked) byAbbr[row.abbr] = row;

  const minScore = ranked.length > 0 ? ranked[ranked.length - 1].score : 0;
  const maxScore = ranked.length > 0 ? ranked[0].score : 100;

  return { byAbbr, ranked, minScore, maxScore };
}

/**
 * Compute predicted business scores for all 50 states + DC at a chosen forecast horizon
 * using the trained hybrid MLP + 4-qubit VQC outputs, regional weather, and mode affinity.
 */
export function computePredictedStateBusiness(
  currentStateBusiness: { byAbbr: Record<string, StateBusinessScore> },
  classicalPreds: Record<string, ClassicalPrediction>,
  quantumPreds: Record<string, QuantumPrediction>,
  horizon: ForecastHorizon,
  activeMode: BusinessMode,
): {
  byAbbr: Record<string, PredictedStateBusiness>;
  ranked: PredictedStateBusiness[];
  minScore: number;
  maxScore: number;
} {
  const horizonWeight = horizon === 'h6' ? 0.42 : horizon === 'h24' ? 0.56 : 0.68;
  const draft: Omit<PredictedStateBusiness, 'rank' | 'tier'>[] = [];

  for (const [abbr, prof] of Object.entries(STATE_PROFILES)) {
    const cur = currentStateBusiness.byAbbr[abbr];
    const fips = FIPS_BY_ABBR[abbr] ?? '';

    let wMlp = 0;
    let wVqc = 0;
    let wSum = 0;

    for (const hub of HUBS) {
      const d = haversineKm(prof.lat, prof.lon, hub.lat, hub.lon);
      // Use a broader kernel for remote states (AK/HI) so forecasts still respond to Pacific/air-freight hubs
      const sigma = abbr === 'AK' || abbr === 'HI' ? 4200 : 780;
      const w = Math.exp(-(d * d) / (2 * sigma * sigma));
      const cH = classicalPreds[hub.id]?.horizon[horizon] ?? 35;
      const qH = quantumPreds[hub.id]?.horizon[horizon] ?? 35;
      wMlp += cH * w;
      wVqc += qH * w;
      wSum += w;
    }

    const mlpScore = Number((wSum > 0 ? wMlp / wSum : 35).toFixed(1));
    const vqcScore = Number((wSum > 0 ? wVqc / wSum : 35).toFixed(1));
    const ensembleHorizon = (mlpScore + vqcScore) / 2;

    const currentScore = cur?.score ?? prof.base;
    const modeBase = activeMode === 'all' ? prof.base : prof[activeMode];
    // Deterministic structural momentum per horizon (longer horizons amplify high-corridor states & weather)
    const corridorGrowth = ((modeBase - 50) / 50) * (horizon === 'h6' ? 1.8 : horizon === 'h24' ? 4.2 : 7.4);
    const wxMomentum = (cur?.weatherSeverity ?? 0) * (horizon === 'h6' ? 3.5 : horizon === 'h24' ? 5.2 : 2.8);
    const quantumLift = (vqcScore - mlpScore) * (horizon === 'h6' ? 0.25 : horizon === 'h24' ? 0.4 : 0.52);

    const projectedRaw =
      currentScore * (1 - horizonWeight * 0.45) +
      ensembleHorizon * (horizonWeight * 0.45) +
      corridorGrowth +
      wxMomentum +
      quantumLift;
    const score = clampScore(projectedRaw);
    const delta = Number((score - currentScore).toFixed(1));

    draft.push({
      abbr,
      name: prof.name,
      fips,
      score,
      currentScore,
      delta,
      horizon,
      mlpScore,
      vqcScore,
      weatherTempC: cur?.weatherTempC ?? null,
      weatherCondition: cur?.weatherCondition ?? null,
      nearestHubId: cur?.nearestHubId ?? HUBS[0].id,
      nearestHubCode: cur?.nearestHubCode ?? HUBS[0].airportCode,
      nearestHubName: cur?.nearestHubName ?? HUBS[0].name,
    });
  }

  draft.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  const ranked: PredictedStateBusiness[] = draft.map((row, idx) => ({
    ...row,
    rank: idx + 1,
    tier: tierForRank(idx + 1, draft.length),
  }));

  const byAbbr: Record<string, PredictedStateBusiness> = {};
  for (const row of ranked) byAbbr[row.abbr] = row;

  const minScore = ranked.length > 0 ? ranked[ranked.length - 1].score : 0;
  const maxScore = ranked.length > 0 ? ranked[0].score : 100;

  return { byAbbr, ranked, minScore, maxScore };
}
