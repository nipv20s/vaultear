# Security

VaultEar is designed around the OWASP Top 10.

- **Access control:** every query is scoped to the signed-in user, and tracks are private unless shared. A shared playlist is read-only for other members and leaves out any track in it that is still private. IDs are random UUIDv7s, and role checks run on the server.
- **Authentication:** Argon2id password hashes. Session and invite tokens are random 256-bit values, stored only as SHA-256 hashes. Cookies are HttpOnly, Secure and SameSite=Lax. Logins are rate-limited per IP and per email, and unknown emails take the same time to reject as known ones.
- **Injection and XSS:** parameterized queries, Zod validation on every input, Svelte's escaping, and a strict, nonce-based Content Security Policy.
- **CSRF:** origin checks on every form and every state-changing API call.
- **Request size:** every route except the upload endpoint refuses bodies over 1 MB. Bodies that arrive without a stated length are measured, and cut off at the limit.
- **Uploads:** size and type are approved before upload. Afterwards the stored size and the file's actual bytes are checked, and anything that isn't real audio is deleted. Files are stored under random keys and served with `nosniff`.
- **Redirects:** streaming redirects only to the configured storage address.
- **Imports and SSRF:** pasted links are matched to exact host lists, reduced to an id and rebuilt in a single canonical form. Server-side fetches follow redirects only to allowed hosts over HTTPS, with size and time limits. yt-dlp runs with an argument list, never a shell.
- **Worker tokens:** scoped to import jobs, stored as hashes, revocable and rate-limited. They're never accepted as a session, and sessions are never accepted as a worker token.
- **Headers:** CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and a permissions policy.
- **Logging:** security events go to an audit log. IP addresses are stored only as keyed hashes.

## Reporting a vulnerability

Please [report vulnerabilities privately on GitHub](https://github.com/nipv20s/vaultear/security/advisories/new) rather than in a public issue.
