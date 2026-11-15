// Live contract check only. New tools require review before being exposed to chat.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { catalogChanges, listMcpTools, stableJson } from "../lib/server/mcp-catalog-check.ts";

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--write-reviewed")) throw new Error("Usage: npm run sources:catalog -- [--write-reviewed]");
const write = args.includes("--write-reviewed");
const path = "lib/server/mcp-catalog.json";
const catalog = JSON.parse(await readFile(path, "utf8"));
const next = structuredClone(catalog);
const records: Record<string, unknown> = {};
let failed = false, drift = false;
const sources = Object.entries(catalog) as [string, { endpoint: string; tools: Parameters<typeof catalogChanges>[0] }][];
for (let i = 0; i < sources.length; i += 2) {
  await Promise.all(sources.slice(i, i + 2).map(async ([id, source]) => {
    try {
      const tools = await listMcpTools(source.endpoint, AbortSignal.timeout(30000));
      const changes = catalogChanges(source.tools, tools);
      const changed = Boolean(changes.added.length || changes.removed.length || changes.changed.length);
      drift ||= changed;
      console.log(JSON.stringify({ source: id, stored: source.tools.length, live: tools.length, ...changes }));
      // Output is written only after every source succeeds. No runtime discovery.
      next[id] = { ...source, tools };
      records[id] = { endpoint: source.endpoint, toolCount: tools.length, sha256: createHash("sha256").update(stableJson(tools)!).digest("hex") };
    } catch (error) {
      failed = true;
      console.error(JSON.stringify({ source: id, error: error instanceof Error ? error.name : "Error" }));
    }
  }));
}
if (write && !failed) {
  await writeFile(path, JSON.stringify(next, null, 2) + "\n");
  await writeFile("lib/server/mcp-catalog.meta.json", JSON.stringify({ reviewedAt: new Date().toISOString(), operation: "tools/list", sources: Object.fromEntries(sources.map(([id]) => [id, records[id]])) }, null, 2) + "\n");
  console.log("Reviewed snapshot written. Review the diff and run adapter/citation checks before deployment.");
}
if (failed || (drift && !write)) process.exitCode = 1;
