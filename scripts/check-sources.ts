import { SOURCES } from "../lib/sources.ts";
import { getTools, executeTool } from "../lib/server/tools.ts";
const checks: [string, Record<string, unknown>][] = [
  ["audits__search_lgus", { q: "Makati", limit: 1 }],
  ["salaries__search_people", { q: "Remolona", limit: 1 }],
  ["salaries__search_directory", { q: "Bangko Sentral", limit: 1 }],
  ["places__search_places", { query: "Marikina", limit: 1 }],
  ["crime_catalog", { query: "monthly crime rate", limit: 2 }],
  ["crime_places", { query: "Marikina", limit: 1 }],
  ["crime_query", { dataset: "psy-17-4", indicator: "amcr", region: "1300000000", year: 2024, limit: 2 }],
  ["services_search", { query: "passport", limit: 2 }],
  ["budget__get_gaa_year_snapshot", { year: 2026 }],
  ["budget__get_hgab_2027_overview", {}],
  ["budget__list_hgab_2027_districts", { limit: 1 }],
  ["juris__get_republic_act", { ra_number: "10173" }],
  ["juris__search_constitutions", { query: "privacy of communication", article: "III", section: 3, limit: 1 }],
  ["bills__search_bills", { query: "education", limit: 2 }],
  ["officials__search_officials", { query: "Sotto", limit: 2 }],
  ["dpwh_search", { query: "Bulacan", limit: 2 }],
  ["flood_search", { query: "Bulacan", limit: 2 }],
  ["statistics__search_datasets", { q: "employment", limit: 2 }],
  ["classification_lookup", { path: "" }],
  ["asean__list_countries", {}],
];
const tools = getTools(SOURCES.map(source => source.id));
for (let i = 0; i < checks.length; i += 2) {
  await Promise.all(checks.slice(i, i + 2).map(async ([name, args]) => {
    const start = Date.now();
    try { const result = await executeTool(tools.find(t => t.name === name)!, args, AbortSignal.timeout(25000)); console.log(JSON.stringify({ source: result.provider, ok: true, bytes: JSON.stringify(result.data).length, ms: Date.now() - start })); }
    catch (e) { console.log(JSON.stringify({ tool: name, ok: false, error: e instanceof Error ? e.message : "Unknown error" })); process.exitCode = 1; }
  }));
}
