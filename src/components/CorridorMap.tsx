import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import statesAtlas from 'us-atlas/states-10m.json';
import { LocateFixed, Minus, Plus, RotateCcw, Search, X, ZoomIn } from 'lucide-react';
import {
  CITIES_AND_TOWNS,
  EXCLUDED_FIPS,
  INTERSTATE_HIGHWAYS,
  MAJOR_AIRPORTS,
  STATE_ABBR_BY_FIPS,
  STATE_CAPITALS,
} from '../data/geoData';
import { HUBS, SHIPPING_LANES } from '../data/hubs';
import { BUSINESS_COLOR_STOPS, businessColor, normalizeAlaskaRing } from '../lib/engines/stateBusiness';
import { vesselCategoryColor } from '../lib/engines/vessels';
import {
  BusinessMode,
  HubLiveObservation,
  LiveAirDelay,
  LiveFlightsPayload,
  LiveVesselsPayload,
  MapStyle,
  RegionalWeatherPoint,
  SignalLayer,
  StateBusinessScore,
} from '../types/chokepoint';

interface CorridorMapProps {
  observations: Record<string, HubLiveObservation>;
  faaDelays: Record<string, LiveAirDelay>;
  regionalWeather: RegionalWeatherPoint[];
  flights: LiveFlightsPayload | null;
  vessels: LiveVesselsPayload | null;
  scores: Record<string, number>;
  businessMode: BusinessMode;
  stateBusiness: {
    byAbbr: Record<string, StateBusinessScore>;
    ranked: StateBusinessScore[];
    minScore: number;
    maxScore: number;
  };
  selectedHubId: string;
  onSelectHub: (hubId: string) => void;
  selectedStateAbbr: string | null;
  onSelectState: (abbr: string | null) => void;
  activeLayers: Record<SignalLayer, boolean>;
  onToggleLayer: (layer: SignalLayer) => void;
}

interface SearchItem {
  id: string;
  label: string;
  meta: string;
  kind: 'hub' | 'state' | 'airport' | 'capital' | 'city' | 'flight' | 'boat';
  lat: number;
  lon: number;
  targetZoom: number;
  hubId?: string;
  stateAbbr?: string;
  aircraftHex?: string;
  vesselMmsi?: string;
}

const US_BOUNDS: L.LatLngBoundsExpression = [
  [24.2, -125.4],
  [49.6, -66.2],
];

const ALASKA_BOUNDS: L.LatLngBoundsExpression = [
  [54.2, -168.5],
  [71.6, -129.8],
];

const HAWAII_BOUNDS: L.LatLngBoundsExpression = [
  [18.6, -160.8],
  [22.5, -154.5],
];

const LAYER_LABELS: { id: SignalLayer; label: string }[] = [
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'road', label: 'Roads' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'radar', label: 'Radar' },
  { id: 'airports', label: 'Airports' },
  { id: 'boats', label: 'Boats' },
  { id: 'flights', label: 'Flights' },
  { id: 'capitals', label: 'Capitals' },
  { id: 'cities', label: 'Cities' },
  { id: 'weather', label: 'Weather' },
  { id: 'shipping', label: 'Shipping' },
  { id: 'air', label: 'Air' },
];

const MAP_STYLE_OPTIONS: { id: MapStyle; label: string }[] = [
  { id: 'dark', label: 'Dark Roads' },
  { id: 'streets', label: 'Streets' },
  { id: 'atlas', label: 'Atlas' },
];

const GRADIENT_CSS = `linear-gradient(90deg, ${BUSINESS_COLOR_STOPS.map(
  (s) => `${s.hex} ${Math.round(s.t * 100)}%`,
).join(', ')})`;

function scoreTone(score: number): string {
  if (score >= 70) return '#F43F5E';
  if (score >= 48) return '#F59E0B';
  return '#06B6D4';
}

function cToF(c: number): number {
  return Math.round((c * 9) / 5 + 32);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeGeometryForLeaflet(geometry: Geometry, abbr: string): Geometry {
  if (abbr !== 'AK') return geometry;
  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) => normalizeAlaskaRing(ring)),
    };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: geometry.coordinates.map((poly) => poly.map((ring) => normalizeAlaskaRing(ring))),
    };
  }
  return geometry;
}

function buildStatesGeoJson(): FeatureCollection<Geometry, { name: string; abbr: string; fips: string }> {
  const topology = statesAtlas as unknown as Topology<{
    states: GeometryCollection<{ name: string }>;
  }>;
  const fc = feature(topology, topology.objects.states);
  const filtered: Feature<Geometry, { name: string; abbr: string; fips: string }>[] = [];
  for (const f of fc.features) {
    const fips = String(f.id ?? '').padStart(2, '0');
    const abbr = STATE_ABBR_BY_FIPS[fips];
    if (EXCLUDED_FIPS.has(fips) || !abbr) continue;
    filtered.push({
      type: 'Feature',
      id: fips,
      properties: {
        name: f.properties?.name ?? abbr,
        abbr,
        fips,
      },
      geometry: normalizeGeometryForLeaflet(f.geometry as Geometry, abbr),
    });
  }
  return { type: 'FeatureCollection', features: filtered };
}

export function CorridorMap({
  observations,
  faaDelays,
  regionalWeather,
  flights,
  vessels,
  scores,
  businessMode,
  stateBusiness,
  selectedHubId,
  onSelectHub,
  selectedStateAbbr,
  onSelectState,
  activeLayers,
  onToggleLayer,
}: CorridorMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileRef = useRef<L.TileLayer | null>(null);
  const roadTileRef = useRef<L.TileLayer | null>(null);
  const satelliteTileRefs = useRef<L.TileLayer[]>([]);
  const radarTileRef = useRef<L.TileLayer | null>(null);
  const labelTileRef = useRef<L.TileLayer | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);
  const stateLayerMapRef = useRef<Map<string, L.Path>>(new Map());
  const stateBoundsMapRef = useRef<Map<string, L.LatLngBounds>>(new Map());
  const lastZoomedStateRef = useRef<string | null>(null);
  const cursorLatLngRef = useRef<L.LatLng | null>(null);
  const isHoveringMapRef = useRef<boolean>(false);
  const preZViewRef = useRef<{ center: L.LatLng; zoom: number } | null>(null);

  // Layer groups for dynamic overlays
  const shippingGroupRef = useRef<L.LayerGroup | null>(null);
  const roadsGroupRef = useRef<L.LayerGroup | null>(null);
  const airportsGroupRef = useRef<L.LayerGroup | null>(null);
  const capitalsGroupRef = useRef<L.LayerGroup | null>(null);
  const citiesGroupRef = useRef<L.LayerGroup | null>(null);
  const weatherGroupRef = useRef<L.LayerGroup | null>(null);
  const boatsGroupRef = useRef<L.LayerGroup | null>(null);
  const flightsGroupRef = useRef<L.LayerGroup | null>(null);
  const hubsGroupRef = useRef<L.LayerGroup | null>(null);

  // Fresh refs for Leaflet event listeners
  const stateBusinessRef = useRef(stateBusiness);
  const onSelectStateRef = useRef(onSelectState);
  const selectedStateRef = useRef(selectedStateAbbr);
  const heatmapOnRef = useRef(activeLayers.heatmap);
  const mapStyleRef = useRef<MapStyle>('dark');

  const [mapStyle, setMapStyle] = useState<MapStyle>('dark');
  const [zoomLevel, setZoomLevel] = useState<number>(4);
  const [zoomKeyMode, setZoomKeyMode] = useState<'in' | 'out' | null>(null);
  const activeZoomKeyRef = useRef<'z' | 'x' | null>(null);
  const [cursorPx, setCursorPx] = useState<{ x: number; y: number } | null>(null);
  const [selectedAircraftHex, setSelectedAircraftHex] = useState<string | null>(null);
  const [selectedVesselMmsi, setSelectedVesselMmsi] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);

  stateBusinessRef.current = stateBusiness;
  onSelectStateRef.current = onSelectState;
  selectedStateRef.current = selectedStateAbbr;
  heatmapOnRef.current = activeLayers.heatmap;
  mapStyleRef.current = mapStyle;

  const statesGeoJson = useMemo(() => buildStatesGeoJson(), []);

  const selectedAircraft = useMemo(() => {
    if (!selectedAircraftHex) return null;
    return flights?.aircraft.find((a) => a.hex === selectedAircraftHex) ?? null;
  }, [flights, selectedAircraftHex]);

  const selectedVessel = useMemo(() => {
    if (!selectedVesselMmsi) return null;
    return vessels?.vessels.find((v) => v.mmsi === selectedVesselMmsi) ?? null;
  }, [selectedVesselMmsi, vessels]);

  const selectedStateInfo = selectedStateAbbr ? stateBusiness.byAbbr[selectedStateAbbr] ?? null : null;
  const selectedStateCapital = useMemo(
    () => (selectedStateAbbr ? STATE_CAPITALS.find((c) => c.state === selectedStateAbbr) ?? null : null),
    [selectedStateAbbr],
  );

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      zoomControl: false,
      minZoom: 3,
      maxZoom: 16,
      zoomSnap: 0.25,
      preferCanvas: false,
      worldCopyJump: false,
    });
    map.fitBounds(US_BOUNDS, { padding: [10, 10] });
    // Expand bounds cleanly to include Alaska (Aleutians) and Hawaii
    map.setMaxBounds([
      [12, -192],
      [74, -55],
    ]);

    // Custom pane hierarchy so outlined roads & labels stay crisp ABOVE the business color map
    const basePane = map.createPane('baseTilesPane');
    basePane.style.zIndex = '200';
    const choroplethPane = map.createPane('choroplethPane');
    choroplethPane.style.zIndex = '320';
    const roadsTilesPane = map.createPane('roadsTilesPane');
    roadsTilesPane.style.zIndex = '430';
    roadsTilesPane.style.pointerEvents = 'none';
    const satellitePane = map.createPane('satellitePane');
    satellitePane.style.zIndex = '434';
    satellitePane.style.pointerEvents = 'none';
    satellitePane.style.mixBlendMode = 'screen';
    satellitePane.style.filter = 'contrast(1.3) brightness(0.88)';
    const radarPane = map.createPane('radarPane');
    radarPane.style.zIndex = '438';
    radarPane.style.pointerEvents = 'none';
    const labelPane = map.createPane('labelTilesPane');
    labelPane.style.zIndex = '450';
    labelPane.style.pointerEvents = 'none';
    const vectorsPane = map.createPane('vectorsPane');
    vectorsPane.style.zIndex = '480';
    const markersPane = map.createPane('markersPane');
    markersPane.style.zIndex = '560';

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      cursorLatLngRef.current = e.latlng;
      setCursorPx({ x: e.containerPoint.x, y: e.containerPoint.y });
    });
    const onEnter = () => {
      isHoveringMapRef.current = true;
    };
    const onLeave = () => {
      isHoveringMapRef.current = false;
      setCursorPx(null);
    };
    el.addEventListener('mouseenter', onEnter);
    el.addEventListener('mouseleave', onLeave);

    shippingGroupRef.current = L.layerGroup().addTo(map);
    roadsGroupRef.current = L.layerGroup().addTo(map);
    weatherGroupRef.current = L.layerGroup().addTo(map);
    citiesGroupRef.current = L.layerGroup().addTo(map);
    capitalsGroupRef.current = L.layerGroup().addTo(map);
    airportsGroupRef.current = L.layerGroup().addTo(map);
    boatsGroupRef.current = L.layerGroup().addTo(map);
    flightsGroupRef.current = L.layerGroup().addTo(map);
    hubsGroupRef.current = L.layerGroup().addTo(map);

    // Build interactive state choropleth layer
    const stateLayerMap = new Map<string, L.Path>();
    const stateBoundsMap = new Map<string, L.LatLngBounds>();

    const geoLayer = L.geoJSON(statesGeoJson, {
      pane: 'choroplethPane',
      style: (feat) => {
        const abbr = feat?.properties?.abbr ?? '';
        const sb = stateBusinessRef.current.byAbbr[abbr];
        const fill =
          heatmapOnRef.current && sb
            ? businessColor(sb.score, stateBusinessRef.current.minScore, stateBusinessRef.current.maxScore)
            : '#111A29';
        return {
          fillColor: fill,
          fillOpacity: heatmapOnRef.current ? 0.44 : 0.12,
          color: '#64748B',
          weight: 1.05,
          opacity: 0.72,
        };
      },
      onEachFeature: (feat, layer) => {
        const abbr = feat.properties.abbr;
        const pathLayer = layer as L.Path & { getBounds: () => L.LatLngBounds };
        stateLayerMap.set(abbr, pathLayer);
        if (typeof pathLayer.getBounds === 'function') {
          stateBoundsMap.set(abbr, pathLayer.getBounds());
        }

        layer.on({
          mouseover: (e) => {
            const target = e.target as L.Path;
            const sb = stateBusinessRef.current.byAbbr[abbr];
            target.setStyle({
              weight: selectedStateRef.current === abbr ? 3 : 2.2,
              color: '#F8FAFC',
              opacity: 0.95,
              fillOpacity: heatmapOnRef.current
                ? mapStyleRef.current === 'streets'
                  ? 0.4
                  : 0.62
                : 0.24,
            });
            if (target.bringToFront) target.bringToFront();

            if (sb) {
              const cap = STATE_CAPITALS.find((c) => c.state === abbr);
              const wxText =
                sb.weatherTempC !== null ? ` · ${cToF(sb.weatherTempC)}°F ${sb.weatherCondition ?? ''}` : '';
              target.bindTooltip(
                `<div style="font-family:IBM Plex Mono,monospace;">` +
                  `<div style="font-weight:700;color:#F8FAFC;font-size:12px;">#${sb.rank} ${escapeHtml(sb.name)} (${escapeHtml(abbr)})</div>` +
                  `<div style="color:#CBD5E1;margin-top:2px;">Business score: <strong style="color:#38BDF8;">${sb.score.toFixed(1)}</strong> · ${escapeHtml(sb.tier)}</div>` +
                  `<div style="color:#94A3B8;font-size:10px;margin-top:2px;">Capital: ${escapeHtml(cap?.name ?? '—')}${escapeHtml(wxText)}</div>` +
                  `<div style="color:#67E8F9;font-size:10px;margin-top:2px;">Click to zoom into ${escapeHtml(abbr)}</div>` +
                  `</div>`,
                {
                  sticky: true,
                  direction: 'top',
                  className: 'choke-tooltip',
                  offset: [0, -6],
                },
              ).openTooltip();
            }
          },
          mouseout: (e) => {
            const target = e.target as L.Path;
            target.closeTooltip();
            applyStateStyle(target, abbr);
          },
          click: () => {
            setSelectedAircraftHex(null);
            setSelectedVesselMmsi(null);
            onSelectStateRef.current(abbr);
            if (abbr === 'AK') {
              lastZoomedStateRef.current = 'AK';
              map.fitBounds(ALASKA_BOUNDS, { padding: [24, 24], maxZoom: 6, animate: true, duration: 0.55 });
              return;
            }
            if (abbr === 'HI') {
              lastZoomedStateRef.current = 'HI';
              map.fitBounds(HAWAII_BOUNDS, { padding: [28, 28], maxZoom: 8.5, animate: true, duration: 0.55 });
              return;
            }
            const bounds = stateBoundsMapRef.current.get(abbr);
            if (bounds) {
              lastZoomedStateRef.current = abbr;
              map.fitBounds(bounds, {
                padding: [36, 36],
                maxZoom: 8.5,
                animate: true,
                duration: 0.55,
              });
            }
          },
        });
      },
    }).addTo(map);

    stateLayerMapRef.current = stateLayerMap;
    stateBoundsMapRef.current = stateBoundsMap;
    geoLayerRef.current = geoLayer;

    map.on('zoomend', () => {
      setZoomLevel(map.getZoom());
    });

    mapRef.current = map;

    return () => {
      el.removeEventListener('mouseenter', onEnter);
      el.removeEventListener('mouseleave', onLeave);
      map.remove();
      mapRef.current = null;
      baseTileRef.current = null;
      roadTileRef.current = null;
      labelTileRef.current = null;
      satelliteTileRefs.current = [];
      radarTileRef.current = null;
      geoLayerRef.current = null;
      stateLayerMapRef.current.clear();
      stateBoundsMapRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statesGeoJson]);

  function applyStateStyle(pathLayer: L.Path, abbr: string) {
    const sb = stateBusinessRef.current.byAbbr[abbr];
    const isSelected = selectedStateRef.current === abbr;
    const styleMode = mapStyleRef.current;
    const heatmapOn = heatmapOnRef.current;
    const baseFill =
      heatmapOn && sb
        ? businessColor(sb.score, stateBusinessRef.current.minScore, stateBusinessRef.current.maxScore)
        : '#111A29';
    const normalOpacity = !heatmapOn
      ? 0.08
      : styleMode === 'streets'
        ? 0.42
        : styleMode === 'atlas'
          ? 0.42
          : 0.48;
    const selectedOpacity = !heatmapOn
      ? 0.05
      : styleMode === 'streets'
        ? 0.16
        : styleMode === 'atlas'
          ? 0.18
          : 0.24;

    pathLayer.setStyle({
      fillColor: baseFill,
      fillOpacity: isSelected ? selectedOpacity : normalOpacity,
      color: isSelected ? '#F8FAFC' : styleMode === 'dark' ? '#94A3B8' : '#334155',
      weight: isSelected ? 2.8 : 1.0,
      opacity: isSelected ? 0.98 : styleMode === 'dark' ? 0.62 : 0.72,
    });
    if (isSelected && pathLayer.bringToFront) pathLayer.bringToFront();
  }

  // Switch basemap & road label overlay tiles cleanly (100% free, no API key, no watermark)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseTileRef.current) {
      map.removeLayer(baseTileRef.current);
      baseTileRef.current = null;
    }
    if (labelTileRef.current) {
      map.removeLayer(labelTileRef.current);
      labelTileRef.current = null;
    }

    if (mapStyle === 'dark') {
      baseTileRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        {
          pane: 'baseTilesPane',
          maxNativeZoom: 16,
          maxZoom: 18,
          attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap',
        },
      ).addTo(map);
      labelTileRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        {
          pane: 'labelTilesPane',
          maxNativeZoom: 16,
          maxZoom: 18,
          opacity: 0.65,
        },
      ).addTo(map);
    } else if (mapStyle === 'atlas') {
      baseTileRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        {
          pane: 'baseTilesPane',
          maxNativeZoom: 18,
          maxZoom: 19,
          attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap',
        },
      ).addTo(map);
    } else {
      // Full OpenStreetMap street/highway roadmap (every interstate, US route, state route, exit & street)
      baseTileRef.current = L.tileLayer(
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          pane: 'baseTilesPane',
          maxZoom: 19,
          className: 'choke-streets-tiles',
          attribution: '&copy; OpenStreetMap contributors',
        },
      ).addTo(map);
    }
  }, [mapStyle]);

  // Toggle Esri transparent World_Transportation overlay so EVERY road is outlined ABOVE the heatmap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (roadTileRef.current) {
      map.removeLayer(roadTileRef.current);
      roadTileRef.current = null;
    }

    if (activeLayers.road) {
      roadTileRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        {
          pane: 'roadsTilesPane',
          maxNativeZoom: 18,
          maxZoom: 19,
          opacity: mapStyle === 'dark' ? 0.85 : 0.65,
        },
      ).addTo(map);
    }
  }, [activeLayers.road, mapStyle]);

  // Seamless live global infrared satellite imagery (Lower 48, Alaska & Hawaii — UW-Madison SSEC RealEarth)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const layer of satelliteTileRefs.current) {
      map.removeLayer(layer);
    }
    satelliteTileRefs.current = [];

    if (activeLayers.satellite) {
      const globalIr = L.tileLayer(
        'https://realearth.ssec.wisc.edu/tiles/globalir/{z}/{x}/{y}.png',
        {
          pane: 'satellitePane',
          maxNativeZoom: 7,
          maxZoom: 12,
          opacity: mapStyle === 'dark' ? 0.34 : 0.24,
        },
      ).addTo(map);
      satelliteTileRefs.current = [globalIr];
    }
  }, [activeLayers.satellite, mapStyle]);

  // Live NEXRAD Doppler Precipitation Radar overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (radarTileRef.current) {
      map.removeLayer(radarTileRef.current);
      radarTileRef.current = null;
    }

    if (activeLayers.radar) {
      radarTileRef.current = L.tileLayer(
        'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png',
        {
          pane: 'radarPane',
          maxNativeZoom: 10,
          maxZoom: 16,
          opacity: 0.58,
        },
      ).addTo(map);
    }
  }, [activeLayers.radar]);

  // Hold 'Z' to zoom in on cursor, hold 'X' to zoom out; release to restore previous view
  useEffect(() => {
    const restoreView = () => {
      const map = mapRef.current;
      const saved = preZViewRef.current;
      activeZoomKeyRef.current = null;
      if (!saved) return;
      preZViewRef.current = null;
      setZoomKeyMode(null);
      map?.setView(saved.center, saved.zoom, { animate: true, duration: 0.25 });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if ((lower !== 'z' && lower !== 'x') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (!isHoveringMapRef.current) return;

      const map = mapRef.current;
      if (!map || preZViewRef.current) return;
      const curZoom = map.getZoom();
      preZViewRef.current = { center: map.getCenter(), zoom: curZoom };
      activeZoomKeyRef.current = lower;
      const focusPoint = cursorLatLngRef.current ?? map.getCenter();
      const targetZoom =
        lower === 'z'
          ? Math.min(14.5, curZoom + 2.75)
          : Math.max(map.getMinZoom(), curZoom - 2.75);
      map.eachLayer((layer) => {
        if ('closeTooltip' in layer && typeof layer.closeTooltip === 'function') {
          layer.closeTooltip();
        }
      });
      map.setZoomAround(focusPoint, targetZoom, { animate: true });
      setZoomKeyMode(lower === 'z' ? 'in' : 'out');
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if (lower === activeZoomKeyRef.current) restoreView();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', restoreView);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', restoreView);
    };
  }, []);

  // Re-style state choropleth whenever business scores, mode, heatmap toggle, style, or selected state changes
  useEffect(() => {
    stateLayerMapRef.current.forEach((layer, abbr) => {
      applyStateStyle(layer, abbr);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateBusiness, activeLayers.heatmap, selectedStateAbbr, mapStyle]);

  // Sync zoom automatically when selectedStateAbbr changes externally (dropdown, top-5 strip, predicted map, search)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!selectedStateAbbr) {
      lastZoomedStateRef.current = null;
      return;
    }
    if (lastZoomedStateRef.current === selectedStateAbbr) return;
    if (selectedStateAbbr === 'AK') {
      lastZoomedStateRef.current = 'AK';
      map.fitBounds(ALASKA_BOUNDS, { padding: [24, 24], maxZoom: 6, animate: true, duration: 0.55 });
      return;
    }
    if (selectedStateAbbr === 'HI') {
      lastZoomedStateRef.current = 'HI';
      map.fitBounds(HAWAII_BOUNDS, { padding: [28, 28], maxZoom: 8.5, animate: true, duration: 0.55 });
      return;
    }
    const bounds = stateBoundsMapRef.current.get(selectedStateAbbr);
    if (bounds) {
      lastZoomedStateRef.current = selectedStateAbbr;
      map.fitBounds(bounds, {
        padding: [36, 36],
        maxZoom: 8.5,
        animate: true,
        duration: 0.55,
      });
    }
  }, [selectedStateAbbr]);

  // Render shipping lanes & interstate vector overlay
  useEffect(() => {
    const shippingGroup = shippingGroupRef.current;
    const roadsGroup = roadsGroupRef.current;
    if (!shippingGroup || !roadsGroup) return;

    shippingGroup.clearLayers();
    if (activeLayers.shipping) {
      for (const lane of SHIPPING_LANES) {
        const latlngs = lane.points.map(([lon, lat]) => [lat, lon] as [number, number]);
        L.polyline(latlngs, {
          pane: 'vectorsPane',
          color: '#38BDF8',
          weight: 2,
          opacity: 0.72,
          dashArray: '6 5',
          interactive: false,
        }).addTo(shippingGroup);
      }
    }

    roadsGroup.clearLayers();
    if (activeLayers.road) {
      for (const hw of INTERSTATE_HIGHWAYS) {
        const latlngs = hw.points.map(([lon, lat]) => [lat, lon] as [number, number]);
        L.polyline(latlngs, {
          pane: 'vectorsPane',
          color: mapStyle === 'dark' ? '#CBD5E1' : '#1E293B',
          weight: zoomLevel >= 6.5 ? 2.2 : 1.5,
          opacity: mapStyle === 'dark' ? 0.62 : 0.26,
          interactive: false,
        }).addTo(roadsGroup);

        if (zoomLevel >= 5.5 && mapStyle === 'dark' && zoomLevel < 8.5) {
          const midIdx = Math.floor(latlngs.length / 2);
          L.marker(latlngs[midIdx], {
            pane: 'markersPane',
            interactive: false,
            icon: L.divIcon({
              className: '',
              html: `<div style="transform:translate(-50%,-50%);background:#0F172A;border:1px solid #475569;border-radius:3px;padding:1px 4px;font:600 9px 'IBM Plex Mono',monospace;color:#E2E8F0;white-space:nowrap;">${escapeHtml(hw.name)}</div>`,
              iconSize: [0, 0],
            }),
          }).addTo(roadsGroup);
        }
      }
    }
  }, [activeLayers.road, activeLayers.shipping, mapStyle, zoomLevel]);

  // Render Capitals & Cities/Towns progressively by zoom
  useEffect(() => {
    const capitalsGroup = capitalsGroupRef.current;
    const citiesGroup = citiesGroupRef.current;
    if (!capitalsGroup || !citiesGroup) return;

    const basemapHasDenseLabels = mapStyle !== 'dark' || zoomLevel >= 8.5;

    capitalsGroup.clearLayers();
    if (activeLayers.capitals && zoomLevel >= 5.0) {
      for (const cap of STATE_CAPITALS) {
        const showLabel = zoomLevel >= 5.25 && !basemapHasDenseLabels;
        const marker = L.marker([cap.lat, cap.lon], {
          pane: 'markersPane',
          zIndexOffset: 260,
          icon: L.divIcon({
            className: '',
            html:
              `<div style="position:relative;transform:translate(-50%,-50%);display:flex;align-items:center;gap:4px;white-space:nowrap;">` +
              `<span style="width:7px;height:7px;border-radius:999px;background:#FBBF24;border:1.5px solid #0B1018;display:inline-block;flex-shrink:0;"></span>` +
              (showLabel
                ? `<span style="font:600 10px 'Plus Jakarta Sans',sans-serif;color:#FEF3C7;text-shadow:0 1px 3px #000,0 0 2px #000;">${escapeHtml(cap.name)}</span>`
                : '') +
              `</div>`,
            iconSize: [0, 0],
          }),
        });
        marker.bindTooltip(`${cap.name}, ${cap.state} (Capital)`, {
          direction: 'top',
          className: 'choke-tooltip',
        });
        marker.on('click', () => {
          setSelectedAircraftHex(null);
          onSelectState(cap.state);
        });
        marker.addTo(capitalsGroup);
      }
    }

    citiesGroup.clearLayers();
    if (activeLayers.cities && zoomLevel >= 4.75) {
      for (const ct of CITIES_AND_TOWNS) {
        if (ct.kind === 'town' && zoomLevel < 6.25) continue;
        const showLabel =
          !basemapHasDenseLabels && (ct.kind === 'major' ? zoomLevel >= 5.25 : zoomLevel >= 6.5);
        const size = ct.kind === 'major' ? 5 : 4;
        const marker = L.marker([ct.lat, ct.lon], {
          pane: 'markersPane',
          icon: L.divIcon({
            className: '',
            html:
              `<div style="position:relative;transform:translate(-50%,-50%);display:flex;align-items:center;gap:3px;white-space:nowrap;">` +
              `<span style="width:${size}px;height:${size}px;border-radius:999px;background:${ct.kind === 'major' ? '#E2E8F0' : '#94A3B8'};border:1px solid #0B1018;display:inline-block;flex-shrink:0;"></span>` +
              (showLabel
                ? `<span style="font:500 ${ct.kind === 'major' ? 9.5 : 9}px 'Plus Jakarta Sans',sans-serif;color:#E2E8F0;text-shadow:0 1px 3px #000,0 0 2px #000;">${escapeHtml(ct.name)}</span>`
                : '') +
              `</div>`,
            iconSize: [0, 0],
          }),
        });
        marker.bindTooltip(`${ct.name}, ${ct.state}`, {
          direction: 'top',
          className: 'choke-tooltip',
        });
        marker.addTo(citiesGroup);
      }
    }
  }, [activeLayers.capitals, activeLayers.cities, mapStyle, onSelectState, zoomLevel]);

  // Render Weather anchors (14 interior + hub weather halos)
  useEffect(() => {
    const group = weatherGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!activeLayers.weather) return;

    for (const wx of regionalWeather) {
      const isSevere = wx.severity >= 0.42;
      L.marker([wx.lat, wx.lon], {
        pane: 'markersPane',
        interactive: false,
        icon: L.divIcon({
          className: '',
          html:
            `<div style="transform:translate(-50%,-185%);background:${isSevere ? 'rgba(120,53,15,0.82)' : 'rgba(12,74,110,0.82)'};border:1px solid ${isSevere ? 'rgba(251,191,36,0.75)' : 'rgba(56,189,248,0.65)'};border-radius:4px;padding:1px 4px;font:600 9px 'IBM Plex Mono',monospace;color:${isSevere ? '#FEF3C7' : '#E0F2FE'};white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.6);">` +
            `${cToF(wx.tempC)}°F` +
            `</div>`,
          iconSize: [0, 0],
        }),
      }).addTo(group);
    }
  }, [activeLayers.weather, regionalWeather]);

  // Render Major US Airports (all 50 states incl. AK & HI) with live FAA delay status
  useEffect(() => {
    const group = airportsGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!activeLayers.airports) return;

    const showCode = zoomLevel >= 5.0;
    for (const apt of MAJOR_AIRPORTS) {
      const delay = faaDelays[apt.code];
      const hasDelay = Boolean(delay && delay.type !== 'Normal');
      const color = hasDelay ? '#F43F5E' : apt.tier === 'international' ? '#F8FAFC' : '#CBD5E1';
      const ring = hasDelay ? '#F43F5E' : '#38BDF8';
      const size = apt.tier === 'international' ? 11 : 9;

      const marker = L.marker([apt.lat, apt.lon], {
        pane: 'markersPane',
        zIndexOffset: hasDelay ? 600 : 250,
        alt: `${apt.code} ${apt.name}`,
        icon: L.divIcon({
          className: '',
          html:
            `<div style="position:relative;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:1px;cursor:pointer;white-space:nowrap;">` +
            `<span style="width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;background:rgba(11,17,28,0.94);border:1.5px solid ${ring};box-shadow:0 1px 3px rgba(0,0,0,0.8);font:700 8px 'IBM Plex Mono',monospace;color:${color};line-height:1;">✈</span>` +
            (showCode
              ? `<span style="background:rgba(11,16,24,0.86);border-radius:2px;padding:0 2px;font:600 8.5px 'IBM Plex Mono',monospace;color:${hasDelay ? '#FDA4AF' : '#E2E8F0'};line-height:1.2;margin-top:1px;">${escapeHtml(apt.code)}</span>`
              : '') +
            `</div>`,
          iconSize: [0, 0],
        }),
      });
      marker.bindTooltip(
        `<div style="font-family:IBM Plex Mono,monospace;">` +
          `<div style="font-weight:700;color:#F8FAFC;">${escapeHtml(apt.code)} · ${escapeHtml(apt.city)}, ${escapeHtml(apt.state)}</div>` +
          `<div style="color:#CBD5E1;font-size:10px;">${escapeHtml(apt.name)}</div>` +
          (hasDelay && delay
            ? `<div style="color:#FDA4AF;font-size:10px;margin-top:2px;">FAA: ${escapeHtml(delay.type)} (${delay.avgMinutes}m avg)</div>`
            : `<div style="color:#6EE7B7;font-size:10px;margin-top:2px;">FAA: Normal ops</div>`) +
          `</div>`,
        { direction: 'top', className: 'choke-tooltip' },
      );
      marker.on('click', () => {
        setSelectedAircraftHex(null);
        setSelectedVesselMmsi(null);
        mapRef.current?.setView([apt.lat, apt.lon], Math.max(9.5, mapRef.current.getZoom()), { animate: true });
      });
      marker.addTo(group);
    }
  }, [activeLayers.airports, faaDelays, zoomLevel]);

  // Render Live AIS Boats & Vessels
  useEffect(() => {
    const group = boatsGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!activeLayers.boats || !vessels) return;

    const showNames = zoomLevel >= 8.5;
    for (const v of vessels.vessels) {
      const isSel = v.mmsi === selectedVesselMmsi;
      const color = isSel ? '#FFFFFF' : vesselCategoryColor(v.category);
      const scale = isSel ? 1.45 : 1.0;

      const marker = L.marker([v.lat, v.lon], {
        pane: 'markersPane',
        zIndexOffset: isSel ? 950 : 140,
        alt: `${v.name} (${v.categoryLabel})`,
        icon: L.divIcon({
          className: '',
          html:
            `<div data-vessel-mmsi="${escapeHtml(v.mmsi)}" style="position:relative;transform:translate(-50%,-50%);display:flex;align-items:center;gap:3px;cursor:pointer;">` +
            `<svg width="13" height="13" viewBox="-7 -7 14 14" style="transform:rotate(${v.headingDeg}deg) scale(${scale});filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));flex-shrink:0;">` +
            `<path d="M0,-6 L4,2.5 L2.8,5.5 L-2.8,5.5 L-4,2.5 Z" fill="${color}" stroke="#080D15" stroke-width="0.9"/>` +
            `</svg>` +
            (showNames || isSel
              ? `<span style="font:600 9px 'IBM Plex Mono',monospace;color:${isSel ? '#FFFFFF' : color};text-shadow:0 1px 2px #000,0 0 2px #000;white-space:nowrap;">${escapeHtml(v.name)}</span>`
              : '') +
            `</div>`,
          iconSize: [0, 0],
        }),
      });
      marker.bindTooltip(
        `<div style="font-family:IBM Plex Mono,monospace;">` +
          `<div style="font-weight:700;color:#F8FAFC;">${escapeHtml(v.name)}</div>` +
          `<div style="color:#CBD5E1;font-size:10px;">${escapeHtml(v.categoryLabel)} · ${v.speedKt} kt · ${v.headingDeg}°</div>` +
          `<div style="color:#94A3B8;font-size:10px;">Flag: ${escapeHtml(v.flag)}${v.lengthM ? ` · ${v.lengthM}m` : ''} · ${escapeHtml(v.region)}</div>` +
          `</div>`,
        { direction: 'top', className: 'choke-tooltip' },
      );
      marker.on('click', () => {
        setSelectedAircraftHex(null);
        setSelectedVesselMmsi(v.mmsi);
      });
      marker.addTo(group);
    }
  }, [activeLayers.boats, selectedVesselMmsi, vessels, zoomLevel]);

  // Render Live ADS-B Flights
  useEffect(() => {
    const group = flightsGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!activeLayers.flights || !flights) return;

    const showCallsigns = zoomLevel >= 6.5;
    for (const ac of flights.aircraft) {
      const isSel = ac.hex === selectedAircraftHex;
      const color = isSel ? '#FFFFFF' : '#38BDF8';
      const scale = isSel ? 1.35 : 0.95;
      const marker = L.marker([ac.lat, ac.lon], {
        pane: 'markersPane',
        zIndexOffset: isSel ? 900 : 100,
        icon: L.divIcon({
          className: '',
          html:
            `<div style="position:relative;transform:translate(-50%,-50%);display:flex;align-items:center;gap:3px;cursor:pointer;">` +
            `<svg width="16" height="16" viewBox="-8 -8 16 16" style="transform:rotate(${ac.headingDeg}deg) scale(${scale});filter:drop-shadow(0 1px 2px rgba(0,0,0,0.8));flex-shrink:0;">` +
            `<path d="M0,-6 L2,-1 L5.5,1.5 L5.5,2.7 L1.4,1.6 L1.2,4.6 L2.6,5.8 L2.6,6.6 L0,5.8 L-2.6,6.6 L-2.6,5.8 L-1.2,4.6 L-1.4,1.6 L-5.5,2.7 L-5.5,1.5 L-2,-1 Z" fill="${color}" stroke="#080D15" stroke-width="0.7"/>` +
            `</svg>` +
            (showCallsigns || isSel
              ? `<span style="font:600 9px 'IBM Plex Mono',monospace;color:${isSel ? '#FFFFFF' : '#BAE6FD'};text-shadow:0 1px 2px #000,0 0 2px #000;white-space:nowrap;">${escapeHtml(ac.callsign)}</span>`
              : '') +
            `</div>`,
          iconSize: [0, 0],
        }),
      });
      marker.bindTooltip(
        `${ac.callsign} (${ac.type}) · ${ac.altitudeFt.toLocaleString()} ft · ${ac.groundSpeedKt} kt`,
        { direction: 'top', className: 'choke-tooltip' },
      );
      marker.on('click', () => {
        setSelectedVesselMmsi(null);
        setSelectedAircraftHex(ac.hex);
      });
      marker.addTo(group);
    }
  }, [activeLayers.flights, flights, selectedAircraftHex, zoomLevel]);

  // Render 10 Multimodal Hub Markers & FAA Delay Diamonds
  useEffect(() => {
    const group = hubsGroupRef.current;
    if (!group) return;
    group.clearLayers();

    for (const hub of HUBS) {
      const score = scores[hub.id] ?? 0;
      const obs = observations[hub.id];
      const isSelected = hub.id === selectedHubId;
      const tone = scoreTone(score);
      const hasAirDelay = activeLayers.air && obs && obs.airDelay.type !== 'Normal';
      const size = Math.round(24 + (score / 100) * 14);

      const marker = L.marker([hub.lat, hub.lon], {
        pane: 'markersPane',
        zIndexOffset: isSelected ? 1200 : 400,
        alt: `${hub.name}, surge score ${score.toFixed(1)}`,
        title: `${hub.name}, surge score ${score.toFixed(1)}`,
        icon: L.divIcon({
          className: '',
          html:
            `<div style="position:relative;transform:translate(-50%,-50%);cursor:pointer;display:flex;flex-direction:column;align-items:center;">` +
            `<div style="font:700 9.5px 'IBM Plex Mono',monospace;color:#F8FAFC;text-shadow:0 1px 3px #000,0 0 3px #000;margin-bottom:2px;line-height:1;">${escapeHtml(hub.airportCode)}</div>` +
            `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">` +
            `<span style="position:absolute;inset:0;border-radius:999px;background:${tone};opacity:${isSelected ? 0.34 : 0.2};border:${isSelected ? 2 : 1.5}px solid ${tone};"></span>` +
            (hasAirDelay
              ? `<span style="position:absolute;width:20px;height:20px;border:1.5px solid #F43F5E;border-radius:3px;transform:rotate(45deg);"></span>`
              : '') +
            `<span style="position:relative;width:${isSelected ? 10 : 8}px;height:${isSelected ? 10 : 8}px;border-radius:999px;background:${isSelected ? '#FFFFFF' : tone};border:1.5px solid #080D15;"></span>` +
            `</div>` +
            `<div style="font:600 9px 'IBM Plex Mono',monospace;color:#E2E8F0;text-shadow:0 1px 3px #000,0 0 3px #000;margin-top:2px;line-height:1;">${score.toFixed(0)}</div>` +
            `</div>`,
          iconSize: [0, 0],
        }),
      });
      marker.on('click', () => {
        onSelectHub(hub.id);
        setSelectedAircraftHex(null);
        setSelectedVesselMmsi(null);
      });
      marker.addTo(group);
    }
  }, [activeLayers.air, observations, onSelectHub, scores, selectedHubId]);

  // Search index across states, hubs, capitals, cities/towns, and live aircraft
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: SearchItem[] = [];

    for (const st of stateBusiness.ranked) {
      if (st.name.toLowerCase().includes(q) || st.abbr.toLowerCase() === q) {
        const cap = STATE_CAPITALS.find((c) => c.state === st.abbr);
        matches.push({
          id: `st-${st.abbr}`,
          label: `${st.name} (${st.abbr})`,
          meta: `#${st.rank} · ${st.score.toFixed(1)}`,
          kind: 'state',
          lat: cap?.lat ?? 39,
          lon: cap?.lon ?? -96,
          targetZoom: 6.5,
          stateAbbr: st.abbr,
        });
      }
    }

    for (const hub of HUBS) {
      if (
        hub.name.toLowerCase().includes(q) ||
        hub.airportCode.toLowerCase().includes(q) ||
        hub.code.toLowerCase().includes(q)
      ) {
        matches.push({
          id: `hub-${hub.id}`,
          label: `${hub.name} (${hub.airportCode})`,
          meta: 'Hub',
          kind: 'hub',
          lat: hub.lat,
          lon: hub.lon,
          targetZoom: 9,
          hubId: hub.id,
        });
      }
    }

    for (const cap of STATE_CAPITALS) {
      if (cap.name.toLowerCase().includes(q)) {
        matches.push({
          id: cap.id,
          label: `${cap.name}, ${cap.state}`,
          meta: 'Capital',
          kind: 'capital',
          lat: cap.lat,
          lon: cap.lon,
          targetZoom: 10,
          stateAbbr: cap.state,
        });
      }
    }

    for (const ct of CITIES_AND_TOWNS) {
      if (ct.name.toLowerCase().includes(q)) {
        matches.push({
          id: ct.id,
          label: `${ct.name}, ${ct.state}`,
          meta: ct.kind === 'major' ? 'City' : 'Town',
          kind: 'city',
          lat: ct.lat,
          lon: ct.lon,
          targetZoom: 10,
          stateAbbr: ct.state,
        });
      }
    }

    for (const apt of MAJOR_AIRPORTS) {
      if (
        apt.code.toLowerCase().includes(q) ||
        apt.name.toLowerCase().includes(q) ||
        apt.city.toLowerCase().includes(q)
      ) {
        matches.push({
          id: `apt-${apt.code}`,
          label: `${apt.code} — ${apt.name}`,
          meta: 'Airport',
          kind: 'airport',
          lat: apt.lat,
          lon: apt.lon,
          targetZoom: 10.5,
          stateAbbr: apt.state,
        });
      }
    }

    for (const ac of flights?.aircraft ?? []) {
      if (
        ac.callsign.toLowerCase().includes(q) ||
        ac.registration.toLowerCase().includes(q) ||
        ac.type.toLowerCase().includes(q)
      ) {
        matches.push({
          id: `ac-${ac.hex}`,
          label: `${ac.callsign} (${ac.type})`,
          meta: `FL${Math.round(ac.altitudeFt / 100)}`,
          kind: 'flight',
          lat: ac.lat,
          lon: ac.lon,
          targetZoom: 9,
          aircraftHex: ac.hex,
        });
      }
    }

    for (const v of vessels?.vessels ?? []) {
      if (
        v.name.toLowerCase().includes(q) ||
        v.mmsi.includes(q) ||
        v.callsign.toLowerCase().includes(q) ||
        v.categoryLabel.toLowerCase().includes(q)
      ) {
        matches.push({
          id: `ves-${v.mmsi}`,
          label: `${v.name} (${v.categoryLabel})`,
          meta: `${v.speedKt} kt`,
          kind: 'boat',
          lat: v.lat,
          lon: v.lon,
          targetZoom: 10,
          vesselMmsi: v.mmsi,
        });
      }
    }

    return matches.slice(0, 10);
  }, [flights, searchQuery, stateBusiness.ranked, vessels]);

  const handleSelectSearch = (item: SearchItem) => {
    const map = mapRef.current;
    if (item.kind === 'state' && item.stateAbbr) {
      setSelectedAircraftHex(null);
      setSelectedVesselMmsi(null);
      onSelectState(item.stateAbbr);
      if (map) {
        lastZoomedStateRef.current = item.stateAbbr;
        if (item.stateAbbr === 'AK') {
          map.fitBounds(ALASKA_BOUNDS, { padding: [24, 24], maxZoom: 6, animate: true });
        } else if (item.stateAbbr === 'HI') {
          map.fitBounds(HAWAII_BOUNDS, { padding: [28, 28], maxZoom: 8.5, animate: true });
        } else {
          const bounds = stateBoundsMapRef.current.get(item.stateAbbr);
          if (bounds) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 8.5, animate: true });
        }
      }
    } else {
      if (map) {
        map.setView([item.lat, item.lon], item.targetZoom, { animate: true });
      }
      if (item.hubId) {
        onSelectHub(item.hubId);
        setSelectedAircraftHex(null);
        setSelectedVesselMmsi(null);
      } else if (item.aircraftHex) {
        setSelectedVesselMmsi(null);
        setSelectedAircraftHex(item.aircraftHex);
      } else if (item.vesselMmsi) {
        setSelectedAircraftHex(null);
        setSelectedVesselMmsi(item.vesselMmsi);
      } else if (item.stateAbbr) {
        lastZoomedStateRef.current = item.stateAbbr;
        onSelectState(item.stateAbbr);
      }
    }
    setSearchQuery('');
    setSearchOpen(false);
  };

  const handleResetFullUs = () => {
    lastZoomedStateRef.current = null;
    onSelectState(null);
    setSelectedAircraftHex(null);
    setSelectedVesselMmsi(null);
    mapRef.current?.fitBounds(US_BOUNDS, { padding: [10, 10], animate: true });
  };

  const handleJumpRegion = (region: 'us' | 'ak' | 'hi') => {
    setSelectedAircraftHex(null);
    setSelectedVesselMmsi(null);
    if (region === 'us') {
      handleResetFullUs();
    } else if (region === 'ak') {
      lastZoomedStateRef.current = 'AK';
      onSelectState('AK');
      mapRef.current?.fitBounds(ALASKA_BOUNDS, { padding: [24, 24], maxZoom: 6, animate: true });
    } else {
      lastZoomedStateRef.current = 'HI';
      onSelectState('HI');
      mapRef.current?.fitBounds(HAWAII_BOUNDS, { padding: [28, 28], maxZoom: 8.5, animate: true });
    }
  };

  const handleZoomStreetLevel = () => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedStateAbbr === 'AK') {
      map.setView([61.218, -149.9], Math.max(11, map.getZoom() + 2), { animate: true });
    } else if (selectedStateCapital) {
      map.setView([selectedStateCapital.lat, selectedStateCapital.lon], Math.max(11, map.getZoom() + 2), {
        animate: true,
      });
    } else {
      map.zoomIn(2);
    }
  };

  const handleStateDropdownChange = (val: string) => {
    if (!val) {
      handleResetFullUs();
      return;
    }
    setSelectedAircraftHex(null);
    setSelectedVesselMmsi(null);
    onSelectState(val);
    if (!mapRef.current) return;
    lastZoomedStateRef.current = val;
    if (val === 'AK') {
      mapRef.current.fitBounds(ALASKA_BOUNDS, { padding: [24, 24], maxZoom: 6, animate: true });
    } else if (val === 'HI') {
      mapRef.current.fitBounds(HAWAII_BOUNDS, { padding: [28, 28], maxZoom: 8.5, animate: true });
    } else {
      const bounds = stateBoundsMapRef.current.get(val);
      if (bounds) {
        mapRef.current.fitBounds(bounds, { padding: [36, 36], maxZoom: 8.5, animate: true });
      }
    }
  };

  const liveFlightCount = flights?.totalObserved ?? 0;
  const displayedFlightCount = flights?.aircraft.length ?? 0;
  const liveVesselCount = vessels?.totalObserved ?? 0;
  const displayedVesselCount = vessels?.vessels.length ?? 0;

  return (
    <section
      aria-label="United States detailed business heatmap and roadmap"
      className="flex h-full flex-col rounded-lg border border-slate-800 bg-[#0F1622]"
    >
      {/* Map Header Controls */}
      <div className="flex flex-col gap-2.5 border-b border-slate-800/80 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              US Detailed Roadmap, Airports, Flights &amp; Live Boats
            </h2>
            <p className="text-xs text-slate-400">
              All 50 states + DC ·{' '}
              {flights?.source === 'adsb-lol-live'
                ? `${displayedFlightCount} of ${liveFlightCount.toLocaleString()} flights`
                : 'Flights syncing'}{' '}
              ·{' '}
              {vessels?.source === 'openwaters-ais-live'
                ? `${displayedVesselCount} of ${liveVesselCount.toLocaleString()} boats`
                : 'Boats syncing'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick region jump (Contiguous US / Alaska / Hawaii) */}
            <div
              role="group"
              aria-label="Jump to US region"
              className="flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-900/90 p-0.5"
            >
              <button
                type="button"
                onClick={() => handleJumpRegion('us')}
                className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedStateAbbr !== 'AK' && selectedStateAbbr !== 'HI'
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Lower 48
              </button>
              <button
                type="button"
                onClick={() => handleJumpRegion('ak')}
                className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedStateAbbr === 'AK'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Alaska
              </button>
              <button
                type="button"
                onClick={() => handleJumpRegion('hi')}
                className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedStateAbbr === 'HI'
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Hawaii
              </button>
            </div>

            {/* Basemap Style Toggle */}
            <div
              role="group"
              aria-label="Choose map style"
              className="flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-900/90 p-0.5"
            >
              {MAP_STYLE_OPTIONS.map((opt) => {
                const active = mapStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMapStyle(opt.id)}
                    className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* State Select Dropdown + Search/Jump */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-1.5 sm:w-64">
            <label htmlFor="state-select-dropdown" className="sr-only">
              Select a state to zoom in
            </label>
            <select
              id="state-select-dropdown"
              aria-label="Select a state to zoom in"
              value={selectedStateAbbr ?? ''}
              onChange={(e) => handleStateDropdownChange(e.target.value)}
              className="w-full rounded-md border border-slate-700/90 bg-slate-900/95 px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            >
              <option value="">All US States (Full View)</option>
              {stateBusiness.ranked.map((st) => (
                <option key={st.abbr} value={st.abbr}>
                  #{st.rank} {st.name} ({st.abbr}) — {st.score.toFixed(1)}
                </option>
              ))}
            </select>
            {selectedStateAbbr && (
              <button
                type="button"
                onClick={handleResetFullUs}
                title="Reset to full US"
                aria-label="Reset to full US view"
                className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900/90 px-2 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden md:inline">US</span>
              </button>
            )}
          </div>

          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Jump to state, airport, city, boat, or flight…"
              aria-label="Search map for state, airport, city, hub, live boat, or flight"
              className="w-full rounded-md border border-slate-700/80 bg-slate-900/90 py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {searchOpen && searchResults.length > 0 && (
              <ul
                role="listbox"
                aria-label="Map search results"
                className="absolute left-0 right-0 top-full z-[1200] mt-1 overflow-hidden rounded-md border border-slate-700 bg-[#0D1420] shadow-xl"
              >
                {searchResults.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectSearch(item);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800/80"
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">
                        {item.meta}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Layer toggles row */}
        <div
          role="group"
          aria-label="Toggle map signal layers"
          className="flex flex-wrap items-center gap-1 rounded-md bg-slate-900/90 p-1"
        >
          {LAYER_LABELS.map((layer) => {
            const on = activeLayers[layer.id];
            return (
              <button
                key={layer.id}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleLayer(layer.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  on ? 'bg-slate-800 text-cyan-300' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {layer.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Leaflet Map Stage */}
      <div className="relative h-[400px] sm:h-[480px] lg:h-[520px] w-full overflow-hidden bg-[#080D15]">
        <div
          ref={containerRef}
          data-testid="corridor-map"
          className="choke-leaflet h-full w-full"
          aria-label="Interactive US roadmap with state business heatmap, live satellite clouds, radar, highways, streets, cities, weather, and live flights"
        />

        {/* Hold-Z / Hold-X Cursor Zoom Reticle */}
        {zoomKeyMode && cursorPx && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute z-[850] h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
              zoomKeyMode === 'in'
                ? 'border-cyan-400/90 shadow-[0_0_16px_rgba(34,211,238,0.4)]'
                : 'border-amber-400/90 shadow-[0_0_16px_rgba(251,191,36,0.35)]'
            }`}
            style={{ left: cursorPx.x, top: cursorPx.y }}
          />
        )}
        {zoomKeyMode && (
          <div
            className={`pointer-events-none absolute right-3 top-3 z-[850] rounded-full border bg-[#0B111C]/92 px-3 py-1 font-mono text-[11px] font-medium shadow-lg ${
              zoomKeyMode === 'in'
                ? 'border-cyan-500/60 text-cyan-200'
                : 'border-amber-500/60 text-amber-200'
            }`}
          >
            {zoomKeyMode === 'in'
              ? 'Z-Zoom In · Release Z to restore'
              : 'X-Zoom Out · Release X to restore'}
          </div>
        )}

        {/* Selected Live Aircraft Inspector Card */}
        {selectedAircraft && (
          <div className="absolute left-3 top-3 z-[800] w-60 rounded-md border border-slate-700/90 bg-[#0B111C]/95 p-3 shadow-xl backdrop-blur-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-sm font-semibold text-sky-300">
                  {selectedAircraft.callsign}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {selectedAircraft.type} · {selectedAircraft.registration}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAircraftHex(null)}
                aria-label="Close flight details"
                className="text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-800 pt-2 text-[11px]">
              <div>
                <span className="text-slate-500">Altitude</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedAircraft.altitudeFt.toLocaleString()} ft
                </div>
              </div>
              <div>
                <span className="text-slate-500">Speed</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedAircraft.groundSpeedKt} kt
                </div>
              </div>
              <div>
                <span className="text-slate-500">Heading</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedAircraft.headingDeg}°
                </div>
              </div>
              <div>
                <span className="text-slate-500">Climb</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedAircraft.verticalRateFpm > 0 ? '+' : ''}
                  {selectedAircraft.verticalRateFpm} fpm
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Selected Live Vessel Inspector Card */}
        {selectedVessel && (
          <div className="absolute left-3 top-3 z-[800] w-64 rounded-md border border-slate-700/90 bg-[#0B111C]/95 p-3 shadow-xl backdrop-blur-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: vesselCategoryColor(selectedVessel.category) }}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-sm font-semibold text-teal-300 truncate max-w-[170px]">
                    {selectedVessel.name}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  {selectedVessel.categoryLabel} · {selectedVessel.region}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVesselMmsi(null)}
                aria-label="Close vessel details"
                className="text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-800 pt-2 text-[11px]">
              <div>
                <span className="text-slate-500">Speed</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedVessel.speedKt} kt
                </div>
              </div>
              <div>
                <span className="text-slate-500">Course</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedVessel.headingDeg}°
                </div>
              </div>
              <div>
                <span className="text-slate-500">MMSI</span>
                <div className="font-mono text-slate-200 tabular-nums">
                  {selectedVessel.mmsi}
                </div>
              </div>
              <div>
                <span className="text-slate-500">Flag / Call</span>
                <div className="font-mono text-slate-200">
                  {selectedVessel.flag} · {selectedVessel.callsign}
                </div>
              </div>
              {selectedVessel.lengthM && (
                <div>
                  <span className="text-slate-500">Dimensions</span>
                  <div className="font-mono text-slate-200 tabular-nums">
                    {selectedVessel.lengthM}m × {selectedVessel.beamM ?? '—'}m
                  </div>
                </div>
              )}
              <div>
                <span className="text-slate-500">Destination</span>
                <div className="font-mono text-slate-200 truncate">
                  {selectedVessel.destination}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Selected State Business & Zoom Inspector Card */}
        {!selectedAircraft && !selectedVessel && selectedStateInfo && (
          <div className="absolute left-3 top-3 z-[800] w-64 rounded-md border border-slate-700/90 bg-[#0B111C]/95 p-3 shadow-xl backdrop-blur-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: businessColor(
                        selectedStateInfo.score,
                        stateBusiness.minScore,
                        stateBusiness.maxScore,
                      ),
                    }}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-slate-100">
                    {selectedStateInfo.name}
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    {selectedStateInfo.abbr}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                  Rank <span className="text-slate-100 font-semibold">#{selectedStateInfo.rank}</span> of{' '}
                  {stateBusiness.ranked.length} · {selectedStateInfo.tier} business
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetFullUs}
                aria-label="Close state details and reset map"
                className="text-slate-500 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-2 flex items-baseline justify-between border-t border-slate-800 pt-2">
              <span className="text-[11px] text-slate-400">
                Score ({businessMode})
              </span>
              <span className="font-mono text-xl font-semibold text-slate-50 tabular-nums">
                {selectedStateInfo.score.toFixed(1)}
              </span>
            </div>

            {/* 4-vertical mini bars */}
            <div className="mt-2 space-y-1.5">
              {(['rideshare', 'freight', 'hospitality', 'retail'] as const).map((m) => {
                const val = selectedStateInfo.modeScores[m];
                return (
                  <div key={m} className="space-y-0.5">
                    <div className="flex justify-between text-[10px]">
                      <span className="capitalize text-slate-400">{m}</span>
                      <span className="font-mono text-slate-200 tabular-nums">{val.toFixed(1)}</span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, val)}%`,
                          backgroundColor: businessColor(
                            val,
                            stateBusiness.minScore,
                            stateBusiness.maxScore,
                          ),
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2.5 space-y-1 border-t border-slate-800 pt-2 text-[11px] text-slate-300">
              {selectedStateCapital && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Capital</span>
                  <span className="text-amber-300">{selectedStateCapital.name}</span>
                </div>
              )}
              {selectedStateInfo.weatherTempC !== null && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Weather</span>
                  <span className="font-mono text-right">
                    {cToF(selectedStateInfo.weatherTempC)}°F · {selectedStateInfo.weatherCondition}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Nearest hub</span>
                <button
                  type="button"
                  onClick={() => onSelectHub(selectedStateInfo.nearestHubId)}
                  className="font-mono text-cyan-400 hover:text-cyan-300"
                >
                  {selectedStateInfo.nearestHubCode} ({selectedStateInfo.nearestHubDistanceKm} km)
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleZoomStreetLevel}
                className="flex flex-1 items-center justify-center gap-1 rounded bg-cyan-500/20 py-1.5 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/30"
              >
                <ZoomIn className="h-3 w-3" />
                Street Zoom
              </button>
              <button
                type="button"
                onClick={handleResetFullUs}
                className="flex items-center justify-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                <LocateFixed className="h-3 w-3" />
                Full US
              </button>
            </div>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="absolute bottom-7 right-3 z-[800] flex flex-col gap-1 rounded-md border border-slate-700/80 bg-[#0B111C]/90 p-1 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn(1)}
            aria-label="Zoom in map"
            className="flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut(1)}
            aria-label="Zoom out map"
            className="flex h-7 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetFullUs}
            aria-label="Reset map zoom"
            className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Zoom level badge (bottom left) */}
        <div className="pointer-events-none absolute bottom-7 left-3 z-[750] rounded bg-[#0B111C]/88 px-2 py-1 font-mono text-[10px] text-slate-300">
          z{zoomLevel.toFixed(1)}
          <span className="hidden sm:inline">
            {' '}
            · {zoomLevel >= 9 ? 'Street detail' : zoomLevel >= 5.25 ? 'Capitals & highways' : 'Click state to zoom'}
          </span>
          <span className="hidden lg:inline text-cyan-300/90">
            {' '}
            ·{' '}
            {zoomKeyMode === 'in'
              ? 'Release Z to restore'
              : zoomKeyMode === 'out'
                ? 'Release X to restore'
                : 'Hold Z in · X out'}
          </span>
        </div>
      </div>

      {/* Business Color Map Scale & Legend */}
      <div className="flex flex-col gap-2 border-t border-slate-800/80 px-4 py-2.5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="shrink-0 text-[11px] font-medium text-slate-300">
            Business ({businessMode}):
          </span>
          <span className="font-mono text-[10px] text-blue-300 tabular-nums">
            Low {stateBusiness.minScore.toFixed(0)}
          </span>
          <div
            className="h-2.5 w-36 sm:w-48 rounded-full border border-slate-700/80 shrink-0"
            style={{ background: GRADIENT_CSS }}
            role="img"
            aria-label="Color scale from lowest business activity in blue through green and amber to highest in red"
          />
          <span className="font-mono text-[10px] text-rose-300 tabular-nums">
            High {stateBusiness.maxScore.toFixed(0)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-200/80" aria-hidden="true" />
            Live IR
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
            Radar
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden="true" />
            Capital (z5+)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-slate-200 font-mono text-[10px]" aria-hidden="true">✈</span>
            Airport
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-teal-300" aria-hidden="true">▲</span>
            Boat
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-sky-400" aria-hidden="true">▲</span>
            Flight
          </span>
        </div>
      </div>
    </section>
  );
}
