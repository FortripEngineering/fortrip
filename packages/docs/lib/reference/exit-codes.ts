import { EXIT, EXIT_BY_STATUS } from "../../../cli/src/exit-codes.ts";

type ExitName = keyof typeof EXIT;

/** How an error code the CLI doesn't know exits, from the CLI's own mapping:
 *  "400 → 2, 401 → 3, 429 → 4, any other status 1". */
const byStatus = [
  ...Object.entries(EXIT_BY_STATUS).map(([status, exit]) => `${status} → ${exit}`),
  `any other status ${EXIT.error}`,
].join(", ");

/** What each exit code means. Keyed by the CLI's exit names, so an exit code
 *  the CLI gains fails the typecheck until it is described. */
const MEANINGS: Record<ExitName, string> = {
  ok: "Success.",
  error: `Any other error. An error code the CLI doesn't know exits by its HTTP status: ${byStatus}.`,
  usage:
    "Invalid arguments, found by the CLI or answered as `invalid_request`. Found by the CLI, nothing is sent, and each issue names the flag it was typed as (`--total is required`), or its JSON Pointer when the value came from `--body`. `orders cancel` without `--max-penalty` is one of these.",
  unauthenticated:
    'Not signed in, or the saved sign-in is no longer accepted (`unauthenticated`). stderr normally includes `loginUrl` and `userCode`: show them to the user and rerun the command once they have approved. When `FORTRIP_TOKEN` is set and Fortrip rejects it, stderr has `tokenSource: "FORTRIP_TOKEN"` and no link: replace or unset the token.',
  rateLimited:
    "Rate limited (`rate_limited`). stderr says after how many seconds to retry: `Retryable: retry after 7 s.` as text, `retryAfterSeconds` in the error with `--json`.",
  clientOutdated:
    "This version of the CLI is too old for Fortrip (`client_outdated`). stderr is Fortrip's message, with the command that updates the CLI: update it, then run the command again.",
};

const MEANINGS_ZH: Record<ExitName, string> = {
  ok: "成功。",
  error: "其他错误。检查错误码、HTTP 状态和请求 ID。",
  usage: "参数错误。检查选项和请求体，按提示修正 `invalid_request` 指出的字段。",
  unauthenticated: "未登录或授权已失效。向用户展示 `loginUrl` 和 `userCode`，授权后重跑原命令。若仅返回 `tokenSource`，请在本地更新或移除 `FORTRIP_TOKEN`。",
  rateLimited: "请求过多。按 stderr 提示的秒数等待，使用 `--json` 时读取 `retryAfterSeconds`。",
  clientOutdated: "CLI 版本过旧。按提示更新到指定版本，本地 MCP 桥接也要更新并重启。",
};

/** One row per CLI exit code, in the CLI's order. */
export const EXIT_ROWS: Array<{ code: number; meaning: string; meaningZh: string }> = (Object.keys(EXIT) as ExitName[]).map(
  (name) => ({ code: EXIT[name], meaning: MEANINGS[name], meaningZh: MEANINGS_ZH[name] }),
);
