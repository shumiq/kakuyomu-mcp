/**
 * Extraction of the server-rendered Next.js payload used by Kakuyomu's search,
 * ranking and work pages.
 *
 * The pages embed `<script id="__NEXT_DATA__" type="application/json">` whose
 * `props.pageProps.__APOLLO_STATE__` is a flat, normalised Apollo cache:
 * "Work:123", "Episode:456", "UserAccount:789", plus a ROOT_QUERY entry that
 * holds the requested connection. Episode pages are NOT Next.js and are
 * handled in scraper.ts with cheerio instead.
 */

import { KakuyomuError } from "./http.js";

export interface ApolloRef {
  __ref: string;
}

export interface ApolloState {
  [key: string]: unknown;
}

export interface RawUserAccount {
  __typename?: string;
  id?: string;
  name?: string;
  activityName?: string;
  screenName?: string;
  isOfficialUser?: boolean;
}

export interface RawWork {
  __typename?: string;
  id: string;
  title?: string;
  alternateTitle?: string | null;
  catchphrase?: string | null;
  introduction?: string;
  baseColor?: string;
  author?: ApolloRef | RawUserAccount;
  publishedAt?: string;
  lastEpisodePublishedAt?: string;
  totalReviewPoint?: number;
  totalFollowers?: number;
  totalPublicEpisodeCommentCount?: number;
  genre?: string;
  serialStatus?: string;
  publicEpisodeCount?: number;
  totalCharacterCount?: number;
  hasPublication?: boolean;
  publicationLabelName?: string | null;
  publicationEntryPath?: string | null;
  tagLabels?: string[];
  isCruel?: boolean;
  isViolent?: boolean;
  isSexual?: boolean;
  firstPublicEpisodeUnion?: ApolloRef;
  tableOfContentsV2?: ApolloRef[];
  waitingEpisodeReservations?: ApolloRef[];
}

export interface RawEpisode {
  __typename?: string;
  id?: string;
  title?: string;
  publishedAt?: string;
}

export interface RawTableOfContentsChapter {
  __typename?: string;
  id?: string;
  episodeUnions?: ApolloRef[];
}

export interface RawChapter {
  __typename?: string;
  id?: string;
  title?: string;
  level?: number;
}

interface NextData {
  page?: string;
  query?: Record<string, unknown>;
  props?: {
    pageProps?: {
      __APOLLO_STATE__?: ApolloState;
    };
  };
}

export function extractNextData(html: string): NextData {
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) {
    throw new KakuyomuError(
      "Kakuyomu page did not contain a __NEXT_DATA__ payload. The site layout may have changed, or the page was blocked/redirected.",
    );
  }
  try {
    return JSON.parse(match[1]) as NextData;
  } catch (err) {
    throw new KakuyomuError(
      `Could not parse Kakuyomu's __NEXT_DATA__ JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function getApolloState(html: string): ApolloState {
  const state = extractNextData(html).props?.pageProps?.__APOLLO_STATE__;
  if (!state) {
    throw new KakuyomuError("Kakuyomu page did not contain an Apollo state payload (site layout changed?).");
  }
  return state;
}

export function isRef(value: unknown): value is ApolloRef {
  return typeof value === "object" && value !== null && typeof (value as ApolloRef).__ref === "string";
}

/** Resolve an Apollo `{__ref}` to the cached object; plain objects pass through. */
export function resolveNode<T = unknown>(apollo: ApolloState, value: unknown): T | undefined {
  if (value == null) return undefined;
  if (isRef(value)) return apollo[value.__ref] as T | undefined;
  return value as T;
}

export function rootQueryValue(apollo: ApolloState, prefix: string): unknown {
  const root = apollo.ROOT_QUERY as Record<string, unknown> | undefined;
  if (!root) return undefined;
  for (const [key, value] of Object.entries(root)) {
    if (key.startsWith(prefix)) return value;
  }
  return undefined;
}

export function rootQueryKey(apollo: ApolloState, prefix: string): string | undefined {
  const root = apollo.ROOT_QUERY as Record<string, unknown> | undefined;
  return root ? Object.keys(root).find((key) => key.startsWith(prefix)) : undefined;
}

export interface SearchState {
  apollo: ApolloState;
  works: RawWork[];
  totalCount?: number;
  hasNextPage: boolean;
}

export function extractSearchState(html: string): SearchState {
  const apollo = getApolloState(html);
  const connection = rootQueryValue(apollo, "searchWorks(") as
    | { nodes?: ApolloRef[]; totalCount?: number; pageInfo?: { hasNextPage?: boolean } }
    | undefined;
  if (!connection) {
    throw new KakuyomuError("Kakuyomu search page did not contain a `searchWorks` connection (site layout changed?).");
  }
  const works = (connection.nodes ?? [])
    .map((node) => resolveNode<RawWork>(apollo, node))
    .filter((work): work is RawWork => Boolean(work?.id));
  return {
    apollo,
    works,
    totalCount: connection.totalCount,
    hasNextPage: Boolean(connection.pageInfo?.hasNextPage),
  };
}

export interface RankingState {
  apollo: ApolloState;
  works: RawWork[];
  hasNextPage: boolean;
}

export function extractRankingState(html: string): RankingState {
  const apollo = getApolloState(html);
  const connection = rootQueryValue(apollo, "rankedWorks(") as
    | { nodes?: ApolloRef[]; pageInfo?: { hasNextPage?: boolean } }
    | undefined;
  if (!connection) {
    throw new KakuyomuError("Kakuyomu ranking page did not contain a `rankedWorks` connection (site layout changed?).");
  }
  const works = (connection.nodes ?? [])
    .map((node) => resolveNode<RawWork>(apollo, node))
    .filter((work): work is RawWork => Boolean(work?.id));
  return { apollo, works, hasNextPage: Boolean(connection.pageInfo?.hasNextPage) };
}

export interface EpisodeInfo {
  /** Stable Kakuyomu episode ID (numeric string). */
  id: string;
  /** 1-based position in the work. */
  number: number;
  title: string;
  /** JST with explicit +09:00 offset. */
  publishedAt?: string;
  // Populated in normalize/scraper layers.
  chapter?: string;
  chapterLevel?: number;
  url?: string;
}

export interface WorkDetailState {
  apollo: ApolloState;
  work: RawWork;
  chapters: { title?: string; level?: number; episodeIds: string[] }[];
  episodes: RawEpisode[];
}

export function extractWorkState(html: string, workId: string): WorkDetailState {
  const apollo = getApolloState(html);
  const work =
    (apollo[`Work:${workId}`] as RawWork | undefined) ??
    resolveNode<RawWork>(apollo, rootQueryValue(apollo, "work("));
  if (!work?.id) {
    throw new KakuyomuError(`Kakuyomu work ${workId} was not found in the page payload.`);
  }

  const chapters: { title?: string; level?: number; episodeIds: string[] }[] = [];
  const episodes: RawEpisode[] = [];
  const seen = new Set<string>();

  const toc = Array.isArray(work.tableOfContentsV2) ? work.tableOfContentsV2 : [];
  for (const tocRef of toc) {
    const tocChapter = resolveNode<RawTableOfContentsChapter>(apollo, tocRef);
    if (!tocChapter) continue;
    const chapterMeta = tocChapter.id ? (apollo[`Chapter:${tocChapter.id}`] as RawChapter | undefined) : undefined;
    const ids: string[] = [];
    for (const episodeRef of tocChapter.episodeUnions ?? []) {
      const episode = resolveNode<RawEpisode>(apollo, episodeRef);
      if (!episode?.id || seen.has(episode.id)) continue;
      seen.add(episode.id);
      ids.push(episode.id);
      episodes.push(episode);
    }
    // Chapter-less / short works expose a TableOfContentsChapter with an empty
    // id and no episodes; skip it so the fallback below can build one chapter.
    if (ids.length > 0) chapters.push({ title: chapterMeta?.title, level: chapterMeta?.level, episodeIds: ids });
  }

  // Short works can have an empty TableOfContentsChapter id; if the TOC did not
  // yield any episodes, fall back to every Episode in the page payload.
  if (episodes.length === 0) {
    for (const [key, value] of Object.entries(apollo)) {
      if (!key.startsWith("Episode:")) continue;
      const episode = value as RawEpisode;
      if (!episode?.id || seen.has(episode.id)) continue;
      seen.add(episode.id);
      episodes.push(episode);
    }
    if (episodes.length > 0) {
      chapters.push({ episodeIds: episodes.map((e) => e.id as string) });
    }
  }

  return { apollo, work, chapters, episodes };
}
