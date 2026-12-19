# Operations

How to tell whether the shop is working, and how to trace a failure.

## Request IDs

Every response has an `X-Request-Id` header. On Vercel it is the `x-vercel-id` that Vercel adds to each request, so it also finds the request in Vercel's request log. Elsewhere, and for any value that does not look like one of Vercel's IDs, it is a random UUID; outside Vercel, the header a visitor sends is ignored.

When a page fails with a 5xx status, it ends with **Reference:** followed by this ID, and JSON replies carry it as `error.requestId`. Ask a shopper who reports a problem for this reference.

## Logs

The server writes one JSON line per event to the host's log (`console`), for example:

```json
{"level":"error","event":"Request failed.","requestId":"fra1::iad1::abcde-1702483823645-ab4a4e8e3d57","method":"GET","path":"/cart/","status":500,"ms":41,"error":{"name":"TypeError","at":"scripts/shop.mjs:612"}}
```

- `requestId` is on every line written while a request runs, including a background catalog refresh started by that request. Search Vercel's logs for the reference to see everything about one request.
- Every response with a 5xx status writes one `Request failed.` line: `error` for 500, `warn` for other 5xx statuses such as 503 when the database is down. Other statuses are left to the host's request log.
- `error` holds the error's name, its code and the place in the code where it was raised. Never its message.
- Lines never contain request bodies, cookies, query strings, email addresses, tokens, passwords or error messages, because messages can repeat what a shopper typed. `path` is the address without its query string, because links in emails carry codes there.

When the supplier's catalog arrives with products beyond the limits in the README's Catalog section, `Supplier products were left out.` gives their number and up to 20 product IDs. A refused update logs `Using last complete ReactBD catalog.` with the reason as `error.code`: `catalog_too_large` for a page over 1 MB, `catalog_limits` when more than 5% of products are beyond the limits, and `catalog_incomplete` for missing or inconsistent data.

Other events keep their earlier text as `event`, for example `Storage is unavailable.`, `A confirmation message was not sent.` and `Using last complete ReactBD catalog.`, so existing searches still work.

## Health check

`GET /api/health` (or `HEAD`) is public and is meant for an uptime monitor. It reads no session and sets no cookie, and the per-visitor request limit applies.

```json
{"status":"ok","database":{"status":"ok","storage":"postgres"},"catalog":{"source":"supplier","updatedAt":"2026-12-19T10:00:00.000Z","ageMinutes":3,"stale":false,"products":100}}
```

- Status 200 means the database answered within three seconds and its schema is current. Status 503 means it did not; `status` and `database.status` are then `unavailable`.
- `storage` is `postgres`, or `memory` or `file` when running locally.
- `catalog.source` is `supplier` once a supplier catalog is in use, and `snapshot` while the bundled snapshot is still served. `stale` is true for the snapshot, or when the catalog is more than an hour old. A stale catalog does not change the status code: products are still shown.
- The check itself never starts a catalog refresh. Shop pages start one when it is due, so a quiet site can report an old catalog until its next visitor.

## Errors on the local server

`npm start` and `npm run dev` answer 404 only for files that do not exist, and 500 with a reference for any other failure.
