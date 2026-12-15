Source URL(s): https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy , https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Content-Type-Options , https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Referrer-Policy , https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Robots-Tag
Retrieval date: 2026-12-15
Library / Spec version: HTTP Living Standard / MDN Web Docs (2026)
Verified: yes

# HTTP Security & Anti-Indexing Headers Reference

## 1. Mandatory Headers Across NoteBook Responses (OWASP A05)

- **`Content-Security-Policy` (CSP)** on HTML responses:
  - Strict default: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`
  - Blocks inline scripts (`unsafe-inline`) and third-party script execution (defense against XSS).
- **`X-Content-Type-Options: nosniff`** on **all** responses (critical on `/raw/{path}.txt` and `/export/{path}.zip` so browsers never MIME-sniff plain text into HTML/JS).
- **`X-Robots-Tag: noindex, nofollow`** on all pad, API, raw, and export responses (plus `<meta name="robots" content="noindex, nofollow">` in SPA HTML and `Disallow: /` in `/robots.txt`) so search engines do not index obscure pad URLs.
- **`Referrer-Policy: no-referrer`** (or `same-origin`) so private pad URL paths are never leaked to external origins via `Referer` headers.
- **`Strict-Transport-Security`** (HSTS) in production behind HTTPS (`max-age=31536000; includeSubDomains`).

## 2. Raw Text Output Requirements (`/raw/{path}.txt`)

- Must return `Content-Type: text/plain; charset=utf-8`
- Must include `X-Content-Type-Options: nosniff`
- Must include `X-Robots-Tag: noindex, nofollow`
- Must include `Content-Security-Policy: default-src 'none'; sandbox` (defense-in-depth so even direct browser navigation treats raw output strictly as sandboxed plain text).
