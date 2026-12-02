<p align="center">
  <img src="./assets/banner.svg" alt="dotpact banner" width="100%" />
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dotpact"><img src="https://img.shields.io/npm/v/dotpact.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/dotpact"><img src="https://img.shields.io/npm/dm/dotpact.svg" alt="npm downloads" /></a>
  <a href="https://github.com/musbabaff/dotpact/actions/workflows/ci.yml"><img src="https://github.com/musbabaff/dotpact/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/dependencies-0-success.svg" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6.svg" alt="TypeScript Strict" />
</p>

**dotpact** is a zero-dependency `.env` and secret contract CLI + typed runtime validator that eliminates configuration drift across your codebase, `.env.example`, TypeScript `env.d.ts`, `docker-compose.yml`, and `.github/workflows/*.yml`.

> **Try it live in your browser (paste `.env` → `env.d.ts` / `env.pact.json` / `.env.example`):** [musbabaff.github.io/dotpact](https://musbabaff.github.io/dotpact/)

Declare your environment variables **once** in `env.pact.json`, catch missing/undeclared/unused variables in CI, and never wake up to a production crash from a forgotten env var again.

---

## Why dotpact?

| Capability | `dotpact` | `dotenv` | Runtime-Only Schema (`zod`/`envalid`) |
| :--- | :---: | :---: | :---: |
| Typed runtime validation & coercion (10 built-in types) | Yes | No | Yes |
| Masks secret values automatically in error logs | Yes | No | Manual |
| Stage-aware requirements (`requiredIn: ["production"]`) | Yes | No | Manual |
| Codebase drift scanner (`process.env`, `import.meta.env`, Python `os.environ`) | **Yes** | No | No |
| Catches real secrets accidentally committed in `.env.example` | **Yes** | No | No |
| Cross-checks `docker-compose.yml` & `.github/workflows/*.yml` | **Yes** | No | No |
| Auto-generates `.env.example`, `env.d.ts`, and `ENV.md` | **Yes** | No | No |
| Zero runtime dependencies | **Yes** | Yes | No |

---

## Quick Start

```bash
# 1. Reverse-engineer an existing repo into env.pact.json in 1 second
npx dotpact init

# 2. Validate .env + process.env for a target stage
npx dotpact check --stage production

# 3. Catch drift across src/, .env.example, docker-compose.yml & GitHub Actions in CI
npx dotpact drift

# 4. Regenerate .env.example, TypeScript env.d.ts, and ENV.md from your single contract
npx dotpact generate --example .env.example --types env.d.ts --docs ENV.md
```

---

## Example Contract (`env.pact.json`)

```json
{
  "schemaVersion": 1,
  "project": "acme-api",
  "variables": {
    "PORT": {
      "type": "port",
      "default": 3000,
      "group": "Server",
      "description": "HTTP listen port"
    },
    "DATABASE_URL": {
      "type": "url",
      "required": true,
      "secret": true,
      "group": "Database",
      "description": "Primary Postgres connection string"
    },
    "LOG_LEVEL": {
      "type": "enum",
      "values": ["debug", "info", "warn", "error"],
      "default": "info",
      "group": "Server"
    },
    "SENTRY_DSN": {
      "type": "url",
      "requiredIn": ["production"],
      "secret": true,
      "group": "Observability"
    }
  }
}
```

---

## Editor Support (JSON Schema)

Add a `$schema` pointer to the top of your `env.pact.json` to get autocomplete and hover documentation in VS Code, JetBrains IDEs, and Neovim:

```json
{
  "$schema": "https://raw.githubusercontent.com/musbabaff/dotpact/main/schema/env.pact.schema.json",
  "schemaVersion": 1,
  "variables": {}
}
```

The schema lives in [`schema/env.pact.schema.json`](./schema/env.pact.schema.json) and ships with the npm package. `dotpact` ignores the `$schema` key at runtime.

---

## Programmatic Runtime Loader

```ts
import { loadEnv } from "dotpact";
import contract from "./env.pact.json" with { type: "json" };
import type { TypedEnv } from "./env.d.ts";

// Fails fast on boot with ALL missing/invalid vars at once (secrets masked as [REDACTED])
export const env = loadEnv<TypedEnv>(contract, {
  stage: process.env.NODE_ENV,
});

console.log(env.PORT); // number (3000)
```

---

## Architecture

```mermaid
flowchart LR
    Contract["env.pact.json (Single Source of Truth)"] --> Check["dotpact check / loadEnv()"]
    Contract --> Gen["dotpact generate"]
    Gen --> Example[".env.example (No Real Secrets)"]
    Gen --> DTS["env.d.ts (NodeJS.ProcessEnv + TypedEnv)"]
    Gen --> Docs["ENV.md (Docs Table)"]
    Contract --> Drift["dotpact drift (CI Gate)"]
    Drift --> Code["src/ + docker-compose + GitHub Actions"]
```

---

## Contributing

Help add Terraform/OpenTofu `.tf` generators, Kubernetes ConfigMap/Secret manifests, Helm values drift checks, and YAML contract support! See [CONTRIBUTING.md](./CONTRIBUTING.md) and [`good first issue`](https://github.com/musbabaff/dotpact/labels/good%20first%20issue).

## License

MIT © [musbabaff](https://github.com/musbabaff)
