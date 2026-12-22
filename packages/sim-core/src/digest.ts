function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, stableValue(record[key])]),
    );
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

/**
 * FNV-1a over UTF-16 code units, 64-bit. The hash is held as two unsigned
 * 32-bit halves because BigInt arithmetic dominated the cost of summaries.
 * The prime is 2^40 + 0x1b3, so the 2^40 part is a shift into the high half.
 */
export class RunningDigest {
  private high = 0xcbf29ce4;
  private low = 0x84222325;

  public update(input: string): void {
    let { high, low } = this;
    for (let index = 0; index < input.length; index += 1) {
      low = (low ^ input.charCodeAt(index)) >>> 0;
      const product = low * 0x1b3;
      high =
        (high * 0x1b3 +
          Math.floor(product / 0x1_0000_0000) +
          ((low << 8) >>> 0)) >>>
        0;
      low = product >>> 0;
    }
    this.high = high;
    this.low = low;
  }

  public value(): string {
    return `qf-${this.high.toString(16).padStart(8, "0")}${this.low.toString(16).padStart(8, "0")}`;
  }
}

export function digest(value: unknown): string {
  const running = new RunningDigest();
  running.update(stableStringify(value));
  return running.value();
}
