/**
 * Erzeugt von scripts/update-sku-names.mjs aus Microsofts Liste
 * "Product names and service plan identifiers for licensing".
 * Leer, bis das Skript einmal gelaufen ist; dann gilt die kuratierte Liste.
 */

export const GENERATED_SKU_NAMES: Readonly<Record<string, string>> = {};
