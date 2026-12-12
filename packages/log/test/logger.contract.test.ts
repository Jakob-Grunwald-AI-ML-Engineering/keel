import { vitestApi } from "@keel-kit/contract-kit/vitest";
import { LEVELS } from "../src/index.ts";
import { createLogger } from "../src/pino.ts";
import { memoryLogger } from "../src/testing/logger.ts";
import { describeLoggerConformance, type LogLine } from "../src/testing.ts";

function parseLine(line: string): LogLine {
  const parsed: unknown = JSON.parse(line);
  if (!isLine(parsed)) throw new Error(`not a log line: ${line}`);
  return parsed;
}

function isLine(v: unknown): v is LogLine {
  if (typeof v !== "object" || v === null) return false;
  const level: unknown = Reflect.get(v, "level");
  return typeof Reflect.get(v, "event") === "string" && LEVELS.some((l) => l === level);
}

describeLoggerConformance(
  () => (o) => {
    const logger = memoryLogger(o);
    return { logger, lines: () => logger.lines };
  },
  vitestApi,
  { label: "memoryLogger" },
);

describeLoggerConformance(
  () => (o) => {
    const raw: string[] = [];
    const logger = createLogger({
      service: "contract",
      level: "debug",
      ...o,
      destination: { write: (line) => void raw.push(line) },
    });
    return { logger, lines: () => raw.map(parseLine) };
  },
  vitestApi,
  { label: "pino" },
);
