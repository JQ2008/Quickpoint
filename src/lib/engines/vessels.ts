import { LiveVessel, VesselCategory } from '../../types/chokepoint';

export interface OpenWatersFeature {
  id?: number | string;
  geometry?: {
    type?: string;
    coordinates?: [number, number];
  };
  properties?: {
    mmsi?: number | string;
    name?: string;
    callsign?: string;
    flag?: string;
    type?: number;
    length?: number;
    beam?: number;
    sog?: number;
    cog?: number;
    destination?: string;
    position_at?: string;
    seen?: string;
  };
}

export function classifyAisVesselType(typeCode: number): { category: VesselCategory; label: string } {
  if (!Number.isFinite(typeCode) || typeCode <= 0) return { category: 'other', label: 'Vessel' };
  if (typeCode === 30) return { category: 'fishing', label: 'Fishing' };
  if (typeCode === 31 || typeCode === 32 || typeCode === 52) return { category: 'tug', label: 'Tug / Tow' };
  if (typeCode === 36 || typeCode === 37) return { category: 'sailing', label: 'Pleasure / Sail' };
  if (typeCode >= 60 && typeCode <= 69) return { category: 'passenger', label: 'Passenger / Ferry' };
  if (typeCode >= 70 && typeCode <= 79) return { category: 'cargo', label: 'Cargo' };
  if (typeCode >= 80 && typeCode <= 89) return { category: 'tanker', label: 'Tanker' };
  if (typeCode >= 50 && typeCode <= 59) return { category: 'tug', label: 'Service / SAR' };
  if (typeCode >= 40 && typeCode <= 49) return { category: 'passenger', label: 'High-Speed Craft' };
  return { category: 'other', label: 'Vessel' };
}

export function vesselCategoryColor(category: VesselCategory): string {
  switch (category) {
    case 'cargo':
      return '#2DD4BF';
    case 'tanker':
      return '#FBBF24';
    case 'passenger':
      return '#C084FC';
    case 'tug':
      return '#FB923C';
    case 'fishing':
      return '#4ADE80';
    case 'sailing':
      return '#93C5FD';
    default:
      return '#5EEAD4';
  }
}

export function parseOpenWatersFeatures(features: OpenWatersFeature[], region: string): LiveVessel[] {
  const out: LiveVessel[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const [lon, lat] = coords;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

    const p = f.properties ?? {};
    const mmsiRaw = p.mmsi ?? f.id;
    if (mmsiRaw === undefined || mmsiRaw === null) continue;
    const mmsi = String(mmsiRaw).trim();
    if (!mmsi) continue;

    const typeCode = typeof p.type === 'number' && Number.isFinite(p.type) ? Math.round(p.type) : 0;
    const { category, label } = classifyAisVesselType(typeCode);
    const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `MMSI ${mmsi}`;
    const callsign = typeof p.callsign === 'string' && p.callsign.trim() ? p.callsign.trim() : '—';
    const flag = typeof p.flag === 'string' && p.flag.trim() ? p.flag.trim().toUpperCase() : '—';
    const speedKt = typeof p.sog === 'number' && Number.isFinite(p.sog) ? Number(p.sog.toFixed(1)) : 0;
    const headingDeg =
      typeof p.cog === 'number' && Number.isFinite(p.cog) ? Math.round(((p.cog % 360) + 360) % 360) : 0;
    const lengthM =
      typeof p.length === 'number' && Number.isFinite(p.length) && p.length > 0 ? Math.round(p.length) : null;
    const beamM =
      typeof p.beam === 'number' && Number.isFinite(p.beam) && p.beam > 0 ? Math.round(p.beam) : null;
    const destination =
      typeof p.destination === 'string' && p.destination.trim() ? p.destination.trim() : 'Not reported';
    const seenAt =
      typeof p.position_at === 'string'
        ? p.position_at
        : typeof p.seen === 'string'
          ? p.seen
          : new Date().toISOString();

    out.push({
      mmsi,
      name,
      callsign,
      flag,
      typeCode,
      category,
      categoryLabel: label,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      speedKt,
      headingDeg,
      lengthM,
      beamM,
      destination,
      seenAt,
      region,
    });
  }
  return out;
}

/**
 * Sample vessels evenly across regions, prioritizing moving commercial vessels (cargo, tanker,
 * passenger, tug) so the map stays readable while showcasing real coastal marine traffic.
 */
export function sampleVesselsEvenly(vessels: LiveVessel[], maxDisplay: number): LiveVessel[] {
  if (vessels.length <= maxDisplay) return vessels;

  const byRegion = new Map<string, LiveVessel[]>();
  for (const v of vessels) {
    const arr = byRegion.get(v.region) ?? [];
    arr.push(v);
    byRegion.set(v.region, arr);
  }

  const priority = (v: LiveVessel): number => {
    let score = v.speedKt > 0.5 ? 20 : 0;
    if (v.category === 'cargo' || v.category === 'tanker') score += 30;
    else if (v.category === 'passenger') score += 24;
    else if (v.category === 'tug') score += 16;
    else if (v.category === 'fishing') score += 8;
    if (v.lengthM && v.lengthM >= 50) score += 10;
    if (!v.name.startsWith('MMSI ')) score += 6;
    return score;
  };

  const regionLists = Array.from(byRegion.values()).map((list) =>
    list.sort((a, b) => priority(b) - priority(a) || b.speedKt - a.speedKt || a.mmsi.localeCompare(b.mmsi)),
  );

  // Round-robin pick across regions so AK, HI, Gulf, West, and East coasts are all represented
  const picked: LiveVessel[] = [];
  let round = 0;
  while (picked.length < maxDisplay) {
    let addedAny = false;
    for (const list of regionLists) {
      if (round < list.length) {
        picked.push(list[round]);
        addedAny = true;
        if (picked.length >= maxDisplay) break;
      }
    }
    if (!addedAny) break;
    round += 1;
  }

  return picked;
}
