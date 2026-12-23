# Case study: from a restaurant demo to an operations simulator

QueueForge began as a simulator for one takeaway restaurant. Version 2 turns it
into a tool for processes of any kind that fit a line of stages, with proper
statistics and an optional service that survives crashes. This page describes the
problems that mattered and how they were solved.

## Starting point

An audit of version 1.0.0 came before any change. It found a correct engine: 400
random scenarios, no violation of conservation, queue order or Little's law. It
also found these limits:

| Finding                                  | Evidence                                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Conclusions came from one seed           | In a calm restaurant, 35 of 40 seeds showed no difference between the strategies, and 3 favoured the other one |
| Large runs did not finish                | 1,000 customers: stopped after 14 s                                                                            |
| Vulnerable dependencies                  | 22 advisories in production, 5 critical                                                                        |
| One damaged record hid the whole library | Reproduced                                                                                                     |
| No stored reference results              | A change of the engine could go unnoticed                                                                      |

## Making the engine fast without changing it

Profiling showed that the engine itself was fast. Its consistency checks took
over 99% of the time at 600 customers, because each event searched all queues.

The order of work was the important part. Digests of 28 runs and of a sweep of
400 scenarios were stored first. Only then were the searches replaced by indexes.
Every digest stayed the same, and 600 customers went from 3,791 ms to 76 ms, with
all checks still active.

## An answer with its uncertainty

A single simulated day says little. An experiment therefore repeats every variant
with many seeds and gives all variants the same customers each time. The
difference is taken within each repetition, which removes most of the noise that
both variants share.

The interface follows from this. It shows intervals instead of a winner, says "no
clear difference" when an interval contains zero, and gives no interval for fewer
than five repetitions. It also shows the gap between types of work, since a rule
that lowers the average often does so at the expense of one group.

## The last digit

The service and the browser run the same package, so their reports should be
equal. A test that compared them in Node.js, Chromium, Firefox and WebKit failed:
some confidence intervals differed in the last digit.

JavaScript does not define the precision of `Math.log` and `Math.exp`, and the
engines do differ. Rounding before the comparison would have hidden the problem.
Instead, the statistics and engine 2 now calculate these functions from
operations with exactly one correct result, and a lint rule forbids the others.
Results from both places can now be compared by digest.

## Surviving a crash

The service runs long experiments as jobs. The hard case is a worker that stops
responding and comes back later, when another one has taken over its job.

- A lease with a heartbeat decides when a worker counts as lost.
- Every claim increases a number, and every write checks it. The worker that comes
  back can no longer change anything.
- Each repetition is stored when it is finished, so the next worker continues
  instead of starting again.
- Calculations run in a thread. Otherwise a long one would block the heartbeat,
  and a healthy worker would lose its job.

This is at-least-once execution, not exactly-once. Repetition is harmless because
the results are deterministic and stored under their number. The tests kill four
real worker processes during four jobs and then compare every result with a
direct calculation.

## Memory that no heap profile showed

A benchmark over 60 jobs found the worker growing from 138 to 183 MB while its
JavaScript heap stayed at 7 MB. Isolating the parts showed that threads were not
the cause. Each database call prepared a new SQL statement, whose memory lies
outside the heap and is freed only when the garbage collector runs, which an idle
heap rarely triggers. Reusing the statements keeps the worker between 84 and 89
MB.

## Before and after

|                                         | Version 1.0.0                      | Version 2.0.0                               |
| --------------------------------------- | ---------------------------------- | ------------------------------------------- |
| Processes                               | One restaurant, three fixed stages | One to eight stages, five templates         |
| Queue rules                             | 2, in the kitchen only             | 3, for every stage                          |
| Evidence for a comparison               | One seed                           | Up to 500 paired repetitions with intervals |
| 600 customers, all checks on            | 3,791 ms                           | 76 ms                                       |
| Import                                  | None                               | Scenarios, runs, experiments                |
| Long work                               | Ends with the tab                  | Continues in the optional service           |
| Known vulnerabilities, all dependencies | 69                                 | 0 on 2026-12-22                             |
| Unit and integration tests              | 136                                | 476                                         |
| Browser tests                           | 11                                 | 29                                          |
| Validation                              | Linux                              | Windows and Linux                           |

CI runs on hosted Windows and Linux runners. The first version 2 run to pass was
[51060991240](https://github.com/tahagurvardar/queueforge/actions/runs/51060991240)
on 2026-12-22.

## Limits

QueueForge is a model with synthetic demand. It has no branches, rework,
breakdowns or shift changes, and it was never compared with a real operation. The
service has no login and must stay on one computer. Version 2 is not deployed.
