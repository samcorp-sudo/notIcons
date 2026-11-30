# Security Review Summary

**Target:** `https://noticons.vercel.app/`

**Review date:** 2026-11-30

**Authorization:** The website owner authorized non-destructive exploit validation.

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | [server/http-server.js](server/http-server.js) | 785-791 | Open redirect through a decoded `.html` redirect path | 9/10 |

## Finding 1: Open redirect

### Status

Confirmed locally in the repository's Node server. Public Vercel-site exploitability was not verified.

At the time of review, `/checkout` returned `404` while `/checkout.html` returned `200`, so the deployed routing did not match the repository's clean-URL behavior.

### Problem

The legacy `.html` redirect in `server/http-server.js` derives `Location` directly from the decoded request path. If the pathname is encoded so that `cleanPath` begins with `//`, browsers may interpret the header value as a protocol-relative redirect to another host.

### Non-destructive reproduction

Run the Node server locally, disable redirect following, and inspect the response headers:

```text
GET /%2fattacker.example/path.html?source=x
```

The local server returned `308` with:

```text
Location: //attacker.example/path?source=x
```

This reproduction does not contact the external host.

### Recommended fix

- Reject or sanitize redirect paths beginning with `//`.
- Build redirects from validated, same-origin canonical paths.
- Prefer an allowlist of supported pages eligible for `.html` redirects.
- Add a server test covering protocol-relative redirect attempts.
