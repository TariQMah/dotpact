# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-02

### Added
- Environment contract schema (`env.pact.json`) supporting 10 typed validators (`string`, `number`, `integer`, `boolean`, `port`, `url`, `email`, `enum`, `json`, `duration`), stage-specific requirements (`requiredIn`), deprecation warnings, and automatic secret masking in errors.
- Multi-target drift detector (`dotpact drift`) across source code (`process.env`, `import.meta.env`, `Deno.env`, Python `os.environ`), `.env.example` (including leaked-secret detection), `docker-compose.yml`, and `.github/workflows/*.yml`.
- Single-source generators (`dotpact generate`) for `.env.example`, TypeScript `env.d.ts`, and `ENV.md`.
- Automatic repo discovery (`dotpact init`) and zero-dependency typed runtime loader (`loadEnv`).
