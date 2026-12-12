import { barnacleServiceDefinition } from "@barnacle/core";
import {
	type DrizzleBuilders,
	type DrizzleDialect,
	generateServiceDrizzleSchema,
} from "futonic";

export type { DrizzleBuilders, DrizzleDialect };

/**
 * Builds the `barnacle_*` Drizzle tables. Pass your own drizzle dialect module
 * (for example `import * as pg from "drizzle-orm/pg-core"`), so the tables use
 * your drizzle-orm version.
 */
export function generateBarnacleSchema<
	D extends DrizzleDialect,
	TDrizzle extends DrizzleBuilders,
>(dialect: D, drizzle: TDrizzle) {
	return generateServiceDrizzleSchema(
		barnacleServiceDefinition,
		dialect,
		drizzle,
	);
}
