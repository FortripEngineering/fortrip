import { DOCS_ORIGIN, REPOSITORY_URL } from "@fortrip/agent-contract";
import { CopyMarkdownButton, OpenMenu, RailActions } from "@/components/page-menus";
import { PostmanActions } from "@/components/postman-actions";
import { type Lang, UI } from "@/lib/i18n";
import { POSTMAN_FILENAME, POSTMAN_PATH } from "@/lib/openapi/postman";
import { contentOnGitHub } from "@/lib/site";

/** Under a page's title: copy its Markdown, or open it on GitHub, as
 *  Markdown, or in an AI chat that reads it from the docs origin. A page
 *  without `source` (`content/docs/...`) is generated and has no file to open.
 *  A page of the HTTP API adds the API's Postman collection. With `rail`, the
 *  block under the table of contents. */
export function PageActions({
  lang,
  url,
  markdownUrl,
  source,
  postman = false,
  rail = false,
  className = "",
}: {
  lang: Lang;
  url: string;
  markdownUrl: string;
  source?: string;
  postman?: boolean;
  rail?: boolean;
  className?: string;
}) {
  const t = UI[lang];
  const targets = { t, markdownUrl, githubUrl: source && contentOnGitHub(REPOSITORY_URL, source), pageUrl: `${DOCS_ORIGIN}${url}` };
  const postmanMenu = postman && (
    <PostmanActions t={t} path={POSTMAN_PATH} url={`${DOCS_ORIGIN}${POSTMAN_PATH}`} filename={POSTMAN_FILENAME} />
  );
  if (rail) {
    return (
      <div className={`flex flex-col items-start gap-3 *:first:w-full ${className}`}>
        <RailActions {...targets} />
        {postmanMenu}
      </div>
    );
  }
  return (
    <div className={`flex flex-row flex-wrap items-center gap-2 pt-2 ${className}`}>
      <CopyMarkdownButton t={t} markdownUrl={markdownUrl} />
      <OpenMenu {...targets} />
      {postmanMenu}
    </div>
  );
}
