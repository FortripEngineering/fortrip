import { DOCS_ORIGIN, REPOSITORY_URL } from "@fortrip/agent-contract";
import { AskLinks, CopyMarkdownButton, MoreMenu } from "@/components/page-menus";
import { PostmanActions } from "@/components/postman-actions";
import { type Lang, UI } from "@/lib/i18n";
import { POSTMAN_FILENAME, POSTMAN_PATH } from "@/lib/openapi/postman";
import { contentOnGitHub } from "@/lib/site";

/** Under a page's description, a row of text links: copy its Markdown, ask an
 *  AI chat that reads it from the docs origin, or open it elsewhere. A page
 *  without `source` (`content/docs/...`) is generated and has no file to open.
 *  A page of the HTTP API adds the API's Postman collection. */
export function PageActions({
  lang,
  url,
  markdownUrl,
  source,
  postman = false,
}: {
  lang: Lang;
  url: string;
  markdownUrl: string;
  source?: string;
  postman?: boolean;
}) {
  const t = UI[lang];
  const pageUrl = `${DOCS_ORIGIN}${url}`;
  return (
    <div className="flex flex-wrap items-center gap-x-4.5 gap-y-2.5 text-sm font-medium text-fd-muted-foreground md:gap-x-4 md:[&>*+*]:border-s md:[&>*+*]:ps-4">
      <CopyMarkdownButton t={t} markdownUrl={markdownUrl} />
      <AskLinks t={t} pageUrl={pageUrl} />
      {postman && <PostmanActions t={t} path={POSTMAN_PATH} url={`${DOCS_ORIGIN}${POSTMAN_PATH}`} filename={POSTMAN_FILENAME} />}
      <MoreMenu t={t} markdownUrl={markdownUrl} githubUrl={source && contentOnGitHub(REPOSITORY_URL, source)} pageUrl={pageUrl} />
    </div>
  );
}
