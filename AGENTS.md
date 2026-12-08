# kakuyomu-mcp — agent notes

Unofficial stdio MCP server for Kakuyomu (カクヨム): search novels, work details, episode lists, episode text, rankings. Single package, ESM TypeScript (strict, NodeNext), Node >= 18. No account/API key. Not published to npm — installed via `github:shumiq/kakuyomu-mcp`, so `prepare` (`npm run build`) must keep working on a fresh install.

## Commands

```sh
npm install
npm run build        # tsc -> dist/ (gitignored, but is `main`/`bin` and the published payload)
npm run typecheck    # tsc --noEmit; there is no lint/format config — don't invent one
npm test             # build + `node --test test/unit.test.mjs` (offline, mocked fetch)
npm run test:live    # build + stdio end-to-end against the real kakuyomu.jp (network; not the default check)
npm start            # node dist/index.js — a stdio MCP server, not HTTP; it blocks waiting on stdin
```

- Tests import from `dist/*.js`, not `src/`: rebuild before running a single test, or you test stale code. Single test: `npm run build && node --test --test-name-pattern="name" test/unit.test.mjs`.
- `opencode.json` runs the local build (`node dist/index.js`), so rebuild before exercising tools through OpenCode.
- No dev server/watch mode, no CI workflows in this repo.

## Layout (read in this order)

- `src/index.ts` — entrypoint: creates `McpServer`, server instructions, registers tools + the `kakuyomu://genres` resource, stdio transport.
- `src/tools.ts` — zod tool schemas and result shaping. The server has no LLM: `outputLanguage` only adds a `translation` instruction field for the client model to translate Japanese payloads. Do not add translation/API calls here.
- `src/scraper.ts` — orchestration: builds search/ranking URLs, fetches pages, maps SSR state to normalized results, and parses episode pages with cheerio. `buildSearchUrl` and `parseEpisodePage` are exported for unit tests.
- `src/ssr.ts` — `__NEXT_DATA__` extraction and Apollo-cache traversal (`ROOT_QUERY` connections, `Work`, `TableOfContentsChapter`, `Chapter`, `Episode` refs).
- `src/normalize.ts` — raw Apollo `Work` -> normalized novel shape (author ref resolution, genre table, UTC -> JST).
- `src/http.ts` — `HttpClient`: honest UA, timeout, one retry, TTL cache. Inject fakes via `new HttpClient({ fetchFn })` in tests.
- `src/constants.ts` — static site tables (genres, statuses, orders, ranking targets/periods/variations, content flags, presets); treat as source of truth over the README.

## Site quirks (verified against kakuyomu.jp; don't "fix" blindly)

- Relative imports need `.js` extensions (NodeNext), even for `.ts` files.
- Kakuyomu has **no public API**. Search, ranking and work pages embed `<script id="__NEXT_DATA__" type="application/json">`; the useful data is in `props.pageProps.__APOLLO_STATE__`.
- The Apollo state is **normalized and flat** (`"Work:<id>"`, `"Episode:<id>"`, `"UserAccount:<id>"`). GraphQL connections (`searchWorks(...)`, `rankedWorks(...)`) live **inside `ROOT_QUERY`**, not at the top level; `rootQueryValue` looks there.
- Work `author` is an Apollo `{__ref}` to a `UserAccount`; the display name is `activityName` (not `name`).
- Work TOC is `tableOfContentsV2` -> `TableOfContentsChapter` refs -> `episodeUnions` `Episode` refs. Chapter titles come from `Chapter:<id>`. Chapter-less and short works expose a `TableOfContentsChapter` with an **empty id** and no episodes — skip empty chapters and fall back to every `Episode:` entry in the state (that yields one pseudo-chapter).
- Work IDs and episode IDs are numeric strings (`^\\d{1,25}$`). `normalizeWorkId` / `normalizeEpisodeId` accept plain IDs and full URLs.
- Episode pages are classic HTML: body `.widget-episodeBody`, title `.widget-episodeTitle`, chapter heading `.chapterTitle levelN`, work title `#contentMain-header-workTitle`, author `#contentMain-header-author`, neighbors via `link[rel=prev]` / `link[rel=next]`. Ruby (`rt`/`rp`) and scripts are stripped; `<p class="blank"><br></p>` is an intentional blank line.
- Search: 20 works/page; total count and `hasNextPage` come from the `searchWorks` connection's `totalCount` and `pageInfo`. Ranking: 100 works/page via `rankedWorks` + `?page=N` (turns into an `after` cursor server-side).
- Search URL params: `q`, `ex_q`, `genre_name` (comma-separated GraphQL enum codes such as `FANTASY,LOVE_STORY`), `serial_status` (`RUNNING`/`COMPLETED`), `order` (`WEEKLY_RANKING`, `POPULAR`, `PUBLISHED_AT`, `LAST_EPISODE_PUBLISHED_AT`; omit for newest), `total_character_count_range=custom|_min|_max`, `total_review_point_range=custom|_min|_max`, `published_date_range` / `last_episode_published_date_range` (`custom|_start|_end` or presets `1days|7days|1months|6months|1years`), `inclusion_conditions` / `exclusion_conditions` (`CRUEL`, `VIOLENT`, `SEXUAL`), `page`.
- Ranking URL: `/rankings/{all|<genre key>}/{daily|weekly|monthly|yearly|entire}?work_variation={long|short|all}`. Only the **current** ranking exists; there is no archived date selection.
- Genre codes/keys live in `constants.ts`; `MAHO` and `FAN_FICTION` exist for search but have no ranking page.
- Timestamps in Apollo are ISO UTC (`...Z`); tools emit JST with an explicit `+09:00` (`toJstIso`).

## HTTP / config

- Env (read in `HttpClient` constructor): `KAKUYOMU_USER_AGENT`, `KAKUYOMU_TIMEOUT_MS` (default 30000), `KAKUYOMU_CACHE_TTL_MS` (default 300000, `0` disables; cache capped at 200 entries).
- One retry on network errors/5xx only; 404s throw immediately with `status` (and body) preserved for callers.
- Keep the identifying User-Agent; caching matters because there is no API and pages are heavy (~300 KB).

## Scope constraints

- Novel-focused only, per README: no user/author/comment tools, no auth. All Kakuyomu content stays Japanese in results; translation is presentation-time via the client.
- Version `0.1.0` is duplicated in `package.json`, `PACKAGE_VERSION` in `src/index.ts`, and the default UA in `src/http.ts` — bump all three together.
- Preserve the unofficial/not-affiliated disclaimer in `README.md`; the MIT license covers this code only, not Kakuyomu content.
