import { describe, expect, it } from "vitest";
import {
  InvalidTransitionError,
  PriorityQueue,
  selectKitchenOrder,
  transitionCustomer,
  transitionOrder,
  type Customer,
  type CustomerState,
  type Order,
  type OrderState,
} from "../src/index.js";

describe("scheduler and domain primitives", () => {
  it("uses the supplied stable priority order", () => {
    const queue = new PriorityQueue<{
      at: number;
      precedence: number;
      sequence: number;
    }>(
      (left, right) =>
        left.at - right.at ||
        left.precedence - right.precedence ||
        left.sequence - right.sequence,
    );
    queue.push({ at: 10, precedence: 20, sequence: 1 });
    queue.push({ at: 10, precedence: 10, sequence: 2 });
    queue.push({ at: 5, precedence: 30, sequence: 3 });
    queue.push({ at: 10, precedence: 10, sequence: 1 });

    expect([queue.pop(), queue.pop(), queue.pop(), queue.pop()]).toEqual([
      { at: 5, precedence: 30, sequence: 3 },
      { at: 10, precedence: 10, sequence: 1 },
      { at: 10, precedence: 10, sequence: 2 },
      { at: 10, precedence: 20, sequence: 1 },
    ]);
  });

  it("enforces customer and order state machines without mutation on failure", () => {
    const customer: Customer = {
      customerId: "customer-0001",
      scheduledArrivalAt: 1,
      arrivedAt: null,
      orderPatienceMs: 10,
      state: "SCHEDULED",
      orderId: null,
      orderTakingStartedAt: null,
      completedAt: null,
    };
    transitionCustomer(customer, "ARRIVED");
    expect(() => transitionCustomer(customer, "COMPLETED")).toThrow(
      InvalidTransitionError,
    );
    expect(customer.state).toBe("ARRIVED");

    const order: Order = {
      orderId: "order-0001",
      customerId: customer.customerId,
      complexity: "SIMPLE",
      estimatedWorkMs: 10,
      actualWorkMs: 10,
      pickupMs: 5,
      createdAt: 2,
      preparationStartedAt: null,
      readyAt: null,
      pickupStartedAt: null,
      completedAt: null,
      state: "CREATED",
    };
    expect(() => transitionOrder(order, "READY")).toThrow(
      InvalidTransitionError,
    );
    expect(order.state).toBe("CREATED");
  });

  it("enforces every permitted and rejected customer and order transition", () => {
    const customerStates: readonly CustomerState[] = [
      "SCHEDULED",
      "ARRIVED",
      "WAITING_TO_ORDER",
      "ORDERING",
      "WAITING_FOR_ORDER",
      "PICKING_UP",
      "COMPLETED",
      "ABANDONED",
    ];
    const permittedCustomerTransitions: Readonly<
      Record<CustomerState, readonly CustomerState[]>
    > = {
      SCHEDULED: ["ARRIVED"],
      ARRIVED: ["WAITING_TO_ORDER"],
      WAITING_TO_ORDER: ["ORDERING", "ABANDONED"],
      ORDERING: ["WAITING_FOR_ORDER"],
      WAITING_FOR_ORDER: ["PICKING_UP"],
      PICKING_UP: ["COMPLETED"],
      COMPLETED: [],
      ABANDONED: [],
    };
    for (const from of customerStates) {
      for (const to of customerStates) {
        const customer: Customer = {
          customerId: "customer-0001",
          scheduledArrivalAt: 1,
          arrivedAt: null,
          orderPatienceMs: 10,
          state: from,
          orderId: null,
          orderTakingStartedAt: null,
          completedAt: null,
        };
        if (permittedCustomerTransitions[from].includes(to)) {
          transitionCustomer(customer, to);
          expect(customer.state).toBe(to);
        } else {
          expect(() => transitionCustomer(customer, to)).toThrow(
            InvalidTransitionError,
          );
          expect(customer.state).toBe(from);
        }
      }
    }

    const orderStates: readonly OrderState[] = [
      "CREATED",
      "QUEUED_FOR_PREPARATION",
      "PREPARING",
      "READY",
      "PICKING_UP",
      "COMPLETED",
    ];
    const permittedOrderTransitions: Readonly<
      Record<OrderState, readonly OrderState[]>
    > = {
      CREATED: ["QUEUED_FOR_PREPARATION"],
      QUEUED_FOR_PREPARATION: ["PREPARING"],
      PREPARING: ["READY"],
      READY: ["PICKING_UP"],
      PICKING_UP: ["COMPLETED"],
      COMPLETED: [],
    };
    for (const from of orderStates) {
      for (const to of orderStates) {
        const order: Order = {
          orderId: "order-0001",
          customerId: "customer-0001",
          complexity: "SIMPLE",
          estimatedWorkMs: 10,
          actualWorkMs: 10,
          pickupMs: 5,
          createdAt: 2,
          preparationStartedAt: null,
          readyAt: null,
          pickupStartedAt: null,
          completedAt: null,
          state: from,
        };
        if (permittedOrderTransitions[from].includes(to)) {
          transitionOrder(order, to);
          expect(order.state).toBe(to);
        } else {
          expect(() => transitionOrder(order, to)).toThrow(
            InvalidTransitionError,
          );
          expect(order.state).toBe(from);
        }
      }
    }
  });

  it("selects FIFO, shortest estimated work, and an aged order", () => {
    const orders = new Map<string, Order>([
      [
        "long",
        {
          orderId: "long",
          customerId: "c1",
          complexity: "COMPLEX",
          estimatedWorkMs: 100,
          actualWorkMs: 100,
          pickupMs: 1,
          createdAt: 0,
          preparationStartedAt: null,
          readyAt: null,
          pickupStartedAt: null,
          completedAt: null,
          state: "QUEUED_FOR_PREPARATION",
        },
      ],
      [
        "short",
        {
          orderId: "short",
          customerId: "c2",
          complexity: "SIMPLE",
          estimatedWorkMs: 10,
          actualWorkMs: 10,
          pickupMs: 1,
          createdAt: 1,
          preparationStartedAt: null,
          readyAt: null,
          pickupStartedAt: null,
          completedAt: null,
          state: "QUEUED_FOR_PREPARATION",
        },
      ],
    ]);
    const queue = [
      { orderId: "long", enqueuedAt: 0, sequence: 1 },
      { orderId: "short", enqueuedAt: 1, sequence: 2 },
    ];

    expect(selectKitchenOrder(queue, orders, "FIFO", 5, 20)).toBe(0);
    expect(selectKitchenOrder(queue, orders, "SEPT_AGING", 5, 20)).toBe(1);
    expect(selectKitchenOrder(queue, orders, "SEPT_AGING", 20, 20)).toBe(0);
  });

  it("uses estimated work and stable queue order for equal estimates", () => {
    const makeOrder = (
      orderId: string,
      estimatedWorkMs: number,
      actualWorkMs: number,
    ): Order => ({
      orderId,
      customerId: `customer-${orderId}`,
      complexity: "STANDARD",
      estimatedWorkMs,
      actualWorkMs,
      pickupMs: 1,
      createdAt: 0,
      preparationStartedAt: null,
      readyAt: null,
      pickupStartedAt: null,
      completedAt: null,
      state: "QUEUED_FOR_PREPARATION",
    });
    const orders = new Map<string, Order>([
      ["estimated-short", makeOrder("estimated-short", 10, 100)],
      ["actual-short", makeOrder("actual-short", 20, 1)],
      ["equal-later", makeOrder("equal-later", 10, 10)],
    ]);
    const queue = [
      { orderId: "estimated-short", enqueuedAt: 1, sequence: 1 },
      { orderId: "actual-short", enqueuedAt: 2, sequence: 2 },
      { orderId: "equal-later", enqueuedAt: 3, sequence: 3 },
    ];

    expect(selectKitchenOrder(queue, orders, "SEPT_AGING", 4, 100)).toBe(0);
  });
});
