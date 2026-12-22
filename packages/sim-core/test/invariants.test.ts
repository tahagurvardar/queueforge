import { describe, expect, it } from "vitest";

import {
  createSimulation,
  InvariantError,
  type Customer,
  type Order,
  type Resource,
  type Simulation,
} from "../src/index.js";
import { makeScenario, makeWorkload, workloadCustomer } from "./fixtures.js";

/** Private engine state, reached on purpose so that it can be corrupted. */
interface Internals {
  orderingQueue: { customerId: string }[];
  kitchenQueue: { orderId: string }[];
  pickupQueue: { orderId: string }[];
  customers: Map<string, Customer>;
  orders: Map<string, Order>;
  resources: Resource[];
  assertInvariants(): void;
  releaseAllResources(): void;
}

function first<T>(values: Iterable<T>, matches: (value: T) => boolean): T {
  for (const value of values) {
    if (matches(value)) {
      return value;
    }
  }
  throw new Error("The fixture did not reach the required state.");
}

/** Runs until every queue and every resource type is occupied at once. */
function congested(): { simulation: Simulation; state: Internals } {
  const config = makeScenario({ maxCustomers: 40, maxSimulatedTimeMs: 50_000 });
  const workload = makeWorkload(
    config,
    Array.from({ length: 40 }, (_, index) =>
      workloadCustomer(index + 1, index * 4, {
        actualWorkMs: 6,
        orderTakingMs: 5,
        patienceMs: 5_000,
        pickupMs: 12,
      }),
    ),
  );
  const simulation = createSimulation(config, workload);
  const state = simulation as unknown as Internals;
  simulation.start();
  while (
    state.orderingQueue.length < 2 ||
    state.kitchenQueue.length < 2 ||
    state.pickupQueue.length < 2 ||
    state.resources.some((resource) => resource.state === "IDLE")
  ) {
    expect(simulation.advance(1).status).toBe("RUNNING");
  }
  return { simulation, state };
}

const CORRUPTIONS: readonly [string, (state: Internals) => void][] = [
  ...(["orderingQueue", "kitchenQueue", "pickupQueue"] as const).flatMap(
    (name): [string, (state: Internals) => void][] => [
      [
        `duplicate entry in ${name}`,
        (state) => state[name].push(state[name][0] as never),
      ],
      [`lost entry in ${name}`, (state) => state[name].splice(1, 1)],
      [
        `duplicate hiding a lost entry in ${name}`,
        (state) => state[name].splice(1, 1, state[name][0] as never),
      ],
    ],
  ),
  [
    "completed customer still in the ordering queue",
    (state) => {
      const id = state.orderingQueue[0]?.customerId;
      first(state.customers.values(), (c) => c.customerId === id).state =
        "COMPLETED";
    },
  ],
  [
    "waiting customer outside the ordering queue",
    (state) => {
      first(state.customers.values(), (c) => c.state === "SCHEDULED").state =
        "WAITING_TO_ORDER";
    },
  ],
  [
    "prepared order still in the kitchen queue",
    (state) => {
      const id = state.kitchenQueue[0]?.orderId;
      first(state.orders.values(), (o) => o.orderId === id).state = "READY";
    },
  ],
  ...(["ORDER_STATION", "KITCHEN_WORKER", "PICKUP_STATION"] as const).flatMap(
    (type): [string, (state: Internals) => void][] => [
      [
        `idle ${type} that still holds an entity`,
        (state) => {
          first(state.resources, (r) => r.resourceType === type).state = "IDLE";
        },
      ],
      [
        `${type} released without moving its entity on`,
        (state) => {
          const resource = first(
            state.resources,
            (r) => r.resourceType === type,
          );
          resource.state = "IDLE";
          resource.currentEntityId = null;
          resource.busySince = null;
        },
      ],
      [
        `${type} assigned to an unknown entity`,
        (state) => {
          first(
            state.resources,
            (r) => r.resourceType === type,
          ).currentEntityId = "nobody";
        },
      ],
    ],
  ),
  [
    "two workers on one order",
    (state) => {
      const worker = first(
        state.resources,
        (r) => r.resourceType === "KITCHEN_WORKER",
      );
      state.resources.push({ ...worker, resourceId: "kitchen-worker-2" });
    },
  ],
];

describe("engine invariant checks", () => {
  it("accept an uncorrupted congested state", () => {
    const { state } = congested();
    expect(() => state.assertInvariants()).not.toThrow();
  });

  it.each(CORRUPTIONS)("detect: %s", (_, corrupt) => {
    const { state } = congested();
    corrupt(state);
    expect(() => state.assertInvariants()).toThrow(InvariantError);
  });
});
