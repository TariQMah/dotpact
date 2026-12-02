import type { EnvContract, EnvVarSpec, ValidationIssue, ValidationResult } from "./types.js";

const DURATION_RX = /^(\d+)(ms|s|m|h|d)$/;
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function displayValue(raw: string, secret?: boolean): string {
  return secret ? "[REDACTED]" : JSON.stringify(raw);
}

function coerceValue(
  name: string,
  raw: string,
  spec: EnvVarSpec,
): { ok: true; value: unknown } | { ok: false; issue: ValidationIssue } {
  const shown = displayValue(raw, spec.secret);
  switch (spec.type) {
    case "string":
      return { ok: true, value: raw };
    case "number": {
      const n = Number(raw);
      if (raw.trim() === "" || !Number.isFinite(n)) {
        return {
          ok: false,
          issue: { variable: name, code: "INVALID_TYPE", severity: "error", message: `Expected number, got ${shown}` },
        };
      }
      return { ok: true, value: n };
    }
    case "integer":
    case "port": {
      if (!/^-?\d+$/.test(raw.trim())) {
        return {
          ok: false,
          issue: {
            variable: name,
            code: "INVALID_TYPE",
            severity: "error",
            message: `Expected ${spec.type}, got ${shown}`,
          },
        };
      }
      const n = Number.parseInt(raw.trim(), 10);
      if (spec.type === "port" && (n < 1 || n > 65535)) {
        return {
          ok: false,
          issue: {
            variable: name,
            code: "CONSTRAINT",
            severity: "error",
            message: `Port must be between 1 and 65535, got ${shown}`,
          },
        };
      }
      return { ok: true, value: n };
    }
    case "boolean": {
      const lower = raw.trim().toLowerCase();
      if (lower === "true" || lower === "1" || lower === "yes") return { ok: true, value: true };
      if (lower === "false" || lower === "0" || lower === "no") return { ok: true, value: false };
      return {
        ok: false,
        issue: {
          variable: name,
          code: "INVALID_TYPE",
          severity: "error",
          message: `Expected boolean (true/false/1/0), got ${shown}`,
        },
      };
    }
    case "url": {
      try {
        new URL(raw);
        return { ok: true, value: raw };
      } catch {
        return {
          ok: false,
          issue: { variable: name, code: "INVALID_TYPE", severity: "error", message: `Expected valid URL, got ${shown}` },
        };
      }
    }
    case "email": {
      if (!EMAIL_RX.test(raw)) {
        return {
          ok: false,
          issue: {
            variable: name,
            code: "INVALID_TYPE",
            severity: "error",
            message: `Expected valid email address, got ${shown}`,
          },
        };
      }
      return { ok: true, value: raw };
    }
    case "enum": {
      if (!spec.values || !spec.values.includes(raw)) {
        return {
          ok: false,
          issue: {
            variable: name,
            code: "CONSTRAINT",
            severity: "error",
            message: `Expected one of [${(spec.values ?? []).join(", ")}], got ${shown}`,
          },
        };
      }
      return { ok: true, value: raw };
    }
    case "json": {
      try {
        return { ok: true, value: JSON.parse(raw) };
      } catch {
        return {
          ok: false,
          issue: { variable: name, code: "INVALID_TYPE", severity: "error", message: `Expected valid JSON, got ${shown}` },
        };
      }
    }
    case "duration": {
      if (!DURATION_RX.test(raw.trim())) {
        return {
          ok: false,
          issue: {
            variable: name,
            code: "INVALID_TYPE",
            severity: "error",
            message: `Expected duration (e.g. 500ms, 30s, 5m, 2h, 7d), got ${shown}`,
          },
        };
      }
      return { ok: true, value: raw.trim() };
    }
  }
}

export function validateEnv<T = Record<string, unknown>>(
  contract: EnvContract,
  source: Record<string, string | undefined>,
  options: { stage?: string } = {},
): ValidationResult<T> {
  const stage = options.stage ?? source.NODE_ENV ?? "development";
  const values: Record<string, unknown> = {};
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  for (const [name, spec] of Object.entries(contract.variables)) {
    const raw = source[name];
    const isMissing = raw === undefined || raw === "";

    if (!isMissing && spec.deprecated) {
      warnings.push({
        variable: name,
        code: "DEPRECATED",
        severity: "warning",
        message: `Deprecated: ${spec.deprecated}`,
      });
    }

    if (isMissing) {
      if (spec.default !== undefined) {
        values[name] = spec.default;
        continue;
      }
      const requiredNow =
        spec.required === true || (spec.requiredIn ? spec.requiredIn.includes(stage) : false);
      if (requiredNow) {
        const hint = spec.description ? ` — ${spec.description}` : "";
        errors.push({
          variable: name,
          code: "MISSING",
          severity: "error",
          message: `Missing required ${spec.type} variable (stage=${stage})${hint}`,
        });
      }
      continue;
    }

    const coerced = coerceValue(name, raw, spec);
    if (!coerced.ok) {
      errors.push(coerced.issue);
      continue;
    }

    const val = coerced.value;
    if (typeof val === "number") {
      if (spec.min !== undefined && val < spec.min) {
        errors.push({
          variable: name,
          code: "CONSTRAINT",
          severity: "error",
          message: `Value must be >= ${spec.min}`,
        });
        continue;
      }
      if (spec.max !== undefined && val > spec.max) {
        errors.push({
          variable: name,
          code: "CONSTRAINT",
          severity: "error",
          message: `Value must be <= ${spec.max}`,
        });
        continue;
      }
    }
    if (typeof val === "string" && spec.pattern) {
      const rx = new RegExp(spec.pattern);
      if (!rx.test(val)) {
        errors.push({
          variable: name,
          code: "CONSTRAINT",
          severity: "error",
          message: `Value ${displayValue(raw, spec.secret)} does not match pattern /${spec.pattern}/`,
        });
        continue;
      }
    }
    values[name] = val;
  }

  return {
    valid: errors.length === 0,
    values: values as T,
    errors,
    warnings,
  };
}

export function loadEnv<T = Record<string, unknown>>(
  contract: EnvContract,
  options: { source?: Record<string, string | undefined>; stage?: string } = {},
): T {
  const result = validateEnv<T>(contract, options.source ?? process.env, { stage: options.stage });
  if (!result.valid) {
    const lines = [
      `[dotpact] Environment validation failed (${result.errors.length} error(s)):`,
      ...result.errors.map((e) => `  - ${e.variable}: ${e.message}`),
    ];
    throw new Error(lines.join("\n"));
  }
  return result.values;
}
