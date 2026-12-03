import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { executeTool, getTools, evidenceLinks, compactEvidence } from "../lib/server/tools.ts";
import { knowledgePageUrl, publicCitationUrl } from "../lib/citations.ts";
import { inputQuestions } from "../lib/server/typesafe.ts";

const signal = () => AbortSignal.timeout(2000);
const crime = (name: string) => getTools(["crime"]).find(t => t.name === name)!;

test("four civic families have source-specific Jev questions and only permitted tools", () => {
  const questions = inputQuestions();
  for (const id of ["audits", "salaries", "places", "crime"] as const) {
    assert.ok(questions[`source_${id}`]);
    assert.ok(questions.primary.criteria?.[id]);
    assert.ok(getTools([id]).every(t => t.provider === id));
  }
  assert.match(questions.primary.criteria!.audits, /not national department/);
  assert.match(questions.primary.criteria!.salaries, /gross compensation/);
  assert.match(questions.primary.criteria!.crime, /not LGU-specific/);
});

test("new MCP limits are bounded, point coordinates are paired and invalid arguments never reach a provider", async t => {
  const requests: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)).params.arguments);
    assert.match(new Headers(init.headers).get("Accept")!, /text\/event-stream/);
    return Response.json({ result: { structuredContent: { data: [] } } });
  });
  await executeTool(getTools(["salaries"]).find(t => t.remoteName === "get_agency")!, { slug: "bsp", roster_limit: 500 }, signal());
  assert.equal(requests[0].roster_limit, 30);
  await executeTool(getTools(["salaries"]).find(t => t.remoteName === "get_year_summary")!, { year: 2025, top_limit: 100 }, signal());
  assert.equal(requests[1].top_limit, 30);
  const area = getTools(["places"]).find(t => t.remoteName === "get_area_report")!;
  for (const args of [{}, { lat: 14.6 }, { address: "Marikina", lon: 121 }, { lat: 90, lon: 121 }]) await assert.rejects(executeTool(area, args, signal()));
  await executeTool(area, { lat: 14.65, lon: 121.1 }, signal());
  await assert.rejects(executeTool(getTools(["audits"]).find(t => t.remoteName === "get_lgu")!, { slug: "city-makati", year: 2050 }, signal()));
  assert.equal(requests.length, 3);
});

const indicators = [{ id: "amcr", unit: "per100k-month", datasets: ["psy-17-4"], caveat: "Includes road crashes from 2020." }];
const regions = { regions: [{ psgc: "1300000000", name: "NCR", slug: "ncr" }] };
const observations = [
  { i: "amcr", g: "1300000000", p: "2024", v: null, s: "not_disaggregated", d: "psy-17-4", f: ["series-break"] },
  { i: "amcr", g: "1300000000", p: "2023", v: 1, s: "ok", d: "psy-17-4" },
  { i: "amcr", g: "PH", p: "2024", v: 2, s: "ok", d: "psy-17-4" },
];
function fixture(t: TestContext) {
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (value: unknown) => {
    const url = new URL(String(value)); requests.push(url.href);
    assert.equal(url.origin, "https://crimewatch.bettergov.ph");
    const file = url.pathname.split("/").at(-1);
    return Response.json(file === "psy-17-4.json" ? { dataset: { id: "psy-17-4", title: "Crime table", geography: "national, regional", webUrl: "https://openstat.psa.gov.ph/table", notes: "Table-wide percent label; use indicator units." }, observations } : file === "indicators.json" ? indicators : file === "regions.json" ? regions : file === "quality.json" ? { generatedAt: "2026-11-27", issues: [{ dataset: "psy-17-4", indicator: "amcr", message: "Check the series break." }] } : file === "series-breaks.json" ? [{ id: "break-2020", indicators: ["amcr"], note: "Method changed." }] : file === "places-index.json" ? [{ s: "marikina-city", n: "City of Marikina", r: "1300000000", pop: 471323 }] : []);
  });
  return requests;
}

test("crime query filters exact observations without turning missing regional data into zero or local data", async t => {
  const requests = fixture(t);
  const result = await executeTool(crime("crime_query"), { dataset: "psy-17-4", indicator: "amcr", region: "1300000000", year: 2024 }, signal());
  const data = result.data as Record<string, unknown>;
  assert.deepEqual(data.observations, [observations[0]]);
  const text = compactEvidence(data);
  for (const expected of [/not_disaggregated/, /"v":null/, /per100k-month/, /not city or barangay measurements/, /Includes road crashes/, /Method changed/, /Check the series break/]) assert.match(text, expected);
  const refs = evidenceLinks(result);
  assert.equal(refs[0].url, "https://crimewatch.bettergov.ph/data/#psy-17-4");
  assert.ok(refs[0].originalUrls?.includes("https://openstat.psa.gov.ph/table"));
  assert.equal(requests.length, 6);
  await assert.rejects(executeTool(crime("crime_query"), { dataset: "../private" }, signal()));
  await assert.rejects(executeTool(crime("crime_query"), { dataset: "psy-17-4", region: "NCR" }, signal()));
  await assert.rejects(executeTool(crime("crime_query"), { dataset: "psy-17-4", limit: 1000 }, signal()));
  assert.equal(requests.length, 6, "invalid arguments must not fetch anything");
});

test("crime pagination reports matching row counts and LGU lookup returns only regional context", async t => {
  fixture(t);
  const result = await executeTool(crime("crime_query"), { dataset: "psy-17-4", limit: 1, offset: 1 }, signal());
  assert.deepEqual((result.data as { observations: unknown[] }).observations, [observations[1]]);
  assert.deepEqual((result.data as { meta: unknown }).meta, { total: 3, offset: 1, limit: 1, returned: 1, has_more: true });
  const places = await executeTool(crime("crime_places"), { query: "Marikina" }, signal());
  assert.match(compactEvidence(places.data), /1300000000/);
  assert.match(compactEvidence(places.data), /Not a crime count/);
  assert.ok(evidenceLinks(places).some(ref => ref.url === "https://crimewatch.bettergov.ph/places/marikina-city/"));
});

test("new source citations prefer public records and preserve original provenance", () => {
  for (const [provider, data, expected] of [
    ["audits", { name: "Makati", url: "https://audits.bettergov.ph/lgu/city-makati" }, "https://audits.bettergov.ph/lgu/city-makati"],
    ["salaries", { agency: "BSP", url: "https://salaries.bettergov.ph/agencies/bsp" }, "https://salaries.bettergov.ph/agencies/bsp"],
    ["places", { place: { name: "Marikina" }, placecheckUrl: "https://placecheck.bettergov.ph/places/1300000000/1307400000/1380700000/" }, "https://placecheck.bettergov.ph/places/1300000000/1307400000/1380700000/"],
  ] as const) {
    const refs = evidenceLinks({ provider, tool: "lookup", title: "Record", url: `https://${provider === "places" ? "placecheck" : provider}.bettergov.ph/mcp`, data: { ...data, source_url: "https://coa.gov.ph/report.pdf" } });
    assert.equal(refs[0].url, expected);
    assert.deepEqual(refs[0].originalUrls, ["https://coa.gov.ph/report.pdf"]);
  }
  assert.equal(knowledgePageUrl("https://salaries.bettergov.ph/api/v1/directory/bsp", "salaries"), "https://salaries.bettergov.ph/agencies/bsp");
  assert.equal(knowledgePageUrl("https://salaries.bettergov.ph/api/v1/people/person", "salaries"), "https://salaries.bettergov.ph/people/person");
  assert.equal(knowledgePageUrl("https://audits.bettergov.ph/api/v1/lgus/city-makati", "audits"), "https://audits.bettergov.ph/lgu/city-makati");
  assert.equal(knowledgePageUrl("https://crimewatch.bettergov.ph/data/v1/observations.json", "crime"), undefined);
  assert.equal(publicCitationUrl({ provider: "crime", url: "https://crimewatch.bettergov.ph/data/v1/observations.json" }), "https://crimewatch.bettergov.ph/");
  assert.equal(knowledgePageUrl("https://salaries.bettergov.ph.evil.test/people/person", "salaries"), undefined);
});


test("crime discovery tables do not become observation citations on research turns", () => {
  const result = { provider: "crime" as const, tool: "crime_catalog", title: "Crime catalog", url: "https://crimewatch.bettergov.ph/data/", data: { datasets: [{ id: "psy-17-1", title: "Other table", url: "https://crimewatch.bettergov.ph/data/#psy-17-1" }] } };
  assert.deepEqual(evidenceLinks(result, { includeDiscoveryReferences: false }), []);
  assert.equal(evidenceLinks(result, { includeDiscoveryReferences: true })[0].url, "https://crimewatch.bettergov.ph/data/#psy-17-1");
});
