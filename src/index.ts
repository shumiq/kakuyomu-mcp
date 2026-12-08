#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CONTENT_FLAGS,
  CONTENT_FLAG_MAP,
  DATE_PRESETS,
  DATE_PRESET_LABELS,
  GENRES,
  RANKING_GENRES,
  RANKING_PERIODS,
  RANKING_PERIOD_MAP,
  RANKING_VARIATIONS,
  SEARCH_ORDERS,
  SEARCH_ORDER_KEYS,
  SERIAL_STATUS_MAP,
} from "./constants.js";
import { HttpClient } from "./http.js";
import { registerTools } from "./tools.js";

const PACKAGE_VERSION = "0.1.0";

const server = new McpServer(
  { name: "kakuyomu-mcp", version: PACKAGE_VERSION },
  {
    instructions: [
      "MCP server for Kakuyomu (カクヨム, https://kakuyomu.jp/). No account/API key needed.",
      "Kakuyomu has no public API: this server reads its public server-rendered pages (Next.js __NEXT_DATA__ for search/ranking/work pages, classic HTML for episode pages).",
      "Tools: search_novels (keywords, excluded keywords, genres, serial status, sort order, character/review-point/date filters, content warnings, paging),",
      "get_novel (metadata + chapter/episode list), get_chapter (episode text), get_ranking (current daily/weekly/monthly/yearly/all-time rankings, overall or per genre, long/short/all works),",
      "list_genres (genre keys, sort orders, statuses, periods, presets).",
      "Works are identified by numeric work IDs (e.g. 11054822665627794982); episodes by numeric episode IDs. Dates are JST (+09:00).",
      "Language: all Kakuyomu text (titles, synopses, tags, episode titles, chapter bodies) is Japanese. " +
        "By default, present it translated into the user's language (unless they ask for the original), " +
        "keeping work/episode IDs, URLs, numbers and dates unchanged and including the original title once for findability. " +
        "If a tool result contains a `translation` field (from outputLanguage), follow its instruction.",
    ].join("\n"),
  },
);

const client = new HttpClient();
registerTools(server, client);

server.registerResource(
  "genres",
  "kakuyomu://genres",
  {
    title: "Kakuyomu genres and filters",
    description: "Genres, sort orders, serial statuses, ranking periods/variations and search presets.",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(
          {
            genres: GENRES.map((g) => ({
              key: g.key,
              code: g.code,
              name: g.name,
              nameEn: g.nameEn,
              hasRanking: g.ranking,
            })),
            rankingTargets: ["all", ...RANKING_GENRES.map((g) => g.key)],
            searchOrders: SEARCH_ORDER_KEYS.map((key) => ({
              key,
              value: SEARCH_ORDERS[key].value,
              label: SEARCH_ORDERS[key].label,
            })),
            serialStatuses: Object.entries(SERIAL_STATUS_MAP).map(([key, value]) => ({ key, ...value })),
            rankingPeriods: RANKING_PERIODS.map((key) => ({ key, value: RANKING_PERIOD_MAP[key] })),
            rankingVariations: [...RANKING_VARIATIONS],
            contentWarnings: CONTENT_FLAGS.map((key) => ({ key, ...CONTENT_FLAG_MAP[key] })),
            datePresets: DATE_PRESETS.map((key) => ({ key, description: DATE_PRESET_LABELS[key] })),
          },
          null,
          2,
        ),
      },
    ],
  }),
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(`kakuyomu-mcp crashed on startup: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
