/** One JSON object per line. Never pass request bodies or scenario content. */
export function log(
  event: string,
  fields: Readonly<Record<string, string | number | boolean | null>> = {},
): void {
  process.stdout.write(
    `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, event, ...fields })}\n`,
  );
}
