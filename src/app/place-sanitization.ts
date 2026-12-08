import type { PlaceInput } from "../../lib/scoring";
import { isExcludedCatalogPlace } from "../../lib/catalog-exclusions.ts";
import { isSamePhysicalBranch, reconcilePlaceEvidenceAndSignals } from "../../lib/place-reconcile.ts";
import { filterPublishedPlaces } from "../../lib/place-visibility.ts";
import { isBroadStockholmArea, resolveStockholmRegion } from "../../lib/stockholm-regions.ts";

const EXCLUDED_COMMERCIAL_CHAINS = [
  "nespresso",
  "kahls",
  "kahl's",
  "espresso house",
  "starbucks",
  "wayne's coffee",
  "waynes coffee",
  "mcdonald",
  "burger king",
  "subway",
  "pizza hut",
  "pizzahut",
  "max burgers",
  "max hamburgare",
  "kfc",
  "kentucky fried chicken",
  "taco bell",
  "domino's",
  "dominos",
  "vapiano",
  "pinchos",
  "dunkin",
  "joe & the juice",
  "joe and the juice",
  "pressbyrån",
  "pressbyran",
  "7-eleven",
  "7 eleven",
  "bönor & blad",
  "bönor och blad",
  "bonor & blad",
  "bonor och blad",
  "hemmakväll",
  "hemmakvall",
];

const PRIME_SPECIALTY_PATTERNS = [
  "pascal",
  "drop coffee",
  "johan & nyström",
  "johan & nystrom",
  "johan och nyström",
  "solkant",
  "volca",
  "lykke",
  "höga kusten",
  "hoga kusten",
  "gast",
  "muttley",
  "nordic brew lab",
  "a.b.café",
  "ab cafe",
  "standout",
  "café blom",
  "cafe blom",
];

const RESTAURANT_GRILL_KEYWORDS = [
  "grill",
  "grillen",
  "gastro",
  "gastropub",
  "seafood",
  "pub",
  "bar",
  "bistro",
  "brasserie",
  "trattoria",
  "osteria",
  "restaurang",
  "restaurant",
  "burger",
  "burgers",
  "pizza",
  "pizzeria",
  "kebab",
  "sushi",
  "steakhouse",
  "taverna",
  "sportsbar",
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWholeWordPhrase(text: string, phrase: string): boolean {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegex(phrase)}($|[^\\p{L}\\p{N}])`, "iu");
  return re.test(text);
}

const ROASTERY_NAME_PATTERN = /(^|[^\p{L}\p{N}])(roaster|roasters|roastery|rosteri|rosteriet|kafferosteri)($|[^\p{L}\p{N}])/iu;

export function cleanStockholmAddress(address: string | undefined, resolvedArea: string): string | undefined {
  if (!address) return undefined;
  let cleaned = address.trim();
  if (!cleaned) return undefined;
  if (resolvedArea !== "Södermalm" && cleaned.includes("Södermalm")) {
    cleaned = cleaned.replace(/,\s*Södermalm\b/gi, `, ${resolvedArea}`);
  }
  const parts = cleaned
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^central\s+stockholm$/i.test(part));

  // If only generic "Stockholm" (or empty) remains after removing "Central Stockholm",
  // return undefined so cards cleanly display Stockholm + the resolved borough.
  const meaningful = parts.filter((part) => !/^stockholm$/i.test(part));
  if (meaningful.length === 0) return undefined;
  return parts.join(", ");
}

export function sanitizeAndAugmentPlaces(inputPlaces: PlaceInput[]): PlaceInput[] {
  // 1. Purge commercial chains
  const filtered = filterPublishedPlaces(inputPlaces).filter((p) => {
    if (!p || typeof p.name !== "string") return false;
    const n = p.name.toLowerCase();
    return !isExcludedCatalogPlace(p) && !EXCLUDED_COMMERCIAL_CHAINS.some((chain) => n.includes(chain));
  });

  // 2. Replace broad location buckets with more useful regions when the data supports it.
  const regionResolved = filtered.map((place) => {
    const baseTags = Array.isArray(place.tags) ? place.tags : [];
    const resolvedArea = resolveStockholmRegion(place);
    const address = cleanStockholmAddress(place.address, resolvedArea);
    const hasCentralStockholmTag = baseTags.some((tag) => /^central\s+stockholm$/i.test(tag.trim()));

    if (resolvedArea === place.area && address === place.address && !hasCentralStockholmTag && Array.isArray(place.tags)) {
      return place;
    }

    return {
      ...place,
      area: resolvedArea,
      address,
      tags: Array.from(
        new Set([
          ...baseTags.filter(
            (tag) =>
              !isBroadStockholmArea(tag) &&
              !/^central\s+stockholm$/i.test(tag.trim()) &&
              (resolvedArea === "Södermalm" || tag !== "Södermalm"),
          ),
          resolvedArea,
        ]),
      ),
    };
  });

  // 3. Normalize and promote matched specialty coffee venues / reclassify grills & gastropubs
  const promoted = regionResolved.map((p) => {
    const n = (p.name ?? "").toLowerCase();
    const cu = (p.cuisine ?? "").toLowerCase();
    const fullText = `${n} ${cu}`;
    const baseTags = Array.isArray(p.tags) ? p.tags : [];
    const lowerTags = baseTags.map((t) => t.toLowerCase());

    const isMichelinOrFineDining = lowerTags.some((t) => t.includes("michelin") || t === "fine dining");
    const isGrillOrRestaurant =
      isMichelinOrFineDining ||
      RESTAURANT_GRILL_KEYWORDS.some((kw) => matchesWholeWordPhrase(fullText, kw));

    if (isGrillOrRestaurant) {
      return {
        ...p,
        kind: "Restaurant" as const,
        tags: baseTags.filter((t) => t.toLowerCase() !== "specialty coffee"),
        specialty: undefined,
      };
    }

    // Never auto-promote an existing Restaurant to Specialty coffee
    if (p.kind === "Restaurant") {
      return p;
    }

    const isPrime =
      PRIME_SPECIALTY_PATTERNS.some((spec) => matchesWholeWordPhrase(n, spec)) ||
      ROASTERY_NAME_PATTERN.test(n);

    if (isPrime) {
      return {
        ...p,
        kind: "Specialty coffee" as const,
        tags: Array.from(new Set([...baseTags, "Specialty coffee", "Filter", "Single origin"])),
        specialty: {
          specialtyVerified: true,
          ownRoastery:
            n.includes("roaster") ||
            n.includes("roastery") ||
            n.includes("rosteri") ||
            p.specialty?.ownRoastery ||
            false,
          traceableCoffee: true,
          filterCoffee: true,
          espressoBased: true,
          rotatingRoasters: true,
          singleOrigin: true,
          manualBrewMethods: p.specialty?.manualBrewMethods ?? ["V60", "Batch brew"],
          decafAvailable: true,
          beansForSale: true,
          verificationSources: 3,
        },
      };
    }
    return p;
  });

  const result = [...promoted];

  // 5. Deduplication by ID, keeping multi-branch venues with distinct street addresses or >= 120 m apart
  const seenIds = new Set<number>();
  const seenByName = new Map<string, PlaceInput[]>();
  const deduped: PlaceInput[] = [];

  for (const place of result) {
    if (seenIds.has(place.id)) {
      continue;
    }
    const nameKey = place.name.toLowerCase().trim();
    const existingSameName = seenByName.get(nameKey);
    if (existingSameName?.some((existing) => isSamePhysicalBranch(existing, place))) {
      continue;
    }

    seenIds.add(place.id);
    if (existingSameName) {
      existingSameName.push(place);
    } else {
      seenByName.set(nameKey, [place]);
    }
    deduped.push(reconcilePlaceEvidenceAndSignals(place));
  }

  return deduped;
}
