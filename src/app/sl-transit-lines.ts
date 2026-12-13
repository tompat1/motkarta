import type { TransitMode } from "./transit-format";

export interface SlTransitLineDefinition {
  id: string;
  nameSv: string;
  nameEn: string;
  mode: TransitMode;
  color: string;
  stations: readonly string[];
}

export interface SlTransitLineGeometry {
  id: string;
  nameSv: string;
  nameEn: string;
  mode: TransitMode;
  color: string;
  coordinates: Array<[number, number]>;
}

/**
 * Official Stockholm SL rail network topology (Tunnelbana, Pendeltåg, Lokalbana),
 * resolved against the live SL Transport API station coordinates in
 * data/stockholm-transit-stations.json.
 *
 * Note: SL's keyless Transport API (transport.integration.sl.se/v1) exposes station
 * coordinates and line metadata but does not provide GIS polyline shapes.
 */
export const SL_TRANSIT_LINE_DEFINITIONS: readonly SlTransitLineDefinition[] = [
  // Tunnelbana — Gröna linjen (#009B3A)
  {
    id: "t-green-main",
    nameSv: "Gröna linjen (17/18/19)",
    nameEn: "Green line (17/18/19)",
    mode: "tunnelbana",
    color: "#009B3A",
    stations: [
      "Hässelby strand", "Hässelby gård", "Johannelund", "Vällingby", "Råcksta",
      "Blackeberg", "Islandstorget", "Ängbyplan", "Åkeshov", "Brommaplan",
      "Abrahamsberg", "Stora mossen", "Alvik", "Kristineberg", "Thorildsplan",
      "Fridhemsplan", "Sankt Eriksplan", "Odenplan", "Rådmansgatan", "Hötorget",
      "T-Centralen", "Gamla stan", "Slussen", "Medborgarplatsen", "Skanstull", "Gullmarsplan",
    ],
  },
  {
    id: "t-green-17",
    nameSv: "Gröna linjen (17 Skarpnäck)",
    nameEn: "Green line (17 Skarpnäck)",
    mode: "tunnelbana",
    color: "#009B3A",
    stations: [
      "Gullmarsplan", "Skärmarbrink", "Hammarbyhöjden", "Björkhagen",
      "Kärrtorp", "Bagarmossen", "Skarpnäck",
    ],
  },
  {
    id: "t-green-18",
    nameSv: "Gröna linjen (18 Farsta strand)",
    nameEn: "Green line (18 Farsta strand)",
    mode: "tunnelbana",
    color: "#009B3A",
    stations: [
      "Gullmarsplan", "Skärmarbrink", "Blåsut", "Sandsborg", "Skogskyrkogården",
      "Tallkrogen", "Gubbängen", "Hökarängen", "Farsta", "Farsta strand",
    ],
  },
  {
    id: "t-green-19",
    nameSv: "Gröna linjen (19 Hagsätra)",
    nameEn: "Green line (19 Hagsätra)",
    mode: "tunnelbana",
    color: "#009B3A",
    stations: [
      "Gullmarsplan", "Globen", "Enskede gård", "Sockenplan", "Svedmyra",
      "Stureby", "Bandhagen", "Högdalen", "Rågsved", "Hagsätra",
    ],
  },

  // Tunnelbana — Röda linjen (#E2231A)
  {
    id: "t-red-13",
    nameSv: "Röda linjen (13 Ropsten–Norsborg)",
    nameEn: "Red line (13 Ropsten–Norsborg)",
    mode: "tunnelbana",
    color: "#E2231A",
    stations: [
      "Ropsten", "Gärdet", "Karlaplan", "Östermalmstorg", "T-Centralen",
      "Gamla stan", "Slussen", "Mariatorget", "Zinkensdamm", "Hornstull",
      "Liljeholmen", "Aspudden", "Örnsberg", "Axelsberg", "Mälarhöjden",
      "Bredäng", "Sätra", "Skärholmen", "Vårberg", "Vårby gård",
      "Masmo", "Fittja", "Alby", "Hallunda", "Norsborg",
    ],
  },
  {
    id: "t-red-14-north",
    nameSv: "Röda linjen (14 Mörby centrum)",
    nameEn: "Red line (14 Mörby centrum)",
    mode: "tunnelbana",
    color: "#E2231A",
    stations: [
      "Mörby centrum", "Danderyds sjukhus", "Bergshamra", "Universitetet",
      "Tekniska högskolan", "Stadion", "Östermalmstorg",
    ],
  },
  {
    id: "t-red-14-south",
    nameSv: "Röda linjen (14 Fruängen)",
    nameEn: "Red line (14 Fruängen)",
    mode: "tunnelbana",
    color: "#E2231A",
    stations: [
      "Liljeholmen", "Midsommarkransen", "Telefonplan",
      "Hägerstensåsen", "Västertorp", "Fruängen",
    ],
  },

  // Tunnelbana — Blå linjen (#0072CE)
  {
    id: "t-blue-10",
    nameSv: "Blå linjen (10 Hjulsta–Kungsträdgården)",
    nameEn: "Blue line (10 Hjulsta–Kungsträdgården)",
    mode: "tunnelbana",
    color: "#0072CE",
    stations: [
      "Hjulsta", "Tensta", "Rinkeby", "Rissne", "Duvbo", "Sundbyberg",
      "Solna strand", "Huvudsta", "Västra skogen", "Stadshagen",
      "Fridhemsplan", "Rådhuset", "T-Centralen", "Kungsträdgården",
    ],
  },
  {
    id: "t-blue-11-north",
    nameSv: "Blå linjen (11 Akalla)",
    nameEn: "Blue line (11 Akalla)",
    mode: "tunnelbana",
    color: "#0072CE",
    stations: [
      "Akalla", "Husby", "Kista", "Hallonbergen",
      "Näckrosen", "Solna centrum", "Västra skogen",
    ],
  },

  // Pendeltåg (#EC619F)
  {
    id: "j-pendel-main",
    nameSv: "Pendeltåg (Märsta–Södertälje C)",
    nameEn: "Commuter rail (Märsta–Södertälje C)",
    mode: "pendeltag",
    color: "#EC619F",
    stations: [
      "Märsta", "Rosersberg", "Upplands Väsby", "Rotebro", "Norrviken",
      "Häggvik", "Sollentuna", "Helenelund", "Ulriksdal", "Solna",
      "Odenplan", "Stockholm City", "Stockholms södra", "Årstaberg", "Älvsjö",
      "Stuvsta", "Huddinge", "Flemingsberg", "Tullinge", "Tumba",
      "Rönninge", "Östertälje", "Södertälje hamn", "Södertälje centrum",
    ],
  },
  {
    id: "j-pendel-uppsala",
    nameSv: "Pendeltåg (Arlanda–Uppsala C)",
    nameEn: "Commuter rail (Arlanda–Uppsala C)",
    mode: "pendeltag",
    color: "#EC619F",
    stations: ["Upplands Väsby", "Arlanda central", "Knivsta", "Uppsala centralstation"],
  },
  {
    id: "j-pendel-balsta",
    nameSv: "Pendeltåg (Bålsta)",
    nameEn: "Commuter rail (Bålsta)",
    mode: "pendeltag",
    color: "#EC619F",
    stations: [
      "Bålsta", "Bro", "Kungsängens station", "Kallhäll",
      "Jakobsberg", "Barkarby", "Spånga", "Sundbyberg", "Odenplan",
    ],
  },
  {
    id: "j-pendel-nynashamn",
    nameSv: "Pendeltåg (Nynäshamn)",
    nameEn: "Commuter rail (Nynäshamn)",
    mode: "pendeltag",
    color: "#EC619F",
    stations: [
      "Älvsjö", "Farsta strand", "Trångsund", "Skogås", "Vega", "Handen",
      "Jordbro", "Västerhaninge", "Krigslida", "Tungelsta", "Hemfosa",
      "Segersäng", "Ösmo", "Nynäsgård", "Gröndalsviken", "Nynäshamn",
    ],
  },
  {
    id: "j-pendel-gnesta",
    nameSv: "Pendeltåg (Gnesta)",
    nameEn: "Commuter rail (Gnesta)",
    mode: "pendeltag",
    color: "#EC619F",
    stations: ["Södertälje hamn", "Södertälje Syd", "Järna", "Mölnbo", "Gnesta"],
  },

  // Lokalbana — Tvärbanan, Spårväg City, Nockebybanan, Lidingöbanan, Saltsjöbanan, Roslagsbanan
  {
    id: "l-tvarbanan-30",
    nameSv: "Tvärbanan (30)",
    nameEn: "Tvärbanan (30)",
    mode: "lokalbana",
    color: "#E87722",
    stations: [
      "Solna", "Solna centrum", "Solna Business Park", "Sundbyberg", "Bällsta bro",
      "Karlsbodavägen", "Norra Ulvsunda", "Johannesfred", "Alvik", "Alviks strand",
      "Stora Essingen", "Gröndal", "Trekanten", "Liljeholmen", "Årstadal",
      "Årstaberg", "Årstafältet", "Valla torg", "Linde", "Globen",
      "Gullmarsplan", "Mårtensdal", "Luma", "Sickla kaj", "Sickla udde", "Sickla",
    ],
  },
  {
    id: "l-tvarbanan-31",
    nameSv: "Tvärbanan (31 Bromma flygplats)",
    nameEn: "Tvärbanan (31 Bromma Airport)",
    mode: "lokalbana",
    color: "#E87722",
    stations: ["Norra Ulvsunda", "Bromma Blocks", "Bromma flygplats"],
  },
  {
    id: "l-sparvag-city-7",
    nameSv: "Spårväg City (7)",
    nameEn: "Spårväg City (7)",
    mode: "lokalbana",
    color: "#008982",
    stations: [
      "T-Centralen", "Sergels torg", "Kungsträdgården", "Norrmalmstorg", "Nybroplan",
      "Styrmansgatan", "Djurgårdsbron", "Nordiska museet/Vasamuseet",
      "Liljevalchs/Gröna Lund", "Skansen", "Djurgårdsskolan", "Bellmansro", "Waldemarsudde",
    ],
  },
  {
    id: "l-nockebybanan-12",
    nameSv: "Nockebybanan (12)",
    nameEn: "Nockebybanan (12)",
    mode: "lokalbana",
    color: "#008982",
    stations: [
      "Alvik", "Alléparken", "Klövervägen", "Smedslätten", "Ålstensgatan",
      "Ålstens gård", "Höglandstorget", "Olovslund", "Nockeby torg", "Nockeby",
    ],
  },
  {
    id: "l-lidingobanan-21",
    nameSv: "Lidingöbanan (21)",
    nameEn: "Lidingöbanan (21)",
    mode: "lokalbana",
    color: "#008982",
    stations: [
      "Ropsten", "Torsvik", "Baggeby station", "Bodal", "Larsberg", "Aga",
      "Skärsätra", "Kottla", "Högberga", "Brevik", "Käppala", "Gåshaga", "Gåshaga brygga",
    ],
  },
  {
    id: "l-saltsjobanan-25",
    nameSv: "Saltsjöbanan (25)",
    nameEn: "Saltsjöbanan (25)",
    mode: "lokalbana",
    color: "#008982",
    stations: [
      "Henriksdal", "Sickla", "Nacka", "Saltsjö-Järla", "Lillängen",
      "Storängen", "Saltsjö-Duvnäs", "Östervik", "Fisksätra", "Igelboda",
      "Tippen", "Saltsjöbaden",
    ],
  },
  {
    id: "l-saltsjobanan-26",
    nameSv: "Saltsjöbanan (26 Solsidan)",
    nameEn: "Saltsjöbanan (26 Solsidan)",
    mode: "lokalbana",
    color: "#008982",
    stations: ["Igelboda", "Neglinge", "Tattby", "Erstaviksbadet", "Solsidan"],
  },
  {
    id: "l-roslagsbanan-27",
    nameSv: "Roslagsbanan (27 Kårsta)",
    nameEn: "Roslagsbanan (27 Kårsta)",
    mode: "lokalbana",
    color: "#7A5C9E",
    stations: [
      "Stockholms östra", "Universitetet", "Stocksund", "Mörby", "Djursholms Ösby",
      "Roslags Näsby", "Tibble", "Täby centrum", "Ensta", "Visinge",
      "Täby kyrkby", "Kragstalund", "Vallentuna", "Ormsta", "Molnby",
      "Lindholmen", "Ekskogen", "Kårsta",
    ],
  },
  {
    id: "l-roslagsbanan-28",
    nameSv: "Roslagsbanan (28 Österskär)",
    nameEn: "Roslagsbanan (28 Österskär)",
    mode: "lokalbana",
    color: "#7A5C9E",
    stations: [
      "Roslags Näsby", "Galoppfältet", "Viggbyholm", "Hägernäs", "Arninge",
      "Rydbo", "Täljö", "Åkers Runö", "Åkersberga", "Tunagård", "Österskär",
    ],
  },
  {
    id: "l-roslagsbanan-29",
    nameSv: "Roslagsbanan (29 Näsbypark)",
    nameEn: "Roslagsbanan (29 Näsbypark)",
    mode: "lokalbana",
    color: "#7A5C9E",
    stations: [
      "Djursholms Ösby", "Vendevägen", "Djursholms Ekeby", "Enebyberg",
      "Bråvallavägen", "Altorp", "Lahäll", "Näsby allé", "Näsby slott", "Näsbypark",
    ],
  },
];

export function buildSlTransitLineGeometries(
  stations: ReadonlyArray<{ name: string; latitude: number; longitude: number }>,
): SlTransitLineGeometry[] {
  const byName = new Map<string, [number, number]>();
  for (const station of stations) {
    if (typeof station.latitude !== "number" || typeof station.longitude !== "number") continue;
    const key = station.name.trim().toLowerCase();
    if (key && !byName.has(key)) {
      byName.set(key, [station.latitude, station.longitude]);
    }
  }

  const geometries: SlTransitLineGeometry[] = [];
  for (const def of SL_TRANSIT_LINE_DEFINITIONS) {
    const coordinates: Array<[number, number]> = [];
    for (const stationName of def.stations) {
      const coord = byName.get(stationName.trim().toLowerCase());
      if (coord) {
        coordinates.push(coord);
      }
    }
    if (coordinates.length >= 2) {
      geometries.push({
        id: def.id,
        nameSv: def.nameSv,
        nameEn: def.nameEn,
        mode: def.mode,
        color: def.color,
        coordinates,
      });
    }
  }
  return geometries;
}
