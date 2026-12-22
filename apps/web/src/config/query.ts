import { readLocalRecordId } from "./site-url";

export type Query = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

/**
 * Reads the given IDs from an address. Gives null when the address names more
 * than one of them, an invalid one, or anything else.
 */
export function readOneId<Name extends string>(
  query: Query,
  names: readonly Name[],
): Readonly<Record<Name, string | null>> | null {
  const ids = names.map((name) => readLocalRecordId(query[name]));
  const given = Object.keys(query).length;
  if (given > 1 || ids.filter((id) => id !== null).length !== given) {
    return null;
  }
  return Object.fromEntries(
    names.map((name, index) => [name, ids[index] ?? null]),
  ) as Record<Name, string | null>;
}
