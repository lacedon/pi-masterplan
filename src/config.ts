import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

export type Layout = "sidebar" | "bar";
export type SidebarPosition = "left" | "right";

export interface MasterplanConfig {
  layout: Layout;
  sidebarPosition: SidebarPosition;
  transcriptMaxWidth: number;
  sidebarWidth: number;
  sidebarMinTerminalWidth: number;
  sidebarVisible: boolean;
  toggleSidebarKey: string;
  sessionsKey: string;
  dimSidebarOnDialog: boolean;
  namingModel?: string;
}

export const DEFAULT_CONFIG: MasterplanConfig = {
  layout: "sidebar",
  sidebarPosition: "right",
  transcriptMaxWidth: 120,
  sidebarWidth: 32,
  sidebarMinTerminalWidth: 100,
  sidebarVisible: true,
  toggleSidebarKey: "alt+s",
  sessionsKey: "alt+o",
  dimSidebarOnDialog: true,
  namingModel: undefined,
};

export const configPath = (): string => join(getAgentDir(), "pi-masterplan.json");
export const statePath = (): string => join(getAgentDir(), "pi-masterplan.state.json");

const posInt = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v > 0;
const str = (v: unknown) => typeof v === "string" && v.length > 0;
const validators: Record<keyof MasterplanConfig, (v: unknown) => boolean> = {
  layout: (v) => v === "sidebar" || v === "bar",
  sidebarPosition: (v) => v === "left" || v === "right",
  transcriptMaxWidth: posInt,
  sidebarWidth: posInt,
  sidebarMinTerminalWidth: posInt,
  sidebarVisible: (v) => typeof v === "boolean",
  toggleSidebarKey: str,
  sessionsKey: str,
  dimSidebarOnDialog: (v) => typeof v === "boolean",
  namingModel: (v) => typeof v === "string" && /^[^/]+\/.+$/.test(v),
};

export function loadConfig(file: string = configPath()): { config: MasterplanConfig; warnings: string[] } {
  const config: MasterplanConfig = { ...DEFAULT_CONFIG };
  const warnings: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") warnings.push(`${file}: cannot read config (${(e as Error).message})`);
    return { config, warnings };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    warnings.push(`${file}: config must be a JSON object`);
    return { config, warnings };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(validators, key)) continue;
    const k = key as keyof MasterplanConfig;
    if (validators[k](value)) (config as unknown as Record<string, unknown>)[k] = value;
    else warnings.push(`${file}: invalid value for "${key}", ignored`);
  }
  return { config, warnings };
}
