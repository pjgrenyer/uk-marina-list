import { readFileSync } from "node:fs";

/**
 * Load KEY=VALUE lines from a .env file into process.env, without
 * overriding variables already set. Missing file is not an error. Kept
 * dependency-free so it works on Node 18 (which lacks process.loadEnvFile).
 */
export function loadEnv(path = ".env"): void {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1]!;
    let value = m[2]!;
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
