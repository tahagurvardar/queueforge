import { digest } from "./digest.js";

export function normalizeSeed(seed: string | number): number {
  if (typeof seed === "number") {
    return seed >>> 0;
  }
  const hex = digest(seed).slice(-8);
  return Number.parseInt(hex, 16) >>> 0;
}

function deriveSeed(root: number, stream: string): number {
  return Number.parseInt(digest({ root, stream }).slice(-8), 16) >>> 0;
}

export class DeterministicRandom {
  private state: number;

  public constructor(seed: number) {
    this.state = seed >>> 0;
  }

  public next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  }

  public integer(minimum: number, maximum: number): number {
    return minimum + Math.floor(this.next() * (maximum - minimum + 1));
  }
}

export interface RandomStreams {
  readonly arrivals: DeterministicRandom;
  readonly complexity: DeterministicRandom;
  readonly service: DeterministicRandom;
  readonly patience: DeterministicRandom;
}

export function createRandomStreams(seed: string | number): RandomStreams {
  const root = normalizeSeed(seed);
  return {
    arrivals: new DeterministicRandom(deriveSeed(root, "arrivals")),
    complexity: new DeterministicRandom(deriveSeed(root, "complexity")),
    service: new DeterministicRandom(deriveSeed(root, "service")),
    patience: new DeterministicRandom(deriveSeed(root, "patience")),
  };
}
