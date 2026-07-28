import { InvalidTransitionError } from "./errors.js";
import type { Customer, CustomerState, Order, OrderState } from "./types.js";

const CUSTOMER_TRANSITIONS: Readonly<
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

const ORDER_TRANSITIONS: Readonly<Record<OrderState, readonly OrderState[]>> = {
  CREATED: ["QUEUED_FOR_PREPARATION"],
  QUEUED_FOR_PREPARATION: ["PREPARING"],
  PREPARING: ["READY"],
  READY: ["PICKING_UP"],
  PICKING_UP: ["COMPLETED"],
  COMPLETED: [],
};

export function transitionCustomer(
  customer: Customer,
  next: CustomerState,
): void {
  if (!CUSTOMER_TRANSITIONS[customer.state].includes(next)) {
    throw new InvalidTransitionError(customer.customerId, customer.state, next);
  }
  customer.state = next;
}

export function transitionOrder(order: Order, next: OrderState): void {
  if (!ORDER_TRANSITIONS[order.state].includes(next)) {
    throw new InvalidTransitionError(order.orderId, order.state, next);
  }
  order.state = next;
}
