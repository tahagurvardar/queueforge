import { describe, expect, it } from "vitest";
import {
  createRandomStreams,
  digest,
  generateWorkload,
  normalizeSeed,
  QueueForgeError,
  stableStringify,
  validateWorkload,
} from "../src/index.js";
import { makeScenario } from "./fixtures.js";

describe("deterministic random streams and workload generation", () => {
  it("normalises text and numeric seeds deterministically", () => {
    expect(normalizeSeed("lunch-rush")).toBe(normalizeSeed("lunch-rush"));
    expect(normalizeSeed(4_294_967_297)).toBe(1);
    expect(normalizeSeed("lunch-rush")).not.toBe(normalizeSeed("dinner"));
  });

  it("keeps named random streams independent", () => {
    const first = createRandomStreams("same-seed");
    const second = createRandomStreams("same-seed");
    first.arrivals.next();
    first.arrivals.next();

    expect(first.complexity.next()).toBe(second.complexity.next());
    expect(first.service.next()).toBe(second.service.next());
    expect(first.patience.next()).toBe(second.patience.next());
  });

  it("reproduces the same immutable workload and digest", () => {
    const config = makeScenario({
      seed: "reproducible",
      horizonMs: 60_000,
      maxCustomers: 30,
    });
    const first = generateWorkload(config);
    const second = generateWorkload(structuredClone(config));

    expect(first).toEqual(second);
    expect(first.digest).toBe(second.digest);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.customers)).toBe(true);
    expect(
      first.customers.every(
        (customer) =>
          customer.scheduledArrivalAt <= config.arrival.horizonMs &&
          customer.actualWorkMs > 0,
      ),
    ).toBe(true);
  });

  it("changes the workload when the seed changes", () => {
    const first = generateWorkload(
      makeScenario({ seed: "a", horizonMs: 60_000 }),
    );
    const second = generateWorkload(
      makeScenario({ seed: "b", horizonMs: 60_000 }),
    );
    expect(first.digest).not.toBe(second.digest);
  });

  it("canonicalises object keys while preserving array order in digests", () => {
    expect(stableStringify({ beta: 2, alpha: 1 })).toBe('{"alpha":1,"beta":2}');
    expect(digest({ beta: 2, alpha: 1 })).toBe(digest({ alpha: 1, beta: 2 }));
    expect(digest(["first", "second"])).not.toBe(digest(["second", "first"]));
  });

  it("rejects a digest that does not match imported workload content", () => {
    const config = makeScenario({ horizonMs: 60_000 });
    const workload = generateWorkload(config);
    const tampered = {
      ...workload,
      customers: workload.customers.map((customer, index) =>
        index === 0
          ? { ...customer, actualWorkMs: customer.actualWorkMs + 1 }
          : customer,
      ),
    };
    try {
      validateWorkload(tampered, config);
      expect.fail("Expected workload validation to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(QueueForgeError);
      expect((error as QueueForgeError).details).toContainEqual(
        expect.stringContaining("digest does not match"),
      );
    }
  });

  it("rejects malformed serialised workload input at the engine boundary", () => {
    const config = makeScenario();
    expect(() => validateWorkload({ customers: [null] }, config)).toThrow(
      QueueForgeError,
    );
  });

  it("rejects IDs and numeric fields that cannot safely enter the scheduler", () => {
    const config = makeScenario({ horizonMs: 60_000, maxCustomers: 10 });
    const workload = generateWorkload(config);
    const baseCustomer = workload.customers[0];
    expect(baseCustomer).toBeDefined();
    if (baseCustomer === undefined) {
      return;
    }
    const invalidCustomers = [
      { ...baseCustomer, customerId: "unscoped-id" },
      { ...baseCustomer, scheduledArrivalAt: -1 },
      { ...baseCustomer, actualWorkMs: Number.MAX_SAFE_INTEGER },
    ];

    for (const customer of invalidCustomers) {
      const content = {
        schemaVersion: 1 as const,
        seed: workload.seed,
        horizonMs: config.arrival.horizonMs,
        customers: [customer],
      };
      expect(() =>
        validateWorkload({ ...content, digest: digest(content) }, config),
      ).toThrow(QueueForgeError);
    }
  });
});
