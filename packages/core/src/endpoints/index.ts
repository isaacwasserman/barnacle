import type { DefineBarnacleEndpoint } from "../types.js";
import { createLiveApiEndpoints } from "./live-api.js";
import { createPublicApiEndpoints } from "./public-api.js";
import { createReadApiEndpoints } from "./read-api.js";

export function createBarnacleEndpoints(
	defineEndpoint: DefineBarnacleEndpoint,
) {
	return {
		...createPublicApiEndpoints(defineEndpoint),
		...createReadApiEndpoints(defineEndpoint),
		...createLiveApiEndpoints(defineEndpoint),
	};
}
