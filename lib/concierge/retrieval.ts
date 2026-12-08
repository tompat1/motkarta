import { scorePlace } from '../scoring.ts';
import { isSamePhysicalBranch } from '../place-reconcile.ts';
import type { ConciergePlace, QueryContext, RankedCandidate } from './contracts.ts';
import { includesPhrase, normalize, placeFacts } from './facts.ts';
import { coordinates, distanceKm, eligiblePlace, specialtyEligible } from './gates.ts';
import {
  STOCKHOLM_CENTER,
  findLandmarkAnchor,
  hasProximityCue,
  isNearStockholmShoreline,
  matchesGeoQuadrant,
  resolveCatalogPlaceAnchor,
  type GeoAnchor,
} from './geography.ts';
import { dishMatchTerms, mealCuisineIds } from './cuisine-dishes.ts';
import { isCuisineTerm, type Intent, parseIntent, queryTerms, tokenAlternatives } from './intent.ts';
import { reciprocalRankFusion } from './hybrid_search.ts';

function oneEdit(a: string, b: string): boolean {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
const LEXICAL_SYNONYMS: Record<string, string[]> = {
  grader: ['gradi'],
  gradi: ['grader'],
};
function matchesTerm(term: string, text: string): boolean {
  const synonyms = LEXICAL_SYNONYMS[term] ?? [];
  return tokenAlternatives(term).concat(synonyms).some((alternative) => includesPhrase(text, alternative)) || text.split(' ').some((word) => oneEdit(term, word));
}
const DISH_TERMS = dishMatchTerms();
const MEAL_CUISINES = new Set(mealCuisineIds());

const SODERORT_SUB = [
  'soderort', 'arsta', 'liljeholmen', 'aspudden', 'hagersten', 'enskede',
  'farsta', 'skarpnack', 'bagarmossen', 'gubbangen', 'hokerangen',
  'bandhagen', 'hogdalen', 'ragsved', 'hagsatra', 'skarholmen',
  'bredang', 'fruangen', 'vastberga', 'johanneshov', 'skondal',
  'alvsjo', 'orby', 'solberga', 'stureby', 'svedmyra', 'tallkrogen',
  'fagersjo', 'larsboda', 'orhem', 'trangsund', 'grondal', 'malarhojden',
  'satra', 'varberg', 'bjorkhagen', 'hammarbyhojden', 'karrtorp',
  'telefonplan', 'midsommarkransen',
];

const SUB_DISTRICT_PARENT: Record<string, string> = {
  zinkensdamm: 'sodermalm',
  zinken: 'sodermalm',
  sofo: 'sodermalm',
  hornstull: 'sodermalm',
  mariatorget: 'sodermalm',
  nytorget: 'sodermalm',
  skanstull: 'sodermalm',
  medborgarplatsen: 'sodermalm',
  birkastan: 'vasastan',
  odenplan: 'vasastan',
  stureplan: 'ostermalm',
  fridhemsplan: 'kungsholmen',
};

export function matchesArea(area: string, place: ConciergePlace): boolean {
  if (place.area && includesPhrase(place.area, area)) return true;
  if ((area === 'norrmalm' || area === 'city') && place.area && (includesPhrase(place.area, 'city') || includesPhrase(place.area, 'norrmalm'))) return true;
  if (area === 'soderort' && place.area && includesPhrase(place.area, 'soderort')) return true;

  const normAreaKey = normalize(area);
  const parentDistrict = SUB_DISTRICT_PARENT[normAreaKey];
  if (parentDistrict) {
    const subAnchor = findLandmarkAnchor(normAreaKey);
    if (subAnchor && coordinates(place) && (!place.area || includesPhrase(place.area, parentDistrict))) {
      if (distanceKm(place as { latitude: number; longitude: number }, subAnchor) <= 1.0) return true;
    }
  }

  const isBroad = !place.area || /^(stockholm|central stockholm|north stockholm|south stockholm|east stockholm|west stockholm|sweden|sverige|unspecified|söderort|soderort|västerort|vasterort|norrort)$/i.test(place.area.trim());
  const searchTarget = `${place.address ?? ''} ${place.name ?? ''}`;
  if (isBroad && searchTarget.trim()) {
    if (includesPhrase(searchTarget, area)) return true;
    const normArea = normalize(area);
    if (normArea.length >= 4 && normalize(searchTarget).split(' ').some((w) => w === normArea || w.startsWith(normArea))) return true;
    if ((area === 'norrmalm' || area === 'city') && (includesPhrase(searchTarget, 'city') || includesPhrase(searchTarget, 'norrmalm'))) return true;
    if (area === 'soderort' && SODERORT_SUB.some((sub) => includesPhrase(searchTarget, sub))) return true;
  }
  return false;
}

function extractDistinctiveNumbers(text: string): string[] {
  const matches = text.match(/\b\d+\b/g) ?? [];
  return matches.filter((numStr) => {
    const num = Number(numStr);
    return !(num >= 2020 && num <= 2035);
  });
}

export function isBarVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  const cuisine = (place.cuisine || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const name = (place.name || '').toLowerCase();
  const kind = (place.kind || '').toLowerCase();

  // Exclude non-drinking "bars" and bakeries
  if (
    cuisine === 'salad bar' || tags.includes('salad bar') ||
    name.includes('salad bar') || name.includes('salladsbar') ||
    name.includes('juice bar') || name.includes('espresso bar') ||
    name.includes('ice cream bar') || name.includes('glassbar') ||
    name.includes('nail bar')
  ) {
    return false;
  }
  if (kind === 'bakery') return false;

  const barCuisines = ['pub', 'cocktails', 'wine bar', 'beer'];
  if (barCuisines.some((c) => cuisine.includes(c))) return true;

  const barTags = [
    'pub', 'beer', 'öl & pub', 'bar', 'craft beer', 'gastropub',
    'cocktailbar', 'cocktail bar', 'cocktails', 'vinbar', 'wine bar',
    'natural wine', 'naturvin', 'speakeasy', 'taproom', 'bodega',
    'starköl', 'barmeny'
  ];
  if (tags.some((t) => barTags.includes(t))) return true;

  if (/\b(ölhall|ölhus|taproom|speakeasy|cocktailbar|vinbar|bodega)\b/i.test(name)) return true;
  if (/\bbar\b/i.test(name) && !kind.includes('coffee') && !name.includes('sallad') && !name.includes('juice') && !name.includes('kaffe') && !name.includes('sushi') && !name.includes('taco bar')) {
    return true;
  }
  if (kind === 'restaurant' && /\b(irish pub|british pub|gastropub|the pub|pub dishes|tap beer)\b/i.test(place.note || '')) {
    return true;
  }

  return false;
}

export function isCocktailVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  if (!isBarVenue(place)) return false;
  const cuisine = (place.cuisine || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const name = (place.name || '').toLowerCase();
  if (cuisine.includes('cocktail')) return true;
  if (tags.some((t) => ['cocktailbar', 'cocktail bar', 'cocktails', 'speakeasy'].includes(t))) return true;
  if (/\b(cocktail|speakeasy|drinkar)\b/i.test(name)) return true;
  return false;
}

export function isWineBarVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  if (!isBarVenue(place)) return false;
  const cuisine = (place.cuisine || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const name = (place.name || '').toLowerCase();
  if (cuisine.includes('wine bar') || cuisine.includes('wine')) return true;
  if (tags.some((t) => ['vinbar', 'wine bar', 'natural wine', 'naturvin', 'vin'].includes(t))) return true;
  if (/\b(vinbar|wine bar)\b/i.test(name)) return true;
  return false;
}

export function isPubVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  if (!isBarVenue(place)) return false;
  const cuisine = (place.cuisine || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const name = (place.name || '').toLowerCase();
  if (cuisine.includes('pub') || cuisine.includes('beer')) return true;
  if (tags.some((t) => ['pub', 'beer', 'öl & pub', 'craft beer', 'taproom', 'starköl'].includes(t))) return true;
  if (tags.includes('gastropub') && !name.includes('sushi')) return true;
  if (/\b(pub|ölhall|ölhus|taproom|bryggeri|brygghus)\b/i.test(name)) return true;
  if ((place.kind || '').toLowerCase() === 'restaurant' && /\b(irish pub|british pub|gastropub|the pub|pub dishes|tap beer)\b/i.test(place.note || '')) return true;
  return false;
}

export function isBakeryVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  const cuisine = (place.cuisine || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const kind = (place.kind || '').toLowerCase();
  if (kind === 'bakery' || cuisine === 'bakery') return true;
  return tags.some((t) => ['bakery', 'bageri', 'hantverksbageri', 'surdegsbageri', 'konditori'].includes(t));
}

export function isCafeVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  const kind = (place.kind || '').toLowerCase();
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  if (['café', 'cafe', 'specialty coffee'].includes(kind)) return true;
  return tags.some((t) => ['café', 'cafe', 'coffee shop', 'fika', 'konditori', 'specialty coffee'].includes(t));
}

export function isPizzaVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  const name = (place.name || '').toLowerCase();
  const kind = (place.kind || '').toLowerCase();
  const rawCuisine = (place.cuisine || '').toLowerCase();
  const cuisineParts = rawCuisine.split(/[;,/]+/).map((part) => part.trim()).filter(Boolean);
  const tags = (place.tags || []).map((t) => (typeof t === 'string' ? t.toLowerCase() : ''));
  const hasPizzaInName = /\b(pizza|pizzeria|pizzerian|pinsa)\b/i.test(name);

  // Exclude kebab/falafel/shawarma shops (e.g. "Maestro Kebab" with OSM cuisine "kebab;pizza")
  if (!hasPizzaInName) {
    if (/\b(kebab|falafel|shawarma|gyros|doner|döner)\b/i.test(name)) return false;
    if (cuisineParts.length > 0 && /^(kebab|falafel|shawarma|gyros|burger|burgers)$/.test(cuisineParts[0])) return false;
    // Exclude cafés/coffee shops/bakeries (e.g. "Bröd & Salt" with "pizza;coffee shop;sandwich;cake")
    if (['café', 'cafe', 'specialty coffee', 'bakery'].includes(kind)) return false;
    // Exclude generic multi-category food halls or wine bars unless they explicitly carry pizza identity
    if (/\b(food\s*hall|saluhall|vinbar)\b|(?:^|[^a-z])wine\b|diwine/i.test(name)) return false;
  }

  if (cuisineParts.some((part) => /\b(pizza|pizzeria|pinsa)\b/i.test(part))) return true;
  if (tags.some((t) => ['pizza', 'pizzeria', 'neapolitan pizza', 'neapolitan', '50 top pizza', 'surdegspizza'].includes(t))) return true;
  if (hasPizzaInName && name.trim() !== 'pizza' && name.trim() !== 'pizzeria') return true;
  return false;
}

const WATERFRONT_EXPLICIT_RE = /\b(sjöutsikt|sjoutsikt|vattenutsikt|havsutsikt|waterfront|sea view|water view|lake view|vid vattnet|by the water|sjökrog|sjokrog|utsikt över vattnet|thaiboat|fåfängan|fafangan)\b/i;
const WATERFRONT_LOCATION_RE = /\b(norr mälarstrand|söder mälarstrand|mälarstrand|malarstrand|strandvägen|strandvagen|skeppsbron|skeppsholmen|kastellholmen|riddarholmskajen|fjäderholm\w*|fjaderholm\w*|nacka strand|hornsbergs strand|kungsbro strand|stadsgårdshamnen|stadsgardskajen|hammarby kaj|djurgårdsbrunn|djurgardsbrunn|mälarpaviljongen|malarpaviljongen|mälardrottningen|malardrottningen|ångbåtsbryggan|angbatsbryggan)\b/i;
const WATERFRONT_NAME_RE = /\b(brygga|bryggan|kaj|kajen|pir|piren|sjökrog|sjokrog|thaiboat|båt|boat)\b/i;

export function isExplicitWaterfrontVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  const name = place.name || '';
  const area = place.area || '';
  const address = (place as ConciergePlace).address || '';
  const note = place.note || '';
  const tags = (place.tags || []).join(' ');
  const factsText = ((place as ConciergePlace).sourceFacts || [])
    .map((f) => `${f.value || ''} ${f.source || ''}`)
    .join(' ');
  const fullText = `${name} ${area} ${address} ${note} ${tags} ${factsText}`;
  if (WATERFRONT_EXPLICIT_RE.test(fullText)) return true;
  if (WATERFRONT_LOCATION_RE.test(`${name} ${area} ${address} ${note}`)) return true;
  if (WATERFRONT_NAME_RE.test(name)) return true;
  return false;
}

export function isWaterfrontVenue(place: ConciergePlace | import('../scoring.ts').PlaceInput): boolean {
  if (isExplicitWaterfrontVenue(place)) return true;
  if (isNearStockholmShoreline(place)) return true;
  return false;
}

export function satisfiesConstraints(candidate: RankedCandidate, intent: Intent, context: QueryContext): boolean {
  const { place, facts } = candidate;
  const attributes = `${facts.facts.filter((fact) => ['dish', 'tags', 'cuisine'].includes(fact.field)).map((fact) => fact.value).join(' ')} ${place.cuisine || ''} ${(place.tags || []).join(' ')} ${place.note || ''}`;
  if (intent.outsideStockholm || intent.excludedBrandRequested || intent.openNow) return false; // No verified live hours evaluator yet.
  if (intent.exclusions.some((term) => includesPhrase(`${place.name} ${place.kind} ${attributes}`, term))) return false;
  if (intent.isPagination && (intent.excludedPlaceNames ?? []).some((name) => normalize(name) === normalize(candidate.place.name))) return false;
  const queryNumbers = extractDistinctiveNumbers(intent.positive).filter((numStr) => intent.priceMax === null || Number(numStr) !== intent.priceMax);
  if (queryNumbers.length > 0) {
    const placeNameNumbers = extractDistinctiveNumbers(place.name);
    if (placeNameNumbers.length > 0 && !placeNameNumbers.some((num) => queryNumbers.includes(num))) {
      return false;
    }
  }
  if (intent.area && !matchesArea(intent.area, place)) return false;
  if (intent.bar && !isBarVenue(place)) return false;
  if (intent.cocktail && !isCocktailVenue(place)) return false;
  if (intent.wineBar && !isWineBarVenue(place)) return false;
  if (intent.pub && !isPubVenue(place)) return false;
  if (intent.specialty && !specialtyEligible(place)) return false;
  if (intent.bakery && !intent.specialty && !['Bakery', 'Café'].includes(place.kind) && !isBakeryVenue(place)) return false;
  if (intent.cafe && !['Café', 'Specialty coffee'].includes(place.kind) && !isCafeVenue(place)) return false;
  if (intent.dinner && place.kind !== 'Restaurant' && !isBarVenue(place)) return false;
  if (intent.atmosphere) {
    const hasAtmosphere = facts.facts.some((f) =>
      (f.field === 'atmosphere' || f.field === 'tags') &&
      ['cozy', 'cosy', 'mysigt', 'mysig', 'quiet', 'lugnt', 'intimate', 'romantic', 'romantiskt', 'unwind', 'charming', 'warm', 'rustic'].some((t) => includesPhrase(f.value, t))
    );
    if (!hasAtmosphere) return false;
  }
  if (intent.waterfront && !isWaterfrontVenue(place)) return false;
  if (intent.geoQuadrant && !matchesGeoQuadrant(place, intent.geoQuadrant)) return false;
  if (intent.hiddenGem && !place.hiddenGem.eligible) return false;

  const isMealCuisine = intent.cuisineKinds.some((c) => MEAL_CUISINES.has(normalize(c)));
  if (isMealCuisine && ['Specialty coffee', 'Café'].includes(place.kind)) {
    const primaryCuisine = normalize(`${place.cuisine ?? ''} ${(place.tags ?? []).join(' ')}`);
    if (!intent.cuisineKinds.some((c) => includesPhrase(primaryCuisine, c))) {
      return false;
    }
  }

  const matchPlaceForCuisine = (cuisine: string) => {
    const norm = normalize(cuisine);
    if (norm === 'bar' && isBarVenue(place)) return true;
    if (norm === 'pub' && isPubVenue(place)) return true;
    if ((norm === 'wine bar' || norm === 'vinbar') && isWineBarVenue(place)) return true;
    if (norm === 'cocktail' && isCocktailVenue(place)) return true;
    if (norm === 'bakery' && isBakeryVenue(place)) return true;
    if ((norm === 'cafe' || norm === 'fika') && isCafeVenue(place)) return true;
    if (norm === 'pizza') return isPizzaVenue(place);
    const terms = tokenAlternatives(norm);
    if (['seafood', 'steak', 'vegetarian', 'vegan', 'greek', 'swedish', 'lebanese', 'turkish', 'persian', 'ethiopian'].includes(norm)) {
      return terms.some((term) => includesPhrase(`${attributes} ${place.name}`, term));
    }
    return terms.some((term) => includesPhrase(attributes, term));
  };

  if (intent.cuisineKinds.length && !intent.cuisineKinds.some(matchPlaceForCuisine)) return false;
  if (intent.dishes.some((dish) => !(DISH_TERMS[dish] ?? [dish]).some((term) => includesPhrase(attributes, term)))) return false;
  if (intent.filters.dog_friendly && !facts.facts.some((f) => (f.field === 'dogFriendly' && f.value === 'true') || (f.field === 'tags' && ['dog friendly', 'hundvanlig', 'hundvanligt'].some((t) => includesPhrase(f.value, t))))) return false;
  if (intent.filters.wifi && !facts.facts.some((f) => f.field === 'tags' && ['wifi', 'wi-fi', 'wi fi', 'wireless internet', 'free internet', 'free wifi', 'tradlost internet', 'tradlost natverk'].some((t) => includesPhrase(f.value, t)))) return false;
  if (intent.priceMax !== null && !facts.facts.some((f) => f.field === 'priceSEK' && parsePriceMaxMatch(f.value, intent.priceMax!))) return false;
  if (intent.filters.near_public_transport && !facts.facts.some((f) => f.field === 'transit')) return false;
  if (intent.near || context.radiusKm !== undefined) {
    if (!coordinates(context.location) || !coordinates(place)) return false;
    candidate.distanceKm = distanceKm(context.location, place);
    if (candidate.distanceKm > (context.radiusKm ?? 3)) return false;
  }
  return true;
}

function parsePriceMaxMatch(value: string, maxPrice: number): boolean {
  const match = value.match(/\b\d+(\.\d+)?\b/);
  if (!match) return false;
  const num = Number(match[0]);
  return Number.isFinite(num) && num <= maxPrice;
}

export function dataCompletenessBonus(candidate: RankedCandidate): number {
  const conciergePlace = candidate.place as ConciergePlace;
  const hasHours = Boolean(conciergePlace.openingHours || candidate.facts.facts.some((f) => f.field === 'openingHours' && f.value));
  const hasPrice = Boolean(conciergePlace.priceSEK || candidate.facts.facts.some((f) => f.field === 'priceSEK' && f.value));
  if (hasHours && hasPrice) return 15;
  if (hasHours || hasPrice) return 8;
  return 0;
}

export function resolveActiveGeoAnchor(intent: Intent, places: ConciergePlace[]): GeoAnchor | null {
  if (intent.geoAnchor) return intent.geoAnchor;
  if (hasProximityCue(intent.positive)) {
    return resolveCatalogPlaceAnchor(intent.positive, places);
  }
  return null;
}

export function applyGeoCandidateAnnotations(
  candidate: RankedCandidate,
  intent: Intent,
  activeAnchor: GeoAnchor | null,
): boolean {
  const place = candidate.place;
  const sv = intent.language === 'sv';
  if (activeAnchor) {
    if (activeAnchor.excludePlaceId === place.id) return false;
    if (!coordinates(place)) return false;
    const dist = distanceKm(activeAnchor, place);
    candidate.distanceKm = dist;
    const distLabel = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;
    candidate.geoSummary = sv
      ? `${distLabel} från ${activeAnchor.name}`
      : `${distLabel} from ${activeAnchor.name}`;
    return true;
  }
  if (intent.area && SUB_DISTRICT_PARENT[normalize(intent.area)] && coordinates(place)) {
    const subAnchor = findLandmarkAnchor(normalize(intent.area));
    if (subAnchor) {
      const dist = distanceKm(subAnchor, place);
      candidate.distanceKm = dist;
      const distLabel = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;
      candidate.geoSummary = sv
        ? `${distLabel} från ${subAnchor.name}`
        : `${distLabel} from ${subAnchor.name}`;
    }
  }
  if (intent.geoExtreme === 'most_central') {
    if (!coordinates(place)) return false;
    const dist = distanceKm(STOCKHOLM_CENTER, place);
    candidate.distanceKm = dist;
    const distLabel = dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`;
    candidate.geoSummary = sv
      ? `${distLabel} från Sergels Torg`
      : `${distLabel} from Sergels Torg`;
    return true;
  }
  if (intent.geoExtreme) {
    if (!coordinates(place)) return false;
    if (intent.geoExtreme === 'northernmost') {
      candidate.geoSummary = sv ? `Långt norrut (${place.latitude.toFixed(3)}°N)` : `Northern Stockholm (${place.latitude.toFixed(3)}°N)`;
    } else if (intent.geoExtreme === 'southernmost') {
      candidate.geoSummary = sv ? `Långt söderut (${place.latitude.toFixed(3)}°N)` : `Southern Stockholm (${place.latitude.toFixed(3)}°N)`;
    } else if (intent.geoExtreme === 'easternmost') {
      candidate.geoSummary = sv ? `Långt österut (${place.longitude.toFixed(3)}°E)` : `Eastern Stockholm (${place.longitude.toFixed(3)}°E)`;
    } else if (intent.geoExtreme === 'westernmost') {
      candidate.geoSummary = sv ? `Långt västerut (${place.longitude.toFixed(3)}°E)` : `Western Stockholm (${place.longitude.toFixed(3)}°E)`;
    }
    return true;
  }
  return true;
}

export function filterCandidatesByAnchorRadius(
  candidates: RankedCandidate[],
  intent: Intent,
  activeAnchor: GeoAnchor | null,
): RankedCandidate[] {
  if (!activeAnchor) return candidates;
  const primaryRadius = intent.geoRadiusKm ?? 0.9;
  const withinPrimary = candidates.filter((c) => (c.distanceKm ?? Infinity) <= primaryRadius);
  if (withinPrimary.length >= 3 || intent.geoRadiusKm !== null) {
    return withinPrimary;
  }
  const withinMedium = candidates.filter((c) => (c.distanceKm ?? Infinity) <= 1.5);
  if (withinMedium.length >= 3) {
    return withinMedium;
  }
  const withinFallback = candidates.filter((c) => (c.distanceKm ?? Infinity) <= 2.5);
  return withinFallback.length > 0 ? withinFallback : withinPrimary;
}

export function lexicalCandidates(query: string, places: ConciergePlace[], context: QueryContext = {}): RankedCandidate[] {
  const intent = parseIntent(query, context);
  if (intent.outsideStockholm || intent.excludedBrandRequested || intent.openNow || ((intent.near || context.radiusKm !== undefined) && !coordinates(context.location))) return [];
  const normalizedQuery = normalize(intent.positive);
  const resolvedPlaceAnchor: GeoAnchor | null = !intent.geoAnchor && hasProximityCue(intent.positive)
    ? resolveCatalogPlaceAnchor(intent.positive, places)
    : null;
  const activeAnchor: GeoAnchor | null = intent.geoAnchor ?? resolvedPlaceAnchor;
  const effectiveTerms = resolvedPlaceAnchor
    ? intent.terms.filter((t) => !resolvedPlaceAnchor.matchedAliases.includes(t))
    : intent.terms;
  const namedIds = activeAnchor ? new Set<number>() : exactNameIds(query, places);
  const isMealCuisine = intent.cuisineKinds.some((c) => MEAL_CUISINES.has(normalize(c)));
  const excludedNames = new Set((intent.excludedPlaceNames ?? []).map(normalize));
  const candidates: RankedCandidate[] = [];
  const seen = new Set<number>();
  for (const place of places) {
    if (seen.has(place.id) || (namedIds.size && !namedIds.has(place.id)) || !eligiblePlace(place)) continue;
    if (activeAnchor?.excludePlaceId === place.id) continue;
    if (intent.isPagination && excludedNames.has(normalize(place.name))) continue;
    seen.add(place.id);
    const facts = placeFacts(place);
    const placeTags = (place.tags || []).join(' ');
    const placeNote = place.note || '';
    const searchableText = normalize(`${facts.document} ${place.name} ${place.kind || ''} ${place.area || ''} ${place.cuisine || ''} ${placeNote} ${placeTags}`);
    const exact = !activeAnchor && isExactPlaceMatch(normalizedQuery, place.name);
    const matchingTerms = effectiveTerms.filter((term) => matchesTerm(term, searchableText));
    const numericTerms = effectiveTerms.filter((term) => /^\d+$/.test(term));
    if (numericTerms.length > 0 && !numericTerms.some((term) => matchesTerm(term, searchableText))) {
      continue;
    }
    const matchedNonNumericTerms = matchingTerms.some((t) => !/^\d+$/.test(t));
    const nameMatchesNumeric = numericTerms.some((t) => matchesTerm(t, normalize(place.name)));
    if (numericTerms.length > 0 && !matchedNonNumericTerms && !nameMatchesNumeric) {
      continue;
    }
    const attributes = `${facts.facts.filter((fact) => ['dish', 'tags', 'cuisine'].includes(fact.field)).map((fact) => fact.value).join(' ')} ${place.cuisine || ''} ${placeTags} ${placeNote}`;
    const isBar = isBarVenue(place);
    const isCocktail = isCocktailVenue(place);
    const isWine = isWineBarVenue(place);
    const isPub = isPubVenue(place);
    const isBakery = isBakeryVenue(place);
    const isCafe = isCafeVenue(place);

    const matchPlaceForCuisine = (cuisine: string) => {
      const norm = normalize(cuisine);
      if (norm === 'bar' && isBar) return true;
      if (norm === 'pub' && isPub) return true;
      if ((norm === 'wine bar' || norm === 'vinbar') && isWine) return true;
      if (norm === 'cocktail' && isCocktail) return true;
      if (norm === 'bakery' && isBakery) return true;
      if ((norm === 'cafe' || norm === 'fika') && isCafe) return true;
      const terms = tokenAlternatives(norm);
      return terms.some((term) => includesPhrase(attributes, term));
    };
    const cuisineMatch = intent.cuisineKinds.length > 0 && intent.cuisineKinds.some(matchPlaceForCuisine);

    const categoryRelevant =
      (intent.bar && isBar) ||
      (intent.cocktail && isCocktail) ||
      (intent.wineBar && isWine) ||
      (intent.pub && isPub) ||
      (intent.bakery && isBakery) ||
      (intent.cafe && isCafe) ||
      (intent.waterfront && isWaterfrontVenue(place)) ||
      (intent.specialty && specialtyEligible(place));

    // Multi-field full-text BM25-style weighting
    const normName = normalize(place.name);
    const normCuisine = normalize(place.cuisine || '');
    const normTags = normalize(placeTags);
    const normNote = normalize(placeNote);
    let fullTextScore = 0;
    if (effectiveTerms.length > 0) {
      let weightSum = 0;
      for (const term of effectiveTerms) {
        let maxWeight = 0;
        if (matchesTerm(term, normName)) maxWeight = Math.max(maxWeight, 4.0);
        if (matchesTerm(term, normCuisine)) maxWeight = Math.max(maxWeight, 3.5);
        if (matchesTerm(term, normTags)) maxWeight = Math.max(maxWeight, 2.5);
        if (matchesTerm(term, normNote)) maxWeight = Math.max(maxWeight, 2.0);
        if (matchesTerm(term, normalize(facts.document))) maxWeight = Math.max(maxWeight, 1.0);
        weightSum += maxWeight;
      }
      fullTextScore = weightSum / (4.0 * effectiveTerms.length);
    }

    const lexicalScore = Math.max(matchingTerms.length / Math.max(1, effectiveTerms.length), fullTextScore);
    const relevant = exact || lexicalScore > 0 || cuisineMatch || categoryRelevant || (!effectiveTerms.length && (intent.area || activeAnchor || intent.geoExtreme || intent.geoQuadrant || intent.bar || intent.cocktail || intent.wineBar || intent.pub || intent.bakery || intent.cafe || intent.dinner || intent.hiddenGem || intent.atmosphere || intent.waterfront || intent.near || intent.exclusions.length || intent.priceMax !== null || intent.filters.near_public_transport));
    if (!relevant) continue;
    const preferences: import('../scoring.ts').UserPreferences = {
      kind: intent.dinner || isMealCuisine || intent.bar ? 'Restaurant' : intent.specialty ? 'Specialty coffee' : intent.bakery ? 'Bakery' : intent.cafe ? 'Café' : undefined,
      district: intent.area,
      tags: [...intent.cuisineKinds, ...intent.dishes],
      independentOnly: true,
    };
    const candidate: RankedCandidate = { place: scorePlace(place, preferences), facts, exact, lexicalScore, fusionScore: 0 };
    if (!satisfiesConstraints(candidate, intent, context)) continue;
    if (!applyGeoCandidateAnnotations(candidate, intent, activeAnchor)) continue;
    candidates.push(candidate);
  }

  const filteredCandidates = filterCandidatesByAnchorRadius(candidates, intent, activeAnchor);

  filteredCandidates.sort((a, b) => {
    if (intent.geoExtreme) {
      if (intent.geoExtreme === 'northernmost') return (b.place.latitude ?? 0) - (a.place.latitude ?? 0);
      if (intent.geoExtreme === 'southernmost') return (a.place.latitude ?? 0) - (b.place.latitude ?? 0);
      if (intent.geoExtreme === 'easternmost') return (b.place.longitude ?? 0) - (a.place.longitude ?? 0);
      if (intent.geoExtreme === 'westernmost') return (a.place.longitude ?? 0) - (b.place.longitude ?? 0);
      if (intent.geoExtreme === 'most_central') return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
    }
    if (activeAnchor) {
      const aBand = Math.floor((a.distanceKm ?? Infinity) / 0.15);
      const bBand = Math.floor((b.distanceKm ?? Infinity) / 0.15);
      if (aBand !== bBand) return aBand - bBand;
    }
    if (Number(b.exact) !== Number(a.exact)) return Number(b.exact) - Number(a.exact);
    if (b.lexicalScore !== a.lexicalScore) return b.lexicalScore - a.lexicalScore;

    if (intent.bar) {
      const aBar = isBarVenue(a.place);
      const bBar = isBarVenue(b.place);
      if (aBar !== bBar) return Number(bBar) - Number(aBar);
    }

    const DRINK_CUISINES = new Set(['bar', 'pub', 'wine bar', 'vinbar', 'cocktail']);
    const aDirect = intent.cuisineKinds.some((c) => {
      const target = `${a.place.cuisine ?? ''} ${(a.place.tags ?? []).join(' ')}`;
      return includesPhrase(target, c);
    });
    const bDirect = intent.cuisineKinds.some((c) => {
      const target = `${b.place.cuisine ?? ''} ${(b.place.tags ?? []).join(' ')}`;
      return includesPhrase(target, c);
    });
    if (bDirect !== aDirect) return Number(bDirect) - Number(aDirect);

    const aPrimary = intent.cuisineKinds.some((c) => {
      const target = `${a.place.cuisine ?? ''} ${(a.place.tags ?? []).join(' ')}`;
      return includesPhrase(target, c) || (!DRINK_CUISINES.has(normalize(c)) && tokenAlternatives(c).some((term) => includesPhrase(target, term)));
    });
    const bPrimary = intent.cuisineKinds.some((c) => {
      const target = `${b.place.cuisine ?? ''} ${(b.place.tags ?? []).join(' ')}`;
      return includesPhrase(target, c) || (!DRINK_CUISINES.has(normalize(c)) && tokenAlternatives(c).some((term) => includesPhrase(target, term)));
    });
    if (bPrimary !== aPrimary) return Number(bPrimary) - Number(aPrimary);

    const PRESTIGE_TAGS = [
      'curated',
      'white guide nordic',
      'white guide',
      'michelin',
      'guide michelin',
      'stora restaurangpriset',
      'svenska gastronomipriset',
      'sveriges bästa',
      'sveriges basta',
      'dn krogkommissionen',
      'svd krogguiden',
      'allt om mat',
      'vagabond',
      'spotted by locals',
      'burgerdudes',
    ];
    const aPrestige = ((a.place.tags ?? []).some((t) => PRESTIGE_TAGS.includes(t.toLowerCase())) ? 15 : 0) + (a.place.is_hidden_gem ? 5 : 0);
    const bPrestige = ((b.place.tags ?? []).some((t) => PRESTIGE_TAGS.includes(t.toLowerCase())) ? 15 : 0) + (b.place.is_hidden_gem ? 5 : 0);

    const isTacoQuery = intent.cuisineKinds.includes('mexican') || intent.dishes.includes('tacos') || intent.terms.some((t) => t.includes('taco'));
    const aTacoBonus = isTacoQuery && a.place.name.toLowerCase().includes('dirty taco') ? 25 : 0;
    const bTacoBonus = isTacoQuery && b.place.name.toLowerCase().includes('dirty taco') ? 25 : 0;

    const isBurgerQuery = intent.cuisineKinds.includes('burger') || intent.dishes.includes('burgers') || intent.terms.some((t) => t.includes('burgar') || t.includes('burger'));
    const aBurgerBonus = isBurgerQuery && (a.place.tags ?? []).some((t) => t.toLowerCase() === 'burgerdudes') ? 25 : 0;
    const bBurgerBonus = isBurgerQuery && (b.place.tags ?? []).some((t) => t.toLowerCase() === 'burgerdudes') ? 25 : 0;

    const aWaterfrontBonus = intent.waterfront
      ? (WATERFRONT_EXPLICIT_RE.test(`${a.place.name} ${(a.place.tags ?? []).join(' ')} ${a.place.note ?? ''}`) ? 36 : isExplicitWaterfrontVenue(a.place) ? 24 : 0)
      : 0;
    const bWaterfrontBonus = intent.waterfront
      ? (WATERFRONT_EXPLICIT_RE.test(`${b.place.name} ${(b.place.tags ?? []).join(' ')} ${b.place.note ?? ''}`) ? 36 : isExplicitWaterfrontVenue(b.place) ? 24 : 0)
      : 0;

    const aScore = a.place.scores.recommendation + aPrestige + aTacoBonus + aBurgerBonus + aWaterfrontBonus + dataCompletenessBonus(a);
    const bScore = b.place.scores.recommendation + bPrestige + bTacoBonus + bBurgerBonus + bWaterfrontBonus + dataCompletenessBonus(b);
    if (bScore !== aScore) return bScore - aScore;

    return a.place.id - b.place.id;
  });

  const deduplicated: RankedCandidate[] = [];
  const seenIds = new Set<number>();
  const seenOsm = new Set<string>();
  const seenGeo = new Set<string>();
  const seenByName = new Map<string, ConciergePlace[]>();

  for (const candidate of filteredCandidates) {
    const p = candidate.place;
    if (seenIds.has(p.id)) continue;
    if (p.osmIdentity && seenOsm.has(p.osmIdentity)) continue;
    const normName = normalize(p.name);
    const sameNameList = seenByName.get(normName);
    if (sameNameList?.some((existing) => isSamePhysicalBranch(existing, p))) continue;
    if (p.latitude && p.longitude && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && p.latitude !== 0 && p.longitude !== 0) {
      const geoKey = `${normName}:${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`;
      if (seenGeo.has(geoKey)) continue;
      seenGeo.add(geoKey);
    }
    seenIds.add(p.id);
    if (p.osmIdentity) seenOsm.add(p.osmIdentity);
    if (sameNameList) {
      sameNameList.push(p);
    } else {
      seenByName.set(normName, [p]);
    }
    deduplicated.push(candidate);
  }

  return deduplicated.map((candidate, index) => ({ ...candidate, lexicalRank: index + 1, fusionScore: 1 / (60 + index + 1) }));
}
export function fuseCandidates(
  lexical: RankedCandidate[],
  semantic: RankedCandidate[],
  options: boolean | import('./hybrid_search.ts').FusionOptions = false,
): RankedCandidate[] {
  const normalizedOptions = typeof options === 'boolean' ? { isDistrictQuery: options } : options;
  return reciprocalRankFusion(lexical, semantic, normalizedOptions);
}

export { reciprocalRankFusion } from './hybrid_search.ts';

export function exactNameIds(query: string, places: ConciergePlace[]): Set<number> {
  const { positive } = parseIntent(query);
  return new Set(places.filter((p) => isExactPlaceMatch(positive, p.name)).map((p) => p.id));
}

function isExactPlaceMatch(query: string, name: string): boolean {
  const normQuery = normalize(query);
  const normName = normalize(name);
  if (normName.length < 3) return false;

  // Direct match or known alias
  if (normQuery === normName || (normName === '450 gradi' && normQuery === '450 grader')) {
    return true;
  }

  // Common intent prefix before place name
  const strippedQuery = normQuery.replace(/^(hitta|sok|var ligger|basta|find|where is|tipsa om|tipsa|tell me about|info om)\s+/i, '').trim();
  if (strippedQuery === normName || (normName === '450 gradi' && strippedQuery === '450 grader')) {
    return true;
  }

  const nameTokens = queryTerms(name);
  const hasDistinctiveToken = nameTokens.some((term) =>
    !isCuisineTerm(term) &&
    !['cafe', 'coffee', 'bakery', 'restaurant', 'restaurang', 'stockholm', 'bar', 'pub', 'krog', 'mat', 'food', 'pizza', 'pizzeria', 'surdegspizza', 'bageri', 'vinbar', 'olhall', 'sushi', 'taco'].includes(term)
  );
  if (!hasDistinctiveToken) return false;

  const queryNumbers = extractDistinctiveNumbers(query);
  const nameNumbers = extractDistinctiveNumbers(name);
  if (queryNumbers.length > 0 && !queryNumbers.every((qNum) => nameNumbers.includes(qNum))) {
    return false;
  }

  return includesPhrase(query, name);
}
