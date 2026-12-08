import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import {
  CONTENT_FLAG_MAP,
  DATE_PRESETS,
  RANKING_GENRES,
  RANKING_PERIOD_MAP,
  RANKING_VARIATION_MAP,
  SEARCH_ORDERS,
  SERIAL_STATUS_MAP,
  SITE_BASE,
  episodeUrl,
  genreByCode,
  genreByKey,
  normalizeEpisodeId,
  normalizeWorkId,
  rankingUrl,
  workUrl,
  type ContentFlag,
  type DatePreset,
  type RankingPeriod,
  type RankingVariation,
  type SearchOrderKey,
  type SerialStatusKey,
} from "./constants.js";
import { HttpClient, KakuyomuError } from "./http.js";
import { normalizeWork, toJstIso, type NormalizedNovel } from "./normalize.js";
import { extractRankingState, extractSearchState, extractWorkState } from "./ssr.js";

const SEARCH_PAGE_SIZE = 20;
const RANKING_PAGE_SIZE = 100;

export interface SearchNovelsParams {
  query?: string;
  excludeQuery?: string;
  genres?: string[];
  serialStatus?: SerialStatusKey;
  order?: SearchOrderKey;
  minCharacters?: number;
  maxCharacters?: number;
  minReviewPoints?: number;
  maxReviewPoints?: number;
  publishedWithin?: DatePreset;
  publishedStart?: string;
  publishedEnd?: string;
  updatedWithin?: DatePreset;
  updatedStart?: string;
  updatedEnd?: string;
  includeFlags?: ContentFlag[];
  excludeFlags?: ContentFlag[];
  page?: number;
  limit?: number;
}

function parseGenre(value: string): string {
  const byKey = genreByKey.get(value.toLowerCase());
  if (byKey) return byKey.code;
  const byCode = genreByCode.get(value.toUpperCase());
  if (byCode) return byCode.code;
  throw new Error(
    `Unknown Kakuyomu genre "${value}". Use list_genres to see accepted keys: ${[...genreByKey.keys()].join(", ")}.`,
  );
}

function addRange(
  params: URLSearchParams,
  name: string,
  min: number | undefined,
  max: number | undefined,
): void {
  if (min === undefined && max === undefined) return;
  params.set(`${name}_range`, "custom");
  if (min !== undefined) params.set(`${name}_min`, String(min));
  if (max !== undefined) params.set(`${name}_max`, String(max));
}

function validateDate(value: string, name: string): string {
  const text = value.trim();
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`${name} must be an ISO date like "2026-12-08".`);
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) {
    throw new Error(`${name} is not a valid calendar date: "${value}".`);
  }
  return text;
}

function addDateRange(
  params: URLSearchParams,
  name: string,
  opts: { within?: DatePreset; start?: string; end?: string },
): void {
  if (opts.within) {
    if (!DATE_PRESETS.includes(opts.within)) throw new Error(`Unknown date preset "${opts.within}".`);
    params.set(`${name}_range`, opts.within);
    return;
  }
  if (!opts.start && !opts.end) return;
  params.set(`${name}_range`, "custom");
  if (opts.start) params.set(`${name}_start`, validateDate(opts.start, `${name}_start`));
  if (opts.end) params.set(`${name}_end`, validateDate(opts.end, `${name}_end`));
}

/** Build a Kakuyomu search URL. Exported for unit tests. */
export function buildSearchUrl(params: SearchNovelsParams): string {
  const url = new URL(`${SITE_BASE}/search`);
  if (params.query?.trim()) url.searchParams.set("q", params.query.trim());
  if (params.excludeQuery?.trim()) url.searchParams.set("ex_q", params.excludeQuery.trim());
  if (params.genres && params.genres.length > 0) {
    url.searchParams.set("genre_name", params.genres.map(parseGenre).join(","));
  }
  if (params.serialStatus) {
    const status = SERIAL_STATUS_MAP[params.serialStatus];
    if (!status) throw new Error(`Unknown serial status "${params.serialStatus}".`);
    url.searchParams.set("serial_status", status.value);
  }
  if (params.order) {
    const order = SEARCH_ORDERS[params.order];
    if (!order) throw new Error(`Unknown order "${params.order}".`);
    url.searchParams.set("order", order.value);
  }
  addRange(url.searchParams, "total_character_count", params.minCharacters, params.maxCharacters);
  addRange(url.searchParams, "total_review_point", params.minReviewPoints, params.maxReviewPoints);
  addDateRange(url.searchParams, "published_date", {
    within: params.publishedWithin,
    start: params.publishedStart,
    end: params.publishedEnd,
  });
  addDateRange(url.searchParams, "last_episode_published_date", {
    within: params.updatedWithin,
    start: params.updatedStart,
    end: params.updatedEnd,
  });
  if (params.includeFlags && params.includeFlags.length > 0) {
    url.searchParams.set("inclusion_conditions", params.includeFlags.map((f) => CONTENT_FLAG_MAP[f].value).join(","));
  }
  if (params.excludeFlags && params.excludeFlags.length > 0) {
    url.searchParams.set("exclusion_conditions", params.excludeFlags.map((f) => CONTENT_FLAG_MAP[f].value).join(","));
  }
  if (params.page && params.page > 1) url.searchParams.set("page", String(params.page));
  return url.toString();
}

export interface SearchResult {
  novels: NormalizedNovel[];
  total?: number;
  page: number;
  hasNextPage: boolean;
}

export async function searchNovels(client: HttpClient, params: SearchNovelsParams): Promise<SearchResult> {
  const page = params.page ?? 1;
  const limit = params.limit ?? SEARCH_PAGE_SIZE;
  if (page < 1) throw new Error("page must be >= 1.");
  if (limit < 1) throw new Error("limit must be >= 1.");

  const novels: NormalizedNovel[] = [];
  let currentPage = page;
  let total: number | undefined;
  let hasNextPage = false;

  while (novels.length < limit) {
    const state = extractSearchState(await client.getText(buildSearchUrl({ ...params, page: currentPage })));
    if (total === undefined) total = state.totalCount;
    hasNextPage = state.hasNextPage;
    novels.push(...state.works.map((work) => normalizeWork(state.apollo, work)));
    if (!state.hasNextPage) break;
    currentPage += 1;
  }

  return { novels: novels.slice(0, limit), total, page, hasNextPage };
}

export interface RankingParams {
  target?: string;
  period: RankingPeriod;
  variation?: RankingVariation;
  page?: number;
  limit?: number;
}

export interface RankingEntry extends NormalizedNovel {
  rank: number;
}

export interface RankingResult {
  target: string;
  period: RankingPeriod;
  variation: RankingVariation;
  entries: RankingEntry[];
  page: number;
  hasNextPage: boolean;
}

function normalizeRankingTarget(input?: string): { key: string; path: string } {
  const raw = (input ?? "all").trim();
  if (raw.toLowerCase() === "all") return { key: "all", path: "all" };
  const byKey = genreByKey.get(raw.toLowerCase());
  const byCode = genreByCode.get(raw.toUpperCase());
  const genre = byKey ?? byCode;
  if (!genre || !genre.ranking) {
    throw new Error(
      `Unknown ranking target "${input}". Use "all" or one of: ${RANKING_GENRES.map((g) => g.key).join(", ")}.`,
    );
  }
  return { key: genre.key, path: genre.key };
}

export async function getRanking(client: HttpClient, params: RankingParams): Promise<RankingResult> {
  const page = params.page ?? 1;
  const limit = params.limit ?? RANKING_PAGE_SIZE;
  const variation = params.variation ?? "long";
  if (page < 1) throw new Error("page must be >= 1.");
  if (limit < 1) throw new Error("limit must be >= 1.");
  if (!RANKING_PERIOD_MAP[params.period]) throw new Error(`Unknown ranking period "${params.period}".`);
  if (!RANKING_VARIATION_MAP[variation]) throw new Error(`Unknown work variation "${variation}".`);
  const target = normalizeRankingTarget(params.target);

  const entries: RankingEntry[] = [];
  let currentPage = page;
  let hasNextPage = false;

  while (entries.length < limit) {
    const state = extractRankingState(
      await client.getText(rankingUrl(target.path, params.period, variation, currentPage)),
    );
    hasNextPage = state.hasNextPage;
    const offset = (currentPage - 1) * RANKING_PAGE_SIZE;
    entries.push(
      ...state.works.map((work, index) => ({
        rank: offset + index + 1,
        ...normalizeWork(state.apollo, work),
      })),
    );
    if (!state.hasNextPage) break;
    currentPage += 1;
  }

  return {
    target: target.key,
    period: params.period,
    variation,
    entries: entries.slice(0, limit),
    page,
    hasNextPage,
  };
}

export interface EpisodeListItem {
  number: number;
  id: string;
  title: string;
  /** JST with an explicit +09:00 offset. */
  publishedAt?: string;
  chapter?: string;
  chapterLevel?: number;
  url: string;
}

export interface ChapterSummary {
  title?: string;
  level?: number;
  episodeCount: number;
}

export interface NovelDetail {
  novel: NormalizedNovel;
  chapters: ChapterSummary[];
  episodeCount: number;
  isShortStory: boolean;
  episodes: EpisodeListItem[];
}

export async function getNovel(client: HttpClient, workIdRaw: string): Promise<NovelDetail> {
  const workId = normalizeWorkId(workIdRaw);
  const url = workUrl(workId);
  let html: string;
  try {
    html = await client.getText(url);
  } catch (err) {
    if (err instanceof KakuyomuError && err.status === 404) {
      throw new KakuyomuError(`Kakuyomu work not found: ${url} (deleted or restricted?)`, 404);
    }
    throw err;
  }

  const state = extractWorkState(html, workId);
  const novel = normalizeWork(state.apollo, state.work);

  // Map each episode to its chapter heading.
  const chapterByEpisode = new Map<string, { title?: string; level?: number }>();
  for (const chapter of state.chapters) {
    for (const id of chapter.episodeIds) {
      chapterByEpisode.set(id, { title: chapter.title, level: chapter.level });
    }
  }

  const episodes: EpisodeListItem[] = state.episodes
    .filter((ep): ep is { id: string; title?: string; publishedAt?: string } => Boolean(ep.id))
    .map((ep, index) => {
      const chapter = chapterByEpisode.get(ep.id);
      const item: EpisodeListItem = {
        number: index + 1,
        id: ep.id,
        title: ep.title ?? `Episode ${index + 1}`,
        url: episodeUrl(workId, ep.id),
      };
      const published = toJstIso(ep.publishedAt);
      if (published) item.publishedAt = published;
      if (chapter?.title) item.chapter = chapter.title;
      if (chapter?.level !== undefined) item.chapterLevel = chapter.level;
      return item;
    });

  const chapters: ChapterSummary[] = state.chapters
    .filter((chapter) => chapter.episodeIds.length > 0)
    .map((chapter) => ({
      episodeCount: chapter.episodeIds.length,
      ...(chapter.title ? { title: chapter.title } : {}),
      ...(chapter.level !== undefined ? { level: chapter.level } : {}),
    }));

  return {
    novel,
    chapters,
    episodeCount: episodes.length,
    isShortStory: episodes.length === 1 && chapters.length <= 1 && !chapters[0]?.title,
    episodes,
  };
}

export interface ChapterResult {
  workId: string;
  episodeId: string;
  /** 1-based position, when known (resolved through the work's episode list). */
  episodeNumber?: number;
  title: string;
  novelTitle: string;
  author?: string;
  chapter?: string;
  chapterLevel?: number;
  url: string;
  /** Plain text: one <p> per line, ruby annotations stripped, blank lines kept. */
  text: string;
  /** Original inner HTML of the episode body (only when requested). */
  html?: string;
  prevEpisodeId?: string;
  nextEpisodeId?: string;
}

function cleanTitle(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function extractEpisodeText($: cheerio.CheerioAPI, body: cheerio.Cheerio<AnyNode>): string {
  const clone = body.clone();
  clone.find("script, style, rt, rp").remove();
  clone.find("br").replaceWith("\n");
  const paragraphs = clone.find("p");
  const lines: string[] = [];
  if (paragraphs.length > 0) {
    paragraphs.each((_i, p) => {
      const text = $(p).text();
      // A paragraph that only contained <br> is an intentional blank line.
      lines.push(text.endsWith("\n") ? text.slice(0, -1) : text);
    });
  } else {
    for (const line of clone.text().split(/\r?\n/)) lines.push(line);
  }
  return lines.join("\n").replace(/\n+$/, "");
}

/** Parse one episode page. Returns undefined when no episode body is present. */
export function parseEpisodePage(
  html: string,
  opts: { workId: string; episodeId: string; url?: string; includeHtml?: boolean },
): ChapterResult | undefined {
  const $ = cheerio.load(html);
  const body = $(".widget-episodeBody").first();
  if (!body.length) return undefined;

  const episodeTitle = cleanTitle($(".widget-episodeTitle").first().text()) || `Episode ${opts.episodeId}`;
  const novelTitle = cleanTitle($("#contentMain-header-workTitle").first().text());
  const author = cleanTitle($("#contentMain-header-author").first().text()) || undefined;

  const chapterEl = $(".chapterTitle").first();
  const chapter = cleanTitle(chapterEl.text()) || undefined;
  const levelMatch = chapterEl.attr("class")?.match(/\blevel(\d+)\b/);
  const chapterLevel = levelMatch ? Number(levelMatch[1]) : undefined;

  const prevHref = $('link[rel="prev"]').first().attr("href") ?? "";
  const nextHref = $('link[rel="next"]').first().attr("href") ?? "";
  const prevEpisodeId = prevHref.match(/\/episodes\/(\d+)/)?.[1];
  const nextEpisodeId = nextHref.match(/\/episodes\/(\d+)/)?.[1];

  const result: ChapterResult = {
    workId: opts.workId,
    episodeId: opts.episodeId,
    title: episodeTitle,
    novelTitle,
    url: opts.url ?? episodeUrl(opts.workId, opts.episodeId),
    text: extractEpisodeText($, body),
  };
  if (author) result.author = author;
  if (chapter) result.chapter = chapter;
  if (chapterLevel !== undefined) result.chapterLevel = chapterLevel;
  if (prevEpisodeId) result.prevEpisodeId = prevEpisodeId;
  if (nextEpisodeId) result.nextEpisodeId = nextEpisodeId;
  if (opts.includeHtml) result.html = body.html() ?? "";
  return result;
}

export async function getEpisode(
  client: HttpClient,
  workIdRaw: string,
  episodeIdRaw: string,
  opts?: { includeHtml?: boolean; episodeNumber?: number },
): Promise<ChapterResult> {
  const workId = normalizeWorkId(workIdRaw);
  const episodeId = normalizeEpisodeId(episodeIdRaw);
  const url = episodeUrl(workId, episodeId);
  let html: string;
  try {
    html = await client.getText(url);
  } catch (err) {
    if (err instanceof KakuyomuError && err.status === 404) {
      throw new KakuyomuError(`Kakuyomu episode not found: ${url} (deleted or restricted?)`, 404);
    }
    throw err;
  }
  const parsed = parseEpisodePage(html, {
    workId,
    episodeId,
    url,
    includeHtml: opts?.includeHtml,
  });
  if (!parsed) {
    throw new KakuyomuError(
      `Episode body not found at ${url}. The episode may be deleted, restricted, or the site layout changed.`,
    );
  }
  if (opts?.episodeNumber !== undefined) parsed.episodeNumber = opts.episodeNumber;
  return parsed;
}
