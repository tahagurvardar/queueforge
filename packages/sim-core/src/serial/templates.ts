import { DEFAULT_SCENARIO } from "../defaults.js";
import { serialScenarioFromV1 } from "./from-v1.js";
import type { SerialScenario, ServiceTime } from "./types.js";
import { parseSerialScenario } from "./validation.js";

export type TemplateId =
  | "restaurant"
  | "customer-service"
  | "warehouse"
  | "manufacturing"
  | "computing";

export interface SerialTemplate {
  readonly id: TemplateId;
  readonly name: string;
  readonly summary: string;
  readonly scenario: SerialScenario;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const uniform = (minMs: number, maxMs: number): ServiceTime => ({
  kind: "UNIFORM",
  minMs,
  maxMs,
});
const estimate = (estimatedMs: number, variation: number): ServiceTime => ({
  kind: "ESTIMATE",
  estimatedMs,
  variation,
});
const exponential = (meanMs: number): ServiceTime => ({
  kind: "EXPONENTIAL",
  meanMs,
});
const FIFO = { type: "FIFO" } as const;

/** Every number below is a synthetic assumption, not a measurement. */
export const SERIAL_TEMPLATES: readonly SerialTemplate[] = Object.freeze([
  {
    id: "restaurant",
    name: "Restaurant",
    summary: "Takeaway counter where guests leave if ordering takes too long.",
    scenario: parseSerialScenario({
      ...serialScenarioFromV1(DEFAULT_SCENARIO),
      name: "Takeaway lunch",
    }),
  },
  {
    id: "customer-service",
    name: "Customer service",
    summary: "Support desk that triages requests and takes urgent ones first.",
    scenario: parseSerialScenario({
      schemaVersion: 2,
      name: "Support desk morning",
      entities: "requests",
      seed: "support-desk",
      arrival: { ratePerHour: 48, horizonMs: 4 * HOUR, maxEntities: 1_000 },
      classes: [
        { id: "urgent", name: "Urgent", probability: 0.15, priority: 0 },
        { id: "standard", name: "Standard", probability: 0.6, priority: 1 },
        { id: "question", name: "Question", probability: 0.25, priority: 2 },
      ],
      patienceMs: { min: 3 * MINUTE, max: 15 * MINUTE },
      stages: [
        {
          id: "triage",
          name: "Triage",
          capacity: 2,
          discipline: FIFO,
          service: {
            urgent: uniform(45 * SECOND, 90 * SECOND),
            standard: uniform(60 * SECOND, 150 * SECOND),
            question: uniform(30 * SECOND, 90 * SECOND),
          },
        },
        {
          id: "resolution",
          name: "Resolution",
          capacity: 8,
          discipline: { type: "PRIORITY_AGING", maxWaitMs: 20 * MINUTE },
          service: {
            urgent: exponential(12 * MINUTE),
            standard: exponential(9 * MINUTE),
            question: exponential(5 * MINUTE),
          },
        },
        {
          id: "follow-up",
          name: "Follow-up",
          capacity: 2,
          discipline: FIFO,
          service: {
            urgent: uniform(60 * SECOND, 180 * SECOND),
            standard: uniform(40 * SECOND, 120 * SECOND),
            question: uniform(20 * SECOND, 60 * SECOND),
          },
        },
      ],
      safety: { maxEvents: 20_000, maxSimulatedTimeMs: 24 * HOUR },
    }),
  },
  {
    id: "warehouse",
    name: "Warehouse fulfilment",
    summary: "Orders are picked, packed and dispatched during one shift.",
    scenario: parseSerialScenario({
      schemaVersion: 2,
      name: "Fulfilment shift",
      entities: "orders",
      seed: "warehouse-shift",
      arrival: { ratePerHour: 75, horizonMs: 8 * HOUR, maxEntities: 2_000 },
      classes: [
        { id: "single", name: "Single item", probability: 0.5, priority: 1 },
        { id: "multi", name: "Multiple items", probability: 0.38, priority: 1 },
        { id: "bulky", name: "Bulky", probability: 0.12, priority: 2 },
      ],
      patienceMs: null,
      stages: [
        {
          id: "picking",
          name: "Picking",
          capacity: 7,
          discipline: FIFO,
          service: {
            single: estimate(3 * MINUTE, 0.35),
            multi: estimate(6 * MINUTE, 0.4),
            bulky: estimate(9 * MINUTE, 0.3),
          },
        },
        {
          id: "packing",
          name: "Packing",
          capacity: 4,
          discipline: { type: "SEPT_AGING", maxWaitMs: 30 * MINUTE },
          service: {
            single: estimate(100 * SECOND, 0.25),
            multi: estimate(200 * SECOND, 0.3),
            bulky: estimate(400 * SECOND, 0.3),
          },
        },
        {
          id: "dispatch",
          name: "Dispatch",
          capacity: 1,
          discipline: FIFO,
          service: {
            single: uniform(20 * SECOND, 40 * SECOND),
            multi: uniform(25 * SECOND, 50 * SECOND),
            bulky: uniform(45 * SECOND, 90 * SECOND),
          },
        },
      ],
      safety: { maxEvents: 40_000, maxSimulatedTimeMs: 48 * HOUR },
    }),
  },
  {
    id: "manufacturing",
    name: "Manufacturing",
    summary: "Four-step job shop with one shared cutter and final inspection.",
    scenario: parseSerialScenario({
      schemaVersion: 2,
      name: "Job shop day",
      entities: "jobs",
      seed: "job-shop",
      arrival: { ratePerHour: 9, horizonMs: 16 * HOUR, maxEntities: 1_000 },
      classes: [
        { id: "bracket", name: "Bracket", probability: 0.55, priority: 1 },
        { id: "housing", name: "Housing", probability: 0.35, priority: 1 },
        { id: "prototype", name: "Prototype", probability: 0.1, priority: 0 },
      ],
      patienceMs: null,
      stages: [
        {
          id: "cutting",
          name: "Cutting",
          capacity: 1,
          discipline: FIFO,
          service: {
            bracket: estimate(4 * MINUTE, 0.1),
            housing: estimate(6 * MINUTE, 0.1),
            prototype: estimate(8 * MINUTE, 0.25),
          },
        },
        {
          id: "machining",
          name: "Machining",
          capacity: 4,
          discipline: { type: "SEPT_AGING", maxWaitMs: 2 * HOUR },
          service: {
            bracket: estimate(16 * MINUTE, 0.15),
            housing: estimate(30 * MINUTE, 0.15),
            prototype: estimate(45 * MINUTE, 0.4),
          },
        },
        {
          id: "assembly",
          name: "Assembly",
          capacity: 3,
          discipline: FIFO,
          service: {
            bracket: estimate(10 * MINUTE, 0.2),
            housing: estimate(20 * MINUTE, 0.2),
            prototype: estimate(30 * MINUTE, 0.4),
          },
        },
        {
          id: "inspection",
          name: "Inspection",
          capacity: 1,
          discipline: { type: "PRIORITY_AGING", maxWaitMs: HOUR },
          service: {
            bracket: uniform(2 * MINUTE, 5 * MINUTE),
            housing: uniform(3 * MINUTE, 7 * MINUTE),
            prototype: uniform(6 * MINUTE, 12 * MINUTE),
          },
        },
      ],
      safety: { maxEvents: 40_000, maxSimulatedTimeMs: 7 * 24 * HOUR },
    }),
  },
  {
    id: "computing",
    name: "Computing pipeline",
    summary: "Requests pass an API, a worker pool and a storage writer.",
    scenario: parseSerialScenario({
      schemaVersion: 2,
      name: "Request pipeline minute",
      entities: "requests",
      seed: "request-pipeline",
      arrival: { ratePerHour: 72_000, horizonMs: MINUTE, maxEntities: 3_000 },
      classes: [
        { id: "read", name: "Read", probability: 0.7, priority: 0 },
        { id: "write", name: "Write", probability: 0.25, priority: 1 },
        { id: "report", name: "Report", probability: 0.05, priority: 2 },
      ],
      patienceMs: { min: 2 * SECOND, max: 5 * SECOND },
      stages: [
        {
          id: "gateway",
          name: "Gateway",
          capacity: 4,
          discipline: FIFO,
          service: {
            read: exponential(60),
            write: exponential(80),
            report: exponential(90),
          },
        },
        {
          id: "compute",
          name: "Compute",
          capacity: 8,
          discipline: { type: "SEPT_AGING", maxWaitMs: 3 * SECOND },
          service: {
            read: exponential(180),
            write: exponential(350),
            report: exponential(1_800),
          },
        },
        {
          id: "storage",
          name: "Storage",
          capacity: 2,
          discipline: FIFO,
          service: {
            read: exponential(25),
            write: exponential(180),
            report: exponential(120),
          },
        },
      ],
      safety: { maxEvents: 60_000, maxSimulatedTimeMs: HOUR },
    }),
  },
] satisfies SerialTemplate[]);
