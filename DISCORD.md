# Doritillion as a Discord Activity

The party page runs inside Discord as an Activity. Everyone who joins the Activity in a voice channel lands in
the same lobby automatically, with their Discord name. Discord's own voice replaces the built-in voice chat.

## How it avoids CORS and the Activity sandbox

An Activity runs in an iframe on `https://<app id>.discordsays.com` and may only talk to that address.
Every other address (the Render server, GitHub Pages, Google Fonts) is blocked, so:

- The page reaches the server through Discord's proxy: `wss://<app id>.discordsays.com/.proxy/server/ws`
  and `https://<app id>.discordsays.com/.proxy/server/token`. Discord forwards these to the Render server
  (the URL mapping below), so the browser only ever sees its own origin and CORS never comes into play.
- The server also answers CORS requests from `*.discordsays.com`, so a direct call would work too.
- The Press Start 2P font is hosted in `font/` instead of Google Fonts, and the Discord SDK is bundled in
  `vendor/discord-sdk.js` (Embedded App SDK 2.5.0) instead of loaded from a CDN.
- WebRTC voice (the built-in mic button) is hidden inside Discord: it needs outside STUN servers.
- Sign-in uses the OAuth code flow. The page asks Discord for a code (`identify` scope), the server trades it
  for a token with the app secret (`POST /token`), and the page authenticates with it. If any step fails the
  player joins as "Guest ###" instead.

## Set it up

1. Create an application at https://discord.com/developers/applications and open **Activities** > **Settings**:
   enable Activities. Under **URL Mappings** add (Discord strips the prefix before forwarding):
   | Prefix | Target |
   |---|---|
   | `/` | `qhibi.github.io/doritillion-` |
   | `/server` | `doritillion-server.onrender.com` |
2. Put the **Application ID** into `discord-config.js` (`DISCORD_CLIENT_ID`) and push it.
3. On Render, add the environment variables `DISCORD_CLIENT_ID` (same id) and `DISCORD_CLIENT_SECRET`
   (OAuth2 > Client Secret), then redeploy. The secret must only ever live there.
4. Under **OAuth2** nothing else is needed (no redirect is used). Add yourself as a tester of the app.
5. Join a voice channel, click the rocket (Activities) icon and start Doritillion. For local testing use
   `cloudflared tunnel --url http://localhost:8000` and set that address as the `/` mapping.

The Render free plan sleeps after a while: the first player may wait up to a minute while it wakes.

## Profile (name and avatar)

Inside the Activity the lobby has a PROFILE box. "Custom Name" (off by default) enables a name box, otherwise the
player's Discord display name is used. "Discord Avatar" (off by default) shows their Discord picture in a square box
of a colour they choose with the built-in colour wheel, instead of a character. Avatars are loaded from
`https://cdn.discordapp.com/avatars/...`, which Discord Activities allow by default. If your app's CSP blocks it,
add a URL mapping `/discord-cdn` → `cdn.discordapp.com` and tell me, so the page can use the proxy path.

## Logging in on the website, and the leaderboard

The party page has **LOG IN WITH DISCORD** and a **LEADERBOARD** (most wins, most games played, most games as Nijika).
Guests can still play; only logged-in players are counted, and only for games that started with 2 or more players.

One-time setup (full details in the server repo README, "Accounts and leaderboard"):

1. Make a free [Turso](https://turso.tech) database and put its URL and token in Render as `TURSO_URL` and `TURSO_TOKEN`
   (Render's free disk is wiped on every restart, so it cannot hold the leaderboard).
2. In the Discord Developer Portal > your app > OAuth2 > Redirects, add
   `https://doritillion-server.onrender.com/auth/callback`.
3. Redeploy the server on Render.

The browser keeps only a random session token (valid 90 days, log out ends it). Only your Discord id, display name and
avatar are stored. The Activity signs you in automatically, so its games count for the same account.
