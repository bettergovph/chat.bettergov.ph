import { isRecord, jsonFetch } from "./http.ts";
import type { Tool, ToolRequest, ToolResult } from "./tools.ts";

const ROOT = "https://crimewatch.bettergov.ph";
const coverage = "Recorded events, not all crime or a safety score. Crime observations are national/regional, not city or barangay measurements. Place lookup identifies the containing region only. Preserve null/status, source period, units, flags and series breaks. Official dataset bundles only; provisional statements, surveys and independent counts are not mixed in.";
const id = { type: "string", pattern: "^[a-zA-Z0-9_-]{1,80}$" };
const pagination = { limit: { type: "integer", minimum: 1, maximum: 30, default: 10 }, offset: { type: "integer", minimum: 0, maximum: 10000, default: 0 } };
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
export const crimeTools: Tool[] = [
  { name: "crime_catalog", provider: "crime", description: "Discover CrimeWatch's official source tables, exact dataset/indicator IDs, units, periods, regional codes and breakdown IDs. Optional query matches dataset titles or indicator descriptions (use short keywords). Metadata is not an observation. Then use crime_query with discovered IDs. Does not query provisional/survey/independent counts.", parameters: schema({ query: { type: "string", maxLength: 200 }, indicator: { ...id, description: "Optional exact indicator ID to discover its breakdown IDs." }, ...pagination }) },
  { name: "crime_places", provider: "crime", description: "Search LGU names to identify their containing region and CrimeWatch public page. This is geographic context ONLY: the crime observations are regional/national, never this city's or barangay's own crime. Use the returned region PSGC with crime_query. Not a safety ranking.", parameters: schema({ query: { type: "string", minLength: 2, maxLength: 200 }, ...pagination }, ["query"]) },
  { name: "crime_query", provider: "crime", description: "Read one official CrimeWatch dataset bundle with optional exact indicator, region (PH or 10-digit regional PSGC), year and breakdown filters. Discover identifiers via crime_catalog; crime_places resolves LGUs to their region. Returns bounded observations with units, definitions, original publisher, status/flags, quality issues and series breaks. Regional results must NEVER be called LGU crime counts. Missing/null/not_disaggregated is not zero. Use offset to read more; totals describe matching rows, not incident totals.", parameters: schema({ dataset: id, indicator: id, region: { type: "string", pattern: "^(PH|[0-9]{10})$" }, year: { type: "integer", minimum: 1900, maximum: 2100 }, breakdown: id, ...pagination }, ["dataset"]) },
];
const rows = (value: unknown) => {
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error("CrimeWatch returned an invalid data table.");
  return value;
};
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const matches = (query: unknown, value: unknown) => normalize(String(query ?? "")).split(/\s+/).filter(Boolean).every(word => normalize(JSON.stringify(value)).includes(word));

export async function executeCrimeTool(tool: Tool, args: Record<string, unknown>, signal: AbortSignal, onRequest?: (request: ToolRequest) => void): Promise<ToolResult> {
  const retrieval = { provider: "crime" as const, tool: tool.name, transport: "REST" as const, endpoint: `${ROOT}/data/v1/${tool.name === "crime_query" ? `datasets/${encodeURIComponent(String(args.dataset))}` : tool.name === "crime_places" ? "places-index" : "manifest"}.json` };
  const read = async (path: string) => {
    const endpoint = `${ROOT}/data/v1/${path}.json`;
    onRequest?.({ ...retrieval, endpoint, method: "GET", operation: tool.name, arguments: args });
    return jsonFetch(endpoint, { signal });
  };
  const take = Number(args.limit ?? 10), offset = Number(args.offset ?? 0);
  const paginate = (items: unknown[]) => ({ total: items.length, offset, limit: take, returned: items.slice(offset, offset + take).length, has_more: offset + take < items.length });
  let data: unknown;
  let url = `${ROOT}/data/`;
  if (tool.name === "crime_places") {
    const [places, regionData] = await Promise.all([read("places-index"), read("regions")]);
    if (!isRecord(regionData)) throw new Error("Invalid CrimeWatch region catalog.");
    const regions = rows(regionData.regions);
    const selected = rows(places).filter(p => matches(args.query, [p.n, p.pa, p.s]));
    data = { coverage, meta: paginate(selected), places: selected.slice(offset, offset + take).map(p => ({ name: p.n, type: p.t, province: p.pa, population: p.pop, population_note: "Place-index reference population; inspect the place page for its census year. Not a crime count.", region: regions.find(r => r.psgc === p.r), url: typeof p.s === "string" && /^[a-z0-9-]+$/.test(p.s) ? `${ROOT}/places/${p.s}/` : `${ROOT}/places/` })) };
    url = `${ROOT}/places/`;
  } else if (tool.name === "crime_catalog") {
    const [manifest, indicatorData] = await Promise.all([read("manifest"), read("indicators")]);
    const [regionData, breakdownData] = await Promise.all([read("regions"), args.indicator ? read("breakdowns") : Promise.resolve([])]);
    if (!isRecord(manifest) || !isRecord(regionData)) throw new Error("Invalid CrimeWatch catalog.");
    const indicators = rows(indicatorData);
    const relevant = indicators.filter(i => (args.indicator === undefined || i.id === args.indicator) && matches(args.query, i));
    const selected = rows(manifest.datasets).filter(d => (args.indicator === undefined && matches(args.query, d)) || relevant.some(i => Array.isArray(i.datasets) && i.datasets.includes(d.id)));
    const page = selected.slice(offset, offset + take);
    const associated = indicators.filter(i => (args.indicator === undefined || i.id === args.indicator) && Array.isArray(i.datasets) && i.datasets.some(d => page.some(p => p.id === d)));
    data = { coverage, generatedAt: manifest.generatedAt, license: manifest.license, meta: paginate(selected), datasets: page.map(d => ({ id: d.id, title: d.title, table: d.table, publisher: d.publisher, originator: d.originator, geography: d.geography, periods: d.periods, units: d.units, observations: d.observations, sourceLastUpdated: d.sourceLastUpdated, url: `${ROOT}/data/#${d.id}`, source_url: d.webUrl })), indicators: associated, regions: regionData.regions, breakdown_note: "Pass an exact indicator ID to discover its breakdown IDs.", breakdowns: args.indicator ? rows(breakdownData).filter(b => b.indicator === args.indicator) : [] };
  } else if (tool.name === "crime_query") {
    const [bundle, indicatorData] = await Promise.all([read(`datasets/${encodeURIComponent(String(args.dataset))}`), read("indicators")]);
    const [regionData, qualityData] = await Promise.all([read("regions"), read("quality")]);
    const [breakdownData, breaks] = await Promise.all([read("breakdowns"), read("series-breaks")]);
    if (!isRecord(bundle) || !isRecord(bundle.dataset) || bundle.dataset.id !== args.dataset || !isRecord(regionData) || !isRecord(qualityData)) throw new Error("Invalid CrimeWatch dataset bundle.");
    const selected = rows(bundle.observations).filter(row => (args.indicator === undefined || row.i === args.indicator) && (args.region === undefined || row.g === args.region) && (args.year === undefined || String(row.p) === String(args.year)) && (args.breakdown === undefined || row.b === args.breakdown));
    const page = selected.slice(offset, offset + take);
    const indicators = rows(indicatorData).filter(i => page.some(row => row.i === i.id));
    const issues = rows(qualityData.issues).filter(issue => (!issue.dataset || issue.dataset === args.dataset) && (!issue.indicator || indicators.some(i => i.id === issue.indicator)));
    url = `${ROOT}/data/#${args.dataset}`;
    data = { coverage, citation_scope: "Numeric observations belong to dataset.url; other catalog tables and the quality report are not the source of these values.", dataset: { ...bundle.dataset, url, source_url: bundle.dataset.webUrl }, selection: args, meta: paginate(selected), indicators, regions: rows(regionData.regions).filter(r => page.some(row => row.g === r.psgc)), breakdowns: rows(breakdownData).filter(b => page.some(row => row.i === b.indicator && row.b === b.id)), series_breaks: rows(breaks).filter(b => Array.isArray(b.indicators) && b.indicators.some(key => typeof key === "string" && page.some(row => key === row.i || key === `${row.i}:${row.b}`))), quality: { generatedAt: qualityData.generatedAt, total_matching_issues: issues.length, truncated: issues.length > 30, url: `${ROOT}/data/#quality`, issues: issues.slice(0, 30) }, observation_schema: { i: "indicator id; use indicators[].unit for this row's unit", b: "breakdown id", g: "PH or regional PSGC, never an LGU crime measurement", p: "observation period", v: "value, null remains missing", s: "status: ok, zero, not_applicable, not_available, not_yet_available, not_disaggregated", d: "source dataset id", f: "quality/status flags", r: "original nonnumeric source symbol" }, observations: page };
  } else throw new Error("Unknown CrimeWatch tool.");
  return { provider: "crime", tool: tool.name, title: "CrimeWatch — " + (args.dataset ?? args.query ?? "source catalog"), data, url, retrieval };
}
