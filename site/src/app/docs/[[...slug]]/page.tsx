import {
  DocsBody,
  DocsPage,
  EditOnGitHub,
} from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHead } from "@/components/docs/page-head";
import { githubFileUrl } from "@/lib/shared";
import { placeOf, repoPathOf, source } from "@/lib/source";

interface Props {
  readonly params: Promise<{ readonly slug?: string[] }>;
}

const Page = async ({ params }: Props) => {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (page === undefined) {
    notFound();
  }
  const Body = page.data.body;
  return (
    <DocsPage breadcrumb={{ enabled: false }} toc={page.data.toc}>
      <PageHead
        place={placeOf(page.url)}
        title={page.data.title}
        url={page.url}
      />
      <DocsBody>
        <Body components={defaultMdxComponents} />
      </DocsBody>
      <EditOnGitHub href={githubFileUrl(repoPathOf(page.path))} />
    </DocsPage>
  );
};

export default Page;

export const generateStaticParams = () => source.generateParams();

export const generateMetadata = async ({
  params,
}: Props): Promise<Metadata> => {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (page === undefined) {
    notFound();
  }
  return { description: page.data.description, title: page.data.title };
};
