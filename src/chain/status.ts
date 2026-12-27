/** Ledger status bit flags (types/keys.go). Kept free of transport imports
 * so the static site builder and the games can use the same definitions. */
export const STATUS_FLAGS = { materialized: 1, built: 2, online: 4, stored: 8, hidden: 16, destroyed: 32, locked: 64, shippedIn: 128, shippedOut: 256 } as const;
