import type { Language } from "./shared";

export interface ConciergeProgressStep {
  id: string;
  label: string;
  shortLabel: string;
}

const DISTANCE_QUERY_RE = /\b(nära|närmast|närheten|promenadavstånd|near|nearby|closest|walking distance)\b/i;
const WEB_SEARCH_HINT_RE = /\b(nyöppnad|nytt|senaste|öppnar|new|opened|latest|website|hemsida)\b/i;

export function getConciergeProgressSteps(lang: Language, queryText = ""): ConciergeProgressStep[] {
  const sv = lang === "sv";
  const isDistance = DISTANCE_QUERY_RE.test(queryText);
  const isFreshness = WEB_SEARCH_HINT_RE.test(queryText);

  return [
    {
      id: "resolve",
      label: sv ? "Tolkar din fråga..." : "Resolving query...",
      shortLabel: sv ? "Tolkar…" : "Resolving…",
    },
    {
      id: "search",
      label: isDistance
        ? sv
          ? "Kollar avstånd och närliggande ställen..."
          : "Checking distance & nearby spots..."
        : sv
          ? "Söker i Stockholms oberoende katalog..."
          : "Searching Stockholm independent catalog...",
      shortLabel: sv ? "Söker…" : "Searching…",
    },
    {
      id: "verify",
      label: isFreshness
        ? sv
          ? "Kontrollerar källor och nya öppningar..."
          : "Checking sources & new openings..."
        : sv
          ? "Matchar redaktionella guider och signaler..."
          : "Matching curated guides & signals...",
      shortLabel: sv ? "Verifierar…" : "Matching…",
    },
    {
      id: "pull",
      label: sv ? "Sammanställer underlaget..." : "Pulling the answer together...",
      shortLabel: sv ? "Sammanställer…" : "Pulling together…",
    },
    {
      id: "compose",
      label: sv ? "Skriver ditt svar..." : "Composing your answer...",
      shortLabel: sv ? "Skriver svar…" : "Composing…",
    },
    {
      id: "wrap",
      label: sv ? "Avslutar..." : "Wrapping up...",
      shortLabel: sv ? "Avslutar…" : "Wrapping up…",
    },
  ];
}
