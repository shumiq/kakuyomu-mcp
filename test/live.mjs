/**
 * Live end-to-end test: spawns the built server over stdio and calls every
 * tool against the real kakuyomu.jp. Run with `npm run test:live`.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "dist", "index.js")],
  cwd: root,
});
const client = new Client({ name: "kakuyomu-mcp-live-test", version: "0.1.0" });
await client.connect(transport);

function parse(result) {
  assert.ok(!result.isError, `tool error: ${result.content?.[0]?.text}`);
  return JSON.parse(result.content[0].text);
}
const ok = (name, extra = "") => console.log(`PASS ${name}${extra ? ` — ${extra}` : ""}`);

const tools = (await client.listTools()).tools.map((t) => t.name).sort();
assert.deepEqual(tools, ["get_chapter", "get_novel", "get_ranking", "list_genres", "search_novels"]);
ok("tools/list", tools.join(", "));

const resources = await client.listResources();
assert.ok(resources.resources.some((r) => r.uri === "kakuyomu://genres"), "genres resource missing");
ok("resources/list", resources.resources.map((r) => r.uri).join(", "));

// search_novels: keyword + genre + order
const search = parse(await client.callTool({
  name: "search_novels",
  arguments: { query: "異世界", genres: ["fantasy"], order: "weekly", limit: 5 },
}));
assert.equal(search.novels.length, 5);
assert.ok(search.total > 0);
for (const n of search.novels) {
  assert.match(n.workId, /^\d+$/);
  assert.equal(n.genre.code, "FANTASY");
  assert.ok(n.title);
  assert.match(n.publishedAt ?? "", /\+09:00$/);
}
ok("search_novels (query+genre+order)", `total=${search.total}, first=${search.novels[0].workId} "${search.novels[0].title.slice(0, 30)}…"`);

// search filters: completed + review points, newest
const completed = parse(await client.callTool({
  name: "search_novels",
  arguments: { serialStatus: "completed", minReviewPoints: 1000, limit: 3 },
}));
assert.equal(completed.novels.length, 3);
for (const n of completed.novels) {
  assert.equal(n.status, "completed");
  assert.ok(n.totalReviewPoint >= 1000);
}
ok("search_novels (completed + minReviewPoints)", `total=${completed.total}, first=${completed.novels[0].workId}`);

// get_ranking (daily, overall)
const ranking = parse(await client.callTool({
  name: "get_ranking",
  arguments: { period: "daily", limit: 3 },
}));
assert.equal(ranking.entries.length, 3);
assert.equal(ranking.entries[0].rank, 1);
assert.ok(ranking.entries[0].title);
ok("get_ranking daily", `#1=${ranking.entries[0].workId} pt=${ranking.entries[0].totalReviewPoint} "${ranking.entries[0].title.slice(0, 25)}…"`);

// get_ranking per genre + variation, spanning a page
const genreRanking = parse(await client.callTool({
  name: "get_ranking",
  arguments: { target: "fantasy", period: "weekly", variation: "short", limit: 2 },
}));
assert.equal(genreRanking.target, "fantasy");
assert.equal(genreRanking.entries.length, 2);
ok("get_ranking fantasy weekly short", `#1=${genreRanking.entries[0].workId}`);

// get_novel (episodes sliced)
const detail = parse(await client.callTool({
  name: "get_novel",
  arguments: { workId: search.novels[0].workId, episodeLimit: 3 },
}));
assert.equal(detail.novel.workId, search.novels[0].workId);
assert.ok(detail.novel.introduction?.length > 0, "synopsis expected");
assert.equal(detail.episodes.length, 3);
assert.equal(detail.episodes[0].number, 1);
assert.match(detail.episodes[0].publishedAt ?? "", /\+09:00$/);
ok("get_novel", `"${detail.novel.title.slice(0, 30)}…" episodes=${detail.episodeCount}, ep1="${detail.episodes[0].title}" updated=${detail.episodes[0].publishedAt}`);

// get_chapter episode 1 (resolved by number through the work page)
const chapter = parse(await client.callTool({
  name: "get_chapter",
  arguments: { workId: search.novels[0].workId, episode: 1 },
}));
assert.ok(chapter.content.length > 200, `chapter text too short (${chapter.content.length})`);
assert.ok(!chapter.content.includes("<p"), "chapter text must be plain text, not HTML");
assert.equal(chapter.episodeNumber, 1);
assert.equal(chapter.episodeId, detail.episodes[0].id);
ok("get_chapter serial ep1", `chars=${chapter.characterCount}, title="${chapter.title}"`);
console.log("  preview:", chapter.content.split("\n").filter(Boolean)[0].slice(0, 80));

// get_chapter by episodeId + html format
const chapterHtml = parse(await client.callTool({
  name: "get_chapter",
  arguments: { workId: search.novels[0].workId, episodeId: detail.episodes[0].id, format: "html" },
}));
assert.equal(chapterHtml.format, "html");
assert.match(chapterHtml.content, /<p/);
ok("get_chapter episodeId + html", `htmlChars=${chapterHtml.content.length}`);

// short work: ranking "short" -> one-episode work
const shortNcode = genreRanking.entries[0].workId;
const shortDetail = parse(await client.callTool({
  name: "get_novel",
  arguments: { workId: shortNcode },
}));
assert.equal(shortDetail.isShortStory, true);
assert.equal(shortDetail.episodeCount, 1);
const shortChapter = parse(await client.callTool({
  name: "get_chapter",
  arguments: { workId: shortNcode, episode: 1 },
}));
assert.ok(shortChapter.content.length > 100, "short work text too short");
ok("short work", `${shortNcode} chars=${shortChapter.characterCount}`);

// list_genres
const genres = parse(await client.callTool({ name: "list_genres", arguments: {} }));
assert.equal(genres.genres.length, 14);
assert.equal(genres.rankingPeriods.length, 5);
ok("list_genres", `${genres.genres.length} genres, ${genres.searchOrders.length} orders`);

// outputLanguage -> translation instruction for presenting in the user's language
const translated = parse(await client.callTool({
  name: "search_novels",
  arguments: { limit: 1, outputLanguage: "en" },
}));
assert.equal(translated.translation?.targetLanguage, "en");
assert.equal(translated.translation?.sourceLanguage, "ja");
assert.match(translated.translation?.instruction ?? "", /translated into en/);
const untranslated = parse(await client.callTool({
  name: "search_novels",
  arguments: { limit: 1, outputLanguage: "ja" },
}));
assert.equal(untranslated.translation, undefined);
ok("outputLanguage translation instruction", "en adds translation block, ja omits it");

// invalid work ID is a clean tool error, not a crash
const bad = await client.callTool({ name: "get_novel", arguments: { workId: "not-a-work" } });
assert.equal(bad.isError, true);
assert.match(bad.content[0].text, /Invalid Kakuyomu work ID/);
ok("invalid work ID -> tool error");

await client.close();
console.log("\nAll live checks passed.");
