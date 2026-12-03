export const SOURCES = [
  { id: "services", name: "BetterGov search", url: "https://bettergov.ph", description: "Government services, agencies and public information." },
  { id: "budget", name: "National budget", url: "https://budget.bettergov.ph/docs", description: "Appropriations, NEP proposals, House budget bill comparisons, project lines, engineering-office/district associations and spending programs." },
  { id: "juris", name: "Laws & jurisprudence", url: "https://juris.ph/api", description: "Philippine Constitution provisions, Republic Acts and court decisions." },
  { id: "bills", name: "Bills in Congress", url: "https://bills.juris.ph/api", description: "House and Senate bills, authors and legislative status." },
  { id: "officials", name: "Officials & elections", url: "https://dynasties.bettergov.ph", description: "Election records, candidates and historical results." },
  { id: "dpwh", name: "DPWH transparency", url: "https://api.dpwh.bettergov.ph", description: "Public works projects and infrastructure records." },
  { id: "flood", name: "Flood control projects", url: "https://flood-control.bettergov.ph", description: "Flood mitigation projects, contractors and recorded budgets." },
  { id: "statistics", name: "Philippine statistics", url: "https://statistics.bettergov.ph/api", description: "PSA datasets with units, releases and source provenance." },
  { id: "classification", name: "PSA classifications", url: "https://statistics.bettergov.ph/api#classification", description: "Geographic, industry and other classification codes." },
  { id: "asean", name: "ASEAN in Data", url: "https://asean.bettergov.ph/api", description: "Economic indicators and regional comparisons." },
  { id: "audits", name: "LGU audited financial reports", url: "https://audits.bettergov.ph/docs", description: "COA LGU financial statements, audit opinions and findings; reported years and accounting standards vary." },
  { id: "salaries", name: "Public officials’ compensation", url: "https://salaries.bettergov.ph/docs", description: "COA-reported salaries, allowances, benefits and agency/personnel directories, primarily for senior officials and board members." },
  { id: "places", name: "Places & local governments", url: "https://placecheck.bettergov.ph/ai/", description: "Place profiles, barangays, population, local facilities and address-level area reports with source-specific dates and limits." },
  { id: "crime", name: "Crime & public safety", url: "https://crimewatch.bettergov.ph/data/#api", description: "Recorded crime and public safety statistics, source tables and LGU-to-region context; regional figures are not local crime counts." },
] as const;
export type SourceId = typeof SOURCES[number]["id"];
export type RetrievalReference = { provider: SourceId; tool: string; transport: "MCP" | "REST" | "Meilisearch"; endpoint: string };
export type Citation = { id: number; title: string; url: string; provider: SourceId; retrievedAt: string; retrievals?: RetrievalReference[]; originalUrls?: string[] };
