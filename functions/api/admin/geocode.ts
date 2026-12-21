import { requireAdmin, type AdminAuthEnv } from "../../../lib/admin-auth.ts";
import { nominatimSearchUrl, parseNominatimResults } from "../../../lib/geocode.ts";

type Context = { request: Request; env: AdminAuthEnv };
const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

/** GET /api/admin/geocode?q=Sankt+Paulsgatan+19 → up to 5 Stockholm-area results. */
export async function onRequestGet({ request, env }: Context) {
  const auth = await requireAdmin(request, env);
  if (auth) return auth;

  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  if (query.length < 3) {
    return Response.json({ results: [] }, { headers });
  }

  try {
    const response = await fetch(nominatimSearchUrl(query), {
      // Nominatim's policy asks for an identifying app name; no personal details.
      headers: { "user-agent": "Motkarta-admin/1.0", accept: "application/json" },
    });
    if (!response.ok) {
      return Response.json({ error: `Address lookup failed (${response.status}).`, results: [] }, { status: 502, headers });
    }
    return Response.json({ results: parseNominatimResults(await response.json()) }, { headers });
  } catch {
    return Response.json({ error: "Address lookup is unavailable right now.", results: [] }, { status: 502, headers });
  }
}
