import { randomBytes } from "node:crypto";

import { ERROR_CODES, renderError, type ToolName } from "@fortrip/agent-contract";

import { EXIT, type ExitCode } from "./exit-codes.ts";

export { EXIT, type ExitCode };

/** The v1 error envelope (spec §11), as Fortrip sent it or as the CLI
 *  answers a request it refused to send. */
export interface ErrorEnvelope {
  error: { code: string; message?: unknown; [field: string]: unknown };
}

/**
 * A failure the CLI reports on stderr and exits with `exitCode`. `envelope`
 * is Fortrip's error, when there is one; `details` are the CLI's own facts
 * about it (`loginUrl`, `tokenSource`, the HTTP `status`, …).
 */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode: ExitCode,
    readonly details: Record<string, unknown> = {},
    readonly envelope?: ErrorEnvelope,
  ) {
    super(message);
  }
}

/** The request id of an error the CLI makes itself (`local_<hex>`): the
 *  contract's envelope requires one, and no Fortrip request was made. */
export function localRequestId(): string {
  return `local_${randomBytes(10).toString("hex")}`;
}

/** Said alongside a command's result, or its error, as `name: value` lines
 *  (`warning`, `recoveryFile`): after the result on stdout as text, on stderr
 *  with `--json`, where stdout and the error's JSON stay the API's own. */
export const notices: Record<string, unknown> = {};

export function usageError(message: string): CliError {
  return new CliError(message, EXIT.usage);
}

/** `name: value` lines; a value that isn't a string is shown as JSON. */
export function fieldLines(fields: Record<string, unknown>): string[] {
  return Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
}

/** Facts about an error that `--json` puts in the error object itself, as
 *  Fortrip's envelope has them: `details.issues` lists the fields of a
 *  request the CLI refused to send. */
const ERROR_FIELDS = new Set(["retryable", "retryAfterSeconds", "details"]);

/** The code of a CLI's own error, by its exit code: Fortrip's code for the
 *  same kind of failure, `service_unavailable` for a retryable one (no
 *  answer, a lock held, a 429 that isn't Fortrip's `rate_limited`, which
 *  would name the limit), and `cli_error` for anything else. */
function localCode(failure: CliError): string {
  switch (failure.exitCode) {
    case EXIT.usage:
      return "invalid_request";
    case EXIT.unauthenticated:
      return "unauthenticated";
    default:
      return failure.details.retryable === true ? "service_unavailable" : "cli_error";
  }
}

/** One line per issue: `- Field /pointer: message`, as the contract renders
 *  the API's. An issue whose message already names the flag or the argument
 *  the value was typed as (`--hotel: …`, `--total is required`, `<orderId>:
 *  …`) is that message alone: a flag given more than once comes with the value
 *  typed, so the pointer says nothing a flag does not. */
function issueLines(details: unknown): string[] | null {
  const issues = (details as { issues?: unknown } | null)?.issues;
  if (!Array.isArray(issues)) return null;
  return issues.map((issue: { pointer?: unknown; message?: unknown }) =>
    /^(?:--|<)/.test(String(issue.message)) ? `- ${issue.message}` : `- Field ${issue.pointer}: ${issue.message}`,
  );
}

/**
 * What stderr says about a failure.
 *
 * As text: Fortrip's error as the contract renders it (with the HTTP status
 * only for a code this version doesn't know), or `Error: <message>` and the
 * issues of a request the CLI refused; then the CLI's own facts and the
 * notices, one `name: value` line each. `client_outdated` is the service's
 * message as it came and nothing else of the error: it says what happened
 * and the command that updates the CLI.
 *
 * With `--json`, first one line: `{ error, ...facts }`, where `error`
 * is Fortrip's error object, or one shaped like it for the CLI's own
 * (`{ code, message, retryable, requestId, retryAfterSeconds?, details? }`,
 * the request id a `local_…` one, and `details` as the contract requires for
 * the code: an `invalid_request` lists its issues, none for an error of the
 * command line itself); the other facts sit beside it. The notices follow it,
 * one `name: value` line each, as in text.
 */
export function formatError(failure: CliError, json: boolean, tool?: ToolName): string {
  const fromApi = failure.envelope?.error;
  const inError = (name: string) => (fromApi ? Object.hasOwn(fromApi, name) : ERROR_FIELDS.has(name));
  const own = Object.entries(failure.details);
  if (json) {
    const code = localCode(failure);
    const error = fromApi ?? {
      code,
      message: failure.message,
      retryable: failure.details.retryable === true,
      requestId: localRequestId(),
      ...(code === "invalid_request" ? { details: { issues: [] } } : {}),
      ...Object.fromEntries(own.filter(([n]) => inError(n) && n !== "retryable")),
    };
    const line = JSON.stringify({ error, ...Object.fromEntries(own.filter(([n]) => !inError(n))) });
    return [line, ...fieldLines(notices)].join("\n");
  }
  const lines: string[] = [];
  if (fromApi?.code === "client_outdated" && typeof fromApi.message === "string") {
    lines.push(fromApi.message);
  } else if (fromApi) {
    const status = failure.details.status;
    const known = Object.hasOwn(ERROR_CODES, fromApi.code);
    lines.push(renderError(failure.envelope, known || typeof status !== "number" ? undefined : status, "cli", { tool }));
    // What the CLI adds to Fortrip's message, such as what to do next.
    if (failure.message !== fromApi.message) lines.push(failure.message);
    lines.push(...fieldLines(Object.fromEntries(own.filter(([n]) => !inError(n) && n !== "status"))));
  } else {
    const { details, ...facts } = failure.details;
    lines.push(`Error: ${failure.message}`, ...(issueLines(details) ?? fieldLines({ details })), ...fieldLines(facts));
  }
  lines.push(...fieldLines(notices));
  return lines.join("\n");
}
