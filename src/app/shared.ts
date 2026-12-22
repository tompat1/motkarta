import { DEFAULT_CONCIERGE_PROMPTS, DEFAULT_CONCIERGE_PROMPTS_EN, DEFAULT_CURATED_SOURCES } from "../../lib/db-sources-prompts.ts";
import type {
  EstablishmentType,
  PlaceInput,
  ScoredPlace,
  UserPreferences,
} from "../../lib/scoring.ts";
import { getAreaAliases, isBroadStockholmArea, resolveStockholmRegion } from "../../lib/stockholm-regions.ts";
export { getAreaAliases };
import type { Mode, SortMode } from "./place-ranking.ts";
import { dateSortModes, sortModes } from "./place-ranking.ts";
export { cuisineOptionsFromPlaces, cuisineParts, resolveCuisineFilter } from "./cuisine-options.ts";
export {
  comparePlaces,
  distanceFromPoint,
  filterPlacesByRankingMode,
  modeScore,
  modes,
  sortModes,
  dateSortModes,
  stockholmCenter,
  visibleModes,
} from "./place-ranking.ts";
export type { Mode, SortMode } from "./place-ranking.ts";

export const establishmentTypes = [
  "All places",
  "Curated",
  "Saved",
  "Fresh",
  "Restaurant",
  "Bakery",
  "Café",
  "Specialty coffee",
] as const;

export const visibleEstablishmentTypes = establishmentTypes.filter((item) => item !== "Curated");

export const allCuisines = "All cuisines";
export const recommendationImpressionLimit = 50;

export type EstablishmentFilter = (typeof establishmentTypes)[number];

export type CuisineFilter = typeof allCuisines | string;

export function rounded(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.round(value);
}

export function formatDistance(distKm: number, _lang: Language): string {
  if (distKm === Number.POSITIVE_INFINITY || isNaN(distKm)) return "";
  if (distKm < 1) {
    return `${Math.round(distKm * 1000)} m`;
  }
  return `${distKm.toFixed(1)} km`;
}


export const DISTANCE_INTENT_REGEX = /\b(närmast|närmaste|närmst|närmsta|nära|i närheten|kortast|avstånd|closest|nearest|near me|nära mig|close by|closest place)\b/i;

export function formatUpdatedDate(value: string | undefined) {
  if (!value) {
    return "Not available";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-SE", { dateStyle: "medium" }).format(date);
}

export function sentenceList(parts: string[]) {
  if (parts.length <= 1) {
    return parts[0] ?? "";
  }

  if (parts.length === 2) {
    return `${parts[0]} and ${parts[1]}`;
  }

  return `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

export function recommendationExplanation(place: PlaceInput) {
  const reasons = (place.discoveryReasons ?? [])
    .map((reason) => reason.trim().replace(/\.$/, ""))
    .filter(Boolean)
    .slice(0, 3);

  if (!reasons.length) {
    return "Recommended from available open data; more source evidence will improve this explanation.";
  }

  return `Recommended because ${sentenceList(reasons)}.`;
}

export function cuisineLabel(value: string, lang: Language = "sv"): string {
  const key = value.trim().toLowerCase().replaceAll("_", " ");

  if (lang === "sv") {
    const svMap: Record<string, string> = {
      spanish: "Spanskt",
      french: "Franskt",
      mexican: "Mexikanskt",
      german: "Tyskt",
      polish: "Polskt",
      austrian: "Österrikiskt",
      belgian: "Belgiskt",
      belgiskt: "Belgiskt",
      italian: "Italienskt",
      pizza: "Pizza",
      sushi: "Sushi",
      burger: "Hamburgare",
      thai: "Thailändskt",
      asian: "Asiatiskt",
      indian: "Indiskt",
      japanese: "Japanskt",
      chinese: "Kinesiskt",
      kebab: "Kebab",
      regional: "Svenskt",
      swedish: "Svenskt",
      husman: "Husman",
      husmanskost: "Husman",
      pub: "Pub & Ölbar",
      beer: "Pub & Ölbar",
      grill: "Grill & BBQ",
      barbecue: "Grill & BBQ",
      american: "Amerikanskt",
      turkish: "Turkiskt",
      persian: "Persiskt",
      scandinavian: "Skandinaviskt",
      mediterranean: "Medelhavsmat",
      international: "Internationellt",
      "steak house": "Stekhus",
      fish: "Fisk & skaldjur",
      sausage: "Korv",
      meat: "Kött",
      cake: "Tårtor & kakor",
      "ice cream": "Glass",
      breakfast: "Frukost",
      pasta: "Pasta",
      sandwich: "Smörgåsar & Mackor",
      greek: "Grekiskt",
      salad: "Sallad",
      bakery: "Bageri",
      patisserie: "Konditori",
      pastry: "Bakverk",
      schnitzel: "Schnitzel",
      "eastern european": "Östeuropeiskt",
      vietnamese: "Vietnamesiskt",
      korean: "Koreanskt",
      "middle eastern": "Mellanöstern",
      lebanese: "Libanesiskt",
      ramen: "Ramen",
      tapas: "Tapas",
      seafood: "Fisk & Skaldjur",
      bistro: "Bistro",
    };
    if (svMap[key]) return svMap[key];
  } else {
    const enMap: Record<string, string> = {
      regional: "Swedish",
      swedish: "Swedish",
      husman: "Traditional Swedish",
      husmanskost: "Traditional Swedish",
      pub: "Pub & Beer bar",
      beer: "Pub & Beer bar",
      belgian: "Belgian",
      belgiskt: "Belgian",
      "eastern european": "Eastern European",
      "middle eastern": "Middle Eastern",
    };
    if (enMap[key]) return enMap[key];
  }

  return key.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export type Language = "sv" | "en";

export const translations = {
  sv: {
    brandDescriptor: "Stockholms fria matkarta",
    navMap: "KARTA",
    navMethod: "METOD",
    navReview: "GRANSKNING",
    navConcierge: "CONCIERGE",
    navAbout: "OM",
    dataSourceLiveOsm: "Live platser",
    dataSourceLiveD1: "Live platser",
    dataSourceLoading: "Laddar platser",
    dataSourceDemo: "Demodata",
    dataSourceUnavailable: "Platser saknas",
    noSearchResultsTitle: "Inga träffar",
    noSearchResultsText: "Vi hittade inga platser som matchar",
    eyebrow: "Stockholms fria matkarta · Ingen betald ranking",
    heroBadge: "BRA MAT FINNS BORTOM ALGORITMERNA",
    heroManifestBadge: "MANIFEST",
    heroManifestPrimary: "ETT GODARE, MER MÄNSKLIGT STOCKHOLM.",
    heroManifestSecondary: "OBEROENDE UPPTÄCKT FÖR EN LJUSARE STAD.",
    heroManifestEn: "A MORE DELICIOUS, MORE HUMAN STOCKHOLM. INDEPENDENT DISCOVERY FOR A BRIGHTER CITY.",
    titleMain: "HITTA STÄLLENA",
    titleSub: "ALGORITMEN MISSADE.",
    titleSubPrefix: "",
    titleSubHighlight: "ALGORITMEN",
    titleSubEnd: "MISSADE.",
    subLede: "Ät utan algoritmen · Oberoende upptäckt",
    lede: "En transparent Stockholmskarta för restauranger, bagerier, kaféer och specialkaffe. Ingen betald ranking. Bara genuin mat och anledningarna till varför den spelar roll.",
    ledeLines: [
      "En transparent Stockholmskarta för restauranger, bagerier,",
      "kaféer och specialkaffe. Ingen betald ranking. Bara genuin mat,",
      "och anledningarna till varför den spelar roll.",
    ],
    searchPlaceholder: "Sök plats, kök eller område...",
    controlsHeading: "Vad låter gott?",
    controlsSubparagraph: "Berätta vad du är sugen på. Fråga fritt eller välj några preferenser – vi hittar fantastiska ställen baserat på transparenta signaler.",
    typeFilterLabel: "Typ",
    allPlaces: "Alla ställen",
    cuisineFilterLabel: "Kök",
    allCuisines: "Alla kök",
    legendSpecialty: "Specialty coffee",
    legendBakery: "Bageri",
    legendRestaurant: "Restaurang",
    whyItAppears: "Varför den syns här",
    confidenceHigh: "Hög Konfidens",
    confidenceMed: "Medel Konfidens",
    confidenceLow: "Låg Konfidens",
    independentBusiness: "Oberoende ställe",
    specialistGuide: "Specialistguide",
    municipalInspection: "Kommunal granskning",
    specialtyProof: "Specialty proof",
    transparencyFooter: "Ingen betald placering · Flera oberoende källor",
    openMapIn: "Öppna i kartapp:",
    placesInView: "ställen i vyn",
    placesOnMap: "på kartan",
    placesMatching: "matchar filter",
    placesInList: "i listan",
    showingTopList: "Visar topp",
    listOnlyHint: "i listan",
    showingTop: "Visar topp",
    resultModeControlLabel: "Visa",
    resultModeControlHint: "Ändrar antal ställen",
    resultSortControlLabel: "Sortera",
    resultSortControlHint: "Samma urval, ny ordning",
    quality: "Kvalitet",
    popularity: "Popularitet",
    discovery: "Upptäckt",
    relevance: "Relevans",
    matchScoreLabel: "match",
    totalScoreLabel: "poäng",
    principle1: "Ingen betald ranking eller sponsrad placering.",
    principle2: "Ingen automatisk fördel från enbart hög recensionsvolym.",
    principle3: "Ingen ranking baserad på klickpopularitet eller algoritmer.",
    conciergeEyebrow: "Oberoende AI-Concierge",
    conciergeHeadingMain: "Vad är",
    conciergeHeadingItalic: "bra",
    conciergeHeadingSub: "mat för dig i dag?",
    conciergeDesc: "Söker först i bevis och verifierade fakta, sedan förklaras rekommendationen. Inga påhittade öppettider. Ingen betald placering.",
    askLabel: "Jag söker efter...",
    askPlaceholder: "t.ex. specialty coffee och kardemummabulle på Södermalm...",
    askButton: "Hitta mina ställen",
    askingButton: "Söker bevis...",
    methodEyebrow: "Öppen metod · Tydliga bevis",
    methodHeadingMain: "Popularitet är en signal.",
    methodHeadingSub: "Inte domen.",
    method01Title: "Mångsidig kvalitet",
    method01Desc: "Guider, redaktionell granskning, användaromdömen, tillsyn och egenskaper vägs separat.",
    method02Title: "Korrigerad popularitet",
    method02Desc: "Bayesiansk rätvisning, exponeringsjusterat engagemang och färskhet minskar winner-take-all skevhet.",
    method03Title: "Specialty proof",
    method03Desc: "Specialty coffee kräver strukturerade attribut och källverifiering, inte marknadsföringstext.",
    method04Title: "Upptäcktsvärde",
    method04Desc: "Belönar hög kvalitet i kombination med lägre huvudsaklig synlighet.",
    dataNoteLabel: "KÄLLNOTERING",
    dataNoteText: "MOTKARTA kombinerar öppen grunddata från OpenStreetMap med verifierade tillsynsregister från Stockholms stad och kurerad redaktionell granskning.",
    footerLeft: "MOTKARTA / STOCKHOLMS FRIA MATKARTA",
    footerRight: "ÖPPEN DATA · ÖPPEN METOD · ÖPPEN STAD",
    formulaHiddenGems: "Dolda pärlor = kvalitet + specialistbevis + lokalt engagemang + färskhet - mainstreamsynlighet",
    formulaPopularNow: "Populärt nu = bayesianskt betyg + exponeringsjusterat engagemang + återbesök + färska sparningar + källsamstämmighet",
    formulaQualityFirst: "Kvalitet = guide-, redaktions-, användar-, tillsyns-, attribut- och färskhetsbevis",
    formulaExpertSelected: "Expertvalda = specialistguide, oberoende redaktion och verifierade specialty-signaler först",
    formulaMostVerified: "Mest verifierade = hög konfidens och flera oberoende beviskällor först",
    formulaDefault: "Motkarta-poäng = 35% relevans + 25% kvalitet + 15% popularitet + 15% upptäckt + 10% färskhet",
    centerMap: "Visa alla ställen på kartan",
    fullscreen: "Helskärm",
    exitFullscreen: "Avsluta",
    sourceLabel: "Källa",
    lastUpdatedLabel: "Senast uppdaterad",
    shuffle: "Blanda",
    navMerch: "Merch",
    navPrinciples: "Principer",
    conciergeShowcaseHeader: "Populära frågor att ställa i sökfältet",
    merchEyebrow: "OFFICIELL MERCH & PRINTS",
    merchHeading: "STÖD DEN OBEROENDE MATGUIDEN",
    merchSubtitle: "Ingen betald ranking, inga dolda sponsorer. Varje köp finansierar vår öppna databas och direkta kvalitetsauditer i Stockholm.",
    merchHeroBadge: "100% OBEROENDE & LOKALT",
    merchHeroTitle: "Stockholm, Bord för Bord Kollektion 2026",
    merchHeroDesc: "T-shirts, tygkassar, kepsar och tryckta stadsdelskartor tillverkade i ekologiska premiummaterial.",
    merchCartBtn: "Varukorg",
    merchAddToCart: "Lägg i varukorg",
    merchAdded: "Tillagd",
    merchStockIn: "I lager",
    merchStockLow: "Fåtal kvar i lager",
    merchSummaryItems: "artiklar i din varukorg",
    merchShippingFree: "Fri frakt inom Sverige vid köp över 500 kr",
    merchViewCart: "Visa varukorg",
    merchDrawerTitle: "Din Varukorg",
    merchDrawerEmpty: "Din varukorg är tom",
    merchDrawerEmptyDesc: "Utforska vår kurerade kollektion i merch-sektionen och lägg till din favorit-artikel.",
    merchDrawerSubtotal: "Totalt belopp:",
    merchDrawerCheckout: "Gå till kassan",
    merchDrawerFreeShippingQualified: "✨ Fri frakt i Sverige kvalificerad!",
    principlesHeading: "Principer & Charters",
    onboardingBadge: "MANIFEST & PRINCIPER",
    onboardingSubtitle: "Stockholm, bord för bord. En oberoende matkarta byggd på öppen data och verifierbara källor.",
    onboardingBannerCaption: "🎨 Klicka på korten nedan för att fälla ut eller ihop text och källor.",
    principle1Title: "1. Motström — Opartisk & Fri",
    principle1Tagline: "MOTSTRÖM APPAREL",
    principle1Desc: "Ingen betald ranking, inga köpta placeringar och inga sponsrade avgifter. Alla ställen rankas strikt på verifierbar kvalitet och transparens.",
    principle2Title: "2. Auditerbar Data & Kontroll",
    principle2Tagline: "RÅDATA LOGO SHEET",
    principle2Desc: "Kombinerar officiella kommunala miljö- och livsmedelsinspektioner, serveringstillstånd och oberoende redaktionella guider.",
    principle3Title: "3. Öppen Grunddata",
    principle3Tagline: "RÅDATA BASELINE",
    principle3Desc: "Öppen källkod och geografisk baseline från OpenStreetMap och Stockholms stad — tillgängligt för alla.",
    principle4Title: "4. Nollpunkt & Kvarter",
    principle4Tagline: "NOLLPUNKT STREET",
    principle4Desc: "Precision på gatunivå. Hitta dolda pärlor, specialty coffee och kvarterskrogar från Södermalm och Vasastan till Gamla Stan.",
    principle5Title: "5. Stockholm, Bord för Bord",
    principle5Tagline: "STOCKHOLM, BORD FÖR BORD",
    principle5Desc: "Kurerat urval över 3 190+ restauranger, caféer, bagerier och baristabarer i hela Stockholm.",
    principle6Title: "6. Privatsynk & QR-kod",
    principle6Tagline: "ENHETSSYNKRONISERING",
    principle6Desc: "Synka dina sparade favoritställen sömlöst mellan alla dina enheter via QR-kod eller 6-ställig kod — helt utan konto eller e-post.",
    onboardingExploreMap: "Utforska Kartan",
    onboardingAskConcierge: "Fråga Conciergen",
    onboardingSyncDevices: "Synka Enheter (QR-kod)",
    merchItem_tshirt_black_title: "MOTKARTA Heavyweight T-Shirt",
    merchItem_tshirt_black_tagline: "Klassisk svart tischa i 240g ekologisk bomull med 'Ingen betald ranking'",
    merchItem_tshirt_pin_white_title: "Motkarta Pin T-Shirt (Svart / Vit)",
    merchItem_tshirt_pin_white_tagline: "Svart heavyweight-tischa med stor vit Motkarta-nålsymbol och röd linje",
    merchItem_tshirt_grid_motkarta_title: "Motkarta Grid T-Shirt",
    merchItem_tshirt_grid_motkarta_tagline: "Svart heavyweight-tischa med blå kvartersgrid, röd punkt och MOTKARTA-tryck",
    merchItem_tshirt_nollpunkt_grid_title: "Nollpunkt Grid T-Shirt",
    merchItem_tshirt_nollpunkt_grid_tagline: "Svart heavyweight-tischa med vitt kvartersgrid och NOLLPUNKT-tryck",
    merchItem_tshirt_pin_shadow_title: "Motkarta Pin T-Shirt (Svart / Skugga)",
    merchItem_tshirt_pin_shadow_tagline: "Svart heavyweight-tischa med tonad nålsymbol och stark röd linje",
    merchItem_tshirt_radar_pink_title: "Nollpunkt Radar T-Shirt (Rosa)",
    merchItem_tshirt_radar_pink_tagline: "Rosa heavyweight-tischa med radartryck, blå punkter och kartmotiv",
    merchItem_tote_map_title: "Kvarterskarta Organic Tote Bag",
    merchItem_tote_map_tagline: "Tygkasse i kraftig canvas med handritat gatu- och kvartersnät över Stockholm",
    merchItem_cap_white_title: "Nollpunkt Dad Cap (Vit)",
    merchItem_cap_white_tagline: "Vit bomullskeps med broderad Motkarta-nålsymbol och röd linje",
    merchItem_cap_blue_black_pin_title: "Nollpunkt Dad Cap (Kungsblå / Svart)",
    merchItem_cap_blue_black_pin_tagline: "Kungsblå bomullskeps med svart Motkarta-nål och röd linje",
    merchItem_cap_blue_white_pin_title: "Nollpunkt Dad Cap (Kungsblå / Vit)",
    merchItem_cap_blue_white_pin_tagline: "Kungsblå bomullskeps med vit Motkarta-nål och röd linje",
    merchItem_poster_map_title: "Stockholm, Bord för Bord (Poster)",
    merchItem_poster_map_tagline: "Vikbar konstposter (50×70 cm) med alla 3 190+ oberoende matställen",
    merchItem_stickers_pack_title: "Manifesto Vinyl Sticker Pack (3-pack)",
    merchItem_stickers_pack_tagline: "Väderbeständiga vinyldekaler: 'INTE SPONSRAT', 'ÄT UTAN ALGORITMEN' & Pin-logo",
    topbarSlogan: "Bara bra mat, på riktigt.",
    heroKicker: "Äkta mat. Riktiga platser. Ett friare Stockholm.",
    heroTitle: "Stockholm,\nett kvarter i taget.",
    heroDeck: "Ingen betald placering. Öppen ranking.",
    heroSearchPlaceholder: "Vad är du sugen på?",
    heroSearchBtn: "FRÅGA CONCIERGE",
    heroNoteLine1: "Samma stad.",
    heroNoteLine2: "Fler goda omvägar.",
    heroSyncBtn: "Synka sparade ställen",
    featureKicker: "Säsongens urval",
    featureHeading: "Stockholms Bästa",
    featureDesc: "Levande urval direkt från Stockholms öppna matkatalog — riktiga ställen, ingen reklam.",
    featureLink: "Visa på karta",
    selectionReadoutPlaces: "ställen i urvalet",
    attributionTitle: "KÄLLTILLSKRIVNING & UPPHOVSRÄTT",
    attributionBody: "Kurerade källor används som källhänvisad plats- och evidensdata, inte som importerade betyg. Guidedata och utmärkelser kan komma från Guide Michelin Nordic, White Guide Nordic, DN (Krogkommissionen), SvD (Krogguiden), Allt om Mat, Vagabond, Stora Restaurangpriset, Sveriges Bästa (sverigesbasta.com), Burgerdudes, Anders Husa & Kaitlin Orr Guide, Specialty Coffee Sweden Registry, Visit Stockholm och Thatsup (som upptäcktskälla med krav på separat kvalitetsbelägg). Tillsynsdata från Stockholms stad (CC0). Kartdata från OpenStreetMap (ODbL).",
  },
  en: {
    brandDescriptor: "Stockholm's independent food map",
    navMap: "MAP",
    navMethod: "METHOD",
    navReview: "REVIEW",
    navConcierge: "CONCIERGE",
    navAbout: "ABOUT",
    dataSourceLiveOsm: "Live places",
    dataSourceLiveD1: "Live places",
    dataSourceLoading: "Loading places",
    dataSourceDemo: "Demo data",
    dataSourceUnavailable: "Places unavailable",
    noSearchResultsTitle: "No matches",
    noSearchResultsText: "We could not find any places matching",
    eyebrow: "Stockholm's independent food map · No paid ranking",
    heroBadge: "GOOD FOOD LIVES OFF THE BEATEN PATH",
    heroManifestBadge: "MANIFESTO",
    heroManifestPrimary: "A MORE DELICIOUS, MORE HUMAN STOCKHOLM.",
    heroManifestSecondary: "INDEPENDENT DISCOVERY FOR A BRIGHTER CITY.",
    heroManifestEn: "A MORE DELICIOUS, MORE HUMAN STOCKHOLM. INDEPENDENT DISCOVERY FOR A BRIGHTER CITY.",
    titleMain: "FIND THE PLACES",
    titleSub: "THE ALGORITHM MISSED.",
    titleSubPrefix: "THE ",
    titleSubHighlight: "ALGORITHM",
    titleSubEnd: "MISSED.",
    subLede: "Eat beyond the algorithm · Independent discovery",
    lede: "A transparent Stockholm map for restaurants, bakeries, cafés and specialty coffee. No paid ranking. Just great food, and the reasons it matters.",
    ledeLines: [
      "A transparent Stockholm map for restaurants, bakeries,",
      "cafés and specialty coffee. No paid ranking. Just great food,",
      "and the reasons it matters.",
    ],
    searchPlaceholder: "Search place, area or feature...",
    controlsHeading: "What sounds good?",
    controlsSubparagraph: "Tell us what you're in the mood for. Ask freely or use a few preferences – we'll find great places based on transparent signals.",
    typeFilterLabel: "Type",
    allPlaces: "All places",
    cuisineFilterLabel: "Cuisine",
    allCuisines: "All cuisines",
    legendSpecialty: "Specialty coffee",
    legendBakery: "Bakery",
    legendRestaurant: "Restaurant",
    whyItAppears: "Why this place appears",
    confidenceHigh: "High Confidence",
    confidenceMed: "Medium Confidence",
    confidenceLow: "Low Confidence",
    independentBusiness: "Independent business",
    specialistGuide: "Specialist guide",
    municipalInspection: "Inspection status",
    specialtyProof: "Specialty proof",
    transparencyFooter: "No paid placement · Multiple independent sources",
    openMapIn: "Open location in:",
    placesInView: "places in view",
    placesOnMap: "on map",
    placesMatching: "matching filters",
    placesInList: "in list",
    showingTopList: "Showing top",
    listOnlyHint: "in list",
    showingTop: "Showing top",
    resultModeControlLabel: "Show",
    resultModeControlHint: "Changes result count",
    resultSortControlLabel: "Sort by",
    resultSortControlHint: "Same set, new order",
    quality: "Quality",
    popularity: "Popularity",
    discovery: "Discovery",
    relevance: "Relevance",
    matchScoreLabel: "match",
    totalScoreLabel: "score",
    principle1: "No payment for ranking or sponsored placement.",
    principle2: "No automatic advantage from having many reviews.",
    principle3: "No ranking based solely on click popularity or algorithms.",
    conciergeEyebrow: "The independent concierge",
    conciergeHeadingMain: "Tell us what",
    conciergeHeadingItalic: "good",
    conciergeHeadingSub: "means today.",
    conciergeDesc: "It searches the evidence first, then explains the recommendation. No invented opening hours. No paid placement.",
    askLabel: "I am looking for...",
    askPlaceholder: "e.g. specialty coffee and a cardamom bun in Södermalm...",
    askButton: "Find my places",
    askingButton: "Searching evidence...",
    methodEyebrow: "Open method · Visible trade-offs",
    methodHeadingMain: "Popularity is evidence.",
    methodHeadingSub: "Not authority.",
    method01Title: "Plural quality",
    method01Desc: "Guide, editorial, user, inspection, attribute and freshness evidence stay separate.",
    method02Title: "Corrected popularity",
    method02Desc: "Bayesian rating, exposure-adjusted engagement and recency reduce winner-take-all bias.",
    method03Title: "Specialty proof",
    method03Desc: "Specialty coffee requires structured attributes or source verification, not marketing copy.",
    method04Title: "Discovery value",
    method04Desc: "Discovery rewards quality with limited exposure, not obscurity by itself.",
    dataNoteLabel: "DATA NOTE",
    dataNoteText: "The deployed app can load the Python-generated OpenStreetMap baseline, while D1 remains available for later curated evidence and score snapshots.",
    footerLeft: "MOTKARTA / STOCKHOLM INDEPENDENT FOOD MAP",
    footerRight: "OPEN DATA · OPEN METHOD · OPEN CITY",
    formulaHiddenGems: "Hidden gems = quality + specialist evidence + local engagement + freshness - mainstream exposure",
    formulaPopularNow: "Popular now = Bayesian rating + exposure-adjusted engagement + repeat visits + recent saves + source consensus",
    formulaQualityFirst: "Quality = guide, editorial, user, inspection, attribute and freshness evidence",
    formulaExpertSelected: "Expert selected = specialist guides, independent editorial and verified specialty signals first",
    formulaMostVerified: "Most verified = high confidence and multiple independent evidence sources first",
    formulaDefault: "Motkarta score = 35% relevance + 25% quality + 15% popularity + 15% discovery + 10% freshness",
    centerMap: "Show all places on map",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit",
    sourceLabel: "Source",
    lastUpdatedLabel: "Last updated",
    shuffle: "Shuffle",
    navMerch: "Merch",
    navPrinciples: "Principles",
    conciergeShowcaseHeader: "Popular questions to ask in the search bar",
    merchEyebrow: "OFFICIAL MERCH & PRINTS",
    merchHeading: "SUPPORT INDEPENDENT FOOD CULTURE",
    merchSubtitle: "No paid rankings, zero sponsored listings. Every purchase funds our open database and on-the-ground food audits in Stockholm.",
    merchHeroBadge: "100% INDEPENDENT & LOCAL",
    merchHeroTitle: "Stockholm, Table by Table 2026 Collection",
    merchHeroDesc: "T-shirts, tote bags, caps, and printed city posters crafted from sustainable organic materials.",
    merchCartBtn: "Cart",
    merchAddToCart: "Add to cart",
    merchAdded: "Added",
    merchStockIn: "In stock",
    merchStockLow: "Low stock",
    merchSummaryItems: "items in your order",
    merchShippingFree: "Free shipping in Sweden on orders over 500 SEK",
    merchViewCart: "View Cart",
    merchDrawerTitle: "Your Shopping Cart",
    merchDrawerEmpty: "Your shopping cart is empty",
    merchDrawerEmptyDesc: "Explore our collection in the merch section to add your favorite items.",
    merchDrawerSubtotal: "Subtotal:",
    merchDrawerCheckout: "Proceed to checkout",
    merchDrawerFreeShippingQualified: "✨ Free shipping in Sweden qualified!",
    principlesHeading: "Principles & Charters",
    onboardingBadge: "MANIFESTO & PRINCIPLES",
    onboardingSubtitle: "Stockholm, table by table. An independent food map built on open data and auditable evidence.",
    onboardingBannerCaption: "🎨 Click cards below to collapse or extend text and sources.",
    principle1Title: "1. Counter-Stream — Unbiased & Free",
    principle1Tagline: "COUNTER MOVEMENT",
    principle1Desc: "No paid rankings, no sponsored placements, no hidden fees. Places are ranked strictly on audited quality and transparency.",
    principle2Title: "2. Auditable Data & Inspections",
    principle2Tagline: "PRECISION AUDIT",
    principle2Desc: "Integrates official municipal food control inspections, liquor permits, and independent editorial restaurant guides.",
    principle3Title: "3. Open Data Baseline",
    principle3Tagline: "RAW DATA BASELINE",
    principle3Desc: "Open source and geographical baseline from OpenStreetMap and the City of Stockholm — accessible to everyone.",
    principle4Title: "4. Neighborhood Precision",
    principle4Tagline: "STREET LEVEL GRID",
    principle4Desc: "Street-level accuracy. Discover hidden gems, specialty coffee, and local bistros from Södermalm to Vasastan.",
    principle5Title: "5. Stockholm, Table by Table",
    principle5Tagline: "STOCKHOLM, TABLE BY TABLE",
    principle5Desc: "Curated directory of over 3,190+ restaurants, bakeries, cafes, and roasteries across Stockholm.",
    principle6Title: "6. Zero-Login QR Sync",
    principle6Tagline: "CROSS-DEVICE SYNC",
    principle6Desc: "Seamlessly sync your saved favorite places across all your devices using a QR code or 6-character code — zero login or email required.",
    onboardingExploreMap: "Explore Map",
    onboardingAskConcierge: "Ask Concierge",
    onboardingSyncDevices: "Sync Devices (QR Code)",
    merchItem_tshirt_black_title: "MOTKARTA Heavyweight T-Shirt",
    merchItem_tshirt_black_tagline: "Classic black 240g organic cotton tee featuring 'Ingen betald ranking'",
    merchItem_tshirt_pin_white_title: "Motkarta Pin T-Shirt (Black / White)",
    merchItem_tshirt_pin_white_tagline: "Black heavyweight tee with oversized white Motkarta pin mark and red slash",
    merchItem_tshirt_grid_motkarta_title: "Motkarta Grid T-Shirt",
    merchItem_tshirt_grid_motkarta_tagline: "Black heavyweight tee with blue neighborhood grid, red marker, and MOTKARTA print",
    merchItem_tshirt_nollpunkt_grid_title: "Nollpunkt Grid T-Shirt",
    merchItem_tshirt_nollpunkt_grid_tagline: "Black heavyweight tee with white neighborhood grid and NOLLPUNKT print",
    merchItem_tshirt_pin_shadow_title: "Motkarta Pin T-Shirt (Black / Shadow)",
    merchItem_tshirt_pin_shadow_tagline: "Black heavyweight tee with tonal pin mark and bold red slash",
    merchItem_tshirt_radar_pink_title: "Nollpunkt Radar T-Shirt (Pink)",
    merchItem_tshirt_radar_pink_tagline: "Pink heavyweight tee with radar print, blue points, and map-inspired artwork",
    merchItem_tote_map_title: "Neighborhood Map Organic Tote Bag",
    merchItem_tote_map_tagline: "Heavy canvas tote featuring hand-drawn Stockholm street grid print",
    merchItem_cap_white_title: "Nollpunkt Dad Cap (White)",
    merchItem_cap_white_tagline: "White cotton twill cap with embroidered Motkarta pin and red slash",
    merchItem_cap_blue_black_pin_title: "Nollpunkt Dad Cap (Royal Blue / Black)",
    merchItem_cap_blue_black_pin_tagline: "Royal blue cotton twill cap with black Motkarta pin and red slash",
    merchItem_cap_blue_white_pin_title: "Nollpunkt Dad Cap (Royal Blue / White)",
    merchItem_cap_blue_white_pin_tagline: "Royal blue cotton twill cap with white Motkarta pin and red slash",
    merchItem_poster_map_title: "Stockholm, Table by Table (Art Poster)",
    merchItem_poster_map_tagline: "Folded art poster (50×70 cm) mapping 3,190+ independent food spots",
    merchItem_stickers_pack_title: "Manifesto Vinyl Sticker Pack (3-Pack)",
    merchItem_stickers_pack_tagline: "Weatherproof vinyl stickers: 'INTE SPONSRAT', 'ÄT UTAN ALGORITMEN' & Pin icon",
    topbarSlogan: "Just good food, for real.",
    heroKicker: "Real food. Real places. A freer Stockholm.",
    heroTitle: "Stockholm,\none neighborhood at a time.",
    heroDeck: "No paid placement. Open ranking.",
    heroSearchPlaceholder: "What are you in the mood for?",
    heroSearchBtn: "ASK CONCIERGE",
    heroNoteLine1: "Same city.",
    heroNoteLine2: "More worthwhile detours.",
    heroSyncBtn: "Sync saved places",
    featureKicker: "Seasonal edit",
    featureHeading: "Stockholm's Finest",
    featureDesc: "A living seasonal edit straight from Stockholm's open catalog — real venues, no paid placement.",
    featureLink: "View on map",
    selectionReadoutPlaces: "places in selection",
    attributionTitle: "SOURCE ATTRIBUTION & COPYRIGHT",
    attributionBody: "Curated sources are used as attributed place and evidence data, not imported ratings. Guide data and awards may come from Guide Michelin Nordic, White Guide Nordic, DN (Krogkommissionen), SvD (Krogguiden), Allt om Mat, Vagabond, Stora Restaurangpriset, Sveriges Bästa (sverigesbasta.com), Burgerdudes, Anders Husa & Kaitlin Orr Guide, Specialty Coffee Sweden Registry, Visit Stockholm, and Thatsup (used as a discovery lead requiring separate quality corroboration). Inspection data from Stockholm City (CC0). Map data from OpenStreetMap (ODbL).",
  },
};

export function modeLabel(mode: Mode, lang: Language): string {
  if (mode === "All recommendations") return lang === "sv" ? "Alla rekommendationer" : "All recommendations";
  if (mode === "Hidden gems") return lang === "sv" ? "Dolda pärlor" : "Hidden gems";
  if (mode === "Popular now") return lang === "sv" ? "Populära nu" : "Popular now";
  if (mode === "Local favourites") return lang === "sv" ? "Lokala favoriter" : "Local favourites";
  if (mode === "Quality first") return lang === "sv" ? "Kvalitet först" : "Quality first";
  if (mode === "Recently opened") return lang === "sv" ? "Nyligen öppnat" : "Recently opened";
  if (mode === "Expert selected") return lang === "sv" ? "Expertvalda" : "Expert selected";
  if (mode === "Most verified") return lang === "sv" ? "Mest verifierade" : "Most verified";
  return mode;
}

export function sortModeLabel(sortMode: SortMode, lang: Language, kind?: EstablishmentFilter): string {
  // In Fresh picks the default order is editorial (pins, then specialist-backed), not the score.
  if (sortMode === "Motkarta score" && kind === "Fresh") return lang === "sv" ? "Utvalt först" : "Top picks first";
  if (sortMode === "Motkarta score") return lang === "sv" ? "Motkarta-poäng" : "Motkarta score";
  if (sortMode === "Newest") return lang === "sv" ? "Nyast först" : "Newest first";
  if (sortMode === "Distance") return lang === "sv" ? "Avstånd" : "Distance";
  if (sortMode === "Alphabetical") return lang === "sv" ? "Alfabetiskt" : "Alphabetical";
  if (sortMode === "Surprise me") return lang === "sv" ? "Överraska mig" : "Surprise me";
  return sortMode;
}

export const POPULAR_CONCIERGE_PROMPTS = DEFAULT_CONCIERGE_PROMPTS;
export const POPULAR_CONCIERGE_PROMPTS_EN = DEFAULT_CONCIERGE_PROMPTS_EN;

export function getPopularConciergePrompts(lang: Language): string[] {
  return lang === "en" ? POPULAR_CONCIERGE_PROMPTS_EN : POPULAR_CONCIERGE_PROMPTS;
}

export const STOCKHOLM_REGION_OPTIONS = [
  { label: "Södermalm (Söder)", value: "Södermalm", aliases: ["söder", "södermalm", "sofo", "zinken", "mariatorget", "nytorget", "hornstull", "skanstull"] },
  { label: "Gamla Stan", value: "Gamla Stan", aliases: ["gamla stan", "gamlastan", "baggensgatan"] },
  { label: "Vasastan", value: "Vasastan", aliases: ["vasastan", "vasastaden", "birkastan", "st eriksplan", "odenplan", "rörstrandsgatan"] },
  { label: "City / Norrmalm", value: "Norrmalm", aliases: ["city", "norrmalm", "t-centralen", "hötorget", "klara"] },
  { label: "Östermalm", value: "Östermalm", aliases: ["östermalm", "ostermalm", "stureplan", "karlaplan"] },
  { label: "Gärdet", value: "Gärdet", aliases: ["gärdet", "gardet", "frihamnen", "sandhamnsgatan", "tessinparken", "sehlstedtsgatan"] },
  { label: "Kungsholmen", value: "Kungsholmen", aliases: ["kungsholmen", "fridhemsplan", "kronobergsgatan"] },
  { label: "Djurgården", value: "Djurgården", aliases: ["djurgården", "djurgarden"] },
  { label: "Norra Djurgården", value: "Norra Djurgården", aliases: ["norra djurgården", "norra djurgarden", "frescati", "kth", "albano", "stora skuggan", "lilla skuggan", "bergianska", "lappkärrsberget", "ekhagen", "universitetet", "norra djurgårdsstaden"] },
  { label: "Riddarholmen", value: "Riddarholmen", aliases: ["riddarholmen", "birger jarls torg", "riddarholmskajen"] },
  { label: "Skeppsholmen", value: "Skeppsholmen", aliases: ["skeppsholmen", "kastellholmen"] },
  { label: "Kransen (Midsommarkransen)", value: "Kransen", aliases: ["kransen", "midsommarkransen", "tellusborg", "svandammsplan"] },
  { label: "Söderort", value: "Söderort", aliases: ["söderort", "soderort", "årsta", "arsta", "liljeholmen", "hägersten", "hagersten", "enskede", "farsta", "skarpnäck", "skarpnack"] },
  { label: "Västerort", value: "Västerort", aliases: ["västerort", "vasterort", "bromma", "alvik", "vällingby", "vallingby", "hässelby", "hasselby", "spånga", "spanga", "kista"] },
  { label: "Norrort", value: "Norrort", aliases: ["norrort", "solna", "sundbyberg", "danderyd", "täby", "taby", "sollentuna"] },
] as const;

export const SEARCH_CUISINE_SUGGESTIONS = [
  { label: "Specialty Coffee", value: "Specialty Coffee", badge: "Kaffe" },
  { label: "Mexikanskt / Tacos", value: "Mexican", badge: "Kök" },
  { label: "Surdegsbageri & Bullar", value: "Bakery", badge: "Bageri" },
  { label: "Franskt / Bistro", value: "French", badge: "Kök" },
  { label: "Belgiskt / Moules & Våfflor", value: "belgian", badge: "Kök" },
  { label: "Polsk / Pierogi", value: "Polish", badge: "Kök" },
  { label: "Japanskt / Izakaya / Yakitori", value: "Japanese", badge: "Kök" },
  { label: "Svensk Husmanskost", value: "Swedish", badge: "Kök" },
  { label: "Italienskt / Trattoria", value: "Italian", badge: "Kök" },
  { label: "Fine Dining", value: "Fine Dining", badge: "Kök" },
];

export function logConciergeQuery(queryText: string, lang: Language) {
  if (!queryText.trim()) return;
  const cleanQuery = queryText.trim();
  const entry = {
    query: cleanQuery,
    timestamp: new Date().toISOString(),
    lang,
  };
  if (typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem("motkarta_concierge_history");
      const list: Array<{ query: string; timestamp: string; lang: string }> = stored ? JSON.parse(stored) : [];
      const filtered = list.filter((item) => item.query.toLowerCase() !== cleanQuery.toLowerCase());
      const updated = [entry, ...filtered].slice(0, 100);
      localStorage.setItem("motkarta_concierge_history", JSON.stringify(updated));
    } catch {}
  }
}

/**
 * Sort modes offered for a list. "Newest" only exists for Fresh picks, the one
 * list with an editorial date (pin time or newest specialist-guide mention).
 */
export function sortModesForKind(kind: EstablishmentFilter): SortMode[] {
  return kind === "Fresh" ? [...sortModes] : sortModes.filter((item) => !dateSortModes.includes(item));
}

/** "Eget rosteri" / "Own roastery" for coffee places that roast their own beans, else null. */
export function ownRoasteryLabel(place: { specialty?: { ownRoastery?: boolean } | null; tags?: string[] }, lang: Language): string | null {
  const roasts = place.specialty?.ownRoastery === true || (place.tags ?? []).includes("Own roastery");
  if (!roasts) return null;
  return lang === "sv" ? "Eget rosteri" : "Own roastery";
}

export function kindFilterLabel(kind: EstablishmentFilter | string, lang: Language): string {
  if (kind === "All places") return translations[lang].allPlaces;
  if (kind === "Curated") return lang === "sv" ? "★ Handplockat" : "★ Curated";
  if (kind === "Saved") return lang === "sv" ? "Sparade ★" : "Saved ★";
  if (kind === "Fresh") return lang === "sv" ? "Färska tips" : "Fresh picks";
  if (kind === "Restaurant") return translations[lang].legendRestaurant;
  if (kind === "Bakery") return translations[lang].legendBakery;
  if (kind === "Café") return "Café";
  if (kind === "Specialty coffee") return "Specialty coffee";
  return kind;
}

export function listContextLabel({
  lang,
  kind,
  cuisine,
  seasonalLabel,
  sourceLabel,
  selectedTags = [],
  hasQuery = false,
}: {
  lang: Language;
  kind: EstablishmentFilter;
  cuisine: CuisineFilter;
  seasonalLabel?: string;
  sourceLabel?: string;
  selectedTags?: readonly string[];
  hasQuery?: boolean;
}): string {
  if (seasonalLabel) return seasonalLabel;
  if (sourceLabel) return sourceLabel;
  if (cuisine !== allCuisines) return cuisineLabel(cuisine, lang);
  if (selectedTags.length === 1) return selectedTags[0];
  if (selectedTags.length > 1) return lang === "sv" ? "Filtrerade ställen" : "Filtered places";
  if (kind !== "All places") return kindFilterLabel(kind, lang);
  if (hasQuery) return lang === "sv" ? "Sökresultat" : "Search results";
  return kindFilterLabel(kind, lang);
}

export function preferencesFromQuery(query: string, kind: EstablishmentFilter): UserPreferences {
  const normalized = query.toLowerCase();
  const tags = [
    "filter",
    "beans",
    "cardamom",
    "pastry",
    "patisserie",
    "lunch",
    "fika",
    "dinner",
    "work",
    "independent",
  ].filter((tag) => normalized.includes(tag));

  return {
    kind: ["All places", "Curated", "Saved", "Fresh"].includes(kind) ? undefined : (kind as EstablishmentType),
    tags,
    independentOnly: normalized.includes("independent") || normalized.includes("local"),
    purpose: normalized.includes("lunch")
      ? "lunch"
      : normalized.includes("dinner")
        ? "dinner"
        : normalized.includes("breakfast")
          ? "breakfast"
          : normalized.includes("fika")
            ? "fika"
            : normalized.includes("work")
              ? "work"
              : undefined,
  };
}

export function hasCoordinates(place: ScoredPlace): place is ScoredPlace & { latitude: number; longitude: number } {
  return typeof place.latitude === "number" && typeof place.longitude === "number";
}


export interface CuratedSource {
  id: string;
  name: string;
  url: string;
  type:
    | "Official City Guide"
    | "Verified Guide"
    | "Municipal Inspection"
    | "Open Data"
    | "Editorial Review"
    | "Community"
    | "Awards & Recognition"
    | "Travel & Dining Guide"
    | "Industry Awards"
    | "Curated Ranking";
  description: string;
  license: string;
  verifiedCount?: number;
  scrapedPoints?: number;
  importedCount?: number;
  coveragePercent?: number;
  lastScrapedAt?: string;
  addedByUser?: boolean;
}

export const INITIAL_CURATED_SOURCES = DEFAULT_CURATED_SOURCES;

export const curatedSourceTypes: CuratedSource["type"][] = [
  "Official City Guide",
  "Verified Guide",
  "Municipal Inspection",
  "Open Data",
  "Editorial Review",
  "Awards & Recognition",
  "Travel & Dining Guide",
  "Industry Awards",
  "Curated Ranking",
  "Community",
];

export const curatedSourceTypeLabels: Record<Language, Record<CuratedSource["type"], string>> = {
  sv: {
    "Official City Guide": "Official City Guide",
    "Verified Guide": "Verified Guide",
    "Municipal Inspection": "Municipal Inspection",
    "Open Data": "Open Data",
    "Editorial Review": "Editorial Review",
    "Awards & Recognition": "Awards & Recognition",
    "Travel & Dining Guide": "Travel & Dining Guide",
    "Industry Awards": "Industry Awards",
    "Curated Ranking": "Curated Ranking",
    Community: "Community",
  },
  en: {
    "Official City Guide": "Official City Guide",
    "Verified Guide": "Verified Guide",
    "Municipal Inspection": "Municipal Inspection",
    "Open Data": "Open Data",
    "Editorial Review": "Editorial Review",
    "Awards & Recognition": "Awards & Recognition",
    "Travel & Dining Guide": "Travel & Dining Guide",
    "Industry Awards": "Industry Awards",
    "Curated Ranking": "Curated Ranking",
    Community: "Community",
  },
};

export const curatedSourceEnglishCopy: Record<string, Partial<Pick<CuratedSource, "name" | "description" | "license">>> = {
  "husa-guide": {
    description:
      "Curated restaurant guide from Michelin and World's 50 Best jury members Anders Husa & Kaitlin Orr.",
    license: "Cited with permission (andershusa.com)",
  },
  "stockholm-stad": {
    description: "Official municipal environmental health and food-control inspection records.",
    license: "CC0 1.0 Universal / Open municipal data",
  },
  openstreetmap: {
    description: "Geographic coordinates, building outlines, and independent POI identities for Stockholm.",
  },
  "white-guide": {
    description: "Nordic restaurant and fika assessments by independent gastronomy professionals.",
    license: "Editorial review",
  },
  "specialty-coffee-se": {
    description: "Quality-assured coffee bean sources, traceability evidence, and roaster verification in Stockholm.",
    license: "Open industry standard",
  },
  "visit-stockholm": {
    name: "Visit Stockholm (Official City Guide)",
    description:
      "Official visitor and restaurant guide from the City of Stockholm, covering local food culture, restaurants, and cafes.",
    license: "Official city portal (City of Stockholm)",
  },
  thatsup: {
    name: "Thatsup Stockholm (Editorial Guides & Staff Picks)",
    description:
      "Named editorial team, dated neighbourhood and cuisine guides, new openings, and signed staff picks. Used for discovery and relevance leads (zero weight on guide order or repeat mentions; paid Premium placements excluded and high confidence requires separate independent corroboration).",
    license: "Editorial city guide with commercial ad model — discovery lead (thatsup.se)",
  },
};

export function localizedCuratedSource(source: CuratedSource, lang: Language): CuratedSource {
  if (lang !== "en") return source;
  return { ...source, ...curatedSourceEnglishCopy[source.id] };
}

export function formatScrapeDate(dateStr?: string, lang: Language = "sv"): string {
  if (!dateStr) return lang === "sv" ? "Idag 11:07" : "Today 11:07 AM";
  try {
    const d = new Date(dateStr);
    return d.toLocaleString(lang === "sv" ? "sv-SE" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

export function isInternalDiagnosticNote(note: string | undefined | null): boolean {
  if (!note) return true;
  const lower = note.toLowerCase();
  return (
    lower.includes("source enrichment") ||
    lower.includes("needs source enrichment") ||
    lower.includes("imported from") ||
    lower.includes("from openstreetmap") ||
    lower.includes("openstreetmap") ||
    lower.includes("google places") ||
    lower.includes("added through") ||
    lower.includes("added via") ||
    lower.includes("quality scoring") ||
    lower.includes("baseline review") ||
    lower.includes("pending community submission") ||
    lower.includes("not independently verified")
  );
}

type PlaceNoteInput = {
  note?: string;
  kind?: string;
  area?: string;
  address?: string;
  cuisine?: string;
  specialty?: { ownRoastery?: boolean } | null;
  tags?: string[];
  nearestTransit?: { name?: string; distanceM?: number }[] | null;
};

/** Cuisine values that only repeat the place type, so they add nothing to the line. */
const REDUNDANT_CUISINES = new Set(["coffee shop", "coffee", "cafe", "café", "bakery", "restaurant", "bar", "regional"]);
/** Cuisine words that read the same in Swedish and English. */
const SHARED_CUISINE_WORDS = new Set([
  "pizza", "sushi", "kebab", "pasta", "ramen", "tapas", "dim sum", "poke", "falafel", "bistro", "tex-mex", "bubble tea", "fine dining",
]);

/** Up to two cuisines in the visitor's language; Swedish skips cuisines with no Swedish label. */
function factCuisines(place: PlaceNoteInput, lang: Language): string[] {
  const out: string[] = [];
  for (const raw of (place.cuisine ?? "").split(/[;,]/)) {
    const key = raw.trim().toLowerCase().replaceAll("_", " ");
    if (!key || REDUNDANT_CUISINES.has(key)) continue;
    const label = cuisineLabel(key, lang);
    // An unlabelled cuisine comes back the same in both languages: English in a Swedish line.
    if (lang === "sv" && label === cuisineLabel(key, "en") && !SHARED_CUISINE_WORDS.has(key)) continue;
    if (!out.some((existing) => existing.toLowerCase() === label.toLowerCase())) out.push(label);
    if (out.length === 2) break;
  }
  return out;
}

/** The street name from an address with a house number ("Svartlösavägen 52, Stockholm" -> "Svartlösavägen"). */
function factStreet(address: string | undefined): string | null {
  const first = (address ?? "").split(",")[0]?.trim() ?? "";
  if (!/\d/.test(first)) return null;
  const street = first.replace(/\s+\d[\dA-Za-z\s\-–]*$/u, "").trim();
  return /\p{L}{3,}/u.test(street) ? street : null;
}

/**
 * The card line for a place without a real description, built only from facts
 * we hold: cuisine (or type), own roastery, and street or nearest station.
 * For example "Grill & BBQ på Svartlösavägen." or "Specialty coffee with its own
 * roastery on Hauptvägen." Ranking reasons stay under "Why this recommendation?".
 */
export function placeFactLine(place: PlaceNoteInput, lang: Language = "sv"): string {
  const cuisines = factCuisines(place, lang);
  const joiner = lang === "sv" ? " och " : " and ";
  let head = cuisines.length
    ? cuisines.map((label, index) => (index === 0 ? label : label.toLowerCase())).join(joiner)
    : lang === "sv" && place.kind === "Specialty coffee"
      ? "Specialkaffe"
      : kindFilterLabel(place.kind ?? "ställe", lang);
  if (ownRoasteryLabel(place, lang)) head += lang === "sv" ? " med eget rosteri" : " with its own roastery";

  const street = factStreet(place.address);
  if (street) return `${head} ${lang === "sv" ? "på" : "on"} ${street}.`;
  const station = (place.nearestTransit ?? []).find((stop) => stop?.name && (stop.distanceM ?? Infinity) <= 800);
  if (station?.name) return `${head} ${lang === "sv" ? "nära" : "near"} ${station.name}.`;
  if (place.area) return `${head} ${lang === "sv" ? "i" : "in"} ${place.area}.`;
  return `${head}.`;
}

export function getPublicPlaceNote(place: PlaceNoteInput, lang: Language = "sv"): string {
  if (place.note && !isInternalDiagnosticNote(place.note)) {
    return place.note.trim();
  }
  return placeFactLine(place, lang);
}

export type SuperpowerMode = "add_place" | "add_review" | "add_photo" | "rate_place" | "add_source" | "fresh_pick";
