import { redirect } from "next/navigation";

import { readLocalRecordId } from "@/config/site-url";
import type { Query } from "@/config/query";

/** Version 1 had its comparison here. Experiments replace it. */
export default async function ComparePage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}): Promise<never> {
  const id = readLocalRecordId((await searchParams).scenario);
  redirect(
    id === null
      ? "/experiments"
      : `/v1/compare?scenario=${encodeURIComponent(id)}`,
  );
}
