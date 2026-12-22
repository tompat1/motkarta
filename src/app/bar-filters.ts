// Wine bar, Cocktail bar and Pub & beer chips. Terms match whole words only:
// substring matching sent "serving" (s-er-VIN-g) into Wine bar and "public"
// into Pub & beer.

export type BarFeature = "Wine bar" | "Cocktail bar" | "Pub & beer";

type PlaceText = {
  name?: string | null;
  note?: string | null;
  cuisine?: string | null;
  tags?: string[] | null;
};

const TERMS: Record<BarFeature, string[]> = {
  "Wine bar": [
    "wine bar", "wine bars", "wine", "wines", "natural wine", "natural wines",
    "vinbar", "vinbaren", "vinbarer", "vin", "viner", "vinerna", "vinet",
    "vinlista", "vinlistan", "naturvin", "naturviner", "sommelier", "vino",
    "vinbarerna", "vinfoajén", "vinkällare", "vinkällaren", "vinbistro", "vinhandel",
  ],
  "Cocktail bar": [
    "cocktail", "cocktails", "cocktail bar", "cocktail bars", "cocktailbar", "cocktailbaren",
    "cocktailbarer", "drinkbar", "mixology",
  ],
  "Pub & beer": [
    "pub", "pubs", "puben", "gastropub", "brewpub", "beer", "beers", "craft beer",
    "öl", "ölen", "ölbar", "ölhall", "hantverksöl", "starköl", "bryggeri", "bryggeriet",
    "brewery", "taproom",
  ],
};

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERNS = Object.fromEntries(
  Object.entries(TERMS).map(([feature, terms]) => [
    feature,
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu"),
  ]),
) as Record<BarFeature, RegExp>;

const ALIASES: Record<string, BarFeature> = {
  "wine bar": "Wine bar", vinbar: "Wine bar", wine: "Wine bar", vin: "Wine bar",
  "cocktail bar": "Cocktail bar", cocktailbar: "Cocktail bar", cocktail: "Cocktail bar",
  "pub & beer": "Pub & beer", "öl & pub": "Pub & beer", pub: "Pub & beer", beer: "Pub & beer", öl: "Pub & beer",
};

/** The bar chip a selected tag stands for, or null when it is not one. */
export function barFeatureFor(tag: string): BarFeature | null {
  return ALIASES[tag.trim().toLowerCase()] ?? null;
}

export function matchesBarFeature(place: PlaceText, feature: BarFeature): boolean {
  const pattern = PATTERNS[feature];
  return [place.name, place.note, place.cuisine, ...(place.tags ?? [])].some(
    (text) => typeof text === "string" && pattern.test(text),
  );
}
