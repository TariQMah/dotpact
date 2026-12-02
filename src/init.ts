import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { loadDotEnvFile } from "./dotenv.js";
import { scanCodeEnvReferences } from "./drift.js";
import type { EnvContract, EnvValueType, EnvVarSpec } from "./types.js";

const SECRET_KEY_HINTS = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|AUTH_KEY|SIGNING_KEY)/i;

function inferSpec(name: string, sampleValue?: string): EnvVarSpec {
  const secret = SECRET_KEY_HINTS.test(name);
  let type: EnvValueType = "string";

  if (/_PORT$|^PORT$/i.test(name)) {
    type = "port";
  } else if (/_URL$|^URL$|_URI$|_ENDPOINT$/i.test(name)) {
    type = "url";
  } else if (/_EMAIL$|EMAIL$/i.test(name)) {
    type = "email";
  } else if (sampleValue !== undefined && sampleValue !== "") {
    if (sampleValue === "true" || sampleValue === "false") type = "boolean";
    else if (/^\d+$/.test(sampleValue)) type = "integer";
    else if (/^https?:\/\//.test(sampleValue)) type = "url";
  }

  return {
    type,
    required: true,
    ...(secret ? { secret: true } : {}),
    ...(!secret && sampleValue ? { example: sampleValue } : {}),
    description: `Auto-discovered ${name}`,
  };
}

export function initContractFromProject(projectDir: string): EnvContract {
  const discovered = new Map<string, string | undefined>();
  const examplePath = join(projectDir, ".env.example");
  const envPath = join(projectDir, ".env");

  if (existsSync(examplePath)) {
    for (const [k, v] of Object.entries(loadDotEnvFile(examplePath))) {
      discovered.set(k, v);
    }
  }
  if (existsSync(envPath)) {
    for (const [k] of Object.entries(loadDotEnvFile(envPath))) {
      if (!discovered.has(k)) discovered.set(k, undefined);
    }
  }
  for (const varName of Object.keys(scanCodeEnvReferences(projectDir))) {
    if (!discovered.has(varName)) discovered.set(varName, undefined);
  }

  const variables: Record<string, EnvVarSpec> = {};
  for (const key of Array.from(discovered.keys()).sort()) {
    variables[key] = inferSpec(key, discovered.get(key));
  }

  return {
    schemaVersion: 1,
    project: basename(projectDir),
    variables,
  };
}
