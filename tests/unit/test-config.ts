import { getConfig, resetConfigCacheForTests, type AppConfig } from "@/server/config";

/** Build an isolated config object for unit tests. */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  resetConfigCacheForTests();
  const base = getConfig();
  return { ...base, ...overrides };
}
