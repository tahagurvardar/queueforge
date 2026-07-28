export class PriorityQueue<T> {
  private readonly values: T[] = [];

  public constructor(private readonly compare: (left: T, right: T) => number) {}

  public get size(): number {
    return this.values.length;
  }

  public clear(): void {
    this.values.length = 0;
  }

  public peek(): T | undefined {
    return this.values[0];
  }

  public push(value: T): void {
    this.values.push(value);
    this.bubbleUp(this.values.length - 1);
  }

  public pop(): T | undefined {
    const first = this.values[0];
    const last = this.values.pop();
    if (this.values.length > 0 && last !== undefined) {
      this.values[0] = last;
      this.sinkDown(0);
    }
    return first;
  }

  private bubbleUp(startIndex: number): void {
    let index = startIndex;
    while (index > 0) {
      const parentIndex = Math.floor((index - 1) / 2);
      const parent = this.values[parentIndex];
      const child = this.values[index];
      if (
        parent === undefined ||
        child === undefined ||
        this.compare(child, parent) >= 0
      ) {
        break;
      }
      this.values[parentIndex] = child;
      this.values[index] = parent;
      index = parentIndex;
    }
  }

  private sinkDown(startIndex: number): void {
    let index = startIndex;
    while (true) {
      const leftIndex = index * 2 + 1;
      const rightIndex = leftIndex + 1;
      let smallest = index;
      const current = this.values[smallest];
      const left = this.values[leftIndex];
      const right = this.values[rightIndex];

      if (
        left !== undefined &&
        current !== undefined &&
        this.compare(left, current) < 0
      ) {
        smallest = leftIndex;
      }
      const candidate = this.values[smallest];
      if (
        right !== undefined &&
        candidate !== undefined &&
        this.compare(right, candidate) < 0
      ) {
        smallest = rightIndex;
      }
      if (smallest === index) {
        break;
      }
      const smallestValue = this.values[smallest];
      const indexValue = this.values[index];
      if (smallestValue === undefined || indexValue === undefined) {
        break;
      }
      this.values[index] = smallestValue;
      this.values[smallest] = indexValue;
      index = smallest;
    }
  }
}
