import {
  DocsBody,
  DocsPage,
  EditOnGitHub,
} from "fumadocs-ui/layouts/docs/page";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHead } from "@/components/docs/page-head";
import { basePath, githubFileUrl, siteUrl, tagline } from "@/lib/shared";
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
      <PageHead place={placeOf(page.url)} title={page.data.title} />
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
  const ogImage = `${basePath}/brand/spice-og.png`;
  return {
    description: page.data.description,
    openGraph: {
      description: page.data.description,
      images: [
        {
          alt: `Spice - ${tagline}`,
          height: 630,
          url: ogImage,
          width: 1200,
        },
      ],
      siteName: "Spice",
      title: `${page.data.title} | Spice`,
      type: "article",
      url: `${siteUrl}${page.url}/`,
    },
    title: page.data.title,
    twitter: {
      card: "summary_large_image",
      description: page.data.description,
      images: [ogImage],
      title: `${page.data.title} | Spice`,
    },
  };
};
