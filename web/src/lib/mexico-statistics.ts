import { api } from "./client";
import type { Station } from "./stations";

interface StationCounts {
  chargerCount: number;
  stationCount: number;
}

export interface StateStatistics extends StationCounts {
  code: string;
  name: string;
}

/** One state with a summary of each of its stations, ordered by charger count. */
export interface StateStations extends StateStatistics {
  stations: Station[];
}

export interface MexicoStatistics extends StationCounts {
  states: StateStatistics[];
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isState(value: unknown): value is StateStatistics {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Partial<StateStatistics>;
  return typeof state.code === "string" && state.code.length > 0 &&
    typeof state.name === "string" && state.name.trim().length > 0 &&
    isCount(state.chargerCount) && isCount(state.stationCount);
}

export async function fetchMexicoStatistics(signal: AbortSignal): Promise<MexicoStatistics> {
  const response = await api<Partial<MexicoStatistics> | null>("stations/statistics/mexico", { signal });
  if (!response || !isCount(response.chargerCount) || !isCount(response.stationCount) ||
    !Array.isArray(response.states) || response.states.length !== 32 ||
    !response.states.every(isState) || new Set(response.states.map((state) => state.code)).size !== 32) {
    throw new Error("Invalid Mexico charging statistics response.");
  }
  return { chargerCount: response.chargerCount, stationCount: response.stationCount, states: response.states };
}

export async function fetchStateStations(code: string, signal: AbortSignal): Promise<StateStations> {
  const response = await api<StateStations | null>("stations/statistics/mexico/" + code, { signal });
  if (!isState(response) || response.code !== code || !Array.isArray(response.stations)) {
    throw new Error("Invalid state stations response.");
  }
  return response;
}
