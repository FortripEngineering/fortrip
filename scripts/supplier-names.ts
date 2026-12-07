/** The supplier's names, from the environment (a CI secret) so that this
 *  repository carries none, comma-separated. Unset, as on a fork or a laptop,
 *  there is nothing to look for: null, and the checks that need it skip. */
const names = (process.env.SUPPLIER_DENYLIST ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);

export const SUPPLIER: RegExp | null =
  names.length > 0
    ? new RegExp(names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i")
    : null;

export const NO_LIST = SUPPLIER ? false : "SUPPLIER_DENYLIST is not set";
