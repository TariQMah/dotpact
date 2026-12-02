import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { loadDotEnvFile } from "./dotenv.js";
import type { DriftIssue, DriftReport, EnvContract } from "./types.js";

const SCAN_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go"]);
const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "dist-test", "build", ".next", "coverage", "__pycache__"]);
const BUILTIN_ENV_IGNORE = new Set(["NODE_ENV", "PATH", "HOME", "USER", "PWD", "CI", "TZ", "LANG", "TERM", "NO_COLOR"]);

const CODE_ENV_PATTERNS: readonly RegExp[] = [
  /\bprocess\.env\.([A-Z][A-Z0-9_]{1,})\b/g,
  /\bprocess\.env\[['"]([A-Z][A-Z0-9_]{1,})['"]\]/g,
  /\bimport\.meta\.env\.([A-Z][A-Z0-9_]{1,})\b/g,
  /\bDeno\.env\.get\(\s*['"]([A-Z][A-Z0-9_]{1,})['"]\s*\)/g,
  /\bos\.environ(?:\.get)?[\[(]\s*['"]([A-Z][A-Z0-9_]{1,})['"]\s*[\])]/g,
  /\bos\.getenv\(\s*['"]([A-Z][A-Z0-9_]{1,})['"]\s*\)/g,
];

const REAL_SECRET_IN_EXAMPLE_PATTERNS: readonly RegExp[] = [
  /^sk-ant-[A-Za-z0-9_-]{20,}$/,
  /^sk-(?:proj-)?[A-Za-z0-9_-]{24,}$/,
  /^sk_live_[A-Za-z0-9]{20,}$/,
  /^AKIA[0-9A-Z]{16}$/,
  /^ghp_[A-Za-z0-9]{30,}$/,
  /^xox[baprs]-[0-9A-Za-z-]{10,}$/,
];

function walkDir(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkDir(full, out);
    else if (entry.isFile()) out.push(full);
  }
}

export function scanCodeEnvReferences(projectDir: string): Record<string, string[]> {
  const files: string[] = [];
  walkDir(projectDir, files);
  const refs = new Map<string, Set<string>>();

  for (const full of files) {
    if (!SCAN_EXTENSIONS.has(extname(full).toLowerCase())) continue;
    const rel = relative(projectDir, full).replace(/\\/g, "/");
    if (rel.startsWith("test/") || rel.endsWith(".test.ts") || rel.endsWith(".spec.ts")) continue;

    const text = readFileSync(full, "utf8");
    for (const pattern of CODE_ENV_PATTERNS) {
      const rx = new RegExp(pattern.source, pattern.flags);
      let m: RegExpExecArray | null;
      while ((m = rx.exec(text)) !== null) {
        const varName = m[1];
        if (!varName || BUILTIN_ENV_IGNORE.has(varName)) continue;
        const set = refs.get(varName) ?? new Set<string>();
        set.add(rel);
        refs.set(varName, set);
      }
    }
  }

  const out: Record<string, string[]> = {};
  for (const [k, v] of Array.from(refs.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    out[k] = Array.from(v).sort();
  }
  return out;
}

export function detectDrift(
  contract: EnvContract,
  projectDir: string,
  options: { exampleFile?: string; checkUnused?: boolean } = {},
): DriftReport {
  const declared = new Set(Object.keys(contract.variables));
  const codeReferences = scanCodeEnvReferences(projectDir);
  const issues: DriftIssue[] = [];

  // 1. Codebase vs Contract
  for (const [varName, files] of Object.entries(codeReferences)) {
    if (!declared.has(varName)) {
      issues.push({
        target: "code",
        kind: "undeclared",
        variable: varName,
        file: files[0],
        message: `Used in ${files.join(", ")} but missing from env.pact.json`,
      });
    }
  }
  if (options.checkUnused !== false && Object.keys(codeReferences).length > 0) {
    for (const varName of declared) {
      if (!codeReferences[varName] && !BUILTIN_ENV_IGNORE.has(varName)) {
        issues.push({
          target: "code",
          kind: "unused",
          variable: varName,
          message: `Declared in env.pact.json but not referenced in scanned source files`,
        });
      }
    }
  }

  // 2. .env.example vs Contract
  const examplePath = join(projectDir, options.exampleFile ?? ".env.example");
  if (existsSync(examplePath)) {
    const exampleVars = loadDotEnvFile(examplePath);
    for (const varName of declared) {
      if (!(varName in exampleVars)) {
        issues.push({
          target: "env-example",
          kind: "missing-in-example",
          variable: varName,
          file: options.exampleFile ?? ".env.example",
          message: `Declared in contract but missing from .env.example`,
        });
      }
    }
    for (const [varName, val] of Object.entries(exampleVars)) {
      if (!declared.has(varName)) {
        issues.push({
          target: "env-example",
          kind: "extra-in-example",
          variable: varName,
          file: options.exampleFile ?? ".env.example",
          message: `Present in .env.example but undeclared in env.pact.json`,
        });
      }
      if (REAL_SECRET_IN_EXAMPLE_PATTERNS.some((rx) => rx.test(val))) {
        issues.push({
          target: "env-example",
          kind: "secret-in-example",
          variable: varName,
          file: options.exampleFile ?? ".env.example",
          message: `Looks like a real credential committed in .env.example!`,
        });
      }
    }
  }

  // 3. Docker Compose ${VAR} references
  for (const composeName of ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"]) {
    const composePath = join(projectDir, composeName);
    if (!existsSync(composePath)) continue;
    const content = readFileSync(composePath, "utf8");
    const rx = /\$\{([A-Z][A-Z0-9_]+)(?::?-[^}]*)?\}/g;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(content)) !== null) {
      const varName = m[1]!;
      if (!declared.has(varName) && !BUILTIN_ENV_IGNORE.has(varName)) {
        issues.push({
          target: "docker-compose",
          kind: "undeclared",
          variable: varName,
          file: composeName,
          message: `Referenced in ${composeName} but undeclared in env.pact.json`,
        });
      }
    }
  }

  // 4. GitHub Actions secrets.* / vars.*
  const workflowsDir = join(projectDir, ".github", "workflows");
  if (existsSync(workflowsDir)) {
    for (const entry of readdirSync(workflowsDir)) {
      if (!entry.endsWith(".yml") && !entry.endsWith(".yaml")) continue;
      const wfPath = join(workflowsDir, entry);
      const content = readFileSync(wfPath, "utf8");
      const rx = /\b(?:secrets|vars)\.([A-Z][A-Z0-9_]+)\b/g;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(content)) !== null) {
        const varName = m[1]!;
        if (varName === "GITHUB_TOKEN" || varName.startsWith("NPM_") || declared.has(varName)) continue;
        issues.push({
          target: "github-actions",
          kind: "undeclared",
          variable: varName,
          file: `.github/workflows/${entry}`,
          message: `Referenced in .github/workflows/${entry} but undeclared in env.pact.json`,
        });
      }
    }
  }

  return {
    clean: issues.length === 0,
    declaredCount: declared.size,
    codeReferences,
    issues,
  };
}
