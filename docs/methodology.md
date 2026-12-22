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

QueueForge also does not model production availability. Browser-local records
are not cloud backups, may be unavailable in private browsing, and disappear
when site data is cleared. The application must load from its deployed origin
before IndexedDB records can be used. JSON/CSV download is the only manual
backup mechanism in v1; import is intentionally absent.

## Statistics over repeated runs

One seeded run is one sample. An experiment runs every variant with several
independent seeds and gives all variants the same demand in each replication.

- Intervals are Student t **confidence intervals for the mean** across
  replications. They say how well the mean is known. They do not say where a
  single future run will fall.
- Comparisons use the difference within each replication. With several variants
  against one baseline, the level is Bonferroni-adjusted per metric. It is not
  adjusted for looking at many metrics, so choose the metric beforehand.
- Fewer than 5 replications give no interval. An interval that contains zero is
  reported as inconclusive, not as "no difference".
- P95 needs at least 20 observations and P99 at least 100. With fewer, nearest
  rank would only repeat the maximum. Version 1 summaries still show their P95 as
  recorded.
- Waits and lead times cut off by the end of a run are counted as censored. They
  are missing from the averages, which therefore read too low on unfinished runs.
- The wait gap of a stage is the longest minus the shortest mean wait among the
  types of work. It shows who pays for a priority rule. It is never labelled
  better or worse, because such a rule widens the gap on purpose.
- Averages over time (queue length, utilisation, number in the system) divide by
  the length of the run. A change that ends the run earlier can move them even at
  a stage that it does not touch.
- Runs start empty. No warm-up period is removed, so results describe the whole
  shift and not a steady state.

## Comparison interpretation

The comparison interface controls workload variation by generating one immutable workload from the submitted scenario and passing it to both strategies. A matching workload digest is the visible fairness proof. Reported deltas are `SEPT-with-ageing minus FIFO` for that synthetic workload only.

No composite score or winner label is calculated. Lower wait on one metric can coexist with different fairness, abandonment, throughput, or complexity-group behavior. Saved comparisons retain both raw authoritative summaries so later exports do not depend on rounded display values.

Deterministic replay checks software reproducibility, not empirical validity. A `VERIFIED` replay means the current engine reproduced the saved synthetic result; it does not validate the model against a restaurant.
