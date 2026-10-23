export const SERVICE_NAME = "tessera";

export interface HealthStatus {
  status: "ok";
  service: typeof SERVICE_NAME;
}

export function getHealth(): HealthStatus {
  return { status: "ok", service: SERVICE_NAME };
}

export { openDatabase, backupDatabase, type DatabaseHandle, type Db } from "./db/client.ts";
export * as schema from "./db/schema.ts";
export * from "./domain/enums.ts";
export * from "./domain/errors.ts";
export * from "./domain/values.ts";
export * from "./domain/context.ts";
export * from "./domain/settings.ts";
export * from "./domain/entities.ts";
export * from "./domain/records.ts";
export * from "./domain/reminders.ts";
export * from "./domain/money.ts";
export * from "./domain/balances.ts";
export * from "./domain/views.ts";
export * from "./domain/auth.ts";
export * from "./domain/export.ts";
export * from "./domain/cycles.ts";
export * from "./domain/legacy.ts";
export * from "./domain/describe.ts";
