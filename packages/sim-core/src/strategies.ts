import type { KitchenStrategy, Order } from "./types.js";

export interface QueuedOrder {
  readonly orderId: string;
  readonly enqueuedAt: number;
  readonly sequence: number;
}

function compareIdentifiers(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stableQueueOrder(left: QueuedOrder, right: QueuedOrder): number {
  return (
    left.enqueuedAt - right.enqueuedAt ||
    left.sequence - right.sequence ||
    compareIdentifiers(left.orderId, right.orderId)
  );
}

export function selectKitchenOrder(
  queue: readonly QueuedOrder[],
  orders: ReadonlyMap<string, Readonly<Order>>,
  strategy: KitchenStrategy,
  now: number,
  maxWaitMs: number,
): number {
  if (queue.length === 0) {
    return -1;
  }

  if (strategy === "FIFO") {
    let selectedIndex = 0;
    for (let index = 1; index < queue.length; index += 1) {
      const candidate = queue[index];
      const selected = queue[selectedIndex];
      if (
        candidate !== undefined &&
        selected !== undefined &&
        stableQueueOrder(candidate, selected) < 0
      ) {
        selectedIndex = index;
      }
    }
    return selectedIndex;
  }

  let agedIndex = -1;
  for (let index = 0; index < queue.length; index += 1) {
    const candidate = queue[index];
    if (candidate === undefined || now - candidate.enqueuedAt < maxWaitMs) {
      continue;
    }
    const oldest = queue[agedIndex];
    if (oldest === undefined || stableQueueOrder(candidate, oldest) < 0) {
      agedIndex = index;
    }
  }
  if (agedIndex >= 0) {
    return agedIndex;
  }

  let selectedIndex = 0;
  for (let index = 1; index < queue.length; index += 1) {
    const candidateEntry = queue[index];
    const selectedEntry = queue[selectedIndex];
    if (candidateEntry === undefined || selectedEntry === undefined) {
      continue;
    }
    const candidateOrder = orders.get(candidateEntry.orderId);
    const selectedOrder = orders.get(selectedEntry.orderId);
    if (candidateOrder === undefined || selectedOrder === undefined) {
      continue;
    }
    const comparison =
      candidateOrder.estimatedWorkMs - selectedOrder.estimatedWorkMs ||
      stableQueueOrder(candidateEntry, selectedEntry);
    if (comparison < 0) {
      selectedIndex = index;
    }
  }
  return selectedIndex;
}
