export const QUEUEFORGE_DATABASE_NAME = "queueforge";
export const QUEUEFORGE_DATABASE_VERSION = 1;
export const SCENARIO_RECORD_VERSION = 1 as const;
export const RUN_RECORD_VERSION = 1 as const;
export const EXPORT_FORMAT_VERSION = 1 as const;
export const MAX_PERSISTED_RECORD_BYTES = 2 * 1024 * 1024;

export const LOCAL_LIBRARY_LIMITS = Object.freeze({
  scenarios: 30,
  runs: 50,
});

export const PERSISTENCE_STORES = Object.freeze({
  scenarios: "scenarios",
  runs: "runs",
});
