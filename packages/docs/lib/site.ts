import { CONTRACT_VERSION } from "@fortrip/agent-contract";

/** The version these docs describe while it is only a release candidate, null
 *  once it is released. Every page and `llms.txt` say so. */
export const UNRELEASED = /^(.+)-rc\.\d+$/.exec(CONTRACT_VERSION)?.[1] ?? null;

/** The site's name and one-line summary: its title, `llms.txt` and Open Graph. */
export const SITE = {
  name: "Fortrip Docs",
  description: "Connect an AI agent to Fortrip to search, price and book hotels.",
};

/** Fortrip's policies on its website, linked from every page's footer and the FAQ. */
export const POLICIES = {
  terms: "https://fortrip.ai/terms",
  privacy: "https://fortrip.ai/privacy",
  bookingConditions: "https://fortrip.ai/booking-conditions",
} as const;

/** An MDX page's source on GitHub, on the branch the live docs come from.
 *  `source` is its path under `content/docs`. */
export const contentOnGitHub = (repositoryUrl: string, source: string) =>
  `${repositoryUrl}/blob/stable/packages/docs/content/docs/${source}`;

/** The footer on every page, in order. */
export const FOOTER_LINKS = [
  { key: "forAgents", text: "Fortrip for agents", url: "https://fortrip.ai/agents" },
  { key: "terms", text: "Terms", url: POLICIES.terms },
  { key: "privacy", text: "Privacy", url: POLICIES.privacy },
  { key: "bookingConditions", text: "Booking conditions", url: POLICIES.bookingConditions },
  { key: "support", text: "Support", url: "/faq#support" },
] as const;
