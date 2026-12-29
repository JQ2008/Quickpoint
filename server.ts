import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { HUBS } from './src/data/hubs';
import { propagateSpillover } from './src/lib/engines/physics';
import {
  HubLiveObservation,
  LiveAirDelay,
  LiveFeedPayload,
  LiveMarineReading,
  LiveWeatherReading,
  SignalVector,
  WeatherAlert,
} from './src/types/chokepoint';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const APP_VERSION = '0.6.0';
const STARTED_AT = Date.now();
const CACHE_TTL_MS = 120_000;

let cachedPayload: LiveFeedPayload | null = null;
let cacheTimestamp = 0;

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

  const lats = HUBS.map((h) => h.lat.toFixed(3)).join(',');
  const lons = HUBS.map((h) => h.lon.toFixed(3)).join(',');
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation,weather_code&timezone=UTC`;

  const portHubs = HUBS.filter((h) => h.isPort && h.marineLat !== undefined && h.marineLon !== undefined);
  const mLats = portHubs.map((h) => h.marineLat!.toFixed(3)).join(',');
  const mLons = portHubs.map((h) => h.marineLon!.toFixed(3)).join(',');
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${mLats}&longitude=${mLons}&current=wave_height,wave_period&timezone=UTC`;

  const faaUrl = 'https://nasstatus.faa.gov/api/airport-status-information';
  const nwsUrl = 'https://api.weather.gov/alerts/active?status=actual&severity=Severe,Extreme';

  const uaHeaders = { 'User-Agent': 'ChokepointApp/0.6 (local-monitor)' };

  const [weatherRes, marineRes, faaRes, nwsRes] = await Promise.allSettled([
    fetchWithTimeout(weatherUrl),
    fetchWithTimeout(marineUrl),
    fetchWithTimeout(faaUrl, uaHeaders),
    fetchWithTimeout(nwsUrl, uaHeaders),
  ]);

  // 1. Parse Open-Meteo Weather
  const weatherByHub: Record<string, LiveWeatherReading> = {};
  if (weatherRes.status === 'fulfilled' && weatherRes.value.ok) {
    try {
      const json = (await weatherRes.value.json()) as unknown;
      const arr = Array.isArray(json) ? json : [json];
      arr.forEach((item, idx) => {
        const hub = HUBS[idx];
        const cur = (item as { current?: Record<string, number> })?.current;
        if (hub && cur) {
          const code = Number(cur.weather_code ?? 0);
          weatherByHub[hub.id] = {
            tempC: Number((cur.temperature_2m ?? 14).toFixed(1)),
            windKmh: Number((cur.wind_speed_10m ?? 12).toFixed(1)),
            gustsKmh: Number((cur.wind_gusts_10m ?? 20).toFixed(1)),
            precipMm: Number((cur.precipitation ?? 0).toFixed(2)),
            weatherCode: code,
            conditionLabel: wmoCodeToLabel(code),
          };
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
    notes,
  };

  cachedPayload = payload;
  cacheTimestamp = Date.now();
  return payload;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const uptimeSec = Math.floor((Date.now() - STARTED_AT) / 1000);
    res.json({
      status: 'ok',
      version: APP_VERSION,
      uptime_sec: uptimeSec,
      cached_feed_mode: cachedPayload?.feedMode ?? 'cold',
      hub_count: HUBS.length,
    });
  });

  app.get('/api/feeds', async (req, res) => {
    try {
      const force = req.query.force === '1';
      const data = await fetchLiveFeeds(force);
      res.json(data);
    } catch {
      res.status(503).json({
        error: 'Unable to aggregate multimodal feeds.',
      });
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
    console.log(`Chokepoint server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Chokepoint server:', err);
  process.exit(1);
});
