from __future__ import annotations

import math
import re
import unicodedata
from typing import Any


STOCKHOLM_CENTER = (59.3326, 18.0649)
STOCKHOLM_MUNICIPALITY_BBOX = (59.20, 17.75, 59.47, 18.25)
MAX_METRO_CURATED_KM = 17.5
OUTER_SUBURB_CORROBORATION_KM = 7.5

# Polygon approximating Stockholms stad municipality boundaries (lat, lon).
# Covers Innerstan, Bromma, Hässelby-Vällingby, Spånga-Tensta, Rinkeby-Kista,
# Hägersten-Älvsjö, Skärholmen, Farsta, Enskede-Årsta-Vantör, Skarpnäck, Djurgården & Fjäderholmarna.
# Excludes Älta/Tyresö, Nacka, Åkersberga/Österåker, Danderyd, Täby, Sollentuna, Järfälla, Ekerö, Huddinge.
STOCKHOLM_MUNICIPALITY_POLYGON: tuple[tuple[float, float], ...] = (
    (59.3918, 17.7607),
    (59.3888, 17.7622),
    (59.3846, 17.7732),
    (59.3709, 17.788),
    (59.3671, 17.7874),
    (59.3551, 17.7963),
    (59.3582, 17.8162),
    (59.3509, 17.8299),
    (59.3525, 17.8394),
    (59.3393, 17.8701),
    (59.3341, 17.8863),
    (59.3332, 17.8961),
    (59.3278, 17.9068),
    (59.3176, 17.9413),
    (59.3107, 17.9548),
    (59.3064, 17.9475),
    (59.2993, 17.9094),
    (59.296, 17.9051),
    (59.2932, 17.8932),
    (59.2871, 17.8862),
    (59.2862, 17.8653),
    (59.2796, 17.868),
    (59.2745, 17.8635),
    (59.2732, 17.8721),
    (59.269, 17.8753),
    (59.2702, 17.8873),
    (59.2673, 17.8939),
    (59.2685, 17.9063),
    (59.2721, 17.9114),
    (59.279, 17.9153),
    (59.2878, 17.948),
    (59.2862, 17.9469),
    (59.2823, 17.9561),
    (59.2743, 17.9553),
    (59.2685, 17.9634),
    (59.2626, 17.9803),
    (59.2554, 18.0181),
    (59.2499, 18.0281),
    (59.2449, 18.05),
    (59.2467, 18.0522),
    (59.2406, 18.0631),
    (59.2382, 18.0612),
    (59.2394, 18.0653),
    (59.2339, 18.0737),
    (59.2317, 18.0814),
    (59.2273, 18.108),
    (59.2296, 18.1081),
    (59.2342, 18.1235),
    (59.2382, 18.1219),
    (59.2411, 18.1237),
    (59.2403, 18.1274),
    (59.2424, 18.1337),
    (59.2298, 18.1937),
    (59.2451, 18.1967),
    (59.2475, 18.2001),
    (59.2463, 18.1807),
    (59.2512, 18.1748),
    (59.2521, 18.1707),
    (59.2627, 18.1703),
    (59.2658, 18.1497),
    (59.2738, 18.1521),
    (59.2884, 18.1233),
    (59.2938, 18.1193),
    (59.3013, 18.1301),
    (59.302, 18.1106),
    (59.3042, 18.1143),
    (59.3089, 18.1131),
    (59.3137, 18.1054),
    (59.3151, 18.1086),
    (59.3177, 18.1093),
    (59.3202, 18.1386),
    (59.3187, 18.1492),
    (59.3208, 18.1603),
    (59.3253, 18.1639),
    (59.3282, 18.1604),
    (59.3346, 18.1606),
    (59.3477, 18.1262),
    (59.3601, 18.1112),
    (59.3697, 18.0955),
    (59.3718, 18.078),
    (59.3748, 18.0711),
    (59.375, 18.0438),
    (59.3722, 18.0431),
    (59.3714, 18.0364),
    (59.3655, 18.0436),
    (59.3567, 18.049),
    (59.3544, 18.045),
    (59.3502, 18.0433),
    (59.3511, 18.0407),
    (59.348, 18.0303),
    (59.3444, 18.0254),
    (59.3394, 18.0248),
    (59.3418, 18.0048),
    (59.3407, 17.9982),
    (59.345, 17.9815),
    (59.3538, 17.9665),
    (59.3613, 17.96),
    (59.3662, 17.9513),
    (59.3746, 17.9277),
    (59.3776, 17.9286),
    (59.3806, 17.9346),
    (59.3876, 17.9409),
    (59.3899, 17.947),
    (59.3977, 17.9544),
    (59.3993, 17.9653),
    (59.4015, 17.9688),
    (59.3995, 17.9762),
    (59.4104, 17.9529),
    (59.4203, 17.9242),
    (59.4269, 17.9151),
    (59.4339, 17.9198),
    (59.4376, 17.9044),
    (59.4403, 17.9011),
    (59.4369, 17.8936),
    (59.4302, 17.8884),
    (59.4266, 17.8938),
    (59.4254, 17.8912),
    (59.4237, 17.8919),
    (59.4227, 17.8945),
    (59.4157, 17.8989),
    (59.4116, 17.896),
    (59.4065, 17.8889),
    (59.402, 17.8719),
    (59.3985, 17.8775),
    (59.3956, 17.8721),
    (59.3964, 17.8694),
    (59.3897, 17.8614),
    (59.3892, 17.8552),
    (59.3813, 17.8397),
    (59.3817, 17.8249),
    (59.3915, 17.8273),
    (59.3992, 17.8172),
    (59.3905, 17.7987),
    (59.3984, 17.7795),
    (59.3944, 17.7681),
)

CURATED_SOURCE_TAGS = {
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
}

STOCKHOLM_LOCALITIES = {
    "akalla",
    "alvik",
    "aspudden",
    "bagarmossen",
    "bandhagen",
    "birkastan",
    "blackeberg",
    "bredang",
    "bromma",
    "bromsten",
    "djurgarden",
    "enskede",
    "enskedefaltet",
    "farsta",
    "fjaderholmarna",
    "fredhall",
    "gamla stan",
    "gardet",
    "gubbangen",
    "gullmarsplan",
    "grimsta",
    "hagersten",
    "hagersten alvsjo",
    "hagsatra",
    "hammarby sjostad",
    "hasselby",
    "hasselby strand",
    "hjorthagen",
    "hokerangen",
    "hornstull",
    "husby",
    "johanneshov",
    "jarva",
    "kista",
    "kransen",
    "kristineberg",
    "kungsholmen",
    "ladugardsgardet",
    "liljeholmen",
    "lilla essingen",
    "mariehäll",
    "mariehall",
    "marieberg",
    "midsommarkransen",
    "norrmalm",
    "norra djurgarden",
    "ragsved",
    "riddarholmen",
    "rinkeby",
    "skarpnack",
    "skarholmen",
    "skeppsholmen",
    "skondal",
    "slussen",
    "sodermalm",
    "sodra hammarbyhamnen",
    "spanga",
    "stadshagen",
    "stockholm",
    "stora essingen",
    "svedmyra",
    "tensta",
    "vasastan",
    "vallingby",
    "vastberga",
    "vinsta",
    "arsta",
    "alvsjo",
    "ostermalm",
}

NON_STOCKHOLM_LOCALITIES = {
    "borgholm",
    "botkyrka",
    "barkarby",
    "danderyd",
    "ekero",
    "goteborg",
    "gothenburg",
    "haninge",
    "helenelund",
    "huddinge",
    "jarfalla",
    "jakobsberg",
    "kungens kurva",
    "lidingo",
    "lilla alby",
    "linkoping",
    "loviseberg",
    "malmo",
    "nacka",
    "nykvarn",
    "nynashamn",
    "salem",
    "sigtuna",
    "skytteholm",
    "skarsatra",
    "sollentuna",
    "solna",
    "sodertalje",
    "soderhojden",
    "sundbyberg",
    "taby",
    "tureberg",
    "tyreso",
    "umea",
    "upplands bro",
    "upplands vasby",
    "vallentuna",
    "varmdo",
    "vaxholm",
    "viksjo",
    "visinge",
    "vastra skogen",
    "osteraker",
    "akersberga",
    "osterskar",
    "alta",
    "saltsjobaden",
    "gustavsberg",
    "boo",
    "orminge",
    "handen",
    "jordbro",
    "tumba",
    "vasterhaninge",
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def point_in_stockholm_polygon(latitude: Any, longitude: Any) -> bool:
    try:
        lat = float(latitude)
        lon = float(longitude)
    except (TypeError, ValueError):
        return False
    if lat != lat or lon != lon:
        return False
    # Include Fjäderholmarna inner-archipelago islands (111 15 Stockholm) in Saltsjön.
    if 59.321 <= lat <= 59.332 and 18.164 <= lon <= 18.185:
        return True
    inside = False
    poly = STOCKHOLM_MUNICIPALITY_POLYGON
    j = len(poly) - 1
    for i in range(len(poly)):
        yi, xi = poly[i]
        yj, xj = poly[j]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def is_stockholm_municipality_place(
    latitude: Any = None,
    longitude: Any = None,
    *,
    area: Any = "",
    address: Any = "",
    source_url: Any = "",
    name: Any = "",
) -> bool:
    """Return true when place signals fit Stockholm municipality scope."""
    location_text = normalized_boundary_text(" ".join(str(part or "") for part in [area, address, source_url]))
    all_text = normalized_boundary_text(" ".join(str(part or "") for part in [area, address, source_url, name]))
    if any(contains_boundary_token(location_text, token) for token in NON_STOCKHOLM_LOCALITIES):
        return False
    # When coordinates are present, validate strictly against the Stockholms stad polygon
    # rather than short-circuiting on generic "Stockholm" text.
    if latitude is not None and longitude is not None:
        return point_in_stockholm_polygon(latitude, longitude)
    if any(contains_boundary_token(all_text, token) for token in STOCKHOLM_LOCALITIES):
        return True
    return False


def is_admin_or_visitor_confirmed(place: dict[str, Any]) -> bool:
    if place.get("candidateSourceType") in {"admin_entry", "user_submission"}:
        return True
    for src in place.get("evidenceSources") or []:
        if isinstance(src, dict) and src.get("type") in {"admin_entry", "user_submission"}:
            return True
    for tag in place.get("tags") or []:
        t = str(tag).strip().lower()
        if "user approved" in t or t == "admin" or "admin" in t:
            return True
    return False


def has_curated_corroboration(place: dict[str, Any]) -> bool:
    if is_admin_or_visitor_confirmed(place):
        return True
    ev = place.get("evidence") if isinstance(place.get("evidence"), dict) else {}
    if float(ev.get("specialistGuide") or 0) > 0 or float(ev.get("independentEditorial") or 0) > 0:
        return True
    tags_lower = {str(t).strip().lower() for t in (place.get("tags") or [])}
    if tags_lower & CURATED_SOURCE_TAGS:
        return True
    for fact in place.get("sourceFacts") or []:
        src = str((fact or {}).get("source") or "").strip().lower()
        if src and "openstreetmap" not in src:
            return True
    return False


def passes_map_publication_gate(place: dict[str, Any]) -> bool:
    """Gatekeep live map publication: Stockholms kommun inner-city + near-suburb (<= 7.5 km),
    with explicit exceptions for all curated quality sources and confirmed admin/visitor additions."""
    lat = place.get("latitude")
    lon = place.get("longitude")
    if lat is None or lon is None:
        return True
    try:
        lat_f, lon_f = float(lat), float(lon)
    except (TypeError, ValueError):
        return False

    dist_km = haversine_km(STOCKHOLM_CENTER[0], STOCKHOLM_CENTER[1], lat_f, lon_f)
    # Hard cap: never publish exurban venues > 17.5 km from central Stockholm (e.g. Åkersberga, Österskär)
    if dist_km > MAX_METRO_CURATED_KM:
        return False

    location_text = normalized_boundary_text(
        " ".join(str(place.get(k) or "") for k in ("area", "address"))
    )
    if any(contains_boundary_token(location_text, token) for token in ("akersberga", "osterskar", "alta")):
        return False

    if has_curated_corroboration(place):
        return True

    # Uncurated OSM places must lie strictly inside Stockholms kommun AND within 7.5 km (inner city + near suburbs).
    return point_in_stockholm_polygon(lat_f, lon_f) and dist_km <= OUTER_SUBURB_CORROBORATION_KM


def coordinates_in_stockholm_municipality_bbox(latitude: Any, longitude: Any) -> bool:
    try:
        lat = float(latitude)
        lon = float(longitude)
    except (TypeError, ValueError):
        return False
    if lat != lat or lon != lon:
        return False
    min_lat, min_lon, max_lat, max_lon = STOCKHOLM_MUNICIPALITY_BBOX
    return min_lat <= lat <= max_lat and min_lon <= lon <= max_lon


def normalized_boundary_text(value: Any) -> str:
    text = unicodedata.normalize("NFKD", str(value or "").lower())
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def contains_boundary_token(text: str, token: str) -> bool:
    normalized_token = normalized_boundary_text(token)
    if not normalized_token:
        return False
    pattern = rf"(?<![a-z0-9]){re.escape(normalized_token)}(?![a-z0-9])"
    return re.search(pattern, text) is not None
