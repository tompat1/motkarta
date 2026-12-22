// Wine bar, Cocktail bar and Pub & beer chips.
//
// Whole words only: substring matching sent "serving" (ser-VIN-g) and
// "Restaurang Lavin" into Wine bar, and "public" into Pub & beer.

export type BarFeature = "Wine bar" | "Cocktail bar" | "Pub & beer";

type PlaceText = {
  name?: string | null;
  note?: string | null;
  cuisine?: string | null;
  tags?: string[] | null;
};

/**
 * Wine bar and Cocktail bar are strict: the place must be one, not merely serve
 * wine or cocktails.
 * - BAR_TYPE: words that name the bar type. They count in the name, tags or
 *   cuisine, and in the description ("restaurang och vinbar").
 * - DRINK_WORDS: the drink alone ("Wine", "Cocktails"). They count only in the
 *   name or tags, and only for a place that is also a bar (a "Bar" tag or
 *   "bar" in its name), so "Carls Food & Wine" stays out.
 * Pub & beer is looser: pub, brewery and beer-hall words count anywhere, and a
 * beer word in the name or tags is enough.
 */
const BAR_TYPE: Record<BarFeature, string[]> = {
  "Wine bar": [
    "wine bar", "wine bars", "vinbar", "vinbaren", "vinbarer", "vinbarerna", "naturvinbar",
    "enoteca", "vinoteca", "bar à vins", "bar à vin", "vinkällare", "vinkällaren",
  ],
  "Cocktail bar": [
    "cocktail bar", "cocktail bars", "cocktailbar", "cocktailbaren", "cocktailbarer",
    "cocktail lounge", "speakeasy", "tiki bar", "drinkbar",
  ],
  "Pub & beer": [
    "pub", "pubs", "puben", "gastropub", "brewpub", "ölbar", "ölhall", "ölhus",
    "bryggeri", "bryggeriet", "brewery", "taproom", "beer hall", "beer bar",
  ],
};

const DRINK_WORDS: Record<BarFeature, string[]> = {
  "Wine bar": ["wine", "wines", "natural wine", "naturvin", "vin", "vino"],
  "Cocktail bar": ["cocktail", "cocktails"],
  "Pub & beer": ["beer", "beers", "craft beer", "öl", "starköl", "hantverksöl"],
};

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (terms: string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu");

const FEATURES = Object.keys(BAR_TYPE) as BarFeature[];
const TYPE = Object.fromEntries(FEATURES.map((f) => [f, wordPattern(BAR_TYPE[f])])) as Record<BarFeature, RegExp>;
const DRINK = Object.fromEntries(FEATURES.map((f) => [f, wordPattern(DRINK_WORDS[f])])) as Record<BarFeature, RegExp>;
const IS_BAR = wordPattern(["bar", "baren", "barer"]);
// In a description the Swedish definite forms usually name another venue
// ("gänget bakom vinbaren Savant", "Vinbaren Cave Nizza stänger"), so there
// only the indefinite forms describe the place itself.
const DEFINITE = new Set(["vinbaren", "vinbarerna", "vinkällaren", "cocktailbaren", "puben", "bryggeriet"]);
const NOTE_TYPE = Object.fromEntries(
  FEATURES.map((f) => [f, wordPattern(BAR_TYPE[f].filter((t) => !DEFINITE.has(t)))]),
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
  const tags = place.tags ?? [];
  const identity = [place.name, place.cuisine, ...tags].filter((t): t is string => typeof t === "string");
  if (identity.some((text) => TYPE[feature].test(text))) return true;
  if (typeof place.note === "string" && NOTE_TYPE[feature].test(place.note)) return true;
  const named = [place.name, ...tags].filter((t): t is string => typeof t === "string");
  if (!named.some((text) => DRINK[feature].test(text))) return false;
  if (feature === "Pub & beer") return true;
  return named.some((text) => IS_BAR.test(text));
}
