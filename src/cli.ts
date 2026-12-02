#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateEnvExample, generateMarkdownDocs, generateTypeDeclarations } from "./codegen.js";
import { loadDotEnvFile } from "./dotenv.js";
import { detectDrift } from "./drift.js";
import { initContractFromProject } from "./init.js";
import type { EnvContract } from "./types.js";
import { validateEnv } from "./validator.js";

const VERSION = "0.1.0";

function printHelp(): void {
  console.log(`dotpact v${VERSION} — Drift-free .env & secret contract CLI + typed runtime validator

Usage:
  dotpact init [--dir .] [--out env.pact.json] [--force]     Discover env vars and create env.pact.json
  dotpact check [options]                                    Validate .env + process.env against contract
  dotpact drift [--dir .] [--contract env.pact.json] [--json] Check drift across code, .env.example, Docker & GitHub Actions
  dotpact generate [options]                                 Generate .env.example, env.d.ts, and ENV.md from contract

Options:
  --contract <file>    Path to contract file (default: env.pact.json)
  --env <file>         Path to .env file to merge with process.env (default: .env)
  --stage <name>       Deployment stage (development | staging | production)
  --example <file>     Output path for generated .env.example
  --types <file>       Output path for generated TypeScript declarations
  --docs <file>        Output path for generated Markdown docs
  --json               Output machine-readable JSON
  -h, --help           Show help
  -v, --version        Show version
`);
}

function parseArgs(argv: string[]): { positionals: string[]; flags: Record<string, string | boolean> } {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") flags.help = true;
    else if (arg === "-v" || arg === "--version") flags.version = true;
    else if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" ? val : undefined;
}

function loadContract(filePath: string): EnvContract {
  if (!existsSync(filePath)) {
    throw new Error(`Contract file not found: ${filePath}. Run 'dotpact init' first.`);
  }
  return JSON.parse(readFileSync(filePath, "utf8")) as EnvContract;
}

function main(): void {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  if (flags.version) {
    console.log(VERSION);
    return;
  }
  if (flags.help || positionals.length === 0) {
    printHelp();
    return;
  }

  const command = positionals[0]!;
  const jsonOut = flags.json === true;
  const contractFile = strFlag(flags, "contract") ?? "env.pact.json";

  if (command === "init") {
    const dir = resolve(strFlag(flags, "dir") ?? ".");
    const outFile = strFlag(flags, "out") ?? contractFile;
    if (existsSync(outFile) && flags.force !== true) {
      console.error(`${outFile} already exists. Pass --force to overwrite.`);
      process.exitCode = 1;
      return;
    }
    const contract = initContractFromProject(dir);
    writeFileSync(outFile, `${JSON.stringify(contract, null, 2)}\n`, "utf8");
    console.log(`Created ${outFile} (${Object.keys(contract.variables).length} variable(s) discovered)`);
    return;
  }

  if (command === "check") {
    const contract = loadContract(contractFile);
    const envPath = strFlag(flags, "env") ?? ".env";
    const fileVars = loadDotEnvFile(envPath);
    const merged: Record<string, string | undefined> = { ...fileVars, ...process.env };
    const result = validateEnv(contract, merged, { stage: strFlag(flags, "stage") });

    if (jsonOut) {
      console.log(
        JSON.stringify(
          {
            valid: result.valid,
            errors: result.errors,
            warnings: result.warnings,
            checkedVariables: Object.keys(contract.variables).length,
          },
          null,
          2,
        ),
      );
    } else if (result.valid) {
      console.log(`OK: all ${Object.keys(contract.variables).length} environment contract variable(s) valid.`);
      for (const w of result.warnings) {
        console.warn(`  WARN ${w.variable}: ${w.message}`);
      }
    } else {
      console.error(`FAIL: ${result.errors.length} environment contract violation(s):`);
      for (const e of result.errors) {
        console.error(`  - ${e.variable}: ${e.message}`);
      }
    }
    if (!result.valid) process.exitCode = 1;
    return;
  }

  if (command === "drift") {
    const dir = resolve(strFlag(flags, "dir") ?? ".");
    const contract = loadContract(resolve(dir, contractFile));
    const report = detectDrift(contract, dir, {
      checkUnused: flags["ignore-unused"] !== true,
    });
    if (jsonOut) {
      console.log(JSON.stringify(report, null, 2));
    } else if (report.clean) {
      console.log(`CLEAN: zero drift detected across ${report.declaredCount} contract variable(s).`);
    } else {
      console.error(`DRIFT DETECTED (${report.issues.length} issue(s)):`);
      for (const issue of report.issues) {
        console.error(`  - [${issue.target}:${issue.kind}] ${issue.variable}: ${issue.message}`);
      }
    }
    if (!report.clean) process.exitCode = 1;
    return;
  }

  if (command === "generate") {
    const contract = loadContract(contractFile);
    const exampleOut = strFlag(flags, "example") ?? ".env.example";
    const typesOut = strFlag(flags, "types") ?? "env.d.ts";
    const docsOut = strFlag(flags, "docs");

    writeFileSync(exampleOut, generateEnvExample(contract), "utf8");
    writeFileSync(typesOut, generateTypeDeclarations(contract), "utf8");
    const generated = [exampleOut, typesOut];
    if (docsOut) {
      writeFileSync(docsOut, generateMarkdownDocs(contract), "utf8");
      generated.push(docsOut);
    }
    console.log(`Generated: ${generated.join(", ")}`);
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
