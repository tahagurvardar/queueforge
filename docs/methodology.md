# Simulation methodology

## Synthetic workload

Arrivals use a seeded exponential inter-arrival model bounded by the scenario horizon and customer limit. This is a synthetic teaching model, not measured demand.

Every generated customer has fixed values for:

- arrival time;
- SIMPLE, STANDARD, or COMPLEX order class;
- estimated kitchen work;
- actual kitchen work;
- order-taking duration;
- pickup duration;
- order-queue patience.

Actual work is generated once using bounded variation. Kitchen scheduling can inspect estimated work only.

## Queue rules

- Ordering: FIFO
- Pickup: FIFO by readiness and stable sequence
- Kitchen FIFO: oldest queue entry first
- Kitchen SEPT with ageing: lowest estimated work first unless one or more orders have waited at least `ageing.maxWaitMs`; the oldest protected order is then selected

Preparation is non-preemptive. Round Robin is intentionally absent because pausing and transferring food preparation would require stages, setup costs, skills, equipment, and context-switch behavior that v1 does not model.

Customers may abandon only while waiting to order. Once ordering begins, the patience event is harmless if it later reaches the scheduler.

## Metrics

All live-result metrics are derived from domain events.

- Ordering wait: order-taking start minus arrival
- Kitchen wait: preparation start minus order acceptance
- Preparation duration: preparation completion minus preparation start
- Pickup wait: pickup start minus preparation completion
- Lead time: order completion minus customer arrival
- Throughput per simulated hour: completed orders divided by elapsed simulated hours
- Abandonment rate: pre-order abandonments divided by arrivals
- Resource utilisation: emitted busy duration divided by resource count times elapsed simulated time
- Average queue length: exact queue-length area divided by elapsed simulated time
- p95: nearest-rank percentile

Fairness reporting includes maximum and p95 kitchen wait, complexity-group waits, and the count reaching the configured ageing threshold.

A stage is only labelled a `bottleneckCandidate` when it has the highest mean stage wait, utilisation above 80%, and a non-empty queue for at least 10% of elapsed simulation time. This is a transparent heuristic, not a diagnosis.

## Limitations

QueueForge does not model food safety, inventory, equipment dependencies, preparation stages, worker skills, walking paths, payments, refunds, post-order abandonment, delivery, or measured restaurant demand.

Results compare behavior inside this synthetic model. They do not establish an overall best strategy, predict a real restaurant, or recommend real staffing.
