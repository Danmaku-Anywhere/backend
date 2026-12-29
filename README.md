# Danmaku Anywhere backend

Cloudflare Worker for [Danmaku Anywhere](https://github.com/Danmaku-Anywhere/danmaku-anywhere): DDP proxy, auth, LLM features and the manifest catalog, on Hono with D1.

Run `pnpm install` and `pnpm dev` for a local server; the other scripts are in `package.json`.

Staging (api.danmaku-staging.weeblify.app) deploys from `master` through Cloudflare Workers Builds. Production (api.danmaku.weeblify.app) is deployed by hand.

Some networks block the main hostname, so each environment also answers on a second one: `danmaku-api.weeblify.app` in production and `danmaku-api-staging.weeblify.app` on staging. Production answers under `danmaku.weeblify.app/api/` as well. Clients should prefer them in that order after the main one. Sign-in emails always link to the main hostname.
