import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WEATHER_ANCHORS } from './src/data/geoData';
import { HUBS } from './src/data/hubs';
import {
  appendAuditEntry,
  KeyringConfig,
  serializeChainJsonl,
  verifyAuditChainJsonl,
} from './src/lib/engines/audit';
import { propagateSpillover } from './src/lib/engines/physics';
import {
  parseYahooChart,
  TRACKED_STOCKS,
  YahooChartResponse,
} from './src/lib/engines/stocks';
import {
  OpenWatersFeature,
  parseOpenWatersFeatures,
  sampleVesselsEvenly,
} from './src/lib/engines/vessels';
import {
  AuditEntry,
  HubLiveObservation,
  LiveAircraft,
  LiveAirDelay,
  LiveFeedPayload,
  LiveFlightsPayload,
  LiveMarineReading,
  LiveStocksPayload,
  LiveVessel,
  LiveVesselsPayload,
  LiveWeatherReading,
  RegionalWeatherPoint,
  SignalVector,
  StockQuote,
  WeatherAlert,
} from './src/types/chokepoint';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const APP_VERSION = '0.6.0';
const STARTED_AT = Date.now();
const CACHE_TTL_MS = 120_000;
const FLIGHTS_CACHE_TTL_MS = 25_000;
const VESSELS_CACHE_TTL_MS = 120_000;
const STOCKS_CACHE_TTL_MS = 2_500;
const STOCK_HISTORY_TTL_MS = 120_000;
const FORCE_COOLDOWN_MS = 10_000;
const READ_RATE_LIMIT_PER_MIN = 120;
const WRITE_RATE_LIMIT_PER_MIN = 30;
const MAX_AUDIT_JSONL_BYTES = 256_000;
const ALLOWED_CLIENT_AUDIT_EVENTS = new Set<AuditEntry['event_type']>([
  'ingest_snapshot',
  'model_forecast',
  'model_retrain',
  'qubo_allocation',
]);

// Server-only HMAC keyring (never sent to the browser, never hardcoded)
const AUDIT_DATA_DIR = path.resolve(__dirname, 'data');
const AUDIT_LOG_PATH = path.resolve(AUDIT_DATA_DIR, 'audit.jsonl');
const hasEnvAuditKey = Boolean(process.env.AUDIT_HMAC_KEY && process.env.AUDIT_HMAC_KEY.trim().length > 0);
const auditKeySource: 'env' | 'ephemeral' = hasEnvAuditKey ? 'env' : 'ephemeral';
let auditRotationCounter = 1;
let auditStorageMode: 'file' | 'memory' = 'file';
let auditKeyring: KeyringConfig = {
  activeKeyId: hasEnvAuditKey ? 'k1-env' : 'k1-runtime',
  activeSecret: hasEnvAuditKey
    ? process.env.AUDIT_HMAC_KEY!.trim()
    : crypto.randomBytes(32).toString('hex'),
  previousKeys: [],
};
let auditEntries: AuditEntry[] = [];
let auditWriteQueue: Promise<unknown> = Promise.resolve();

function isSafeAuditPath(target: string): boolean {
  return target.startsWith(AUDIT_DATA_DIR + path.sep);
}

function persistAuditAppend(entry: AuditEntry): void {
  if (!isSafeAuditPath(AUDIT_LOG_PATH)) return;
  try {
    fs.mkdirSync(AUDIT_DATA_DIR, { recursive: true });
    fs.appendFileSync(AUDIT_LOG_PATH, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
    auditStorageMode = 'file';
  } catch {
    auditStorageMode = 'memory';
  }
}

function persistAuditReset(): void {
  if (!isSafeAuditPath(AUDIT_LOG_PATH)) return;
  try {
    fs.mkdirSync(AUDIT_DATA_DIR, { recursive: true });
    fs.writeFileSync(AUDIT_LOG_PATH, '', { encoding: 'utf8', mode: 0o600 });
    auditStorageMode = 'file';
  } catch {
    auditStorageMode = 'memory';
  }
}

async function initServerAuditStore(): Promise<void> {
  if (!isSafeAuditPath(AUDIT_LOG_PATH)) {
    auditStorageMode = 'memory';
    return;
  }
  try {
    if (fs.existsSync(AUDIT_LOG_PATH)) {
      const raw = fs.readFileSync(AUDIT_LOG_PATH, 'utf8');
      if (raw.trim().length > 0) {
        const report = await verifyAuditChainJsonl(raw, {
          activeKey: { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
          previousKeys: auditKeyring.previousKeys,
          strictKeyed: true,
        });
        if (report.exitCode === 0) {
          auditEntries = raw
            .split(/\r?\n/)
            .filter((l) => l.trim().length > 0)
            .map((l) => JSON.parse(l) as AuditEntry);
          return;
        }
        // Only reset unverified prior ephemeral session logs; never silently wipe env-keyed production logs
        if (auditKeySource === 'ephemeral') {
          persistAuditReset();
          auditEntries = [];
          return;
        }
        auditEntries = raw
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => {
            try {
              return JSON.parse(l) as AuditEntry;
            } catch {
              return null;
            }
          })
          .filter((x): x is AuditEntry => x !== null);
        return;
      }
    } else {
      persistAuditReset();
    }
  } catch {
    auditStorageMode = 'memory';
  }
}

function enqueueAuditMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = auditWriteQueue.then(fn, fn);
  auditWriteQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function sanitizeAuditPayload(raw: unknown): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 16);
  for (const [k, v] of entries) {
    const safeKey = k.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    if (!safeKey) continue;
    if (typeof v === 'boolean') {
      clean[safeKey] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      clean[safeKey] = v;
    } else if (typeof v === 'string') {
      clean[safeKey] = v.slice(0, 120);
    }
  }
  return clean;
}

// Per-IP sliding-window rate limiter & ?force=1 cooldown tracker
const rateBuckets = new Map<string, number[]>();
const forceCooldowns = new Map<string, number>();

function createRateLimiter(maxPerMinute: number, bucketPrefix: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = `${bucketPrefix}:${req.ip || 'unknown'}`;
    const windowStart = now - 60_000;
    const prev = rateBuckets.get(key) ?? [];
    const recent = prev.filter((ts) => ts > windowStart);
    if (recent.length >= maxPerMinute) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + 60_000 - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before retrying.',
        retryAfterSec,
      });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    if (rateBuckets.size > 2000) {
      for (const [k, timestamps] of rateBuckets.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= windowStart) {
          rateBuckets.delete(k);
        }
      }
    }
    next();
  };
}

function shouldAllowForce(endpoint: string, ip: string | undefined): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${endpoint}:${ip || 'unknown'}`;
  const last = forceCooldowns.get(key) ?? 0;
  const elapsed = now - last;
  if (elapsed < FORCE_COOLDOWN_MS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((FORCE_COOLDOWN_MS - elapsed) / 1000)) };
  }
  forceCooldowns.set(key, now);
  if (forceCooldowns.size > 2000) {
    for (const [k, ts] of forceCooldowns.entries()) {
      if (now - ts > FORCE_COOLDOWN_MS * 2) forceCooldowns.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

let cachedPayload: LiveFeedPayload | null = null;
let cacheTimestamp = 0;
let cachedFlights: LiveFlightsPayload | null = null;
let flightsCacheTimestamp = 0;
let cachedVessels: LiveVesselsPayload | null = null;
let vesselsCacheTimestamp = 0;
let cachedStocks: LiveStocksPayload | null = null;
let stocksCacheTimestamp = 0;
const stockSparklineCache = new Map<string, { points: number[]; updatedAt: number }>();

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function wmoCodeToLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code === 66 || code === 67) return 'Freezing Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 85 && code <= 86) return 'Snow Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed';
}

function computeWeatherSeverity(w: LiveWeatherReading): number {
  const wind = Math.min(1, w.gustsKmh / 90);
  const precip = Math.min(1, w.precipMm / 12);
  let codeBoost = 0;
  if (w.weatherCode >= 95) codeBoost = 0.52;
  else if (w.weatherCode === 66 || w.weatherCode === 67 || w.weatherCode >= 85) codeBoost = 0.45;
  else if (w.weatherCode >= 71 && w.weatherCode <= 77) codeBoost = 0.36;
  else if (w.weatherCode === 45 || w.weatherCode === 48) codeBoost = 0.28;
  else if (w.weatherCode >= 61) codeBoost = 0.22;
  return clamp01(0.45 * wind + 0.3 * precip + 0.55 * codeBoost);
}

function parseDurationMinutes(text: string): number {
  const hoursMatch = text.match(/(\d+)\s*hour/i);
  const minsMatch = text.match(/(\d+)\s*minute/i);
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const mins = minsMatch ? Number(minsMatch[1]) : 0;
  return hours * 60 + mins;
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
  const match = block.match(re);
  return match ? match[1].trim() : '';
}

function parseFaaXml(xml: string): Record<string, LiveAirDelay> {
  const delays: Record<string, LiveAirDelay> = {};

  const parseList = (
    listTag: string,
    type: LiveAirDelay['type'],
    defaultAvg: number,
  ) => {
    const listRegex = new RegExp(`<${listTag}>([\\s\\S]*?)</${listTag}>`, 'gi');
    let listMatch: RegExpExecArray | null;
    while ((listMatch = listRegex.exec(xml)) !== null) {
      const itemRegex = /<(?:Ground_Delay|Program|Delay|Airport)>([\s\S]*?)<\/(?:Ground_Delay|Program|Delay|Airport)>/gi;
      let itemMatch: RegExpExecArray | null;
      while ((itemMatch = itemRegex.exec(listMatch[1])) !== null) {
        const block = itemMatch[1];
        const arpt = extractTag(block, 'ARPT').toUpperCase();
        if (!arpt) continue;
        const reason = extractTag(block, 'Reason') || 'Traffic management';
        const avgText = extractTag(block, 'Avg');
        const maxText = extractTag(block, 'Max');
        const avgMinutes = avgText ? parseDurationMinutes(avgText) : defaultAvg;
        const maxMinutes = maxText ? parseDurationMinutes(maxText) : avgMinutes;
        const existing = delays[arpt];
        if (!existing || avgMinutes >= existing.avgMinutes) {
          delays[arpt] = {
            type,
            reason,
            avgMinutes: Math.max(defaultAvg, avgMinutes),
            maxMinutes: Math.max(defaultAvg, maxMinutes),
          };
        }
      }
    }
  };

  parseList('Ground_Stop_List', 'Ground Stop', 90);
  parseList('Ground_Delay_List', 'Ground Delay', 30);
  parseList('Arrival_Departure_Delay_List', 'Arrival/Departure Delay', 20);
  parseList('Airport_Closure_List', 'Closure', 180);

  return delays;
}

async function fetchWithTimeout(url: string, headers?: Record<string, string>, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveFeeds(force = false): Promise<LiveFeedPayload> {
  if (!force && cachedPayload && Date.now() - cacheTimestamp < CACHE_TTL_MS) {
    return cachedPayload;
  }

  const notes: string[] = [];
  const sources: LiveFeedPayload['sources'] = {
    openMeteo: 'unavailable',
    openMeteoMarine: 'unavailable',
    faaNas: 'unavailable',
    nwsAlerts: 'unavailable',
  };

  const allWxPoints = [...HUBS, ...WEATHER_ANCHORS];
  const lats = allWxPoints.map((h) => h.lat.toFixed(3)).join(',');
  const lons = allWxPoints.map((h) => h.lon.toFixed(3)).join(',');
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,weather_code&timezone=UTC`;

  const portHubs = HUBS.filter((h) => h.isPort && h.marineLat !== undefined && h.marineLon !== undefined);
  const mLats = portHubs.map((h) => h.marineLat!.toFixed(3)).join(',');
  const mLons = portHubs.map((h) => h.marineLon!.toFixed(3)).join(',');
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${mLats}&longitude=${mLons}&current=wave_height,wave_period&timezone=UTC`;

  const faaUrl = 'https://nasstatus.faa.gov/api/airport-status-information';
  const nwsUrl = 'https://api.weather.gov/alerts/active?status=actual&severity=Severe,Extreme';

  const uaHeaders = { 'User-Agent': 'QuickpointApp/1.0 (local-monitor)' };

  const [weatherRes, marineRes, faaRes, nwsRes] = await Promise.allSettled([
    fetchWithTimeout(weatherUrl),
    fetchWithTimeout(marineUrl),
    fetchWithTimeout(faaUrl, uaHeaders),
    fetchWithTimeout(nwsUrl, uaHeaders),
  ]);

  // 1. Parse Open-Meteo Weather (hubs + 14 interior weather anchors)
  const weatherByHub: Record<string, LiveWeatherReading> = {};
  const regionalWeather: RegionalWeatherPoint[] = [];
  if (weatherRes.status === 'fulfilled' && weatherRes.value.ok) {
    try {
      const json = (await weatherRes.value.json()) as unknown;
      const arr = Array.isArray(json) ? json : [json];
      arr.forEach((item, idx) => {
        const cur = (item as { current?: Record<string, number> })?.current;
        if (!cur) return;
        const code = Number(cur.weather_code ?? 0);
        const reading: LiveWeatherReading = {
          tempC: Number((cur.temperature_2m ?? 14).toFixed(1)),
          windKmh: Number((cur.wind_speed_10m ?? 12).toFixed(1)),
          gustsKmh: Number((cur.wind_gusts_10m ?? 20).toFixed(1)),
          precipMm: Number((cur.precipitation ?? 0).toFixed(2)),
          weatherCode: code,
          conditionLabel: wmoCodeToLabel(code),
        };
        if (idx < HUBS.length) {
          weatherByHub[HUBS[idx].id] = reading;
        } else {
          const anchor = WEATHER_ANCHORS[idx - HUBS.length];
          if (anchor) {
            regionalWeather.push({
              id: anchor.id,
              name: anchor.name,
              state: anchor.state,
              lat: anchor.lat,
              lon: anchor.lon,
              tempC: reading.tempC,
              windKmh: reading.windKmh,
              precipMm: reading.precipMm,
              weatherCode: reading.weatherCode,
              conditionLabel: reading.conditionLabel,
              severity: Number(computeWeatherSeverity(reading).toFixed(3)),
            });
          }
        }
      });
      sources.openMeteo = Object.keys(weatherByHub).length === HUBS.length ? 'ok' : 'degraded';
    } catch {
      notes.push('Open-Meteo weather payload could not be parsed; using baseline weather.');
    }
  } else {
    notes.push('Open-Meteo weather feed unreachable; using baseline weather.');
  }

  // 2. Parse Open-Meteo Marine
  const marineByHub: Record<string, LiveMarineReading> = {};
  if (marineRes.status === 'fulfilled' && marineRes.value.ok) {
    try {
      const json = (await marineRes.value.json()) as unknown;
      const arr = Array.isArray(json) ? json : [json];
      arr.forEach((item, idx) => {
        const hub = portHubs[idx];
        const cur = (item as { current?: Record<string, number> })?.current;
        if (hub && cur) {
          marineByHub[hub.id] = {
            waveHeightM: Number((cur.wave_height ?? 0.8).toFixed(2)),
            wavePeriodS: Number((cur.wave_period ?? 6.5).toFixed(1)),
          };
        }
      });
      sources.openMeteoMarine = Object.keys(marineByHub).length > 0 ? 'ok' : 'degraded';
    } catch {
      notes.push('Open-Meteo marine payload could not be parsed; using modeled sea state.');
    }
  } else {
    notes.push('Open-Meteo marine feed unreachable; using modeled sea state.');
  }

  // 3. Parse FAA NAS XML Status
  let faaDelays: Record<string, LiveAirDelay> = {};
  if (faaRes.status === 'fulfilled' && faaRes.value.ok) {
    try {
      const xml = await faaRes.value.text();
      faaDelays = parseFaaXml(xml);
      sources.faaNas = 'ok';
    } catch {
      notes.push('FAA NAS status XML could not be parsed.');
    }
  } else {
    notes.push('FAA NAS status unreachable; using baseline air signal.');
  }

  // 4. Parse NOAA/NWS Severe Alerts
  const alerts: WeatherAlert[] = [];
  if (nwsRes.status === 'fulfilled' && nwsRes.value.ok) {
    try {
      const json = (await nwsRes.value.json()) as {
        features?: { id?: string; properties?: Record<string, string> }[];
      };
      const features = Array.isArray(json.features) ? json.features.slice(0, 6) : [];
      for (const f of features) {
        const p = f.properties;
        if (!p) continue;
        alerts.push({
          id: String(f.id ?? p.headline ?? Math.random()),
          event: String(p.event ?? 'Severe Weather Alert'),
          severity: String(p.severity ?? 'Severe'),
          areaDesc: String(p.areaDesc ?? 'United States').slice(0, 120),
          headline: String(p.headline ?? p.event ?? 'Active NWS alert'),
        });
      }
      sources.nwsAlerts = 'ok';
    } catch {
      notes.push('NOAA/NWS alert feed could not be parsed.');
    }
  } else {
    notes.push('NOAA/NWS alert feed unreachable.');
  }

  // Build normalized signal vectors before spillover propagation
  const baseSignals: Record<string, SignalVector> = {};
  const observationsDraft: Record<string, Omit<HubLiveObservation, 'signals'>> = {};

  for (const hub of HUBS) {
    const liveW = weatherByHub[hub.id];
    const weather: LiveWeatherReading = liveW ?? {
      tempC: hub.lat > 38 ? 6.5 : 18.2,
      windKmh: 16,
      gustsKmh: 28,
      precipMm: 0.2,
      weatherCode: 3,
      conditionLabel: 'Overcast',
    };
    const weatherStress = computeWeatherSeverity(weather);

    const liveM = marineByHub[hub.id] ?? null;
    const waveFactor = liveM ? clamp01(liveM.waveHeightM / 4.2) : 0;
    const shippingStress = hub.isPort
      ? clamp01(hub.baseShippingStress * 0.52 + waveFactor * 0.42 + weatherStress * 0.24)
      : clamp01(hub.baseShippingStress * 0.65 + weatherStress * 0.22);

    const faaEntry = faaDelays[hub.airportCode];
    const airDelay: LiveAirDelay = faaEntry ?? {
      type: 'Normal',
      reason: 'No FAA delay program active',
      avgMinutes: 0,
      maxMinutes: 0,
    };
    let airStress = 0.08 + weatherStress * 0.44;
    if (airDelay.type === 'Closure') airStress = 0.98;
    else if (airDelay.type === 'Ground Stop') airStress = Math.max(0.86, Math.min(0.96, 0.72 + airDelay.avgMinutes / 200));
    else if (airDelay.type === 'Ground Delay') airStress = Math.max(0.58, Math.min(0.94, 0.45 + airDelay.avgMinutes / 280));
    else if (airDelay.type === 'Arrival/Departure Delay') airStress = Math.max(0.4, Math.min(0.82, 0.28 + airDelay.avgMinutes / 240));
    airStress = clamp01(airStress);

    // Road congestion derives from hub baseline + weather impact + diverted airport/freight load
    const roadStress = clamp01(
      hub.baseRoadStress * 0.66 + weatherStress * 0.34 + airStress * 0.18 + (hub.isPort ? shippingStress * 0.12 : 0),
    );

    baseSignals[hub.id] = {
      air: Number(airStress.toFixed(3)),
      road: Number(roadStress.toFixed(3)),
      weather: Number(weatherStress.toFixed(3)),
      shipping: Number(shippingStress.toFixed(3)),
      spillover: 0,
    };

    observationsDraft[hub.id] = {
      hubId: hub.id,
      weather,
      marine: liveM,
      airDelay,
      weatherSource: liveW ? 'open-meteo-live' : 'baseline-model',
      marineSource: liveM
        ? 'open-meteo-marine-live'
        : hub.isPort
          ? 'baseline-model'
          : 'inland-freight-model',
      airSource: sources.faaNas === 'ok' ? 'faa-nas-live' : 'baseline-model',
      roadSource: 'corridor-physics-model',
    };
  }

  const propagated = propagateSpillover(HUBS, baseSignals);
  const observations: Record<string, HubLiveObservation> = {};
  for (const hub of HUBS) {
    observations[hub.id] = {
      ...observationsDraft[hub.id],
      signals: {
        ...propagated[hub.id],
        spillover: Number(propagated[hub.id].spillover.toFixed(3)),
      },
    };
  }

  const okCount = Object.values(sources).filter((s) => s === 'ok').length;
  const feedMode: LiveFeedPayload['feedMode'] =
    okCount === 4 ? 'live' : okCount > 0 ? 'partial' : 'fallback';

  const payload: LiveFeedPayload = {
    fetchedAt: new Date().toISOString(),
    feedMode,
    sources,
    observations,
    alerts,
    faaDelayCount: Object.keys(faaDelays).length,
    faaDelays,
    regionalWeather,
    notes,
  };

  cachedPayload = payload;
  cacheTimestamp = Date.now();
  return payload;
}

const FLIGHT_SECTORS: [number, number][] = [
  [36.8, -119.5],  // California / Southwest
  [46.5, -120.5],  // Pacific Northwest
  [39.8, -105.5],  // Mountain West
  [34.5, -96.0],   // South Central / Plains
  [42.0, -86.5],   // Midwest / Great Lakes
  [36.5, -77.5],   // East Coast / Southeast
  [61.218, -149.9], // Alaska (Anchorage / Southcentral)
  [21.307, -157.858], // Hawaii (Oahu / Islands)
];

const MAX_DISPLAY_AIRCRAFT = 210;

interface AdsbLolAircraft {
  hex?: string;
  flight?: string;
  r?: string;
  t?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | string;
  gs?: number;
  track?: number;
  baro_rate?: number;
}

async function fetchLiveFlights(force = false): Promise<LiveFlightsPayload> {
  if (!force && cachedFlights && Date.now() - flightsCacheTimestamp < FLIGHTS_CACHE_TTL_MS) {
    return cachedFlights;
  }

  const uaHeaders = { 'User-Agent': 'QuickpointApp/1.0 (local-monitor)' };
  const results = await Promise.allSettled(
    FLIGHT_SECTORS.map(([lat, lon]) =>
      fetchWithTimeout(`https://api.adsb.lol/v2/point/${lat}/${lon}/250`, uaHeaders, 6000),
    ),
  );

  const byHex = new Map<string, LiveAircraft>();
  let anySucceeded = false;

  for (const res of results) {
    if (res.status !== 'fulfilled' || !res.value.ok) continue;
    anySucceeded = true;
    try {
      const json = (await res.value.json()) as { ac?: AdsbLolAircraft[] };
      const list = Array.isArray(json.ac) ? json.ac : [];
      for (const ac of list) {
        if (!ac.hex || byHex.has(ac.hex)) continue;
        const callsign = typeof ac.flight === 'string' ? ac.flight.trim() : '';
        if (!callsign) continue;
        if (typeof ac.alt_baro !== 'number' || !Number.isFinite(ac.alt_baro) || ac.alt_baro <= 1000) {
          continue;
        }
        if (typeof ac.lat !== 'number' || typeof ac.lon !== 'number') continue;
        if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
        const inContiguous = ac.lat >= 24 && ac.lat <= 49.5 && ac.lon >= -125.5 && ac.lon <= -66.5;
        const inAlaska = ac.lat >= 51 && ac.lat <= 72 && ac.lon >= -179 && ac.lon <= -129;
        const inHawaii = ac.lat >= 18 && ac.lat <= 23 && ac.lon >= -162 && ac.lon <= -154;
        if (!inContiguous && !inAlaska && !inHawaii) continue;

        byHex.set(ac.hex, {
          hex: ac.hex,
          callsign,
          type: typeof ac.t === 'string' && ac.t.trim() ? ac.t.trim() : 'N/A',
          registration: typeof ac.r === 'string' && ac.r.trim() ? ac.r.trim() : '—',
          lat: Number(ac.lat.toFixed(4)),
          lon: Number(ac.lon.toFixed(4)),
          altitudeFt: Math.round(ac.alt_baro),
          groundSpeedKt: typeof ac.gs === 'number' && Number.isFinite(ac.gs) ? Math.round(ac.gs) : 0,
          headingDeg: typeof ac.track === 'number' && Number.isFinite(ac.track) ? Math.round(ac.track) : 0,
          verticalRateFpm:
            typeof ac.baro_rate === 'number' && Number.isFinite(ac.baro_rate) ? Math.round(ac.baro_rate) : 0,
        });
      }
    } catch {
      // Ignore individual malformed sector response
    }
  }

  const allAircraft = Array.from(byHex.values());
  const totalObserved = allAircraft.length;

  let aircraft: LiveAircraft[];
  if (totalObserved <= MAX_DISPLAY_AIRCRAFT) {
    aircraft = allAircraft;
  } else {
    // Sort deterministically by longitude bucket & hex, then sample evenly across the US
    allAircraft.sort((a, b) => {
      const lonDiff = Math.round(a.lon * 2) - Math.round(b.lon * 2);
      if (lonDiff !== 0) return lonDiff;
      return a.lat - b.lat;
    });
    const stride = totalObserved / MAX_DISPLAY_AIRCRAFT;
    aircraft = [];
    for (let i = 0; i < MAX_DISPLAY_AIRCRAFT; i += 1) {
      aircraft.push(allAircraft[Math.floor(i * stride)]);
    }
  }

  const payload: LiveFlightsPayload = {
    fetchedAt: new Date().toISOString(),
    source: anySucceeded ? 'adsb-lol-live' : 'unavailable',
    totalObserved,
    aircraft,
  };

  if (anySucceeded) {
    cachedFlights = payload;
    flightsCacheTimestamp = Date.now();
  }
  return payload;
}

const VESSEL_SECTORS: { name: string; bbox: string }[] = [
  { name: 'LA / Long Beach', bbox: '33.0,-119.0,34.4,-117.4' },
  { name: 'SF Bay', bbox: '37.2,-123.0,38.4,-121.8' },
  { name: 'Seattle / Puget Sound', bbox: '47.0,-123.2,48.3,-122.0' },
  { name: 'NY / NJ Harbor', bbox: '40.2,-74.5,41.2,-73.2' },
  { name: 'Miami / South FL', bbox: '25.4,-80.5,26.6,-79.6' },
  { name: 'Houston / Galveston', bbox: '29.0,-95.5,30.1,-94.4' },
  { name: 'Savannah / Charleston', bbox: '31.7,-81.4,32.9,-79.7' },
  { name: 'New Orleans / Gulf', bbox: '28.8,-90.5,30.2,-89.0' },
  { name: 'Anchorage / Alaska', bbox: '59.8,-152.5,61.6,-148.5' },
  { name: 'Honolulu / Hawaii', bbox: '20.8,-158.4,21.8,-157.4' },
];

const MAX_DISPLAY_VESSELS = 220;

async function fetchLiveVessels(force = false): Promise<LiveVesselsPayload> {
  if (!force && cachedVessels && Date.now() - vesselsCacheTimestamp < VESSELS_CACHE_TTL_MS) {
    return cachedVessels;
  }

  const uaHeaders = { 'User-Agent': 'QuickpointApp/1.0 (local-monitor)' };
  const results = await Promise.allSettled(
    VESSEL_SECTORS.map((sec) =>
      fetchWithTimeout(
        `https://ais.openwaters.io/v1/vessels?bbox=${sec.bbox}`,
        uaHeaders,
        7000,
      ).then(async (res) => ({
        name: sec.name,
        ok: res.ok,
        status: res.status,
        data: res.ok ? ((await res.json()) as { features?: OpenWatersFeature[] }) : null,
      })),
    ),
  );

  const byMmsi = new Map<string, LiveVessel>();
  const regionCounts: Record<string, number> = {};
  let anySucceeded = false;

  for (const res of results) {
    if (res.status !== 'fulfilled' || !res.value.ok || !res.value.data) continue;
    anySucceeded = true;
    const rawFeatures = Array.isArray(res.value.data.features) ? res.value.data.features : [];
    const parsed = parseOpenWatersFeatures(rawFeatures, res.value.name);
    regionCounts[res.value.name] = parsed.length;
    for (const v of parsed) {
      if (!byMmsi.has(v.mmsi)) {
        byMmsi.set(v.mmsi, v);
      }
    }
  }

  if (!anySucceeded && cachedVessels) {
    // Preserve previous live snapshot if anonymous rate limit briefly triggers
    return cachedVessels;
  }

  const allVessels = Array.from(byMmsi.values());
  const payload: LiveVesselsPayload = {
    fetchedAt: new Date().toISOString(),
    source: anySucceeded ? 'openwaters-ais-live' : 'unavailable',
    totalObserved: allVessels.length,
    regionCounts,
    vessels: sampleVesselsEvenly(allVessels, MAX_DISPLAY_VESSELS),
  };

  if (anySucceeded) {
    cachedVessels = payload;
    vesselsCacheTimestamp = Date.now();
  }
  return payload;
}

async function fetchLiveStocks(force = false): Promise<LiveStocksPayload> {
  if (!force && cachedStocks && Date.now() - stocksCacheTimestamp < STOCKS_CACHE_TTL_MS) {
    return cachedStocks;
  }

  const now = Date.now();
  const uaHeaders = { 'User-Agent': 'Mozilla/5.0 (compatible; QuickpointMonitor/1.0)' };
  const prevBySymbol = new Map<string, StockQuote>();
  for (const q of cachedStocks?.quotes ?? []) prevBySymbol.set(q.symbol, q);

  const results = await Promise.allSettled(
    TRACKED_STOCKS.map(async (def) => {
      const cachedHist = stockSparklineCache.get(def.symbol);
      const needHistory = force || !cachedHist || now - cachedHist.updatedAt > STOCK_HISTORY_TTL_MS;
      const range = needHistory ? '5d' : '1d';
      const interval = needHistory ? '15m' : '1m';
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(def.symbol)}?interval=${interval}&range=${range}`;
      const res = await fetchWithTimeout(url, uaHeaders, 4500);
      if (!res.ok) return null;
      const data = (await res.json()) as YahooChartResponse;
      const parsed = parseYahooChart(def, data, cachedHist?.points ?? []);
      if (parsed && needHistory && parsed.sparkline.length >= 6) {
        stockSparklineCache.set(def.symbol, { points: parsed.sparkline, updatedAt: now });
      }
      return parsed;
    }),
  );

  const quotes: StockQuote[] = [];
  let anySucceeded = false;

  for (let i = 0; i < TRACKED_STOCKS.length; i += 1) {
    const def = TRACKED_STOCKS[i];
    const r = results[i];
    if (r.status === 'fulfilled' && r.value) {
      anySucceeded = true;
      quotes.push(r.value);
    } else {
      const fallback = prevBySymbol.get(def.symbol);
      if (fallback) quotes.push(fallback);
    }
  }

  const payload: LiveStocksPayload = {
    fetchedAt: new Date().toISOString(),
    source: anySucceeded ? 'yahoo-finance-live' : cachedStocks?.source ?? 'unavailable',
    quotes,
  };

  if (anySucceeded) {
    cachedStocks = payload;
    stocksCacheTimestamp = Date.now();
  }
  return payload;
}

async function startServer() {
  await initServerAuditStore();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  const readLimiter = createRateLimiter(READ_RATE_LIMIT_PER_MIN, 'read');
  const writeLimiter = createRateLimiter(WRITE_RATE_LIMIT_PER_MIN, 'write');

  app.get('/api/health', (_req, res) => {
    const uptimeSec = Math.floor((Date.now() - STARTED_AT) / 1000);
    res.json({
      status: 'ok',
      version: APP_VERSION,
      uptime_sec: uptimeSec,
      cached_feed_mode: cachedPayload?.feedMode ?? 'cold',
      hub_count: HUBS.length,
      audit_entries: auditEntries.length,
      audit_storage: auditStorageMode,
      audit_key_source: auditKeySource,
    });
  });

  app.get('/api/feeds', readLimiter, async (req, res) => {
    try {
      let force = req.query.force === '1';
      if (force) {
        const check = shouldAllowForce('feeds', req.ip);
        if (!check.allowed) {
          res.setHeader('Retry-After', String(check.retryAfterSec));
          res.setHeader('X-Cache-Force-Throttled', '1');
          force = false;
        }
      }
      const data = await fetchLiveFeeds(force);
      res.json(data);
    } catch {
      res.status(503).json({
        error: 'Unable to aggregate multimodal feeds.',
      });
    }
  });

  app.get('/api/flights', readLimiter, async (req, res) => {
    try {
      let force = req.query.force === '1';
      if (force) {
        const check = shouldAllowForce('flights', req.ip);
        if (!check.allowed) {
          res.setHeader('Retry-After', String(check.retryAfterSec));
          res.setHeader('X-Cache-Force-Throttled', '1');
          force = false;
        }
      }
      const data = await fetchLiveFlights(force);
      res.json(data);
    } catch {
      res.json({
        fetchedAt: new Date().toISOString(),
        source: 'unavailable',
        totalObserved: 0,
        aircraft: [],
      } satisfies LiveFlightsPayload);
    }
  });

  app.get('/api/vessels', readLimiter, async (req, res) => {
    try {
      let force = req.query.force === '1';
      if (force) {
        const check = shouldAllowForce('vessels', req.ip);
        if (!check.allowed) {
          res.setHeader('Retry-After', String(check.retryAfterSec));
          res.setHeader('X-Cache-Force-Throttled', '1');
          force = false;
        }
      }
      const data = await fetchLiveVessels(force);
      res.json(data);
    } catch {
      res.json({
        fetchedAt: new Date().toISOString(),
        source: 'unavailable',
        totalObserved: 0,
        regionCounts: {},
        vessels: [],
      } satisfies LiveVesselsPayload);
    }
  });

  app.get('/api/stocks', readLimiter, async (req, res) => {
    try {
      let force = req.query.force === '1';
      if (force) {
        const check = shouldAllowForce('stocks', req.ip);
        if (!check.allowed) {
          res.setHeader('Retry-After', String(check.retryAfterSec));
          res.setHeader('X-Cache-Force-Throttled', '1');
          force = false;
        }
      }
      const data = await fetchLiveStocks(force);
      res.json(data);
    } catch {
      res.json(
        cachedStocks ??
          ({
            fetchedAt: new Date().toISOString(),
            source: 'unavailable',
            quotes: [],
          } satisfies LiveStocksPayload),
      );
    }
  });

  // Server-authoritative HMAC-SHA-256 audit log routes (secrets never leave server)
  app.get('/api/audit', readLimiter, async (_req, res) => {
    const jsonl = serializeChainJsonl(auditEntries);
    const verifyReport =
      auditEntries.length > 0
        ? await verifyAuditChainJsonl(jsonl, {
            activeKey: { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
            previousKeys: auditKeyring.previousKeys,
            strictKeyed: true,
          })
        : null;
    res.json({
      entries: auditEntries,
      activeKeyId: auditKeyring.activeKeyId,
      retiredKeyCount: auditKeyring.previousKeys.length,
      keySource: auditKeySource,
      storageMode: auditStorageMode,
      verifyReport,
    });
  });

  app.post('/api/audit/events', writeLimiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawType = typeof body?.event_type === 'string' ? (body.event_type as AuditEntry['event_type']) : null;
    if (!rawType || !ALLOWED_CLIENT_AUDIT_EVENTS.has(rawType)) {
      res.status(400).json({ error: 'Invalid or disallowed audit event_type.' });
      return;
    }
    const rawHubId = typeof body?.hub_id === 'string' ? body.hub_id.trim() : '';
    const hubId = rawHubId.replace(/[^a-zA-Z0-9,_-]/g, '').slice(0, 120) || 'system';
    const summary = typeof body?.summary === 'string' ? body.summary.trim().slice(0, 280) : '';
    if (!summary) {
      res.status(400).json({ error: 'Audit summary is required.' });
      return;
    }
    const payload = sanitizeAuditPayload(body?.payload);

    try {
      const result = await enqueueAuditMutation(async () => {
        const entry = await appendAuditEntry(
          auditEntries,
          { event_type: rawType, hub_id: hubId, summary, payload },
          auditKeyring,
        );
        auditEntries.push(entry);
        persistAuditAppend(entry);
        const verifyReport = await verifyAuditChainJsonl(serializeChainJsonl(auditEntries), {
          activeKey: { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
          previousKeys: auditKeyring.previousKeys,
          strictKeyed: true,
        });
        return { entry, verifyReport };
      });
      res.status(201).json({
        entry: result.entry,
        entries: auditEntries,
        activeKeyId: auditKeyring.activeKeyId,
        retiredKeyCount: auditKeyring.previousKeys.length,
        keySource: auditKeySource,
        storageMode: auditStorageMode,
        verifyReport: result.verifyReport,
      });
    } catch {
      res.status(500).json({ error: 'Failed to sign and persist audit entry.' });
    }
  });

  app.post('/api/audit/verify', writeLimiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const strictKeyed = body?.strictKeyed !== false;
    const submittedJsonl = typeof body?.jsonl === 'string' ? body.jsonl : null;
    if (submittedJsonl && submittedJsonl.length > MAX_AUDIT_JSONL_BYTES) {
      res.status(413).json({ error: 'Submitted JSONL exceeds maximum allowed size.' });
      return;
    }
    const targetJsonl = submittedJsonl ?? serializeChainJsonl(auditEntries);
    const report = await verifyAuditChainJsonl(targetJsonl, {
      activeKey: { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
      previousKeys: auditKeyring.previousKeys,
      strictKeyed,
    });
    res.json(report);
  });

  app.post('/api/audit/rotate-key', writeLimiter, async (_req, res) => {
    try {
      const result = await enqueueAuditMutation(async () => {
        auditRotationCounter += 1;
        const suffix = auditKeySource === 'env' ? 'rotated' : 'runtime';
        const nextKeyId = `k${auditRotationCounter}-${suffix}`;
        const prevKeyId = auditKeyring.activeKeyId;
        const nextRing: KeyringConfig = {
          activeKeyId: nextKeyId,
          activeSecret: crypto.randomBytes(32).toString('hex'),
          previousKeys: [
            { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
            ...auditKeyring.previousKeys,
          ],
        };
        const entry = await appendAuditEntry(
          auditEntries,
          {
            event_type: 'key_rotation',
            hub_id: 'system',
            summary: `Rotated server signing key from ${prevKeyId} to ${nextKeyId}`,
            payload: { previous_key: prevKeyId, new_key: nextKeyId },
          },
          nextRing,
        );
        auditKeyring = nextRing;
        auditEntries.push(entry);
        persistAuditAppend(entry);
        const verifyReport = await verifyAuditChainJsonl(serializeChainJsonl(auditEntries), {
          activeKey: { keyId: auditKeyring.activeKeyId, secret: auditKeyring.activeSecret },
          previousKeys: auditKeyring.previousKeys,
          strictKeyed: true,
        });
        return { verifyReport };
      });
      res.json({
        entries: auditEntries,
        activeKeyId: auditKeyring.activeKeyId,
        retiredKeyCount: auditKeyring.previousKeys.length,
        keySource: auditKeySource,
        storageMode: auditStorageMode,
        verifyReport: result.verifyReport,
      });
    } catch {
      res.status(500).json({ error: 'Failed to rotate server signing key.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // HMR/WebSocket is disabled in this runtime, so provide a minimal /@vite/client module
    // that handles style injection without attempting failed WebSocket connections.
    app.get('/@vite/client', (_req, res) => {
      res
        .status(200)
        .set({ 'Content-Type': 'application/javascript; charset=utf-8' })
        .send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quickpoint server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Quickpoint server:', err);
  process.exit(1);
});
