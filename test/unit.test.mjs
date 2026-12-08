import assert from "node:assert/strict";
import test from "node:test";
import { HttpClient } from "../dist/http.js";
import { normalizeWorkId, normalizeEpisodeId, genreByKey } from "../dist/constants.js";
import { toJstIso, normalizeWork } from "../dist/normalize.js";
import { buildSearchUrl, parseEpisodePage, getNovel, searchNovels, getRanking } from "../dist/scraper.js";
import { extractSearchState, extractWorkState, extractRankingState } from "../dist/ssr.js";

function nextHtml(apollo) {
  const data = { props: { pageProps: { __APOLLO_STATE__: apollo } } };
  return `<!doctype html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`;
}

function mockClient(handler) {
  const fetchFn = async (url) => {
    const body = handler(String(url));
    return new Response(typeof body === "string" ? body : nextHtml(body), {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  };
  return new HttpClient({ fetchFn });
}

const WORK = {
  __typename: "Work",
  id: "12345678901234567890",
  title: "テスト作品",
  introduction: "あらすじ",
  catchphrase: "キャッチ",
  genre: "FANTASY",
  serialStatus: "RUNNING",
  publishedAt: "2026-10-28T03:06:46Z",
  lastEpisodePublishedAt: "2026-12-08T03:06:20Z",
  publicEpisodeCount: 2,
  totalCharacterCount: 12345,
  totalReviewPoint: 999,
  totalFollowers: 42,
  totalPublicEpisodeCommentCount: 7,
  author: { __ref: "UserAccount:u1" },
  tagLabels: ["タグ1", "タグ2"],
  isCruel: false,
  isViolent: true,
  isSexual: false,
};

const AUTHOR = {
  __typename: "UserAccount",
  id: "u1",
  name: "login_name",
  activityName: "作者名",
  screenName: "@login_name",
  isOfficialUser: false,
};

test("toJstIso converts UTC to explicit JST", () => {
  assert.equal(toJstIso("2026-10-28T03:06:46Z"), "2026-10-28T12:06:46+09:00");
  assert.equal(toJstIso("2026-10-28T03:06:46.000Z"), "2026-10-28T12:06:46+09:00");
  assert.equal(toJstIso(undefined), undefined);
});

test("normalizeWork resolves the author ref and maps metadata", () => {
  const apollo = { "Work:12345678901234567890": WORK, "UserAccount:u1": AUTHOR };
  const novel = normalizeWork(apollo, WORK);
  assert.equal(novel.workId, "12345678901234567890");
  assert.equal(novel.url, "https://kakuyomu.jp/works/12345678901234567890");
  assert.equal(novel.title, "テスト作品");
  assert.equal(novel.author.activityName, "作者名");
  assert.equal(novel.author.name, "login_name");
  assert.equal(novel.genre.code, "FANTASY");
  assert.equal(novel.genre.nameEn, "Otherworld Fantasy");
  assert.equal(novel.status, "ongoing");
  assert.equal(novel.publishedAt, "2026-10-28T12:06:46+09:00");
  assert.equal(novel.episodeCount, 2);
  assert.equal(novel.totalFollowers, 42);
  assert.deepEqual(novel.tags, ["タグ1", "タグ2"]);
  assert.deepEqual(novel.contentFlags, { cruel: false, violent: true, sexual: false });
});

test("work and episode ID validation accepts IDs and URLs", () => {
  assert.equal(normalizeWorkId(" 11054822665627794982 "), "11054822665627794982");
  assert.equal(
    normalizeWorkId("https://kakuyomu.jp/works/11054822665627794982/episodes/11054822665627856929"),
    "11054822665627794982",
  );
  assert.equal(normalizeEpisodeId("https://kakuyomu.jp/works/1/episodes/11054822665627856929"), "11054822665627856929");
  assert.throws(() => normalizeWorkId("not-a-work"), /Invalid Kakuyomu work ID/);
  assert.throws(() => normalizeEpisodeId("not-an-episode"), /Invalid Kakuyomu episode ID/);
});

test("buildSearchUrl encodes every supported filter", () => {
  const url = new URL(
    buildSearchUrl({
      query: "異世界",
      excludeQuery: "なろう",
      genres: ["fantasy", "love_story"],
      serialStatus: "completed",
      order: "updated",
      minCharacters: 20000,
      maxCharacters: 100000,
      minReviewPoints: 100,
      maxReviewPoints: 1000,
      publishedWithin: "7days",
      updatedStart: "2026-01-01",
      updatedEnd: "2026-02-01",
      includeFlags: ["violent"],
      excludeFlags: ["sexual"],
      page: 2,
    }),
  );
  assert.equal(url.pathname, "/search");
  assert.equal(url.searchParams.get("q"), "異世界");
  assert.equal(url.searchParams.get("ex_q"), "なろう");
  assert.equal(url.searchParams.get("genre_name"), "FANTASY,LOVE_STORY");
  assert.equal(url.searchParams.get("serial_status"), "COMPLETED");
  assert.equal(url.searchParams.get("order"), "LAST_EPISODE_PUBLISHED_AT");
  assert.equal(url.searchParams.get("total_character_count_range"), "custom");
  assert.equal(url.searchParams.get("total_character_count_min"), "20000");
  assert.equal(url.searchParams.get("total_character_count_max"), "100000");
  assert.equal(url.searchParams.get("total_review_point_min"), "100");
  assert.equal(url.searchParams.get("published_date_range"), "7days");
  assert.equal(url.searchParams.get("last_episode_published_date_range"), "custom");
  assert.equal(url.searchParams.get("last_episode_published_date_start"), "2026-01-01");
  assert.equal(url.searchParams.get("last_episode_published_date_end"), "2026-02-01");
  assert.equal(url.searchParams.get("inclusion_conditions"), "VIOLENT");
  assert.equal(url.searchParams.get("exclusion_conditions"), "SEXUAL");
  assert.equal(url.searchParams.get("page"), "2");
});

test("buildSearchUrl rejects unknown genres and invalid dates", () => {
  assert.throws(() => buildSearchUrl({ genres: ["nope"] }), /Unknown Kakuyomu genre/);
  assert.throws(() => buildSearchUrl({ publishedStart: "2026-02-30" }), /not a valid calendar date/);
  assert.throws(() => buildSearchUrl({ updatedEnd: "12/08/2026" }), /ISO date/);
});

test("extractSearchState reads the Apollo connection", () => {
  const html = nextHtml({
    ROOT_QUERY: {
      'searchWorks({"first":20})': {
        nodes: [{ __ref: "Work:12345678901234567890" }],
        totalCount: 1,
        pageInfo: { hasNextPage: false },
      },
    },
    "Work:12345678901234567890": WORK,
    "UserAccount:u1": AUTHOR,
  });
  const state = extractSearchState(html);
  assert.equal(state.totalCount, 1);
  assert.equal(state.hasNextPage, false);
  assert.equal(state.works.length, 1);
  assert.equal(state.works[0].title, "テスト作品");
});

test("searchNovels pages until the requested limit is reached", async () => {
  const mk = (id) => ({ ...WORK, id, title: `作品${id}` });
  const page1 = nextHtml({
    ROOT_QUERY: {
      'searchWorks({"offset":0})': {
        nodes: [{ __ref: "Work:1" }],
        totalCount: 3,
        pageInfo: { hasNextPage: true },
      },
    },
    "Work:1": mk("1"),
    "UserAccount:u1": AUTHOR,
  });
  const page2 = nextHtml({
    ROOT_QUERY: {
      'searchWorks({"offset":20})': {
        nodes: [{ __ref: "Work:2" }, { __ref: "Work:3" }],
        totalCount: 3,
        pageInfo: { hasNextPage: false },
      },
    },
    "Work:2": mk("2"),
    "Work:3": mk("3"),
    "UserAccount:u1": AUTHOR,
  });
  const client = mockClient((url) => (new URL(url).searchParams.get("page") === "2" ? page2 : page1));
  const result = await searchNovels(client, { limit: 3 });
  assert.equal(result.total, 3);
  assert.equal(result.novels.length, 3);
  assert.deepEqual(result.novels.map((n) => n.workId), ["1", "2", "3"]);
  assert.equal(result.hasNextPage, false);
});

test("extractWorkState follows tableOfContentsV2 chapter refs", () => {
  const html = nextHtml({
    ROOT_QUERY: { 'work({"id":"12345678901234567890"})': { __ref: "Work:12345678901234567890" } },
    "Work:12345678901234567890": {
      ...WORK,
      tableOfContentsV2: [
        { __ref: "TableOfContentsChapter:ch1" },
        { __ref: "TableOfContentsChapter:ch2" },
      ],
    },
    "TableOfContentsChapter:ch1": {
      id: "ch1",
      episodeUnions: [{ __ref: "Episode:e1" }, { __ref: "Episode:e2" }],
    },
    "TableOfContentsChapter:ch2": {
      id: "ch2",
      episodeUnions: [{ __ref: "Episode:e3" }],
    },
    "Chapter:ch1": { id: "ch1", title: "第一章", level: 1 },
    "Chapter:ch2": { id: "ch2", title: "第二章", level: 1 },
    "Episode:e1": { id: "e1", title: "第一話", publishedAt: "2026-01-01T00:00:00Z" },
    "Episode:e2": { id: "e2", title: "第二話", publishedAt: "2026-01-02T00:00:00Z" },
    "Episode:e3": { id: "e3", title: "第三話", publishedAt: "2026-01-03T00:00:00Z" },
    "UserAccount:u1": AUTHOR,
  });
  const state = extractWorkState(html, "12345678901234567890");
  assert.equal(state.episodes.length, 3);
  assert.deepEqual(state.chapters.map((c) => [c.title, c.episodeIds.length]), [
    ["第一章", 2],
    ["第二章", 1],
  ]);
});

test("extractWorkState falls back to Episode entries for short works", () => {
  const html = nextHtml({
    "Work:12345678901234567890": {
      ...WORK,
      publicEpisodeCount: 1,
      tableOfContentsV2: [{ __ref: "TableOfContentsChapter:" }],
    },
    "TableOfContentsChapter:": { id: "", episodeUnions: [] },
    "Episode:e1": { id: "e1", title: "短編", publishedAt: "2026-01-01T00:00:00Z" },
    "UserAccount:u1": AUTHOR,
  });
  const state = extractWorkState(html, "12345678901234567890");
  assert.equal(state.episodes.length, 1);
  assert.equal(state.episodes[0].id, "e1");
  assert.equal(state.chapters.length, 1);
});

test("getNovel numbers episodes and attaches chapter headings", async () => {
  const html = nextHtml({
    "Work:12345678901234567890": {
      ...WORK,
      tableOfContentsV2: [{ __ref: "TableOfContentsChapter:ch1" }, { __ref: "TableOfContentsChapter:ch2" }],
    },
    "TableOfContentsChapter:ch1": { id: "ch1", episodeUnions: [{ __ref: "Episode:e1" }] },
    "TableOfContentsChapter:ch2": { id: "ch2", episodeUnions: [{ __ref: "Episode:e2" }] },
    "Chapter:ch1": { id: "ch1", title: "第一章", level: 1 },
    "Chapter:ch2": { id: "ch2", title: "第二章", level: 1 },
    "Episode:e1": { id: "e1", title: "第一話", publishedAt: "2026-01-01T00:00:00Z" },
    "Episode:e2": { id: "e2", title: "第二話", publishedAt: "2026-01-02T00:00:00Z" },
    "UserAccount:u1": AUTHOR,
  });
  const client = mockClient(() => html);
  const detail = await getNovel(client, "12345678901234567890");
  assert.equal(detail.episodeCount, 2);
  assert.equal(detail.isShortStory, false);
  assert.deepEqual(detail.episodes.map((e) => [e.number, e.id, e.chapter]), [
    [1, "e1", "第一章"],
    [2, "e2", "第二章"],
  ]);
  assert.equal(detail.episodes[0].url, "https://kakuyomu.jp/works/12345678901234567890/episodes/e1");
  assert.deepEqual(detail.chapters, [
    { episodeCount: 1, title: "第一章", level: 1 },
    { episodeCount: 1, title: "第二章", level: 1 },
  ]);
});

test("extractRankingState reads the rankedWorks connection", () => {
  const html = nextHtml({
    ROOT_QUERY: {
      'rankedWorks({"first":100})': {
        nodes: [{ __ref: "Work:12345678901234567890" }],
        pageInfo: { hasNextPage: true },
      },
    },
    "Work:12345678901234567890": WORK,
    "UserAccount:u1": AUTHOR,
  });
  const state = extractRankingState(html);
  assert.equal(state.works.length, 1);
  assert.equal(state.hasNextPage, true);
});

test("getRanking numbers entries across pages", async () => {
  const mk = (id) => ({ ...WORK, id, title: `作品${id}` });
  const page1 = nextHtml({
    ROOT_QUERY: {
      'rankedWorks({"first":100})': {
        nodes: [{ __ref: "Work:1" }, { __ref: "Work:2" }],
        pageInfo: { hasNextPage: true },
      },
    },
    "Work:1": mk("1"),
    "Work:2": mk("2"),
    "UserAccount:u1": AUTHOR,
  });
  const page2 = nextHtml({
    ROOT_QUERY: {
      'rankedWorks({"after":"x"})': {
        nodes: [{ __ref: "Work:3" }],
        pageInfo: { hasNextPage: false },
      },
    },
    "Work:3": mk("3"),
    "UserAccount:u1": AUTHOR,
  });
  const client = mockClient((url) => (new URL(url).searchParams.get("page") === "2" ? page2 : page1));
  const result = await getRanking(client, { period: "daily", limit: 3 });
  assert.deepEqual(result.entries.map((e) => [e.rank, e.workId]), [
    [1, "1"],
    [2, "2"],
    [101, "3"],
  ]);
  assert.equal(result.page, 1);
  assert.equal(result.hasNextPage, false);
});

const EPISODE_HTML = `
<!doctype html><html><head>
  <link rel="prev" href="https://kakuyomu.jp/works/12345678901234567890/episodes/111" />
  <link rel="next" href="https://kakuyomu.jp/works/12345678901234567890/episodes/333" />
</head><body>
  <p id="contentMain-header-workTitle">テスト作品</p>
  <p id="contentMain-header-author">作者名</p>
  <p class="chapterTitle level2"><span>第二章　転機</span></p>
  <p class="widget-episodeTitle">第二話　出発</p>
  <div class="widget-episodeBody">
    <p id="p1">一行目<ruby>漢字<rt>かんじ</rt></ruby>です。</p>
    <p id="p2" class="blank"><br /></p>
    <p id="p3">二行目<br />三行目</p>
  </div>
</body></html>`;

test("parseEpisodePage extracts text, strips ruby, keeps blank lines and metadata", () => {
  const result = parseEpisodePage(EPISODE_HTML, {
    workId: "12345678901234567890",
    episodeId: "222",
    url: "https://kakuyomu.jp/works/12345678901234567890/episodes/222",
  });
  assert.ok(result);
  assert.equal(result.title, "第二話 出発");
  assert.equal(result.novelTitle, "テスト作品");
  assert.equal(result.author, "作者名");
  assert.equal(result.chapter, "第二章 転機");
  assert.equal(result.chapterLevel, 2);
  assert.equal(result.prevEpisodeId, "111");
  assert.equal(result.nextEpisodeId, "333");
  assert.equal(result.text, "一行目漢字です。\n\n二行目\n三行目");
});

test("parseEpisodePage returns undefined without an episode body", () => {
  assert.equal(
    parseEpisodePage("<p>not found</p>", {
      workId: "12345678901234567890",
      episodeId: "222",
    }),
    undefined,
  );
});

test("list of genres includes ranking flags", () => {
  assert.equal(genreByKey.get("fantasy").ranking, true);
  assert.equal(genreByKey.get("maho").ranking, false);
});
