# @danmaku-anywhere/backend-sdk

Client for the Danmaku Anywhere backend, used by the browser extension.

## Exports

- **`.`**: errors and `configureApiStore`, which sets the base URL and the headers sent with each request
- **`./ddp`**: the DanDanPlay proxy, or a user's own DanDanPlay-compatible server
- **`./genAi`**: title extraction
- **`./files`**, **`./backup`**: file upload and backup

## Releasing

Bump `version` in `package.json`, merge to `master`, then run the Release SDK workflow. It publishes the version if npm does not have it yet.
