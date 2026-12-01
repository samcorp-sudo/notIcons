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

Fixed in the repository's Node server. Redirect targets are resolved against a fixed same-origin base and rejected if URL parsing would change the origin. Regression tests cover encoded forward-slash and backslash attempts. Public Vercel-site exploitability was not verified.

### Problem

Previously, the legacy `.html` redirect in `server/http-server.js` derived `Location` directly from the decoded request path. An encoded pathname beginning with `//` could be interpreted as a protocol-relative redirect to another host.

### Regression coverage

The server test sends encoded slash and backslash paths with redirect following disabled. Both now return `400` without a `Location` header.

### Fix applied

- Redirect targets are parsed against a fixed same-origin base before generating the `Location` header.
- Targets that resolve to another origin are rejected with `400`.
