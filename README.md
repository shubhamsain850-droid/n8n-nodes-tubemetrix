# n8n-nodes-tubemetrix

n8n community node for [TubeMetrix](https://tubemetrix.net) — YouTube comments, Community Post comments, live chat replays (Super Chats, Memberships & Jewels), transcripts, stream earnings audits and channel latest videos/streams monitoring, billed in prepaid Points that never expire (1 credit = 100 points, charged by data returned, minimum 10 points per call). No YouTube Data API v3 key needed.

## Install

In n8n: **Settings → Community Nodes → Install** → enter `n8n-nodes-tubemetrix`.

Self-hosted CLI: `npm install n8n-nodes-tubemetrix` in your n8n custom extensions folder, then restart n8n.

> Works today without this node too: ready-made HTTP Request workflow templates are at https://tubemetrix.net/n8n

## Credentials

Create an API key at https://tubemetrix.net/api (sign in with Google; creating a key requires a minimum balance of **10,000 prepaid Points**. Note: the ₹49 pack is 1,000 points, so it does not by itself reach the 10,000-point API-key gate; choose a pack or top up to at least 10,000 points before creating a key). Paste the `tmx_live_...` key into the **TubeMetrix API** credential. The credential test calls `GET /api/v1/me` (free).

## Operations & pricing

| Operation | Endpoint | Cost |
|---|---|---|
| Get Video / Shorts Comments | `POST /api/v1/comments` | 1 point per 10 comments, min 10 (nested replies) |
| Get Community Post Comments | `POST /api/v1/community-comments` | 1 point per 10 comments, min 10 |
| Get Live Chat Replay | `POST /api/v1/live-chat` | 1 point per 30 messages, min 10 |
| Get Transcript | `POST /api/v1/transcript` | 1 point per 150 words, min 10, no captions = 0 |
| Get Stream Earnings | `POST /api/v1/stream-earnings` | 100 points / stream audit |
| Get Channel Latest Videos | `POST /api/v1/channel-latest` | Flat 10 points / check, empty/error = 0 |
| Get Points Balance | `GET /api/v1/me` | Free |

Empty results and errors cost **0 points**. Points packs start at ₹49 = 1,000 points (API/MCP/n8n key creation needs a 10,000-point balance). Rate limit: 10 requests/min per key. Large fetches paginate with `continuation_token` / `has_more`. Every request sends an `Idempotency-Key` so retries cannot double-charge. Output can be the full response as one item, or one item per comment/message/segment row for Sheets/DB nodes.

## Example workflow: comments to Google Sheets

1. Add a **Manual Trigger** (or a Schedule Trigger for a daily run).
2. Add the **TubeMetrix** node, select **Get Video / Shorts Comments**, paste the YouTube video URL, set **Output** to **One Item per Row**, and attach your TubeMetrix API credential.
3. Add a **Google Sheets** node (Append Row) and map the comment fields (author, text, likes, published time) to your sheet columns. Each row also carries `_points_deducted` and `_points_remaining` so you can track spend.
4. Run once to test. A video with 500 comments costs 50 points; an empty or failed fetch costs 0 points.

## Example workflow: channel monitoring

1. Add a **Schedule Trigger** (e.g. every 6 hours — each check is a flat 10 points, so 40 points/day).
2. Add the **TubeMetrix** node, select **Channel → Get Latest Videos**, enter the channel `@handle`, URL or UC channel ID, and set **Output** to **One Item per Row** (or keep the full response for the ready-made `summary.latest_video_id`).
3. Compare the latest video ID with the one you saw last run (e.g. workflow static data or a sheet). Only when it changes, fetch that video's comments/live chat and send your report — no new upload means no report charge.

More ready-made templates:

- Channel monitor → new video/stream → Telegram report
- Stream ends → Super Chat earnings summary → Telegram
- Daily comment digest → AI summary → email
- Giveaway comments → deduplicated entrant list

TubeMetrix is available as a website tool, REST API, hosted MCP server for AI assistants (ChatGPT/Claude/Cursor), and this n8n node. Templates: https://tubemetrix.net/n8n · API docs: https://tubemetrix.net/api · MCP for AI: https://tubemetrix.net/mcp

## Support

Email: support@tubemetrix.net · Issues: https://github.com/shubhamsain850-droid/n8n-nodes-tubemetrix/issues

## License

MIT — see [LICENSE](LICENSE).
