/**
 * Static reference data for Kakuyomu (カクヨム).
 *
 * Kakuyomu has no public API: pages are server-side rendered. The search and
 * ranking pages embed a Next.js `__NEXT_DATA__` payload with an Apollo cache,
 * while episode pages are classic Hatena-style HTML. These tables describe the
 * values accepted by the public search/ranking URLs.
 */

export const SITE_BASE = "https://kakuyomu.jp";

export interface Genre {
  /** GraphQL enum used by the site, e.g. FANTASY. */
  code: string;
  /** Value accepted by `?genre_name=` and used in genre URLs. */
  key: string;
  /** Japanese label shown on Kakuyomu. */
  name: string;
  nameEn: string;
  /** Whether this genre has a ranking page (maho / fan fiction do not). */
  ranking: boolean;
}

export const GENRES: Genre[] = [
  { code: "FANTASY", key: "fantasy", name: "異世界ファンタジー", nameEn: "Otherworld Fantasy", ranking: true },
  { code: "ACTION", key: "action", name: "現代ファンタジー", nameEn: "Modern Fantasy", ranking: true },
  { code: "SF", key: "sf", name: "SF", nameEn: "Science Fiction", ranking: true },
  { code: "LOVE_STORY", key: "love_story", name: "恋愛", nameEn: "Love Story", ranking: true },
  { code: "ROMANCE", key: "romance", name: "ラブコメ", nameEn: "Romantic Comedy", ranking: true },
  { code: "DRAMA", key: "drama", name: "現代ドラマ", nameEn: "Modern Drama", ranking: true },
  { code: "HORROR", key: "horror", name: "ホラー", nameEn: "Horror", ranking: true },
  { code: "MYSTERY", key: "mystery", name: "ミステリー", nameEn: "Mystery", ranking: true },
  { code: "NONFICTION", key: "nonfiction", name: "エッセイ・ノンフィクション", nameEn: "Essays & Nonfiction", ranking: true },
  { code: "HISTORY", key: "history", name: "歴史・時代・伝奇", nameEn: "History & Period", ranking: true },
  { code: "CRITICISM", key: "criticism", name: "創作論・評論", nameEn: "Criticism", ranking: true },
  { code: "OTHERS", key: "others", name: "詩・童話・その他", nameEn: "Poetry, Fairy Tales & Others", ranking: true },
  { code: "MAHO", key: "maho", name: "魔法のiらんど", nameEn: "Maho no i-land", ranking: false },
  { code: "FAN_FICTION", key: "fan_fiction", name: "二次創作", nameEn: "Fan Fiction", ranking: false },
];

export const genreByCode = new Map(GENRES.map((g) => [g.code, g]));
export const genreByKey = new Map(GENRES.map((g) => [g.key, g]));

/** Genres that have a ranking page (includes the synthetic "all" target). */
export const RANKING_GENRES = GENRES.filter((g) => g.ranking);

export const SERIAL_STATUSES = ["running", "completed"] as const;
export type SerialStatusKey = (typeof SERIAL_STATUSES)[number];

export const SERIAL_STATUS_MAP: Record<SerialStatusKey, { value: string; label: string }> = {
  running: { value: "RUNNING", label: "連載中" },
  completed: { value: "COMPLETED", label: "完結済" },
};

export interface SearchOrder {
  /** GraphQL enum value sent as `?order=`. */
  value: string;
  label: string;
  description: string;
}

/**
 * Sort orders accepted by the public search page. The default is the weekly
 * ranking (Kakuyomu's own default); the other values come from the site's
 * SearchWork_Order enum.
 */
export const SEARCH_ORDERS: Record<string, SearchOrder> = {
  weekly: { value: "WEEKLY_RANKING", label: "週間ランキング", description: "Weekly ranking order (default)." },
  popular: { value: "POPULAR", label: "累計ランキング", description: "All-time cumulative ranking order." },
  published: { value: "PUBLISHED_AT", label: "新作順", description: "Newest published works first." },
  updated: { value: "LAST_EPISODE_PUBLISHED_AT", label: "更新順", description: "Most recently updated works first." },
};

export const SEARCH_ORDER_KEYS = Object.keys(SEARCH_ORDERS);
type SearchOrderKey = (typeof SEARCH_ORDER_KEYS)[number];
export type { SearchOrderKey };

export const RANKING_PERIODS = ["daily", "weekly", "monthly", "yearly", "entire"] as const;
export type RankingPeriod = (typeof RANKING_PERIODS)[number];

export const RANKING_PERIOD_MAP: Record<RankingPeriod, string> = {
  daily: "DAILY",
  weekly: "WEEKLY",
  monthly: "MONTHLY",
  yearly: "YEARLY",
  entire: "ENTIRE",
};

export const RANKING_VARIATIONS = ["long", "short", "all"] as const;
export type RankingVariation = (typeof RANKING_VARIATIONS)[number];

export const RANKING_VARIATION_MAP: Record<RankingVariation, string> = {
  long: "LONG",
  short: "SHORT",
  all: "ALL",
};

/** Content warnings supported by the search page's inclusion/exclusion conditions. */
export const CONTENT_FLAGS = ["cruel", "violent", "sexual"] as const;
export type ContentFlag = (typeof CONTENT_FLAGS)[number];

export const CONTENT_FLAG_MAP: Record<ContentFlag, { value: string; label: string }> = {
  cruel: { value: "CRUEL", label: "残酷描写有り" },
  violent: { value: "VIOLENT", label: "暴力描写有り" },
  sexual: { value: "SEXUAL", label: "性描写有り" },
};

/** Date presets accepted by the public search page. */
export const DATE_PRESETS = ["1days", "7days", "1months", "6months", "1years"] as const;
export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  "1days": "Within 1 day",
  "7days": "Within 1 week",
  "1months": "Within 1 month",
  "6months": "Within 6 months",
  "1years": "Within 1 year",
};

/** Character-count presets offered by Kakuyomu's search form. */
export const LENGTH_PRESETS = [
  { range: "-20000", label: "短編（2万文字以下）" },
  { range: "20000-100000", label: "中編（2万〜10万文字）" },
  { range: "100000-", label: "長編（10万文字以上）" },
  { range: "500000-", label: "大長編（50万文字以上）" },
] as const;

/** Review-point presets offered by Kakuyomu's search form. */
export const REVIEW_POINT_PRESETS = ["-9", "10-", "100-", "1000-"] as const;

/** Work IDs are numeric internal IDs, e.g. 11054822665627794982. */
export const WORK_ID_RE = /^\d{1,25}$/;
export const EPISODE_ID_RE = /^\d{1,25}$/;

export function normalizeWorkId(input: string): string {
  const raw = input.trim();
  const fromUrl = raw.match(/\/works\/(\d{1,25})(?:[/?#]|$)/);
  const id = fromUrl ? fromUrl[1] : raw;
  if (!WORK_ID_RE.test(id)) {
    throw new Error(
      `Invalid Kakuyomu work ID "${input}". Expected a numeric work ID (e.g. "11054822665627794982") or a URL like "https://kakuyomu.jp/works/11054822665627794982".`,
    );
  }
  return id;
}

export function normalizeEpisodeId(input: string): string {
  const raw = input.trim();
  const fromUrl = raw.match(/\/episodes\/(\d{1,25})(?:[/?#]|$)/);
  const id = fromUrl ? fromUrl[1] : raw;
  if (!EPISODE_ID_RE.test(id)) {
    throw new Error(
      `Invalid Kakuyomu episode ID "${input}". Expected a numeric episode ID (e.g. "11054822665627856929") or a URL like "https://kakuyomu.jp/works/.../episodes/...".`,
    );
  }
  return id;
}

export function workUrl(workId: string): string {
  return `${SITE_BASE}/works/${workId}`;
}

export function episodeUrl(workId: string, episodeId: string): string {
  return `${SITE_BASE}/works/${workId}/episodes/${episodeId}`;
}

export function rankingUrl(target: string, period: RankingPeriod, variation: RankingVariation, page?: number): string {
  const url = new URL(`${SITE_BASE}/rankings/${target}/${period}`);
  if (variation !== "long") url.searchParams.set("work_variation", variation);
  if (page && page > 1) url.searchParams.set("page", String(page));
  return url.toString();
}
