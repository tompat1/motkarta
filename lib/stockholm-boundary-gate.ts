/** Official Stockholms kommun polygon (135-vertex simplified OSM relation) & Option 2 inner-city + near-suburb gate.
 * Mirrors motkarta/stockholm_boundary.py.
 */

const STOCKHOLM_CENTER = { lat: 59.3326, lon: 18.0649 };
export const MAX_METRO_CURATED_KM = 17.5;
export const OUTER_SUBURB_CORROBORATION_KM = 7.5;

export const STOCKHOLM_MUNICIPALITY_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [59.3918, 17.7607],
  [59.3888, 17.7622],
  [59.3846, 17.7732],
  [59.3709, 17.788],
  [59.3671, 17.7874],
  [59.3551, 17.7963],
  [59.3582, 17.8162],
  [59.3509, 17.8299],
  [59.3525, 17.8394],
  [59.3393, 17.8701],
  [59.3341, 17.8863],
  [59.3332, 17.8961],
  [59.3278, 17.9068],
  [59.3176, 17.9413],
  [59.3107, 17.9548],
  [59.3064, 17.9475],
  [59.2993, 17.9094],
  [59.296, 17.9051],
  [59.2932, 17.8932],
  [59.2871, 17.8862],
  [59.2862, 17.8653],
  [59.2796, 17.868],
  [59.2745, 17.8635],
  [59.2732, 17.8721],
  [59.269, 17.8753],
  [59.2702, 17.8873],
  [59.2673, 17.8939],
  [59.2685, 17.9063],
  [59.2721, 17.9114],
  [59.279, 17.9153],
  [59.2878, 17.948],
  [59.2862, 17.9469],
  [59.2823, 17.9561],
  [59.2743, 17.9553],
  [59.2685, 17.9634],
  [59.2626, 17.9803],
  [59.2554, 18.0181],
  [59.2499, 18.0281],
  [59.2449, 18.05],
  [59.2467, 18.0522],
  [59.2406, 18.0631],
  [59.2382, 18.0612],
  [59.2394, 18.0653],
  [59.2339, 18.0737],
  [59.2317, 18.0814],
  [59.2273, 18.108],
  [59.2296, 18.1081],
  [59.2342, 18.1235],
  [59.2382, 18.1219],
  [59.2411, 18.1237],
  [59.2403, 18.1274],
  [59.2424, 18.1337],
  [59.2298, 18.1937],
  [59.2451, 18.1967],
  [59.2475, 18.2001],
  [59.2463, 18.1807],
  [59.2512, 18.1748],
  [59.2521, 18.1707],
  [59.2627, 18.1703],
  [59.2658, 18.1497],
  [59.2738, 18.1521],
  [59.2884, 18.1233],
  [59.2938, 18.1193],
  [59.3013, 18.1301],
  [59.302, 18.1106],
  [59.3042, 18.1143],
  [59.3089, 18.1131],
  [59.3137, 18.1054],
  [59.3151, 18.1086],
  [59.3177, 18.1093],
  [59.3202, 18.1386],
  [59.3187, 18.1492],
  [59.3208, 18.1603],
  [59.3253, 18.1639],
  [59.3282, 18.1604],
  [59.3346, 18.1606],
  [59.3477, 18.1262],
  [59.3601, 18.1112],
  [59.3697, 18.0955],
  [59.3718, 18.078],
  [59.3748, 18.0711],
  [59.375, 18.0438],
  [59.3722, 18.0431],
  [59.3714, 18.0364],
  [59.3655, 18.0436],
  [59.3567, 18.049],
  [59.3544, 18.045],
  [59.3502, 18.0433],
  [59.3511, 18.0407],
  [59.348, 18.0303],
  [59.3444, 18.0254],
  [59.3394, 18.0248],
  [59.3418, 18.0048],
  [59.3407, 17.9982],
  [59.345, 17.9815],
  [59.3538, 17.9665],
  [59.3613, 17.96],
  [59.3662, 17.9513],
  [59.3746, 17.9277],
  [59.3776, 17.9286],
  [59.3806, 17.9346],
  [59.3876, 17.9409],
  [59.3899, 17.947],
  [59.3977, 17.9544],
  [59.3993, 17.9653],
  [59.4015, 17.9688],
  [59.3995, 17.9762],
  [59.4104, 17.9529],
  [59.4203, 17.9242],
  [59.4269, 17.9151],
  [59.4339, 17.9198],
  [59.4376, 17.9044],
  [59.4403, 17.9011],
  [59.4369, 17.8936],
  [59.4302, 17.8884],
  [59.4266, 17.8938],
  [59.4254, 17.8912],
  [59.4237, 17.8919],
  [59.4227, 17.8945],
  [59.4157, 17.8989],
  [59.4116, 17.896],
  [59.4065, 17.8889],
  [59.402, 17.8719],
  [59.3985, 17.8775],
  [59.3956, 17.8721],
  [59.3964, 17.8694],
  [59.3897, 17.8614],
  [59.3892, 17.8552],
  [59.3813, 17.8397],
  [59.3817, 17.8249],
  [59.3915, 17.8273],
  [59.3992, 17.8172],
  [59.3905, 17.7987],
  [59.3984, 17.7795],
  [59.3944, 17.7681],
];

const CURATED_SOURCE_TAGS = new Set([
  "michelin",
  "guide michelin",
  "white guide",
  "white guide nordic",
  "burgerdudes",
  "anders husa",
  "spotted by locals",
  "visit stockholm",
  "thatsup",
  "stockholm city break",
  "dn",
  "dagens nyheter",
  "svd",
  "svenska dagbladet",
  "allt om mat",
  "vagabond",
  "stora restaurangpriset",
  "sveriges bästa",
  "specialty coffee",
  "specialkaffe",
  "curated",
]);

const EXURBAN_HARD_EXCLUDE_RE = /\b(?:åkersberga|akersberga|österskär|osterskar|älta|alta)\b/i;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371.0;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

export function pointInStockholmPolygon(latitude: number, longitude: number): boolean {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  // Include Fjäderholmarna inner-archipelago islands (111 15 Stockholm) in Saltsjön.
  if (latitude >= 59.321 && latitude <= 59.332 && longitude >= 18.164 && longitude <= 18.185) {
    return true;
  }
  let inside = false;
  const poly = STOCKHOLM_MUNICIPALITY_POLYGON;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    const intersect = (yi > latitude) !== (yj > latitude)
      && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export type GateablePlace = {
  latitude?: number | null;
  longitude?: number | null;
  area?: string | null;
  address?: string | null;
  cuisine?: string | null;
  tags?: string[] | null;
  candidateSourceType?: string | null;
  evidenceSources?: Array<{ type?: string | null }> | null;
  evidence?: {
    specialistGuide?: number;
    independentEditorial?: number;
  } | null;
  sourceFacts?: Array<{ source?: string | null }> | null;
};

export function isAdminOrVisitorConfirmed(place: GateablePlace): boolean {
  if (place.candidateSourceType === "admin_entry" || place.candidateSourceType === "user_submission") {
    return true;
  }
  if ((place.evidenceSources ?? []).some((s) => s?.type === "admin_entry" || s?.type === "user_submission")) {
    return true;
  }
  if ((place.tags ?? []).some((tag) => /user approved|admin/i.test(String(tag)))) {
    return true;
  }
  return false;
}

export function hasCuratedCorroboration(place: GateablePlace): boolean {
  if (isAdminOrVisitorConfirmed(place)) {
    return true;
  }
  if ((place.evidence?.specialistGuide ?? 0) > 0 || (place.evidence?.independentEditorial ?? 0) > 0) {
    return true;
  }
  if ((place.tags ?? []).some((tag) => CURATED_SOURCE_TAGS.has(String(tag).trim().toLowerCase()))) {
    return true;
  }
  if ((place.sourceFacts ?? []).some((fact) => {
    const src = String(fact?.source ?? "").trim().toLowerCase();
    return Boolean(src) && !src.includes("openstreetmap");
  })) {
    return true;
  }
  return false;
}

export function passesMapPublicationGate(place: GateablePlace): boolean {
  const lat = place.latitude;
  const lon = place.longitude;
  if (typeof lat !== "number" || typeof lon !== "number") return true;

  const distKm = haversineKm(STOCKHOLM_CENTER.lat, STOCKHOLM_CENTER.lon, lat, lon);
  if (distKm > MAX_METRO_CURATED_KM) return false;

  const locationText = `${place.area ?? ""} ${place.address ?? ""}`;
  if (EXURBAN_HARD_EXCLUDE_RE.test(locationText)) return false;

  const curatedOrConfirmed = hasCuratedCorroboration(place);
  if (curatedOrConfirmed) {
    return true;
  }

  // Uncurated OSM places must lie strictly inside Stockholms kommun AND within 7.5 km (inner city + near suburbs).
  return pointInStockholmPolygon(lat, lon) && distKm <= OUTER_SUBURB_CORROBORATION_KM;
}
