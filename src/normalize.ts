import { genreByCode, workUrl } from "./constants.js";
import { isRef, resolveNode, type ApolloState, type RawUserAccount, type RawWork } from "./ssr.js";

export interface NormalizedAuthor {
  id?: string;
  /** Login/account name (e.g. "syumizin5572"). */
  name?: string;
  /** Display/activity name shown on the work (e.g. "趣味人"). */
  activityName?: string;
  screenName?: string;
  official?: boolean;
}

export interface NormalizedGenre {
  code: string;
  key: string;
  name: string;
  nameEn: string;
}

export interface NormalizedNovel {
  workId: string;
  url: string;
  title?: string;
  alternateTitle?: string;
  catchphrase?: string;
  introduction?: string;
  author?: NormalizedAuthor;
  genre?: NormalizedGenre;
  /** "ongoing" for RUNNING, "completed" for COMPLETED. */
  status?: "ongoing" | "completed";
  publishedAt?: string;
  lastEpisodePublishedAt?: string;
  episodeCount?: number;
  totalCharacterCount?: number;
  totalReviewPoint?: number;
  totalFollowers?: number;
  totalEpisodeCommentCount?: number;
  hasPublication?: boolean;
  publicationLabel?: string;
  contentFlags?: { cruel: boolean; violent: boolean; sexual: boolean };
  tags?: string[];
}

/**
 * Kakuyomu timestamps are ISO UTC (e.g. "2026-10-28T03:06:46Z"). The tools
 * present dates in JST with an explicit +09:00 offset, matching the site's
 * Japanese audience and the sibling syosetu-mcp convention.
 */
export function toJstIso(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, "+09:00").replace(/Z$/, "+09:00");
}

export function normalizeAuthor(apollo: ApolloState, raw: RawWork["author"]): NormalizedAuthor | undefined {
  const author = isRef(raw) ? resolveNode<RawUserAccount>(apollo, raw) : raw;
  if (!author) return undefined;
  const out: NormalizedAuthor = {};
  if (author.id) out.id = author.id;
  if (author.name) out.name = author.name;
  if (author.activityName) out.activityName = author.activityName;
  if (author.screenName) out.screenName = author.screenName;
  if (author.isOfficialUser !== undefined) out.official = author.isOfficialUser;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeWork(apollo: ApolloState, raw: RawWork): NormalizedNovel {
  const workId = raw.id;
  const out: NormalizedNovel = {
    workId,
    url: workUrl(workId),
  };

  if (raw.title) out.title = raw.title;
  if (raw.alternateTitle) out.alternateTitle = raw.alternateTitle;
  if (raw.catchphrase) out.catchphrase = raw.catchphrase;
  if (raw.introduction) out.introduction = raw.introduction;

  const author = normalizeAuthor(apollo, raw.author);
  if (author) out.author = author;

  if (raw.genre) {
    const genre = genreByCode.get(raw.genre);
    out.genre = genre
      ? { code: genre.code, key: genre.key, name: genre.name, nameEn: genre.nameEn }
      : { code: raw.genre, key: raw.genre.toLowerCase(), name: "", nameEn: "" };
  }

  if (raw.serialStatus === "RUNNING") out.status = "ongoing";
  else if (raw.serialStatus === "COMPLETED") out.status = "completed";

  const published = toJstIso(raw.publishedAt);
  if (published) out.publishedAt = published;
  const lastEpisode = toJstIso(raw.lastEpisodePublishedAt);
  if (lastEpisode) out.lastEpisodePublishedAt = lastEpisode;

  if (raw.publicEpisodeCount !== undefined) out.episodeCount = raw.publicEpisodeCount;
  if (raw.totalCharacterCount !== undefined) out.totalCharacterCount = raw.totalCharacterCount;
  if (raw.totalReviewPoint !== undefined) out.totalReviewPoint = raw.totalReviewPoint;
  if (raw.totalFollowers !== undefined) out.totalFollowers = raw.totalFollowers;
  if (raw.totalPublicEpisodeCommentCount !== undefined) out.totalEpisodeCommentCount = raw.totalPublicEpisodeCommentCount;
  if (raw.hasPublication !== undefined) out.hasPublication = raw.hasPublication;
  if (raw.publicationLabelName) out.publicationLabel = raw.publicationLabelName;

  if (raw.isCruel !== undefined || raw.isViolent !== undefined || raw.isSexual !== undefined) {
    out.contentFlags = {
      cruel: raw.isCruel === true,
      violent: raw.isViolent === true,
      sexual: raw.isSexual === true,
    };
  }

  if (Array.isArray(raw.tagLabels) && raw.tagLabels.length > 0) out.tags = raw.tagLabels;

  return out;
}
