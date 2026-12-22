import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  parseExperimentSpec,
  SERIAL_TEMPLATES,
  type ExperimentSpec,
  type SerialScenario,
  type TemplateId,
} from "@queueforge/sim-core";

export function template(id: TemplateId): SerialScenario {
  const found = SERIAL_TEMPLATES.find((candidate) => candidate.id === id);
  if (found === undefined) {
    throw new Error(`No template ${id}.`);
  }
  return found.scenario;
}

export function experiment(
  overrides: Partial<ExperimentSpec> = {},
): ExperimentSpec {
  const scenario = template("restaurant");
  return parseExperimentSpec({
    schemaVersion: 1,
    name: "Server test",
    seed: "server",
    replications: 6,
    confidence: 0.95,
    variants: [
      { id: "a", name: "A", scenario },
      {
        id: "b",
        name: "B",
        scenario: {
          ...scenario,
          stages: scenario.stages.map((stage) => ({
            ...stage,
            capacity: stage.capacity + 1,
          })),
        },
      },
    ],
    ...overrides,
  });
}

export function temporaryDirectory(): {
  readonly path: string;
  readonly database: string;
  remove(): void;
} {
  const path = mkdtempSync(join(tmpdir(), "queueforge-test-"));
  return {
    path,
    database: join(path, "queueforge.db"),
    remove: () =>
      rmSync(path, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      }),
  };
}
