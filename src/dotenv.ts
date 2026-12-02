import { existsSync, readFileSync } from "node:fs";

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i]!.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) {
      line = line.slice(7).trim();
    }
    const eq = line.indexOf("=");
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let rawVal = line.slice(eq + 1).trim();
    if (rawVal.startsWith('"')) {
      let buf = rawVal.slice(1);
      while (!buf.endsWith('"') || buf.endsWith('\\"')) {
        if (i + 1 >= lines.length) break;
        i += 1;
        buf += `\n${lines[i]}`;
      }
      if (buf.endsWith('"')) buf = buf.slice(0, -1);
      result[key] = buf
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"');
    } else if (rawVal.startsWith("'")) {
      let buf = rawVal.slice(1);
      while (!buf.endsWith("'")) {
        if (i + 1 >= lines.length) break;
        i += 1;
        buf += `\n${lines[i]}`;
      }
      if (buf.endsWith("'")) buf = buf.slice(0, -1);
      result[key] = buf;
    } else {
      const hashIdx = rawVal.indexOf(" #");
      if (hashIdx !== -1) {
        rawVal = rawVal.slice(0, hashIdx).trim();
      }
      result[key] = rawVal;
    }
  }
  return result;
}

export function loadDotEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  return parseDotEnv(readFileSync(filePath, "utf8"));
}
