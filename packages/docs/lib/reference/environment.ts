import { ENVIRONMENT, type EnvVar } from "../../../cli/src/environment.ts";

/** A variable a reader sets: the CLI's, less those only Fortrip's own
 *  development uses. */
type PublicName = Extract<EnvVar, { internal: false }>["name"];

/** What each variable does. Keyed by the CLI's public variables, so one the
 *  CLI gains fails the typecheck until it is described. */
const MEANINGS: Record<PublicName, string> = {
  FORTRIP_TOKEN:
    "Use this [API key](/api#api-keys) or access token instead of the saved sign-in, in a remote agent environment or a CI run. An API key works until it is revoked; an access token is short-lived. `fortrip mcp` takes only an access token.",
  FORTRIP_CURRENCY:
    "Default `--currency` for `hotels search`, `hotels offers` and `esims search`: prices and the order are in this currency, unless the user picks another for the order on its payment page.",
};

/** One row per variable a reader sets, in the CLI's order. */
export const ENVIRONMENT_ROWS: Array<{ name: PublicName; meaning: string }> = ENVIRONMENT.flatMap((variable) =>
  variable.internal ? [] : [{ name: variable.name, meaning: MEANINGS[variable.name] }],
);
