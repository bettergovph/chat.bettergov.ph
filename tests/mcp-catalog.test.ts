import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { catalogChanges, listMcpTools, stableJson, type CatalogTool } from "../lib/server/mcp-catalog-check.ts";

const tool = (name: string): CatalogTool => ({ name, description: "Read a public record", inputSchema: { type: "object", properties: {} } });

test("catalog drift compares added, removed and changed contracts independent of object key order", () => {
  const current = tool("get_record");
  assert.deepEqual(catalogChanges([current], [{ inputSchema: { properties: {}, type: "object" }, description: current.description, name: current.name }]), { added: [], removed: [], changed: [] });
  assert.deepEqual(catalogChanges([current, tool("retired")], [{ ...current, inputSchema: { type: "object", required: ["id"] }, annotations: { readOnlyHint: false } }, tool("new_tool")]), { added: ["new_tool"], removed: ["retired"], changed: [{ name: "get_record", fields: ["inputSchema", "annotations"] }] });
});

test("tools/list follows pagination without executing any source tool", async t => {
  const requests: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body)); requests.push(body);
    return Response.json({ result: body.params.cursor ? { tools: [tool("second")] } : { tools: [tool("first")], nextCursor: "page2" } });
  });
  assert.deepEqual((await listMcpTools("https://example.test/mcp", AbortSignal.timeout(1000))).map(t => t.name), ["first", "second"]);
  assert.ok(requests.every(r => r.method === "tools/list"));
  assert.deepEqual(requests[1].params, { cursor: "page2" });
});

test("invalid catalogs and repeated pagination fail instead of replacing a complete snapshot", async t => {
  for (const result of [{ tools: [tool("same"), tool("same")] }, { tools: [{ name: "missing_schema" }] }, { tools: [], nextCursor: "repeat" }]) {
    t.mock.method(globalThis, "fetch", async () => Response.json({ result }));
    await assert.rejects(listMcpTools("https://example.test/mcp", AbortSignal.timeout(1000)), /Invalid|duplicate/);
    t.mock.restoreAll();
  }
});

test("review metadata hashes match every committed catalog", () => {
  const catalog = JSON.parse(readFileSync(new URL("../lib/server/mcp-catalog.json", import.meta.url), "utf8"));
  const metadata = JSON.parse(readFileSync(new URL("../lib/server/mcp-catalog.meta.json", import.meta.url), "utf8"));
  for (const [id, source] of Object.entries(catalog) as [string, { endpoint: string; tools: CatalogTool[] }][]) {
    assert.equal(metadata.sources[id].endpoint, source.endpoint);
    assert.equal(metadata.sources[id].toolCount, source.tools.length);
    assert.equal(metadata.sources[id].sha256, createHash("sha256").update(stableJson(source.tools)!).digest("hex"));
  }
});
