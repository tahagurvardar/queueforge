export type PlaybackSpeed = "measured" | "brisk" | "fast";

export interface PlaybackSetting {
  readonly id: PlaybackSpeed;
  readonly label: string;
  readonly delayMs: number;
  readonly batchSize: number;
}

export const PLAYBACK_SETTINGS: readonly PlaybackSetting[] = Object.freeze([
  Object.freeze({
    id: "measured",
    label: "Measured",
    delayMs: 350,
    batchSize: 5,
  }),
  Object.freeze({
    id: "brisk",
    label: "Brisk",
    delayMs: 100,
    batchSize: 15,
  }),
  Object.freeze({
    id: "fast",
    label: "Fast",
    delayMs: 20,
    batchSize: 50,
  }),
]);

export function getPlaybackSetting(speed: PlaybackSpeed): PlaybackSetting {
  const setting = PLAYBACK_SETTINGS.find((candidate) => candidate.id === speed);
  if (setting === undefined) {
    throw new Error(`Unknown playback speed: ${speed}`);
  }
  return setting;
}
