# kakuyomu-mcp

> **⚠️ UNOFFICIAL PROJECT — NOT AFFILIATED WITH KAKUYOMU**
>
> This is an **unofficial, community-made** tool. It is **not** affiliated with, endorsed by, sponsored by, or connected in any way to Kakuyomu (カクヨム), its operator KADOKAWA Corporation, or any novel author.
>
> "Kakuyomu", "カクヨム" and related names/logos are trademarks of their respective owners. Novel titles, stories and episode text belong to their respective authors — the MIT license below covers **this code only** and grants no rights to Kakuyomu content. Use at your own responsibility and in compliance with Kakuyomu's terms.

MCP server for [Kakuyomu (カクヨム)](https://kakuyomu.jp/) — search novels, read details and episode lists, read episode text, and browse rankings. Purely novel-focused: no user/author/comment tools. No account or API key needed.

## How it reads Kakuyomu

Kakuyomu has **no public API**. Everything comes from its public, server-rendered pages:

- **Search, ranking and work pages** are Next.js pages that embed a `__NEXT_DATA__` payload. This server reads the Apollo cache inside it (`searchWorks(...)`, `rankedWorks(...)`, `Work`, `TableOfContentsChapter`, `Episode`, `UserAccount`), which is the same data the site renders.
- **Episode pages** are classic Hatena-style HTML and are parsed with cheerio.

Responses are cached in memory (5 minutes by default) and requests carry an honest User-Agent. Scraping selectors are inherently fragile: if Kakuyomu redesigns, a tool returns a clear error instead of a crash.

## Install

### Option A — npx straight from GitHub (no install step)

```sh
npx -y github:shumiq/kakuyomu-mcp
```

The first run downloads the repo and builds it (`prepare` → `npm run build`); later runs use the npx cache.

### Option B — global install from GitHub

```sh
npm install -g github:shumiq/kakuyomu-mcp
kakuyomu-mcp
```

### Option C — clone and build locally

```sh
git clone https://github.com/shumiq/kakuyomu-mcp.git
cd kakuyomu-mcp
npm install
npm run build
node dist/index.js
```

## Configure your client

### OpenCode (`opencode.json`)

```jsonc
{
  "mcp": {
    "servers": {
      "kakuyomu": {
        "type": "local",
        "command": ["npx", "-y", "github:shumiq/kakuyomu-mcp"]
      }
    }
  }
}
```

This repository's own `opencode.json` points at the local build (`node dist/index.js`) so contributors who cloned the repo can run it without any download step; everyone else should use the `npx github:` form above.

### Claude Desktop / Claude Code / other stdio clients

```json
{
  "mcpServers": {
    "kakuyomu": {
      "command": "npx",
      "args": ["-y", "github:shumiq/kakuyomu-mcp"]
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `search_novels` | Search via the public search page: keywords (`query`) and excluded keywords (`excludeQuery`), genres (`genres`), serial status (`running`/`completed`), sort order (`weekly`, `popular`, `published`, `updated`), character-count and review-point ranges, publication/update date presets or explicit ranges, content warnings to include/exclude, and paging (`page`, `limit` — extra pages are fetched if needed). Returns metadata only. |
| `get_novel` | Full metadata for one work (synopsis, catchphrase, author, genre, status, episode/character counts, review points, followers, tags, content flags, publication label, dates) plus its complete chapter/episode list parsed from the work page. Episode numbers can be passed to `get_chapter`. Short one-episode works return a single episode. |
| `get_chapter` | One episode's full text from its public episode page. Accepts an `episodeId` (from `get_novel`) or an episode `episode` number (the work page is read to resolve it). Plain text by default — one paragraph per line, ruby/furigana stripped, blank lines preserved — or `html` / `both`. Also returns the chapter heading, previous/next episode IDs and the work title. |
| `get_ranking` | Current daily/weekly/monthly/yearly/all-time rankings, overall (`all`) or per genre, for `long`, `short` or `all` works. 100 entries per page; `limit` can span pages. Kakuyomu only publishes the **current** ranking — there is no dated archive. |
| `list_genres` | Reference tables: genres (keys, Japanese names, ranking availability), sort orders, serial statuses, ranking periods/variations, content warnings, date/length/review-point presets. Also available as the `kakuyomu://genres` resource. |

Example prompts:

- "Search Kakuyomu for 異世界 fantasy novels updated this week, sorted by weekly ranking."
- "Show me the episode list of work 11054822665627794982" / "Read episode 1"
- "What's #1 on today's Kakuyomu daily ranking? Translate the titles to English."
- "List completed romance novels with at least 1000 review points."

## Language / translation

All Kakuyomu content is Japanese. This server has no LLM of its own, so:

- Tool results always contain the **original Japanese** (faithful and searchable).
- Pass `outputLanguage` (e.g. `"en"`, `"id"`, `"zh-CN"`) to any content tool and the result includes a `translation` instruction telling the client model to present titles, synopses, tags, episode titles and chapter text translated into that language, keeping work IDs, episode IDs, URLs, numbers and dates unchanged (original title included once for findability).
- Even without `outputLanguage`, the server instructions ask clients to present results in the user's language by default.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `KAKUYOMU_USER_AGENT` | `kakuyomu-mcp/0.1.0 (+https://github.com/shumiq/kakuyomu-mcp)` | User-Agent sent to Kakuyomu |
| `KAKUYOMU_TIMEOUT_MS` | `30000` | Per-request timeout |
| `KAKUYOMU_CACHE_TTL_MS` | `300000` | In-memory cache TTL (`0` disables). |

## Development

```sh
npm install
npm run build     # tsc -> dist/
npm run typecheck # tsc --noEmit
npm test          # unit tests (offline, mocked fetch)
npm run test:live # end-to-end over stdio against the real Kakuyomu site
npm pack          # alternative distributable tarball: npx -y ./kakuyomu-mcp-*.tgz
```

## Notes & attribution

- Reads public server-rendered pages: `__NEXT_DATA__`/Apollo state on search, ranking and work pages; classic HTML on episode pages. There is no official Kakuyomu API.
- Work IDs and episode IDs are numeric; both plain IDs and `https://kakuyomu.jp/...` URLs are accepted.
- Dates are returned with an explicit JST offset (`+09:00`).
- Ranking pages hold 100 works; work pages embed the full episode list, including large works.
- **UNOFFICIAL:** This project is not affiliated with, endorsed by, or sponsored by KADOKAWA Corporation / Kakuyomu or any author. Novel content belongs to its authors; please respect Kakuyomu's terms when reusing text.

## License

MIT — see [LICENSE](LICENSE).
