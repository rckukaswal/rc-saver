# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| `1.0.x` | Yes |

## Reporting a vulnerability

If you discover a security issue in RC Saver (for example: Native Messaging origin bypass, command injection, path traversal, checksum bypass, XSS inside the Shadow DOM panel, or cookie handling flaws), **please do not open a public issue with exploit details**.

Instead:
- Use GitHub **Private Vulnerability Reporting** on the repository's **Security** tab (`https://github.com/rckukaswal/rc-saver/security/advisories/new`).
- Include clear reproduction steps, affected OS/browser/version, and expected vs. actual behavior.

## Security architecture

See [docs/security.md](docs/security.md) for the full threat model, origin lock rules, command whitelist, input validation checks, SHA-256 verification flow, and ephemeral cookie handling.
