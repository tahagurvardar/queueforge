/**
 * A quantile is only reported when at least one observation can lie above it.
 * With nearest rank, fewer than 20 values make p95 the maximum, and fewer than
 * 100 do the same for p99.
 */
export const MINIMUM_FOR_P95 = 20;
export const MINIMUM_FOR_P99 = 100;

export interface Distribution {
  readonly observations: number;
  /** Values cut off by the end of the run. They are not part of the figures. */
  readonly censored: number;
  readonly mean: number | null;
  readonly standardDeviation: number | null;
  readonly minimum: number | null;
  readonly median: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
  readonly maximum: number | null;
}

export interface MeanInterval {
  readonly status: "OK";
  readonly observations: number;
  readonly mean: number;
  readonly standardDeviation: number;
  /** Confidence level for the mean. It does not cover single future runs. */
  readonly confidence: number;
  readonly lower: number;
  readonly upper: number;
  readonly halfWidth: number;
}

export interface InsufficientSample {
  readonly status: "INSUFFICIENT";
  readonly observations: number;
  readonly required: number;
}

export type IntervalResult = MeanInterval | InsufficientSample;

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/** Sample standard deviation, with n - 1 in the denominator. */
function standardDeviation(values: readonly number[], average: number): number {
  const squares = values.reduce(
    (total, value) => total + (value - average) * (value - average),
    0,
  );
  return Math.sqrt(squares / (values.length - 1));
}

function assertFinite(values: readonly number[]): void {
  if (!values.every(Number.isFinite)) {
    throw new RangeError("Statistics require finite values.");
  }
}

/** Nearest rank: the smallest value with at least p of the sample at or below. */
export function nearestRank(sorted: readonly number[], p: number): number {
  if (sorted.length === 0 || !(p > 0 && p <= 1)) {
    throw new RangeError("nearestRank requires values and 0 < p <= 1.");
  }
  // The tolerance stops 0.95 * 20 from rounding up past an exact rank.
  const rank = Math.max(1, Math.ceil(p * sorted.length - 1e-9));
  return sorted[rank - 1] as number;
}

export function describeSample(
  values: readonly number[],
  censored = 0,
): Distribution {
  assertFinite(values);
  const observations = values.length;
  if (observations === 0) {
    return {
      observations,
      censored,
      mean: null,
      standardDeviation: null,
      minimum: null,
      median: null,
      p95: null,
      p99: null,
      maximum: null,
    };
  }
  const sorted = [...values].sort((left, right) => left - right);
  const average = mean(sorted);
  const middle = observations / 2;
  const median =
    observations % 2 === 0
      ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
      : (sorted[Math.floor(middle)] as number);
  return {
    observations,
    censored,
    mean: average,
    standardDeviation:
      observations < 2 ? null : standardDeviation(sorted, average),
    minimum: sorted[0] as number,
    median,
    p95: observations < MINIMUM_FOR_P95 ? null : nearestRank(sorted, 0.95),
    p99: observations < MINIMUM_FOR_P99 ? null : nearestRank(sorted, 0.99),
    maximum: sorted[observations - 1] as number,
  };
}

/** Continued fraction of the incomplete beta function, by Lentz's method. */
function betaFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  const guard = (value: number): number =>
    Math.abs(value) < tiny ? tiny : value;
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let fraction = d;
  for (let m = 1; m <= 500; m += 1) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / guard(1 + even * d);
    c = guard(1 + even / c);
    fraction *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / guard(1 + odd * d);
    c = guard(1 + odd / c);
    const change = d * c;
    fraction *= change;
    if (Math.abs(change - 1) < 1e-15) {
      break;
    }
  }
  return fraction;
}

/**
 * Probability that |T| exceeds t, for whole degrees of freedom. It equals the
 * incomplete beta function I_x(n / 2, 1 / 2) with x = n / (n + t^2). The
 * general formula needs gamma functions, logarithms and powers, whose last
 * digits differ between browsers. For whole n a recurrence replaces them.
 */
function probabilityOutside(t: number, degreesOfFreedom: number): number {
  const x = degreesOfFreedom / (degreesOfFreedom + t * t);
  const rest = (t * t) / (degreesOfFreedom + t * t);
  const isOdd = degreesOfFreedom % 2 === 1;
  // B(1/2, 1/2) = pi, B(1, 1/2) = 2, B(n/2 + 1, 1/2) = B(n/2, 1/2) n / (n + 1)
  let beta = isOdd ? Math.PI : 2;
  let power = isOdd ? Math.sqrt(x) : x;
  for (let n = isOdd ? 1 : 2; n < degreesOfFreedom; n += 2) {
    beta *= n / (n + 1);
    power *= x;
  }
  const front = (power * Math.sqrt(rest)) / beta;
  const a = degreesOfFreedom / 2;
  return x > (a + 1) / (a + 2.5)
    ? 1 - 2 * front * betaFraction(rest, 0.5, a)
    : (front * betaFraction(x, a, 0.5)) / a;
}

/** The t for which a central interval holds `confidence` of the probability. */
export function studentTCritical(
  confidence: number,
  degreesOfFreedom: number,
): number {
  if (
    !(confidence > 0 && confidence < 1) ||
    !Number.isInteger(degreesOfFreedom) ||
    degreesOfFreedom < 1
  ) {
    throw new RangeError("Invalid confidence or degrees of freedom.");
  }
  const target = 1 - confidence;
  let low = 0;
  let high = 1;
  while (probabilityOutside(high, degreesOfFreedom) > target) {
    low = high;
    high *= 2;
  }
  for (let step = 0; step < 100; step += 1) {
    const middle = (low + high) / 2;
    if (probabilityOutside(middle, degreesOfFreedom) > target) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

/** Student t confidence interval for the mean of independent observations. */
export function meanConfidenceInterval(
  values: readonly number[],
  confidence = 0.95,
  required = 2,
): IntervalResult {
  assertFinite(values);
  const observations = values.length;
  if (observations < Math.max(2, required)) {
    return {
      status: "INSUFFICIENT",
      observations,
      required: Math.max(2, required),
    };
  }
  const average = mean(values);
  const deviation = standardDeviation(values, average);
  const halfWidth =
    (studentTCritical(confidence, observations - 1) * deviation) /
    Math.sqrt(observations);
  return {
    status: "OK",
    observations,
    mean: average,
    standardDeviation: deviation,
    confidence,
    lower: average - halfWidth,
    upper: average + halfWidth,
    halfWidth,
  };
}

/** Interval for the mean of `candidate - baseline` over matched pairs. */
export function pairedDifferenceInterval(
  baseline: readonly number[],
  candidate: readonly number[],
  confidence = 0.95,
  required = 2,
): IntervalResult {
  if (baseline.length !== candidate.length) {
    throw new RangeError("Paired samples must have the same length.");
  }
  return meanConfidenceInterval(
    candidate.map((value, index) => value - (baseline[index] as number)),
    confidence,
    required,
  );
}
