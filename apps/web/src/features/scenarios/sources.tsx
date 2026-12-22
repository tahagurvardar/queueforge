"use client";

import { SERIAL_TEMPLATES, type SerialScenario } from "@queueforge/sim-core";
import type { ReactNode } from "react";

import { SelectField } from "@/components/kit";
import type { RecordsValue } from "@/features/records/records-provider";

/** `template:<id>` or `saved:<record id>`. */
export type SourceId = `${"template" | "saved"}:${string}`;

export const DEFAULT_SOURCE: SourceId = "template:restaurant";

export function findSource(
  source: SourceId,
  records: Pick<RecordsValue, "scenarios">,
): SerialScenario | null {
  const [kind, id] = [
    source.slice(0, source.indexOf(":")),
    source.slice(source.indexOf(":") + 1),
  ];
  return (
    (kind === "template"
      ? SERIAL_TEMPLATES.find((template) => template.id === id)?.scenario
      : records.scenarios.find((record) => record.id === id)?.scenario) ?? null
  );
}

export function SourceSelect({
  label = "Scenario",
  value,
  records,
  onChange,
}: {
  readonly label?: string;
  readonly value: SourceId;
  readonly records: Pick<RecordsValue, "scenarios">;
  readonly onChange: (source: SourceId) => void;
}): ReactNode {
  return (
    <SelectField
      label={label}
      onChange={(event) => onChange(event.target.value as SourceId)}
      value={value}
    >
      <optgroup label="Templates">
        {SERIAL_TEMPLATES.map(({ id, name }) => (
          <option key={id} value={`template:${id}`}>
            {name}
          </option>
        ))}
      </optgroup>
      {records.scenarios.length === 0 ? null : (
        <optgroup label="Saved in this browser">
          {records.scenarios.map(({ id, scenario }) => (
            <option key={id} value={`saved:${id}`}>
              {scenario.name}
            </option>
          ))}
        </optgroup>
      )}
    </SelectField>
  );
}
