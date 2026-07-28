import { describe, expect, it } from "vitest";
import {
  compareStrategies,
  createSimulation,
  ENGINE_VERSION,
  InvalidCommandError,
} from "../src/index.js";
import { makeScenario, makeWorkload, workloadCustomer } from "./fixtures.js";

describe("deterministic simulation engine", () => {
  it("completes a run with monotonic timestamps and stable event ordering", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2, { complexity: "SIMPLE" }),
      workloadCustomer(3, 3, { complexity: "COMPLEX" }),
    ]);
    const simulation = createSimulation(config, workload);
    const summary = simulation.runToCompletion();
    const events = simulation.getEvents();

    expect(summary.status).toBe("COMPLETED");
    expect(summary.terminationReason).toBe("COMPLETED");
    expect(summary.metrics.completedCustomers).toBe(3);
    expect(summary.metrics.abandonedCustomers).toBe(0);
    expect(events.at(-1)?.type).toBe("SimulationCompleted");
    expect(
      events.every(
        (event, index) =>
          index === 0 ||
          event.simulatedAt >= (events[index - 1]?.simulatedAt ?? 0),
      ),
    ).toBe(true);
    expect(events.map((event) => event.sequence)).toEqual(
      Array.from({ length: events.length }, (_, index) => index + 1),
    );
  });

  it("reproduces events, final state, and metrics", () => {
    const config = makeScenario({ seed: "repeat" });
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2),
      workloadCustomer(3, 3),
    ]);
    const first = createSimulation(config, workload).runToCompletion();
    const second = createSimulation(
      structuredClone(config),
      structuredClone(workload),
    ).runToCompletion();

    expect(first.eventDigest).toBe(second.eventDigest);
    expect(first.finalStateDigest).toBe(second.finalStateDigest);
    expect(first.metrics).toEqual(second.metrics);
  });

  it("pauses, steps exactly one scheduled event, and resumes without outcome drift", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2),
    ]);
    const uninterrupted = createSimulation(config, workload).runToCompletion();
    const interactive = createSimulation(config, workload);

    interactive.start();
    interactive.pause();
    const before = interactive.getSnapshot();
    const step = interactive.step();
    const after = interactive.getSnapshot();
    expect(step.processed).toBe(1);
    expect(after.processedScheduledEvents).toBe(
      before.processedScheduledEvents + 1,
    );
    expect(after.status).toBe("PAUSED");
    expect(() => interactive.advance()).toThrow(InvalidCommandError);

    interactive.resume();
    const resumed = interactive.runToCompletion();
    expect(resumed.operationalEventDigest).toBe(
      uninterrupted.operationalEventDigest,
    );
    expect(resumed.finalStateDigest).toBe(uninterrupted.finalStateDigest);
    expect(resumed.metrics).toEqual(uninterrupted.metrics);
  });

  it("produces the same result across different batch sizes", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2),
      workloadCustomer(3, 3),
    ]);
    const oneAtATime = createSimulation(config, workload);
    oneAtATime.start();
    while (oneAtATime.getSnapshot().status === "RUNNING") {
      oneAtATime.advance(1);
    }
    const largeBatches = createSimulation(config, workload);
    largeBatches.start();
    while (largeBatches.getSnapshot().status === "RUNNING") {
      largeBatches.advance(100);
    }

    expect(oneAtATime.getSummary()).toEqual(largeBatches.getSummary());
  });

  it("abandons only customers still waiting to order", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1, { orderTakingMs: 100 }),
      workloadCustomer(2, 2, { patienceMs: 10 }),
    ]);
    const simulation = createSimulation(config, workload);
    const summary = simulation.runToCompletion();

    expect(summary.metrics.completedCustomers).toBe(1);
    expect(summary.metrics.abandonedCustomers).toBe(1);
    expect(
      simulation
        .getEvents()
        .filter((event) => event.type === "CustomerAbandoned")
        .map((event) => event.payload.customerId),
    ).toEqual(["customer-0002"]);
  });

  it("gives a waiting customer the station at the exact patience boundary", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1, { orderTakingMs: 10 }),
      workloadCustomer(2, 2, { patienceMs: 9 }),
    ]);
    const summary = createSimulation(config, workload).runToCompletion();
    expect(summary.metrics.completedCustomers).toBe(2);
    expect(summary.metrics.abandonedCustomers).toBe(0);
  });

  it("terminates with a partial summary at the event bound", () => {
    const config = makeScenario({ maxEvents: 2 });
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1),
      workloadCustomer(2, 2),
      workloadCustomer(3, 3),
    ]);
    const summary = createSimulation(config, workload).runToCompletion();

    expect(summary.status).toBe("STOPPED");
    expect(summary.terminationReason).toBe("EVENT_LIMIT");
    expect(summary.isComplete).toBe(false);
    expect(summary.processedScheduledEvents).toBe(2);
  });

  it("stops manually and rejects invalid lifecycle commands", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [workloadCustomer(1, 1)]);
    const simulation = createSimulation(config, workload);

    expect(() => simulation.pause()).toThrow(InvalidCommandError);
    simulation.start();
    expect(() => simulation.start()).toThrow(InvalidCommandError);
    simulation.stop();
    expect(simulation.getSummary().terminationReason).toBe("MANUAL_STOP");
    expect(() => simulation.resume()).toThrow(InvalidCommandError);
  });

  it("reset creates a clean deterministic runtime", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [workloadCustomer(1, 1)]);
    const simulation = createSimulation(config, workload);
    const first = simulation.runToCompletion();
    simulation.reset();
    expect(simulation.getSnapshot().status).toBe("READY");
    const second = simulation.runToCompletion();
    expect(second).toEqual(first);
  });

  it("compares both strategies against exactly one workload", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1, {
        complexity: "COMPLEX",
        estimatedWorkMs: 100,
        actualWorkMs: 100,
      }),
      workloadCustomer(2, 2, {
        complexity: "SIMPLE",
        estimatedWorkMs: 10,
        actualWorkMs: 10,
      }),
    ]);
    const comparison = compareStrategies(config, workload);
    expect(comparison.fifo.workloadDigest).toBe(workload.digest);
    expect(comparison.septAging.workloadDigest).toBe(workload.digest);
    expect(comparison.fifo.strategy).toBe("FIFO");
    expect(comparison.septAging.strategy).toBe("SEPT_AGING");
    expect(comparison.fifo.engineVersion).toBe(ENGINE_VERSION);
    expect(comparison.septAging.engineVersion).toBe(ENGINE_VERSION);
    expect(comparison.fifo.runId).not.toBe(comparison.septAging.runId);
  });

  it("preserves actual enqueue order for equal-time FIFO kitchen entries", () => {
    const config = makeScenario({ orderStations: 2 });
    const workload = makeWorkload(config, [
      workloadCustomer(3, 0, {
        actualWorkMs: 100,
        orderTakingMs: 1,
      }),
      workloadCustomer(2, 2, {
        estimatedWorkMs: 10,
        actualWorkMs: 10,
        orderTakingMs: 5,
      }),
      workloadCustomer(1, 2, {
        estimatedWorkMs: 10,
        actualWorkMs: 10,
        orderTakingMs: 5,
      }),
    ]);
    const simulation = createSimulation(config, workload, "FIFO");
    simulation.runToCompletion();
    const accepted = simulation
      .getEvents()
      .filter((event) => event.type === "OrderAccepted")
      .map((event) => event.payload.orderId);
    const prepared = simulation
      .getEvents()
      .filter((event) => event.type === "PreparationStarted")
      .map((event) => event.payload.orderId);

    expect(accepted).toEqual(["order-0003", "order-0002", "order-0001"]);
    expect(prepared).toEqual(accepted);
  });

  it("uses ageing to prevent an old complex order from starving", () => {
    const config = makeScenario({
      strategy: "SEPT_AGING",
      maxWaitMs: 50,
    });
    const workload = makeWorkload(config, [
      workloadCustomer(1, 1, {
        complexity: "STANDARD",
        actualWorkMs: 100,
        orderTakingMs: 1,
      }),
      workloadCustomer(2, 2, {
        complexity: "COMPLEX",
        estimatedWorkMs: 100,
        actualWorkMs: 100,
        orderTakingMs: 1,
      }),
      ...Array.from({ length: 6 }, (_, index) =>
        workloadCustomer(index + 3, index + 3, {
          complexity: "SIMPLE",
          estimatedWorkMs: 5,
          actualWorkMs: 5,
          orderTakingMs: 1,
        }),
      ),
    ]);
    const simulation = createSimulation(config, workload);
    simulation.runToCompletion();
    const preparationOrder = simulation
      .getEvents()
      .filter((event) => event.type === "PreparationStarted")
      .map((event) => event.payload.orderId);

    expect(preparationOrder.slice(0, 2)).toEqual(["order-0001", "order-0002"]);
  });

  it("terminates at the simulated-time bound", () => {
    const config = makeScenario({ maxSimulatedTimeMs: 1_000 });
    const workload = makeWorkload(config, [
      workloadCustomer(1, 999, { orderTakingMs: 10 }),
    ]);
    const summary = createSimulation(config, workload).runToCompletion();
    expect(summary.status).toBe("STOPPED");
    expect(summary.terminationReason).toBe("TIME_LIMIT");
    expect(summary.simulatedDurationMs).toBe(1_000);
    expect(summary.metrics.completedCustomers).toBe(0);
  });

  it("processes events exactly on event-count and simulated-time bounds", () => {
    const eventBoundConfig = makeScenario({ maxEvents: 4 });
    const eventBoundWorkload = makeWorkload(eventBoundConfig, [
      workloadCustomer(1, 1),
    ]);
    const eventBoundSummary = createSimulation(
      eventBoundConfig,
      eventBoundWorkload,
    ).runToCompletion();
    expect(eventBoundSummary.status).toBe("COMPLETED");
    expect(eventBoundSummary.processedScheduledEvents).toBe(4);

    const timeBoundConfig = makeScenario({ maxSimulatedTimeMs: 1_000 });
    const timeBoundWorkload = makeWorkload(timeBoundConfig, [
      workloadCustomer(1, 900, {
        orderTakingMs: 20,
        actualWorkMs: 40,
        pickupMs: 40,
      }),
    ]);
    const timeBoundSummary = createSimulation(
      timeBoundConfig,
      timeBoundWorkload,
    ).runToCompletion();
    expect(timeBoundSummary.status).toBe("COMPLETED");
    expect(timeBoundSummary.simulatedDurationMs).toBe(1_000);
  });

  it("preserves invariants across generated workloads and seeds", () => {
    for (let seed = 0; seed < 20; seed += 1) {
      const config = makeScenario({
        seed,
        horizonMs: 10_000,
        maxCustomers: 20,
        maxSimulatedTimeMs: 20_000,
      });
      const simulation = createSimulation(config);
      const summary = simulation.runToCompletion();
      const events = simulation.getEvents();
      expect(["COMPLETED", "STOPPED"]).toContain(summary.status);
      expect(
        events.every(
          (event, index) =>
            index === 0 ||
            event.simulatedAt >= (events[index - 1]?.simulatedAt ?? 0),
        ),
      ).toBe(true);
      expect(JSON.stringify(summary.metrics).includes("null")).toBe(
        summary.metrics.bottleneckCandidate === null,
      );
      expect(
        Object.values(summary.metrics.utilisation).every(
          (value) => Number.isFinite(value) && value >= 0 && value <= 1,
        ),
      ).toBe(true);
    }
  });

  it("does not expose mutable engine-owned state", () => {
    const config = makeScenario();
    const workload = makeWorkload(config, [workloadCustomer(1, 1)]);
    const simulation = createSimulation(config, workload);
    simulation.start();
    simulation.advance(1);
    const snapshot = simulation.getSnapshot();
    const events = simulation.getEvents();

    expect(Object.isFrozen(simulation.config)).toBe(true);
    expect(Object.isFrozen(simulation.config.resources)).toBe(true);
    expect(Object.isFrozen(simulation.workload)).toBe(true);
    expect(Object.isFrozen(simulation.workload.customers[0])).toBe(true);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.customers)).toBe(true);
    expect(Object.isFrozen(snapshot.customers[0])).toBe(true);
    expect(Object.isFrozen(events)).toBe(true);
    expect(Object.isFrozen(events[0])).toBe(true);
    expect(Object.isFrozen(events[0]?.payload)).toBe(true);
  });
});
