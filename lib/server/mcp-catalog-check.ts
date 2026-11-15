import { isRecord, jsonFetch } from "./http.ts";

export type CatalogTool = { name: string; description?: string; inputSchema: Record<string, unknown>; annotations?: Record<string, unknown>; outputSchema?: Record<string, unknown> };
export function stableJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, v) => isRecord(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
}
export function catalogChanges(stored: CatalogTool[], live: CatalogTool[]) {
  return {
    added: live.filter(t => !stored.some(old => old.name === t.name)).map(t => t.name),
    removed: stored.filter(old => !live.some(t => t.name === old.name)).map(t => t.name),
    changed: live.flatMap(t => {
      const old = stored.find(o => o.name === t.name);
      if (!old) return [];
      const fields = (["description", "inputSchema", "annotations", "outputSchema"] as const).filter(field => stableJson(old[field]) !== stableJson(t[field]));
      return fields.length ? [{ name: t.name, fields }] : [];
    }),
  };
}
export async function listMcpTools(endpoint: string, signal: AbortSignal): Promise<CatalogTool[]> {
  const tools: CatalogTool[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const data = await jsonFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: page + 1, method: "tools/list", params: cursor ? { cursor } : {} }), signal });
    if (!isRecord(data) || data.error || !isRecord(data.result) || !Array.isArray(data.result.tools)) throw new Error("Invalid tools/list response.");
    for (const tool of data.result.tools) {
      if (!isRecord(tool) || typeof tool.name !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(tool.name) || !isRecord(tool.inputSchema) || tool.inputSchema.type !== "object" || (tool.description !== undefined && typeof tool.description !== "string") || tools.some(t => t.name === tool.name)) throw new Error("Invalid or duplicate MCP tool.");
      tools.push(tool as CatalogTool);
      if (tools.length > 250) throw new Error("MCP tool list exceeds review limit.");
    }
    if (!data.result.nextCursor) return tools;
    if (typeof data.result.nextCursor !== "string" || cursors.has(data.result.nextCursor)) throw new Error("Invalid MCP pagination cursor.");
    cursor = data.result.nextCursor;
    cursors.add(cursor);
  }
  throw new Error("MCP tool list exceeds page limit.");
}
