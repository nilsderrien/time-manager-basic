/**
 * Ordered list of every schema migration.
 *
 * Add new migrations at the end of the array and never rename or edit one
 * that has already been applied somewhere: its name is what `SequelizeMeta`
 * records. Each migration must provide a working `down`.
 */
import type { Migration } from "../migration.js";

export const migrations: Migration[] = [];
