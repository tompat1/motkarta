import assert from "node:assert/strict";
import test from "node:test";

import { onRequestGet, onRequestPost } from "../functions/api/admin/price-suggestions.ts";

const adminToken = "review-secret";

/** A tiny in-memory stand-in for the three tables the endpoint touches. */
function fakeDb({ place = {}, suggestion = {}, missingTable = false } = {}) {
  const state = {
    place: { id: 7, name: "Mamadou", type: "Restaurant", district: "Södermalm", website: "https://mamadou.se", price_sek: null, price_level: null, ...place },
    suggestion: { place_id: 7, value: "120–210 kr", reason: "only 6 prices", source_url: "https://mamadou.se/meny", amount_count: 6, status: "pending", ...suggestion },
    facts: [],
    queries: [],
  };
  return {
    state,
    prepare(query) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async all() {
          state.queries.push(query);
          if (missingTable) throw new Error("D1_ERROR: no such table: price_suggestions");
          const s = state.suggestion, p = state.place;
          const visible = s.status === "pending" && !p.price_sek && p.price_level === null;
          return { results: visible ? [{ placeId: p.id, name: p.name, type: p.type, district: p.district, website: p.website, value: s.value, reason: s.reason, sourceUrl: s.source_url, amountCount: s.amount_count }] : [] };
        },
        async first() {
          state.queries.push(query);
          if (query.includes("COUNT(*)")) return { n: 3 };
          const s = state.suggestion;
          return values[0] === s.place_id && s.status === "pending"
            ? { placeId: s.place_id, value: s.value, sourceUrl: s.source_url, amountCount: s.amount_count }
            : null;
        },
        async run() {
          state.queries.push(query);
          const p = state.place;
          if (query.startsWith("UPDATE establishments SET price_sek")) {
            if (p.price_sek || p.price_level !== null) return { meta: { changes: 0 } };
            p.price_sek = values[0];
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("UPDATE establishments SET price_level")) {
            if (p.price_level !== null) return { meta: { changes: 0 } };
            p.price_level = values[0];
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("INSERT INTO place_source_facts")) {
            state.facts.push({ id: values[0], placeId: values[1], fact: JSON.parse(values[2]) });
            return { meta: { changes: 1 } };
          }
          if (query.startsWith("UPDATE price_suggestions")) {
            state.suggestion.status = values[0];
            return { meta: { changes: 1 } };
          }
          throw new Error(`unexpected query ${query}`);
        },
      };
      return statement;
    },
  };
}

const request = (method, body) => new Request("https://motkarta.test/api/admin/price-suggestions", {
  method,
  headers: { "x-motkarta-admin-token": adminToken, "content-type": "application/json" },
  body: body ? JSON.stringify(body) : undefined,
});
const call = (handler, db, method, body) => handler({ request: request(method, body), env: { DB: db, MOTKARTA_ADMIN_TOKEN: adminToken } });

test("price suggestions require an admin", async () => {
  const response = await onRequestGet({ request: new Request("https://motkarta.test/api/admin/price-suggestions"), env: { DB: fakeDb(), MOTKARTA_ADMIN_TOKEN: adminToken } });
  assert.equal(response.status, 401);
});

test("lists pending suggestions for live, unpriced places", async () => {
  const response = await call(onRequestGet, fakeDb(), "GET");
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.suggestions.length, 1);
  assert.equal(payload.suggestions[0].value, "120–210 kr");
  assert.equal(payload.unpricedCount, 3);
});

test("accepting writes the price text and a listed source fact, never a review event", async () => {
  const db = fakeDb();
  const response = await call(onRequestPost, db, "POST", { placeId: 7, action: "accept" });
  assert.equal(response.status, 200);
  assert.equal(db.state.place.price_sek, "120–210 kr");
  assert.equal(db.state.place.price_level, null);
  assert.equal(db.state.suggestion.status, "accepted");
  assert.equal(db.state.facts.length, 1);
  const { fact } = db.state.facts[0];
  assert.equal(fact.id, "7:website:priceSEK");
  assert.equal(fact.field, "priceSEK");
  assert.equal(fact.url, "https://mamadou.se/meny");
  assert.equal(fact.verification, "listed");
  assert.ok(fact.adminConfirmedAt);
  assert.ok(!db.state.queries.some((q) => q.includes("admin_review_events")));
});

test("picking a level writes only the admin price level", async () => {
  const db = fakeDb();
  const response = await call(onRequestPost, db, "POST", { placeId: 7, action: "set_level", level: 3 });
  assert.equal(response.status, 200);
  assert.equal(db.state.place.price_level, 3);
  assert.equal(db.state.place.price_sek, null);
  assert.equal(db.state.suggestion.status, "set_level");
  assert.equal(db.state.facts.length, 0);
});

test("rejecting only closes the suggestion", async () => {
  const db = fakeDb();
  const response = await call(onRequestPost, db, "POST", { placeId: 7, action: "reject" });
  assert.equal(response.status, 200);
  assert.equal(db.state.suggestion.status, "rejected");
  assert.equal(db.state.place.price_sek, null);
  assert.equal(db.state.place.price_level, null);
});

test("a price set elsewhere wins over the suggestion", async () => {
  const db = fakeDb({ place: { price_sek: "$$" } });
  const response = await call(onRequestPost, db, "POST", { placeId: 7, action: "accept" });
  assert.equal(response.status, 409);
  assert.equal(db.state.place.price_sek, "$$");
  assert.equal(db.state.facts.length, 0);
});

test("invalid decisions are refused", async () => {
  for (const body of [{ placeId: 7, action: "set_level", level: 5 }, { placeId: 7, action: "set_level" }, { placeId: 7, action: "delete" }, { placeId: -1, action: "reject" }]) {
    const response = await call(onRequestPost, fakeDb(), "POST", body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  const decided = await call(onRequestPost, fakeDb({ suggestion: { status: "rejected" } }), "POST", { placeId: 7, action: "accept" });
  assert.equal(decided.status, 404);
});

test("a missing table asks for the migration", async () => {
  const response = await call(onRequestGet, fakeDb({ missingTable: true }), "GET");
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /0014_price_suggestions/);
});
