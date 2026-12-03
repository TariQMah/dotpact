import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  detectDrift,
  generateEnvExample,
  generateMarkdownDocs,
  generateTypeDeclarations,
  initContractFromProject,
  loadEnv,
  parseDotEnv,
  validateEnv,
  type EnvContract,
} from "../src/index.js";

const CLI_PATH = resolve("dist/cli.js");

const SAMPLE_CONTRACT: EnvContract = {
  schemaVersion: 1,
  project: "acme-api",
  variables: {
    PORT: { type: "port", default: 3000, description: "HTTP server listen port", group: "Server" },
    DATABASE_URL: { type: "url", required: true, secret: true, description: "Primary Postgres URL", group: "Database" },
    LOG_LEVEL: { type: "enum", values: ["debug", "info", "warn", "error"], default: "info", group: "Server" },
    ENABLE_METRICS: { type: "boolean", default: false, group: "Server" },
    SENTRY_DSN: { type: "url", requiredIn: ["production"], secret: true, group: "Observability" },
    REQUEST_TIMEOUT: { type: "duration", default: "30s", group: "Server" },
  },
};

describe("dotpact dotenv, validation, drift detection, codegen & CLI", () => {
  it("parses .env files with quotes, escapes, exports, and inline comments", () => {
    const parsed = parseDotEnv(`
      # comment
      export PORT=8080 # inline comment
      GREETING="hello\\nworld"
      RAW='literal # not comment'
      EMPTY=
    `);
    assert.equal(parsed.PORT, "8080");
    assert.equal(parsed.GREETING, "hello\nworld");
    assert.equal(parsed.RAW, "literal # not comment");
    assert.equal(parsed.EMPTY, "");
  });

  it("validates types, applies defaults, enforces stage-specific requirements, and masks secrets in errors", () => {
    const ok = validateEnv(
      SAMPLE_CONTRACT,
      {
        PORT: "4000",
        DATABASE_URL: "postgres://user:pass@localhost:5432/app",
        ENABLE_METRICS: "true",
      },
      { stage: "development" },
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.values.PORT, 4000);
    assert.equal(ok.values.ENABLE_METRICS, true);
    assert.equal(ok.values.LOG_LEVEL, "info");

    const prodFail = validateEnv(
      SAMPLE_CONTRACT,
      {
        PORT: "99999",
        DATABASE_URL: "not-a-valid-secret-url",
        LOG_LEVEL: "verbose",
      },
      { stage: "production" },
    );
    assert.equal(prodFail.valid, false);
    assert.equal(prodFail.errors.length, 4);
    const dbErr = prodFail.errors.find((e) => e.variable === "DATABASE_URL");
    assert.ok(dbErr?.message.includes("[REDACTED]"));
    assert.equal(dbErr?.message.includes("not-a-valid-secret-url"), false);

    assert.throws(() =>
      loadEnv(SAMPLE_CONTRACT, { source: {}, stage: "production" }),
    );
  });

  it("detects drift across code, .env.example, docker-compose, and GitHub Actions", () => {
    const dir = mkdtempSync(join(tmpdir(), "dotpact-drift-"));
    try {
      mkdirSync(join(dir, "src"), { recursive: true });
      mkdirSync(join(dir, ".github", "workflows"), { recursive: true });

      writeFileSync(
        join(dir, "src", "server.ts"),
        `const db = process.env.DATABASE_URL;\nconst ghost = process.env.UNDECLARED_API_KEY;\n`,
      );
      writeFileSync(
        join(dir, ".env.example"),
        `DATABASE_URL=postgres://localhost/dev\nEXTRA_OLD_VAR=1\nBAD_KEY=sk-ant-api03-12345678901234567890123456\n`,
      );
      writeFileSync(
        join(dir, "docker-compose.yml"),
        `services:\n  api:\n    environment:\n      - REDIS_URL=\${REDIS_URL}\n`,
      );
      writeFileSync(
        join(dir, ".github", "workflows", "deploy.yml"),
        `steps:\n  - env:\n      DEPLOY_KEY: \${{ secrets.DEPLOY_SECRET_KEY }}\n`,
      );

      const report = detectDrift(SAMPLE_CONTRACT, dir);
      assert.equal(report.clean, false);
      assert.ok(report.issues.some((i) => i.target === "code" && i.variable === "UNDECLARED_API_KEY"));
      assert.ok(report.issues.some((i) => i.target === "env-example" && i.kind === "secret-in-example"));
      assert.ok(report.issues.some((i) => i.target === "docker-compose" && i.variable === "REDIS_URL"));
      assert.ok(report.issues.some((i) => i.target === "github-actions" && i.variable === "DEPLOY_SECRET_KEY"));

      // Auto-init discovery
      const discovered = initContractFromProject(dir);
      assert.ok("DATABASE_URL" in discovered.variables);
      assert.ok("UNDECLARED_API_KEY" in discovered.variables);
      assert.equal(discovered.variables.UNDECLARED_API_KEY?.secret, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("generates .env.example, TypeScript declarations, Markdown docs, and runs CLI cleanly", () => {
    const example = generateEnvExample(SAMPLE_CONTRACT);
    assert.match(example, /DATABASE_URL=change_me_database_url/);
    assert.match(example, /PORT=3000/);

    const dts = generateTypeDeclarations(SAMPLE_CONTRACT);
    assert.match(dts, /interface ProcessEnv/);
    assert.match(dts, /readonly PORT: number/);

    const md = generateMarkdownDocs(SAMPLE_CONTRACT);
    assert.match(md, /\| `DATABASE_URL` \|/);

    const dir = mkdtempSync(join(tmpdir(), "dotpact-cli-"));
    try {
      const contractPath = join(dir, "env.pact.json");
      const envPath = join(dir, ".env");
      writeFileSync(contractPath, JSON.stringify(SAMPLE_CONTRACT, null, 2));
      writeFileSync(envPath, "DATABASE_URL=postgres://localhost:5432/test\nPORT=4100\n");

      const out = execFileSync(
        process.execPath,
        [CLI_PATH, "check", "--contract", contractPath, "--env", envPath, "--stage", "development", "--json"],
        { encoding: "utf8" },
      );
      const parsed = JSON.parse(out) as { valid: boolean };
      assert.equal(parsed.valid, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("env.pact.json JSON Schema", () => {
  const SCHEMA_PATH = resolve("schema/env.pact.schema.json");
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as {
    readonly $schema: string;
    readonly type: string;
    readonly required: string[];
    readonly additionalProperties: boolean;
    readonly properties: Record<string, { readonly const?: unknown; readonly type?: string }>;
    readonly $defs: {
      readonly envVarSpec: {
        readonly type: string;
        readonly required: string[];
        readonly properties: Record<string, { readonly enum?: string[] }>;
      };
    };
  };

  const README_EXAMPLE_CONTRACT: EnvContract = {
    schemaVersion: 1,
    project: "acme-api",
    variables: {
      PORT: { type: "port", default: 3000, group: "Server", description: "HTTP listen port" },
      DATABASE_URL: { type: "url", required: true, secret: true, group: "Database", description: "Primary Postgres connection string" },
      LOG_LEVEL: { type: "enum", values: ["debug", "info", "warn", "error"], default: "info", group: "Server" },
      SENTRY_DSN: { type: "url", requiredIn: ["production"], secret: true, group: "Observability" },
    },
  };

  it("declares a draft 2020-12 schema for the EnvContract shape", () => {
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.type, "object");
    assert.deepEqual(schema.required, ["schemaVersion", "variables"]);
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.schemaVersion?.const, 1);
    assert.equal(schema.properties.project?.type, "string");
    assert.equal(schema.properties.variables?.type, "object");
  });

  it("covers every EnvVarSpec field and value type", () => {
    const spec = schema.$defs.envVarSpec;
    assert.equal(spec.type, "object");
    assert.deepEqual(spec.required, ["type"]);
    assert.deepEqual(Object.keys(spec.properties).sort(), [
      "default",
      "deprecated",
      "description",
      "example",
      "group",
      "max",
      "min",
      "pattern",
      "required",
      "requiredIn",
      "secret",
      "type",
      "values",
    ]);
    assert.deepEqual(spec.properties.type?.enum, [
      "string",
      "number",
      "integer",
      "boolean",
      "port",
      "url",
      "email",
      "enum",
      "json",
      "duration",
    ]);
  });

  it("accepts the sample contract and the README example contract", () => {
    const rootKeys = Object.keys(schema.properties);
    const specKeys = Object.keys(schema.$defs.envVarSpec.properties);
    const types = schema.$defs.envVarspec.properties.type?.enum ?? [];
    for (const contract of [SAMPLE_CONTRACT, README_EXAMPLE_CONTRACT]) {
      for (const key of Object.keys(contract)) {
        assert.ok(rootKeys.includes(key), "unexpected top-level key: " + key);
      }
      assert.equal(contract.schemaVersion, 1);
      for (const [name, spec] of Object.entries(contract.variables)) {
        for (const key of Object.keys(spec)) {
          assert.ok(specKeys.includes(key), "unexpected key " + key + " in variable " + name);
        }
        assert.ok(types.includes(spec.type), "unknown type " + spec.type + " in variable " + name);
        if (spec.type === "enum") {
          assert.ok(spec.values !== undefined && spec.values.length > 0, "enum variable " + name + " needs values");
        }
      }
    }
  });
});
