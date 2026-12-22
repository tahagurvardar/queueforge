import {
  createSimulation,
  DEFAULT_SCENARIO,
  digest,
  generateWorkload,
  type KitchenStrategy,
  type ScenarioConfig,
  type Simulation,
  type WorkloadPlan,
} from "../../src/index.js";
import { makeScenario, makeWorkload, workloadCustomer } from "../fixtures.js";

export const STRATEGIES: readonly KitchenStrategy[] = ["FIFO", "SEPT_AGING"];

export interface GoldenRecord {
  readonly configDigest: string;
  readonly workloadDigest: string;
  readonly customers: number;
  readonly runId: string;
  readonly status: string;
  readonly terminationReason: string | null;
  readonly simulatedDurationMs: number;
  readonly processedScheduledEvents: number;
  readonly emittedEventCount: number;
  readonly eventOrderDigest: string;
  readonly eventDigest: string;
  readonly operationalEventDigest: string;
  readonly finalStateDigest: string;
  readonly stateDigest: string;
  readonly metricsDigest: string;
}

interface GoldenCase {
  readonly name: string;
  readonly config: ScenarioConfig;
  readonly workload?: WorkloadPlan;
  readonly drive?: (simulation: Simulation) => void;
}

function scenario(overrides: Partial<ScenarioConfig>): ScenarioConfig {
  return { ...structuredClone(DEFAULT_SCENARIO), ...overrides };
}

/** Same values as the web presets; a web test checks the two stay equal. */
export const PRESET_CONFIGS = {
  "steady-lunch": scenario({
    name: "Steady Lunch",
    seed: "queueforge-phase-2a-steady-lunch",
  }),
  "lunch-rush": scenario({
    name: "Lunch Rush",
    seed: "queueforge-phase-2a-lunch-rush",
    arrival: { ratePerHour: 48, horizonMs: 3_600_000, maxCustomers: 120 },
    resources: { orderStations: 2, kitchenWorkers: 2, pickupStations: 1 },
    kitchenStrategy: "SEPT_AGING",
  }),
  "understaffed-kitchen": scenario({
    name: "Understaffed Kitchen",
    seed: "queueforge-phase-2a-understaffed-kitchen",
    arrival: { ratePerHour: 36, horizonMs: 3_600_000, maxCustomers: 100 },
    resources: { orderStations: 2, kitchenWorkers: 1, pickupStations: 1 },
  }),
} as const;

const simultaneous = makeScenario({ orderStations: 2 });
const eventLimited = makeScenario({ maxEvents: 7 });
const timeLimited = makeScenario({ maxSimulatedTimeMs: 1_000 });

const CASES: readonly GoldenCase[] = [
  { name: "default", config: DEFAULT_SCENARIO },
  ...Object.entries(PRESET_CONFIGS).map(([name, config]) => ({
    name: `preset:${name}`,
    config,
  })),
  { name: "seed:zero", config: scenario({ seed: 0 }) },
  { name: "seed:negative", config: scenario({ seed: -1 }) },
  { name: "seed:unicode", config: scenario({ seed: "öğle-çorba-🍲" }) },
  {
    name: "public-limit",
    config: scenario({
      seed: "public-limit",
      arrival: { ratePerHour: 600, horizonMs: 28_800_000, maxCustomers: 300 },
      resources: { orderStations: 8, kitchenWorkers: 2, pickupStations: 4 },
      patienceMs: { min: 3_600_000, max: 7_200_000 },
    }),
  },
  {
    name: "mass-abandonment",
    config: scenario({
      seed: "abandon",
      arrival: { ratePerHour: 600, horizonMs: 600_000, maxCustomers: 80 },
      resources: { orderStations: 1, kitchenWorkers: 1, pickupStations: 1 },
      patienceMs: { min: 1, max: 5_000 },
    }),
  },
  {
    name: "ageing-always",
    config: scenario({
      seed: "ageing",
      arrival: { ratePerHour: 90, horizonMs: 3_600_000, maxCustomers: 90 },
      ageing: { maxWaitMs: 1 },
    }),
  },
  {
    name: "empty-workload",
    config: scenario({
      arrival: { ratePerHour: 0.1, horizonMs: 1_000, maxCustomers: 5 },
    }),
  },
  {
    name: "simultaneous-events",
    config: simultaneous,
    workload: makeWorkload(simultaneous, [
      workloadCustomer(1, 0, { complexity: "COMPLEX" }),
      workloadCustomer(2, 0, { complexity: "SIMPLE" }),
      workloadCustomer(3, 0, { patienceMs: 5 }),
      workloadCustomer(4, 5),
      workloadCustomer(5, 5, { complexity: "SIMPLE" }),
    ]),
  },
  {
    name: "event-limit",
    config: eventLimited,
    workload: makeWorkload(eventLimited, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2),
      workloadCustomer(3, 3),
    ]),
  },
  {
    name: "time-limit",
    config: timeLimited,
    workload: makeWorkload(timeLimited, [
      workloadCustomer(1, 900),
      workloadCustomer(2, 999, { orderTakingMs: 10 }),
    ]),
  },
  {
    name: "paused-stepped-stopped",
    config: PRESET_CONFIGS["lunch-rush"],
    drive: (simulation) => {
      simulation.start();
      simulation.advance(37);
      simulation.pause();
      simulation.step();
      simulation.step();
      simulation.resume();
      simulation.advance(20);
      simulation.stop();
    },
  },
];

export function computeGolden(): Record<string, GoldenRecord> {
  const records: Record<string, GoldenRecord> = {};
  for (const { name, config, workload: fixed, drive } of CASES) {
    const workload = fixed ?? generateWorkload(config);
    for (const strategy of STRATEGIES) {
      const simulation = createSimulation(config, workload, strategy);
      if (drive === undefined) {
        simulation.runToCompletion();
      } else {
        drive(simulation);
      }
      const summary = simulation.getSummary();
      records[`${name}/${strategy}`] = {
        configDigest: digest(config),
        workloadDigest: workload.digest,
        customers: workload.customers.length,
        runId: summary.runId,
        status: summary.status,
        terminationReason: summary.terminationReason,
        simulatedDurationMs: summary.simulatedDurationMs,
        processedScheduledEvents: summary.processedScheduledEvents,
        emittedEventCount: summary.emittedEventCount,
        eventOrderDigest: digest(
          simulation
            .getEvents()
            .map((event) => `${event.simulatedAt}:${event.type}`),
        ),
        eventDigest: summary.eventDigest,
        operationalEventDigest: summary.operationalEventDigest,
        finalStateDigest: summary.finalStateDigest,
        stateDigest: simulation.getSnapshot().stateDigest,
        metricsDigest: digest(summary.metrics),
      };
    }
  }
  return records;
}
