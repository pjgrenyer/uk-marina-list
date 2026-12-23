import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Marina } from "./types.ts";

/**
 * Intermediate stage files live in output/stages/<name>.json so each stage
 * can be run on its own and the next one picks up where it left off.
 */
export function stageDir(): string {
  return join(process.env.OUTPUT_DIR ?? "output", "stages");
}

export async function writeStage(name: string, records: Marina[]): Promise<string> {
  await mkdir(stageDir(), { recursive: true });
  const path = join(stageDir(), `${name}.json`);
  await writeFile(path, JSON.stringify(records, null, 2));
  return path;
}

/** Read a stage file; returns null if that stage has not been run. */
export async function readStage(name: string): Promise<Marina[] | null> {
  try {
    return JSON.parse(await readFile(join(stageDir(), `${name}.json`), "utf8")) as Marina[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
