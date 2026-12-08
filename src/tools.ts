import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  CONTENT_FLAGS,
  CONTENT_FLAG_MAP,
  DATE_PRESETS,
  DATE_PRESET_LABELS,
  GENRES,
  LENGTH_PRESETS,
  RANKING_GENRES,
  RANKING_PERIODS,
  RANKING_PERIOD_MAP,
  RANKING_VARIATIONS,
  REVIEW_POINT_PRESETS,
  SEARCH_ORDERS,
  SEARCH_ORDER_KEYS,
  SERIAL_STATUSES,
  SERIAL_STATUS_MAP,
} from "./constants.js";
import type { HttpClient } from "./http.js";
import { getEpisode, getNovel, getRanking, searchNovels, type SearchNovelsParams } from "./scraper.js";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function jsonResult(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

async function guard(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return jsonResult(await fn());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const outputLanguageInput = z
  .string()
  .optional()
  .describe(
    "Language to present the response in, e.g. \"en\", \"id\", \"zh-CN\". Kakuyomu content is Japanese; " +
      "when set (and not \"ja\"), results include a `translation` instruction telling the client to " +
      "translate Japanese text fields (titles, synopsis, tags, episode titles, chapter text) into " +
      "this language when presenting them, while keeping work IDs, URLs, numbers, dates and codes unchanged.",
  );

/**
 * The server itself has no LLM, so translation happens at presentation time
 * by the MCP client model. This field instructs it to translate the Japanese
 * payload fields into the requested language while preserving identifiers.
 */
function translationField(outputLanguage?: string): { translation?: Record<string, unknown> } {
  const target = outputLanguage?.trim();
  if (!target || /^ja($|[-_])/i.test(target)) return {};
  return {
    translation: {
      sourceLanguage: "ja",
      targetLanguage: target,
      fieldsToTranslate: [
        "title",
        "alternateTitle",
        "catchphrase",
        "introduction",
        "author.activityName",
        "genre.name",
        "tags",
        "chapters[].title",
        "episodes[].title",
        "content",
        "novelTitle",
      ],
      keepUnchanged: ["workId", "episodeId", "url", "codes", "numbers", "dates", "booleans"],
      instruction:
        `Present all Japanese natural-language fields translated into ${target} (use the exact language the user is speaking if outputLanguage was not chosen). ` +
        "Keep work IDs, episode IDs, URLs, genre codes, points/counts, ranks and dates unchanged. Include the original Japanese title once (e.g. in parentheses) for works/chapters so the work stays findable.",
    },
  };
}

const genreKeys = GENRES.map((g) => g.key) as [string, ...string[]];
const rankingTargets = ["all", ...RANKING_GENRES.map((g) => g.key)] as [string, ...string[]];
const searchOrderKeys = SEARCH_ORDER_KEYS as [string, ...string[]];
const serialStatusKeys = SERIAL_STATUSES as unknown as [string, ...string[]];
const datePresetKeys = DATE_PRESETS as unknown as [string, ...string[]];
const contentFlagKeys = CONTENT_FLAGS as unknown as [string, ...string[]];
const rankingPeriodKeys = RANKING_PERIODS as unknown as [string, ...string[]];
const rankingVariationKeys = RANKING_VARIATIONS as unknown as [string, ...string[]];

const genresHelp = GENRES.map((g) => `${g.key} (${g.name})`).join(", ");
const orderHelp = SEARCH_ORDER_KEYS.map((key) => {
  const order = SEARCH_ORDERS[key];
  return `${key} = ${order.label} (${order.description})`;
}).join("; ");

export function registerTools(server: McpServer, client: HttpClient): void {
  server.registerTool(
    "search_novels",
    {
      title: "Search Kakuyomu novels",
      description:
        "Search Kakuyomu (カクヨム) novels via the public search page. Supports keywords (and excluded keywords), " +
        "genres, serial status, sort order, character/review-point ranges, publication/update date filters, " +
        "content warnings and paging. Returns metadata only (no chapter text) — use get_novel / get_chapter " +
        "for details and content. Novel titles, synopses and tags are in Japanese.",
      inputSchema: {
        query: z.string().optional().describe("Search keywords (title, synopsis, tags). Space-separated words are AND-matched."),
        excludeQuery: z.string().optional().describe("Keywords to exclude from the search."),
        genres: z.array(z.enum(genreKeys)).optional().describe(`Genres by key: ${genresHelp}.`),
        serialStatus: z.enum(serialStatusKeys).optional().describe("Serial status: running (連載中) or completed (完結済)."),
        order: z
          .enum(searchOrderKeys)
          .optional()
          .describe(`Sort order: ${orderHelp}. Default: weekly.`),
        minCharacters: z.number().int().min(0).optional().describe("Minimum total character count."),
        maxCharacters: z.number().int().min(0).optional().describe("Maximum total character count."),
        minReviewPoints: z.number().int().min(0).optional().describe("Minimum review points (★)."),
        maxReviewPoints: z.number().int().min(0).optional().describe("Maximum review points (★)."),
        publishedWithin: z
          .enum(datePresetKeys)
          .optional()
          .describe(`Only works published within: ${DATE_PRESETS.map((p) => `${p} (${DATE_PRESET_LABELS[p]})`).join(", ")}.`),
        publishedStart: z.string().optional().describe('Custom publication start date, ISO "YYYY-MM-DD".'),
        publishedEnd: z.string().optional().describe('Custom publication end date, ISO "YYYY-MM-DD".'),
        updatedWithin: z
          .enum(datePresetKeys)
          .optional()
          .describe(`Only works updated within: ${DATE_PRESETS.map((p) => `${p} (${DATE_PRESET_LABELS[p]})`).join(", ")}.`),
        updatedStart: z.string().optional().describe('Custom last-update start date, ISO "YYYY-MM-DD".'),
        updatedEnd: z.string().optional().describe('Custom last-update end date, ISO "YYYY-MM-DD".'),
        includeFlags: z.array(z.enum(contentFlagKeys)).optional().describe("Only works containing all of these content warnings."),
        excludeFlags: z.array(z.enum(contentFlagKeys)).optional().describe("Exclude works containing any of these content warnings."),
        page: z.number().int().min(1).optional().describe("1-based result page (20 results per Kakuyomu page). Default 1."),
        limit: z.number().int().min(1).max(60).optional().describe("Max results to return (1-60, default 20). Fetches extra pages when needed."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const params = args as SearchNovelsParams;
        const result = await searchNovels(client, params);
        return {
          total: result.total,
          page: result.page,
          returned: result.novels.length,
          hasNextPage: result.hasNextPage,
          source: "kakuyomu.jp public search page (server-rendered)",
          ...translationField(args.outputLanguage),
          novels: result.novels,
        };
      }),
  );

  server.registerTool(
    "get_novel",
    {
      title: "Get novel details and episode list",
      description:
        "Get full metadata for one Kakuyomu work (synopsis, author, genre, status, points, followers, tags, dates) " +
        "plus its complete chapter/episode list parsed from the work page. Episode numbers can be passed to get_chapter. " +
        "Short one-episode works return a single episode.",
      inputSchema: {
        workId: z.string().describe('Numeric work ID (e.g. "11054822665627794982") or a https://kakuyomu.jp/works/... URL.'),
        includeEpisodes: z.boolean().optional().describe("Include the episode list (default true)."),
        episodeOffset: z.number().int().min(0).optional().describe("Episode list offset (default 0)."),
        episodeLimit: z.number().int().min(1).optional().describe("Max episodes to return (default: all)."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const detail = await getNovel(client, args.workId);
        const offset = args.episodeOffset ?? 0;
        const slice = args.episodeLimit
          ? detail.episodes.slice(offset, offset + args.episodeLimit)
          : detail.episodes.slice(offset);
        return {
          novel: detail.novel,
          ...translationField(args.outputLanguage),
          isShortStory: detail.isShortStory,
          episodeCount: detail.episodeCount,
          ...(args.includeEpisodes === false
            ? {}
            : {
                chapters: detail.chapters,
                episodesReturned: slice.length,
                episodesOffset: offset,
                episodes: slice,
              }),
        };
      }),
  );

  server.registerTool(
    "get_chapter",
    {
      title: "Get episode content",
      description:
        "Read one Kakuyomu episode's full text from its public episode page. Returns plain text by default " +
        "(one paragraph per line, ruby/furigana stripped, blank lines preserved). Pass either an episodeId " +
        "(from get_novel) or an episode number; when only a number is given the work page is read to resolve it.",
      inputSchema: {
        workId: z.string().describe('Numeric work ID or a https://kakuyomu.jp/works/... URL.'),
        episodeId: z.string().optional().describe("Episode ID from get_novel (e.g. \"11054822665627856929\")."),
        episode: z.number().int().min(1).optional().describe("Episode number (1-based). Used when episodeId is omitted. Default 1."),
        format: z.enum(["text", "html", "both"]).optional().describe("Content format (default text)."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        let episodeId = args.episodeId;
        let episodeNumber: number | undefined;
        if (!episodeId) {
          const number = args.episode ?? 1;
          const detail = await getNovel(client, args.workId);
          const found = detail.episodes.find((ep) => ep.number === number);
          if (!found) {
            throw new Error(
              `Episode ${number} not found for work ${detail.novel.workId}. The work has ${detail.episodeCount} episode(s).`,
            );
          }
          episodeId = found.id;
          episodeNumber = found.number;
        }

        const format = args.format ?? "text";
        const chapter = await getEpisode(client, args.workId, episodeId, {
          includeHtml: format !== "text",
          episodeNumber,
        });

        const base = {
          workId: chapter.workId,
          episodeId: chapter.episodeId,
          episodeNumber: chapter.episodeNumber,
          novelTitle: chapter.novelTitle,
          title: chapter.title,
          author: chapter.author,
          chapter: chapter.chapter,
          chapterLevel: chapter.chapterLevel,
          url: chapter.url,
          prevEpisodeId: chapter.prevEpisodeId,
          nextEpisodeId: chapter.nextEpisodeId,
          ...translationField(args.outputLanguage),
        };
        if (format === "html") return { ...base, content: chapter.html ?? "", format: "html" };
        if (format === "both") {
          return {
            ...base,
            content: chapter.text,
            html: chapter.html ?? "",
            format: "both",
            characterCount: chapter.text.length,
          };
        }
        return {
          ...base,
          content: chapter.text,
          format: "text",
          characterCount: chapter.text.length,
        };
      }),
  );

  server.registerTool(
    "get_ranking",
    {
      title: "Get Kakuyomu rankings",
      description:
        "Get Kakuyomu's current daily/weekly/monthly/yearly/all-time rankings, overall or per genre, for long, " +
        "short or all works. 100 entries per page. Kakuyomu only exposes the current rankings (no dated archive).",
      inputSchema: {
        target: z.enum(rankingTargets).optional().describe(`Ranking target: "all" (default) or a genre key: ${RANKING_GENRES.map((g) => g.key).join(", ")}.`),
        period: z.enum(rankingPeriodKeys).describe("Ranking period: daily, weekly, monthly, yearly or entire (all-time)."),
        variation: z.enum(rankingVariationKeys).optional().describe("Work length variation: long (default), short or all."),
        page: z.number().int().min(1).optional().describe("1-based page (100 entries per page). Default 1."),
        limit: z.number().int().min(1).max(300).optional().describe("Entries to return (1-300, default 100). Fetches extra pages when needed."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const result = await getRanking(client, {
          target: args.target,
          period: args.period as (typeof RANKING_PERIODS)[number],
          variation: args.variation as (typeof RANKING_VARIATIONS)[number] | undefined,
          page: args.page,
          limit: args.limit,
        });
        return {
          target: result.target,
          period: result.period,
          variation: result.variation,
          periodEnum: RANKING_PERIOD_MAP[result.period],
          page: result.page,
          returned: result.entries.length,
          hasNextPage: result.hasNextPage,
          source: "kakuyomu.jp public ranking page (server-rendered)",
          note: "Kakuyomu publishes only the current ranking; there is no dated historical ranking endpoint.",
          ...translationField(args.outputLanguage),
          entries: result.entries,
        };
      }),
  );

  server.registerTool(
    "list_genres",
    {
      title: "List Kakuyomu genres and filters",
      description:
        "Reference tables for search_novels and get_ranking: genres (keys, Japanese names, ranking availability), " +
        "sort orders, serial statuses, ranking periods/variations, content warnings and date/length presets.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      guard(async () => ({
        genres: GENRES.map((g) => ({
          key: g.key,
          code: g.code,
          name: g.name,
          nameEn: g.nameEn,
          hasRanking: g.ranking,
        })),
        searchOrders: Object.entries(SEARCH_ORDERS).map(([key, order]) => ({
          key,
          value: order.value,
          label: order.label,
          description: order.description,
        })),
        serialStatuses: SERIAL_STATUSES.map((key) => ({
          key,
          value: SERIAL_STATUS_MAP[key].value,
          label: SERIAL_STATUS_MAP[key].label,
        })),
        rankingPeriods: RANKING_PERIODS.map((key) => ({ key, value: RANKING_PERIOD_MAP[key] })),
        rankingVariations: RANKING_VARIATIONS.map((key) => ({ key })),
        contentWarnings: CONTENT_FLAGS.map((key) => ({
          key,
          value: CONTENT_FLAG_MAP[key].value,
          label: CONTENT_FLAG_MAP[key].label,
        })),
        datePresets: DATE_PRESETS.map((key) => ({ key, description: DATE_PRESET_LABELS[key] })),
        lengthPresets: LENGTH_PRESETS.map((p) => ({ range: p.range, label: p.label })),
        reviewPointPresets: [...REVIEW_POINT_PRESETS],
      })),
  );
}
