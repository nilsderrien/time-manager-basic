/**
 * Ordered list of development seeders.
 *
 * Seeders insert fake data for local development only: the CLI refuses to run
 * them unless NODE_ENV is "development", and each seeder checks it again.
 */
import type { Migration } from "../migration.js";
import { developmentDataset } from "./202612140001-development-dataset.js";

export const seeders: Migration[] = [developmentDataset];
