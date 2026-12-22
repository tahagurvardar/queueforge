import type { Page } from "@playwright/test";

/** Errors and warnings of the page. A clean run leaves the list empty. */
export function collectProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  return problems;
}

export const SIZES = [
  { width: 1_920, height: 1_080 },
  { width: 1_440, height: 900 },
  { width: 820, height: 1_180 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
] as const;

export function widthOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}
