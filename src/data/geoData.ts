export interface PlaceEntry {
  id: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
  kind: 'capital' | 'major' | 'town';
}

export interface HighwayCorridor {
  id: string;
  name: string;
  /** Approximate midpoint index for label placement */
  points: [number, number][]; // [lon, lat]
}

export interface AirportEntry {
  code: string;
  name: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  tier: 'international' | 'major';
}

export const STATE_ABBR_BY_FIPS: Record<string, string> = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT',
  '10': 'DE', '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL',
  '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME',
  '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO',
  '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM',
  '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR',
  '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX',
  '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI',
  '56': 'WY',
};

export const EXCLUDED_FIPS = new Set(['60', '66', '69', '72', '78']);

/** All 50 US state capitals plus Washington, D.C. */
export const STATE_CAPITALS: PlaceEntry[] = [
  { id: 'cap-al', name: 'Montgomery', state: 'AL', lat: 32.377, lon: -86.300, kind: 'capital' },
  { id: 'cap-az', name: 'Phoenix', state: 'AZ', lat: 33.448, lon: -112.074, kind: 'capital' },
  { id: 'cap-ar', name: 'Little Rock', state: 'AR', lat: 34.746, lon: -92.289, kind: 'capital' },
  { id: 'cap-ca', name: 'Sacramento', state: 'CA', lat: 38.581, lon: -121.494, kind: 'capital' },
  { id: 'cap-co', name: 'Denver', state: 'CO', lat: 39.739, lon: -104.990, kind: 'capital' },
  { id: 'cap-ct', name: 'Hartford', state: 'CT', lat: 41.765, lon: -72.673, kind: 'capital' },
  { id: 'cap-de', name: 'Dover', state: 'DE', lat: 39.158, lon: -75.524, kind: 'capital' },
  { id: 'cap-dc', name: 'Washington', state: 'DC', lat: 38.907, lon: -77.037, kind: 'capital' },
  { id: 'cap-fl', name: 'Tallahassee', state: 'FL', lat: 30.438, lon: -84.281, kind: 'capital' },
  { id: 'cap-ga', name: 'Atlanta', state: 'GA', lat: 33.749, lon: -84.388, kind: 'capital' },
  { id: 'cap-id', name: 'Boise', state: 'ID', lat: 43.615, lon: -116.202, kind: 'capital' },
  { id: 'cap-il', name: 'Springfield', state: 'IL', lat: 39.782, lon: -89.650, kind: 'capital' },
  { id: 'cap-in', name: 'Indianapolis', state: 'IN', lat: 39.768, lon: -86.158, kind: 'capital' },
  { id: 'cap-ia', name: 'Des Moines', state: 'IA', lat: 41.586, lon: -93.625, kind: 'capital' },
  { id: 'cap-ks', name: 'Topeka', state: 'KS', lat: 39.047, lon: -95.675, kind: 'capital' },
  { id: 'cap-ky', name: 'Frankfort', state: 'KY', lat: 38.201, lon: -84.873, kind: 'capital' },
  { id: 'cap-la', name: 'Baton Rouge', state: 'LA', lat: 30.451, lon: -91.187, kind: 'capital' },
  { id: 'cap-me', name: 'Augusta', state: 'ME', lat: 44.311, lon: -69.779, kind: 'capital' },
  { id: 'cap-md', name: 'Annapolis', state: 'MD', lat: 38.978, lon: -76.492, kind: 'capital' },
  { id: 'cap-ma', name: 'Boston', state: 'MA', lat: 42.360, lon: -71.059, kind: 'capital' },
  { id: 'cap-mi', name: 'Lansing', state: 'MI', lat: 42.733, lon: -84.555, kind: 'capital' },
  { id: 'cap-mn', name: 'St. Paul', state: 'MN', lat: 44.953, lon: -93.090, kind: 'capital' },
  { id: 'cap-ms', name: 'Jackson', state: 'MS', lat: 32.299, lon: -90.185, kind: 'capital' },
  { id: 'cap-mo', name: 'Jefferson City', state: 'MO', lat: 38.577, lon: -92.173, kind: 'capital' },
  { id: 'cap-mt', name: 'Helena', state: 'MT', lat: 46.589, lon: -112.039, kind: 'capital' },
  { id: 'cap-ne', name: 'Lincoln', state: 'NE', lat: 40.813, lon: -96.703, kind: 'capital' },
  { id: 'cap-nv', name: 'Carson City', state: 'NV', lat: 39.164, lon: -119.767, kind: 'capital' },
  { id: 'cap-nh', name: 'Concord', state: 'NH', lat: 43.208, lon: -71.538, kind: 'capital' },
  { id: 'cap-nj', name: 'Trenton', state: 'NJ', lat: 40.221, lon: -74.760, kind: 'capital' },
  { id: 'cap-nm', name: 'Santa Fe', state: 'NM', lat: 35.687, lon: -105.938, kind: 'capital' },
  { id: 'cap-ny', name: 'Albany', state: 'NY', lat: 42.653, lon: -73.756, kind: 'capital' },
  { id: 'cap-nc', name: 'Raleigh', state: 'NC', lat: 35.779, lon: -78.638, kind: 'capital' },
  { id: 'cap-nd', name: 'Bismarck', state: 'ND', lat: 46.808, lon: -100.784, kind: 'capital' },
  { id: 'cap-oh', name: 'Columbus', state: 'OH', lat: 39.961, lon: -82.999, kind: 'capital' },
  { id: 'cap-ok', name: 'Oklahoma City', state: 'OK', lat: 35.468, lon: -97.516, kind: 'capital' },
  { id: 'cap-or', name: 'Salem', state: 'OR', lat: 44.943, lon: -123.035, kind: 'capital' },
  { id: 'cap-pa', name: 'Harrisburg', state: 'PA', lat: 40.273, lon: -76.887, kind: 'capital' },
  { id: 'cap-ri', name: 'Providence', state: 'RI', lat: 41.824, lon: -71.413, kind: 'capital' },
  { id: 'cap-sc', name: 'Columbia', state: 'SC', lat: 34.001, lon: -81.035, kind: 'capital' },
  { id: 'cap-sd', name: 'Pierre', state: 'SD', lat: 44.368, lon: -100.351, kind: 'capital' },
  { id: 'cap-tn', name: 'Nashville', state: 'TN', lat: 36.163, lon: -86.782, kind: 'capital' },
  { id: 'cap-tx', name: 'Austin', state: 'TX', lat: 30.267, lon: -97.743, kind: 'capital' },
  { id: 'cap-ut', name: 'Salt Lake City', state: 'UT', lat: 40.761, lon: -111.891, kind: 'capital' },
  { id: 'cap-vt', name: 'Montpelier', state: 'VT', lat: 44.260, lon: -72.575, kind: 'capital' },
  { id: 'cap-va', name: 'Richmond', state: 'VA', lat: 37.541, lon: -77.436, kind: 'capital' },
  { id: 'cap-wa', name: 'Olympia', state: 'WA', lat: 47.038, lon: -122.901, kind: 'capital' },
  { id: 'cap-wv', name: 'Charleston', state: 'WV', lat: 38.349, lon: -81.633, kind: 'capital' },
  { id: 'cap-wi', name: 'Madison', state: 'WI', lat: 43.073, lon: -89.401, kind: 'capital' },
  { id: 'cap-wy', name: 'Cheyenne', state: 'WY', lat: 41.140, lon: -104.820, kind: 'capital' },
  { id: 'cap-ak', name: 'Juneau', state: 'AK', lat: 58.301, lon: -134.419, kind: 'capital' },
  { id: 'cap-hi', name: 'Honolulu', state: 'HI', lat: 21.307, lon: -157.858, kind: 'capital' },
];

/** Major cities and regional towns shown progressively as users zoom in */
export const CITIES_AND_TOWNS: PlaceEntry[] = [
  // Major non-capital cities
  { id: 'ct-phl', name: 'Philadelphia', state: 'PA', lat: 39.953, lon: -75.165, kind: 'major' },
  { id: 'ct-pit', name: 'Pittsburgh', state: 'PA', lat: 40.441, lon: -79.996, kind: 'major' },
  { id: 'ct-buf', name: 'Buffalo', state: 'NY', lat: 42.886, lon: -78.878, kind: 'major' },
  { id: 'ct-det', name: 'Detroit', state: 'MI', lat: 42.331, lon: -83.046, kind: 'major' },
  { id: 'ct-cle', name: 'Cleveland', state: 'OH', lat: 41.499, lon: -81.694, kind: 'major' },
  { id: 'ct-cin', name: 'Cincinnati', state: 'OH', lat: 39.103, lon: -84.512, kind: 'major' },
  { id: 'ct-mke', name: 'Milwaukee', state: 'WI', lat: 43.039, lon: -87.906, kind: 'major' },
  { id: 'ct-msp', name: 'Minneapolis', state: 'MN', lat: 44.978, lon: -93.265, kind: 'major' },
  { id: 'ct-stl', name: 'St. Louis', state: 'MO', lat: 38.627, lon: -90.199, kind: 'major' },
  { id: 'ct-kc', name: 'Kansas City', state: 'MO', lat: 39.099, lon: -94.579, kind: 'major' },
  { id: 'ct-oma', name: 'Omaha', state: 'NE', lat: 41.256, lon: -95.935, kind: 'major' },
  { id: 'ct-lou', name: 'Louisville', state: 'KY', lat: 38.253, lon: -85.759, kind: 'major' },
  { id: 'ct-mem', name: 'Memphis', state: 'TN', lat: 35.149, lon: -90.049, kind: 'major' },
  { id: 'ct-nol', name: 'New Orleans', state: 'LA', lat: 29.951, lon: -90.072, kind: 'major' },
  { id: 'ct-bhm', name: 'Birmingham', state: 'AL', lat: 33.519, lon: -86.810, kind: 'major' },
  { id: 'ct-clt', name: 'Charlotte', state: 'NC', lat: 35.227, lon: -80.843, kind: 'major' },
  { id: 'ct-jax', name: 'Jacksonville', state: 'FL', lat: 30.332, lon: -81.656, kind: 'major' },
  { id: 'ct-tpa', name: 'Tampa', state: 'FL', lat: 27.951, lon: -82.457, kind: 'major' },
  { id: 'ct-orl', name: 'Orlando', state: 'FL', lat: 28.538, lon: -81.379, kind: 'major' },
  { id: 'ct-orf', name: 'Norfolk', state: 'VA', lat: 36.851, lon: -76.286, kind: 'major' },
  { id: 'ct-bal', name: 'Baltimore', state: 'MD', lat: 39.290, lon: -76.612, kind: 'major' },
  { id: 'ct-sat', name: 'San Antonio', state: 'TX', lat: 29.424, lon: -98.494, kind: 'major' },
  { id: 'ct-elp', name: 'El Paso', state: 'TX', lat: 31.762, lon: -106.485, kind: 'major' },
  { id: 'ct-tul', name: 'Tulsa', state: 'OK', lat: 36.154, lon: -95.993, kind: 'major' },
  { id: 'ct-ict', name: 'Wichita', state: 'KS', lat: 37.687, lon: -97.330, kind: 'major' },
  { id: 'ct-abq', name: 'Albuquerque', state: 'NM', lat: 35.084, lon: -106.650, kind: 'major' },
  { id: 'ct-tus', name: 'Tucson', state: 'AZ', lat: 32.223, lon: -110.975, kind: 'major' },
  { id: 'ct-las', name: 'Las Vegas', state: 'NV', lat: 36.170, lon: -115.140, kind: 'major' },
  { id: 'ct-san', name: 'San Diego', state: 'CA', lat: 32.716, lon: -117.161, kind: 'major' },
  { id: 'ct-sjc', name: 'San Jose', state: 'CA', lat: 37.338, lon: -121.886, kind: 'major' },
  { id: 'ct-pdx', name: 'Portland', state: 'OR', lat: 45.515, lon: -122.678, kind: 'major' },
  { id: 'ct-geg', name: 'Spokane', state: 'WA', lat: 47.659, lon: -117.426, kind: 'major' },
  // Regional cities & towns
  { id: 'tn-pwm', name: 'Portland', state: 'ME', lat: 43.659, lon: -70.257, kind: 'town' },
  { id: 'tn-btv', name: 'Burlington', state: 'VT', lat: 44.476, lon: -73.212, kind: 'town' },
  { id: 'tn-syr', name: 'Syracuse', state: 'NY', lat: 43.048, lon: -76.147, kind: 'town' },
  { id: 'tn-eri', name: 'Erie', state: 'PA', lat: 42.129, lon: -80.085, kind: 'town' },
  { id: 'tn-knox', name: 'Knoxville', state: 'TN', lat: 35.961, lon: -83.921, kind: 'town' },
  { id: 'tn-cha', name: 'Chattanooga', state: 'TN', lat: 35.046, lon: -85.309, kind: 'town' },
  { id: 'tn-chs', name: 'Charleston', state: 'SC', lat: 32.776, lon: -79.931, kind: 'town' },
  { id: 'tn-mob', name: 'Mobile', state: 'AL', lat: 30.695, lon: -88.039, kind: 'town' },
  { id: 'tn-shr', name: 'Shreveport', state: 'LA', lat: 32.525, lon: -93.750, kind: 'town' },
  { id: 'tn-ama', name: 'Amarillo', state: 'TX', lat: 35.222, lon: -101.831, kind: 'town' },
  { id: 'tn-lbb', name: 'Lubbock', state: 'TX', lat: 33.578, lon: -101.855, kind: 'town' },
  { id: 'tn-crp', name: 'Corpus Christi', state: 'TX', lat: 27.801, lon: -97.396, kind: 'town' },
  { id: 'tn-mid', name: 'Midland', state: 'TX', lat: 31.997, lon: -102.078, kind: 'town' },
  { id: 'tn-dlh', name: 'Duluth', state: 'MN', lat: 46.787, lon: -92.100, kind: 'town' },
  { id: 'tn-far', name: 'Fargo', state: 'ND', lat: 46.877, lon: -96.789, kind: 'town' },
  { id: 'tn-fsd', name: 'Sioux Falls', state: 'SD', lat: 43.546, lon: -96.731, kind: 'town' },
  { id: 'tn-rap', name: 'Rapid City', state: 'SD', lat: 44.081, lon: -103.231, kind: 'town' },
  { id: 'tn-bil', name: 'Billings', state: 'MT', lat: 45.783, lon: -108.501, kind: 'town' },
  { id: 'tn-mso', name: 'Missoula', state: 'MT', lat: 46.872, lon: -113.994, kind: 'town' },
  { id: 'tn-cpr', name: 'Casper', state: 'WY', lat: 42.850, lon: -106.325, kind: 'town' },
  { id: 'tn-cos', name: 'Colorado Springs', state: 'CO', lat: 38.834, lon: -104.821, kind: 'town' },
  { id: 'tn-gjt', name: 'Grand Junction', state: 'CO', lat: 39.064, lon: -108.551, kind: 'town' },
  { id: 'tn-flg', name: 'Flagstaff', state: 'AZ', lat: 35.198, lon: -111.651, kind: 'town' },
  { id: 'tn-rno', name: 'Reno', state: 'NV', lat: 39.530, lon: -119.814, kind: 'town' },
  { id: 'tn-eko', name: 'Elko', state: 'NV', lat: 40.832, lon: -115.763, kind: 'town' },
  { id: 'tn-fat', name: 'Fresno', state: 'CA', lat: 36.738, lon: -119.787, kind: 'town' },
  { id: 'tn-eug', name: 'Eugene', state: 'OR', lat: 44.052, lon: -123.087, kind: 'town' },
  { id: 'tn-mfr', name: 'Medford', state: 'OR', lat: 42.327, lon: -122.876, kind: 'town' },
  { id: 'tn-poc', name: 'Pocatello', state: 'ID', lat: 42.871, lon: -112.445, kind: 'town' },
  { id: 'tn-dsm', name: 'Cedar Rapids', state: 'IA', lat: 41.978, lon: -91.666, kind: 'town' },
  { id: 'tn-evv', name: 'Evansville', state: 'IN', lat: 37.972, lon: -87.571, kind: 'town' },
  { id: 'tn-lex', name: 'Lexington', state: 'KY', lat: 38.041, lon: -84.504, kind: 'town' },
  // Alaska & Hawaii cities
  { id: 'ct-anc', name: 'Anchorage', state: 'AK', lat: 61.218, lon: -149.900, kind: 'major' },
  { id: 'ct-fai', name: 'Fairbanks', state: 'AK', lat: 64.838, lon: -147.716, kind: 'town' },
  { id: 'tn-sit', name: 'Sitka', state: 'AK', lat: 57.053, lon: -135.330, kind: 'town' },
  { id: 'tn-ktn', name: 'Ketchikan', state: 'AK', lat: 55.342, lon: -131.646, kind: 'town' },
  { id: 'ct-ogg', name: 'Kahului', state: 'HI', lat: 20.889, lon: -156.473, kind: 'major' },
  { id: 'tn-ito', name: 'Hilo', state: 'HI', lat: 19.724, lon: -155.087, kind: 'town' },
  { id: 'tn-koa', name: 'Kailua-Kona', state: 'HI', lat: 19.640, lon: -155.997, kind: 'town' },
  { id: 'tn-lih', name: 'Lihue', state: 'HI', lat: 21.981, lon: -159.371, kind: 'town' },
];

/** Major real US Interstate highway corridors [lon, lat] */
export const INTERSTATE_HIGHWAYS: HighwayCorridor[] = [
  {
    id: 'I-95',
    name: 'I-95',
    points: [
      [-67.8, 46.1], [-69.8, 44.3], [-70.3, 43.7], [-71.1, 42.4], [-71.4, 41.8],
      [-72.9, 41.3], [-73.9, 40.7], [-74.8, 40.2], [-75.2, 39.9], [-76.6, 39.3],
      [-77.0, 38.9], [-77.4, 37.5], [-77.9, 35.6], [-79.8, 34.2], [-80.8, 32.8],
      [-81.1, 32.1], [-81.7, 30.3], [-81.0, 29.2], [-80.2, 26.8], [-80.2, 25.8],
    ],
  },
  {
    id: 'I-90',
    name: 'I-90',
    points: [
      [-122.3, 47.6], [-117.4, 47.7], [-114.0, 46.9], [-111.0, 45.7], [-108.5, 45.8],
      [-103.2, 44.1], [-96.7, 43.5], [-93.3, 43.6], [-89.4, 43.1], [-87.6, 41.9],
      [-83.5, 41.7], [-81.7, 41.5], [-80.1, 42.1], [-78.9, 42.9], [-76.1, 43.0],
      [-73.8, 42.7], [-71.1, 42.4],
    ],
  },
  {
    id: 'I-80',
    name: 'I-80',
    points: [
      [-122.4, 37.8], [-121.5, 38.6], [-119.8, 39.5], [-115.8, 40.8], [-111.9, 40.8],
      [-109.2, 41.6], [-106.4, 41.7], [-104.8, 41.1], [-100.8, 41.1], [-96.7, 40.8],
      [-95.9, 41.3], [-93.6, 41.6], [-90.6, 41.5], [-87.6, 41.6], [-83.5, 41.6],
      [-80.6, 41.1], [-77.5, 41.0], [-74.0, 40.8],
    ],
  },
  {
    id: 'I-70',
    name: 'I-70',
    points: [
      [-112.1, 38.8], [-108.6, 39.1], [-106.3, 39.6], [-105.0, 39.7], [-101.6, 39.3],
      [-97.6, 38.9], [-95.7, 39.0], [-94.6, 39.1], [-92.3, 38.9], [-90.2, 38.6],
      [-88.0, 39.1], [-86.2, 39.8], [-83.0, 40.0], [-80.0, 40.4], [-78.0, 40.0],
      [-76.6, 39.3],
    ],
  },
  {
    id: 'I-40',
    name: 'I-40',
    points: [
      [-117.0, 34.9], [-114.6, 35.2], [-111.7, 35.2], [-106.7, 35.1], [-101.8, 35.2],
      [-97.5, 35.5], [-94.4, 35.4], [-92.3, 34.7], [-90.0, 35.1], [-86.8, 36.2],
      [-83.9, 36.0], [-82.5, 35.6], [-80.3, 36.1], [-78.6, 35.8], [-77.9, 34.2],
    ],
  },
  {
    id: 'I-10',
    name: 'I-10',
    points: [
      [-118.4, 34.0], [-116.5, 33.8], [-114.7, 33.6], [-112.1, 33.4], [-111.0, 32.2],
      [-106.5, 31.8], [-101.0, 30.8], [-98.5, 29.4], [-95.4, 29.8], [-91.2, 30.4],
      [-90.1, 30.0], [-88.0, 30.7], [-84.3, 30.4], [-81.7, 30.3],
    ],
  },
  {
    id: 'I-20',
    name: 'I-20',
    points: [
      [-103.5, 31.1], [-102.1, 32.0], [-99.7, 32.5], [-97.0, 32.7], [-93.8, 32.5],
      [-90.2, 32.3], [-86.8, 33.5], [-84.4, 33.7], [-82.0, 33.5], [-81.0, 34.0],
    ],
  },
  {
    id: 'I-5',
    name: 'I-5',
    points: [
      [-122.7, 48.9], [-122.3, 47.6], [-122.9, 47.0], [-122.7, 45.5], [-123.0, 44.9],
      [-123.1, 44.1], [-122.9, 42.3], [-122.3, 40.6], [-121.5, 38.6], [-121.0, 37.0],
      [-119.0, 35.4], [-118.2, 34.0], [-117.2, 32.7],
    ],
  },
  {
    id: 'I-15',
    name: 'I-15',
    points: [
      [-112.0, 49.0], [-112.0, 46.6], [-112.5, 45.2], [-112.4, 42.9], [-111.9, 40.8],
      [-113.6, 37.1], [-115.1, 36.2], [-117.3, 34.1], [-117.2, 32.7],
    ],
  },
  {
    id: 'I-25',
    name: 'I-25',
    points: [
      [-106.7, 44.3], [-106.3, 42.9], [-104.8, 41.1], [-105.0, 39.7], [-104.8, 38.8],
      [-104.6, 37.2], [-105.9, 35.7], [-106.7, 35.1], [-106.8, 32.3],
    ],
  },
  {
    id: 'I-35',
    name: 'I-35',
    points: [
      [-92.1, 46.8], [-93.3, 45.0], [-93.6, 41.6], [-94.6, 39.1], [-97.3, 37.7],
      [-97.5, 35.5], [-96.8, 32.8], [-97.7, 30.3], [-98.5, 29.4], [-99.5, 27.5],
    ],
  },
  {
    id: 'I-65',
    name: 'I-65',
    points: [
      [-87.3, 41.6], [-86.2, 39.8], [-85.8, 38.3], [-86.8, 36.2], [-86.8, 33.5],
      [-86.3, 32.4], [-88.0, 30.7],
    ],
  },
  {
    id: 'I-75',
    name: 'I-75',
    points: [
      [-84.3, 46.5], [-84.7, 45.0], [-83.5, 43.0], [-83.0, 42.3], [-83.5, 41.7],
      [-84.2, 39.8], [-84.5, 39.1], [-84.5, 38.0], [-83.9, 36.0], [-85.3, 35.0],
      [-84.4, 33.7], [-83.6, 32.8], [-82.5, 28.0], [-81.8, 26.1], [-80.3, 25.9],
    ],
  },
  {
    id: 'I-85',
    name: 'I-85',
    points: [
      [-86.3, 32.4], [-85.1, 32.9], [-84.4, 33.7], [-82.4, 34.9], [-80.8, 35.2],
      [-79.8, 36.1], [-78.8, 36.0], [-77.4, 37.2],
    ],
  },
  {
    id: 'I-94',
    name: 'I-94',
    points: [
      [-108.5, 45.8], [-104.7, 47.1], [-100.8, 46.8], [-96.8, 46.9], [-93.3, 45.0],
      [-89.4, 43.1], [-87.9, 43.0], [-87.6, 41.9], [-85.6, 42.3], [-83.0, 42.3],
    ],
  },
  {
    id: 'I-81',
    name: 'I-81',
    points: [
      [-83.9, 36.0], [-82.2, 36.6], [-80.0, 37.3], [-78.9, 38.5], [-77.9, 39.6],
      [-76.9, 40.3], [-75.7, 41.4], [-76.1, 43.0], [-75.9, 44.3],
    ],
  },
  // Alaska & Hawaii primary highways
  {
    id: 'AK-3',
    name: 'Parks Hwy',
    points: [
      [-149.9, 61.2], [-149.4, 61.6], [-150.0, 62.3], [-149.0, 63.4], [-148.9, 63.8],
      [-148.5, 64.5], [-147.7, 64.8],
    ],
  },
  {
    id: 'AK-1',
    name: 'AK-1',
    points: [
      [-151.5, 59.6], [-151.1, 60.5], [-149.9, 61.2], [-149.1, 61.6], [-147.5, 61.8],
      [-145.5, 62.1], [-143.1, 62.8], [-141.0, 62.6],
    ],
  },
  {
    id: 'H-1',
    name: 'H-1',
    points: [
      [-158.12, 21.34], [-158.02, 21.38], [-157.94, 21.37], [-157.86, 21.31], [-157.75, 21.28],
    ],
  },
];

/** Regional weather anchor cities spread across the interior US to pair with the 10 hubs */
export const WEATHER_ANCHORS: { id: string; name: string; state: string; lat: number; lon: number }[] = [
  { id: 'wx-den', name: 'Denver', state: 'CO', lat: 39.739, lon: -104.990 },
  { id: 'wx-phx', name: 'Phoenix', state: 'AZ', lat: 33.448, lon: -112.074 },
  { id: 'wx-slc', name: 'Salt Lake City', state: 'UT', lat: 40.761, lon: -111.891 },
  { id: 'wx-msp', name: 'Minneapolis', state: 'MN', lat: 44.978, lon: -93.265 },
  { id: 'wx-kc', name: 'Kansas City', state: 'MO', lat: 39.099, lon: -94.579 },
  { id: 'wx-bil', name: 'Billings', state: 'MT', lat: 45.783, lon: -108.501 },
  { id: 'wx-bis', name: 'Bismarck', state: 'ND', lat: 46.808, lon: -100.784 },
  { id: 'wx-boi', name: 'Boise', state: 'ID', lat: 43.615, lon: -116.202 },
  { id: 'wx-las', name: 'Las Vegas', state: 'NV', lat: 36.170, lon: -115.140 },
  { id: 'wx-abq', name: 'Albuquerque', state: 'NM', lat: 35.084, lon: -106.650 },
  { id: 'wx-bna', name: 'Nashville', state: 'TN', lat: 36.163, lon: -86.782 },
  { id: 'wx-nol', name: 'New Orleans', state: 'LA', lat: 29.951, lon: -90.072 },
  { id: 'wx-bos', name: 'Boston', state: 'MA', lat: 42.360, lon: -71.059 },
  { id: 'wx-clt', name: 'Charlotte', state: 'NC', lat: 35.227, lon: -80.843 },
  { id: 'wx-anc', name: 'Anchorage', state: 'AK', lat: 61.218, lon: -149.900 },
  { id: 'wx-fai', name: 'Fairbanks', state: 'AK', lat: 64.838, lon: -147.716 },
  { id: 'wx-hnl', name: 'Honolulu', state: 'HI', lat: 21.307, lon: -157.858 },
];

/** Major US commercial & cargo airports across all 50 states including Alaska & Hawaii */
export const MAJOR_AIRPORTS: AirportEntry[] = [
  { code: 'ATL', name: 'Hartsfield-Jackson Atlanta Intl', city: 'Atlanta', state: 'GA', lat: 33.6407, lon: -84.4277, tier: 'international' },
  { code: 'DFW', name: 'Dallas/Fort Worth Intl', city: 'Dallas', state: 'TX', lat: 32.8998, lon: -97.0403, tier: 'international' },
  { code: 'DEN', name: 'Denver Intl', city: 'Denver', state: 'CO', lat: 39.8561, lon: -104.6737, tier: 'international' },
  { code: 'ORD', name: "O'Hare Intl", city: 'Chicago', state: 'IL', lat: 41.9742, lon: -87.9073, tier: 'international' },
  { code: 'LAX', name: 'Los Angeles Intl', city: 'Los Angeles', state: 'CA', lat: 33.9416, lon: -118.4085, tier: 'international' },
  { code: 'JFK', name: 'John F. Kennedy Intl', city: 'New York', state: 'NY', lat: 40.6413, lon: -73.7781, tier: 'international' },
  { code: 'EWR', name: 'Newark Liberty Intl', city: 'Newark', state: 'NJ', lat: 40.6895, lon: -74.1745, tier: 'international' },
  { code: 'LAS', name: 'Harry Reid Intl', city: 'Las Vegas', state: 'NV', lat: 36.0840, lon: -115.1537, tier: 'international' },
  { code: 'MCO', name: 'Orlando Intl', city: 'Orlando', state: 'FL', lat: 28.4312, lon: -81.3081, tier: 'international' },
  { code: 'MIA', name: 'Miami Intl', city: 'Miami', state: 'FL', lat: 25.7959, lon: -80.2870, tier: 'international' },
  { code: 'CLT', name: 'Charlotte Douglas Intl', city: 'Charlotte', state: 'NC', lat: 35.2140, lon: -80.9431, tier: 'international' },
  { code: 'SEA', name: 'Seattle-Tacoma Intl', city: 'Seattle', state: 'WA', lat: 47.4502, lon: -122.3088, tier: 'international' },
  { code: 'PHX', name: 'Phoenix Sky Harbor Intl', city: 'Phoenix', state: 'AZ', lat: 33.4373, lon: -112.0078, tier: 'international' },
  { code: 'SFO', name: 'San Francisco Intl', city: 'San Francisco', state: 'CA', lat: 37.6213, lon: -122.3790, tier: 'international' },
  { code: 'IAH', name: 'George Bush Intercontinental', city: 'Houston', state: 'TX', lat: 29.9902, lon: -95.3368, tier: 'international' },
  { code: 'BOS', name: 'Boston Logan Intl', city: 'Boston', state: 'MA', lat: 42.3656, lon: -71.0096, tier: 'international' },
  { code: 'FLL', name: 'Fort Lauderdale-Hollywood Intl', city: 'Fort Lauderdale', state: 'FL', lat: 26.0742, lon: -80.1506, tier: 'major' },
  { code: 'MSP', name: 'Minneapolis-Saint Paul Intl', city: 'Minneapolis', state: 'MN', lat: 44.8848, lon: -93.2223, tier: 'international' },
  { code: 'DTW', name: 'Detroit Metropolitan Wayne County', city: 'Detroit', state: 'MI', lat: 42.2162, lon: -83.3554, tier: 'international' },
  { code: 'PHL', name: 'Philadelphia Intl', city: 'Philadelphia', state: 'PA', lat: 39.8744, lon: -75.2424, tier: 'international' },
  { code: 'SLC', name: 'Salt Lake City Intl', city: 'Salt Lake City', state: 'UT', lat: 40.7899, lon: -111.9791, tier: 'international' },
  { code: 'BWI', name: 'Baltimore/Washington Intl', city: 'Baltimore', state: 'MD', lat: 39.1774, lon: -76.6684, tier: 'major' },
  { code: 'IAD', name: 'Washington Dulles Intl', city: 'Dulles', state: 'VA', lat: 38.9531, lon: -77.4565, tier: 'international' },
  { code: 'DCA', name: 'Reagan National', city: 'Washington', state: 'DC', lat: 38.8512, lon: -77.0402, tier: 'major' },
  { code: 'SAN', name: 'San Diego Intl', city: 'San Diego', state: 'CA', lat: 32.7338, lon: -117.1933, tier: 'major' },
  { code: 'TPA', name: 'Tampa Intl', city: 'Tampa', state: 'FL', lat: 27.9755, lon: -82.5332, tier: 'major' },
  { code: 'BNA', name: 'Nashville Intl', city: 'Nashville', state: 'TN', lat: 36.1263, lon: -86.6774, tier: 'major' },
  { code: 'AUS', name: 'Austin-Bergstrom Intl', city: 'Austin', state: 'TX', lat: 30.1975, lon: -97.6664, tier: 'major' },
  { code: 'PDX', name: 'Portland Intl', city: 'Portland', state: 'OR', lat: 45.5898, lon: -122.5951, tier: 'major' },
  { code: 'STL', name: 'St. Louis Lambert Intl', city: 'St. Louis', state: 'MO', lat: 38.7487, lon: -90.3700, tier: 'major' },
  { code: 'RDU', name: 'Raleigh-Durham Intl', city: 'Raleigh', state: 'NC', lat: 35.8801, lon: -78.7880, tier: 'major' },
  { code: 'MSY', name: 'Louis Armstrong New Orleans Intl', city: 'New Orleans', state: 'LA', lat: 29.9934, lon: -90.2580, tier: 'major' },
  { code: 'MCI', name: 'Kansas City Intl', city: 'Kansas City', state: 'MO', lat: 39.2976, lon: -94.7139, tier: 'major' },
  { code: 'CLE', name: 'Cleveland Hopkins Intl', city: 'Cleveland', state: 'OH', lat: 41.4058, lon: -81.8539, tier: 'major' },
  { code: 'PIT', name: 'Pittsburgh Intl', city: 'Pittsburgh', state: 'PA', lat: 40.4915, lon: -80.2329, tier: 'major' },
  { code: 'SDF', name: 'Louisville Muhammad Ali Intl (UPS Worldport)', city: 'Louisville', state: 'KY', lat: 38.1744, lon: -85.7364, tier: 'major' },
  { code: 'MEM', name: 'Memphis Intl (FedEx SuperHub)', city: 'Memphis', state: 'TN', lat: 35.0424, lon: -89.9767, tier: 'major' },
  { code: 'IND', name: 'Indianapolis Intl', city: 'Indianapolis', state: 'IN', lat: 39.7173, lon: -86.2944, tier: 'major' },
  { code: 'CVG', name: 'Cincinnati/Northern Kentucky Intl', city: 'Hebron', state: 'KY', lat: 39.0488, lon: -84.6678, tier: 'major' },
  { code: 'SJC', name: 'San Jose Mineta Intl', city: 'San Jose', state: 'CA', lat: 37.3639, lon: -121.9289, tier: 'major' },
  { code: 'SMF', name: 'Sacramento Intl', city: 'Sacramento', state: 'CA', lat: 38.6951, lon: -121.5908, tier: 'major' },
  // Alaska
  { code: 'ANC', name: 'Ted Stevens Anchorage Intl', city: 'Anchorage', state: 'AK', lat: 61.1743, lon: -149.9962, tier: 'international' },
  { code: 'FAI', name: 'Fairbanks Intl', city: 'Fairbanks', state: 'AK', lat: 64.8151, lon: -147.8562, tier: 'major' },
  { code: 'JNU', name: 'Juneau Intl', city: 'Juneau', state: 'AK', lat: 58.3549, lon: -134.5763, tier: 'major' },
  // Hawaii
  { code: 'HNL', name: 'Daniel K. Inouye Intl', city: 'Honolulu', state: 'HI', lat: 21.3245, lon: -157.9251, tier: 'international' },
  { code: 'OGG', name: 'Kahului Airport', city: 'Kahului', state: 'HI', lat: 20.8986, lon: -156.4305, tier: 'major' },
  { code: 'KOA', name: 'Ellison Onizuka Kona Intl', city: 'Kailua-Kona', state: 'HI', lat: 19.7388, lon: -156.0456, tier: 'major' },
  { code: 'LIH', name: 'Lihue Airport', city: 'Lihue', state: 'HI', lat: 21.9760, lon: -159.3390, tier: 'major' },
];
