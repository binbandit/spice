import { highlight } from "fumadocs-core/highlight";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import Link from "next/link";

import { CopyCommand } from "@/components/home/copy-command";
import { DemandDemo } from "@/components/home/demand-demo";
import { RichText } from "@/components/home/rich-text";
import { OrniMark } from "@/components/mark";
import { routeOf } from "@/lib/markdown";
import { readReadme } from "@/lib/readme";
import type { PackageRow } from "@/lib/readme";
import { githubUrl, tagline } from "@/lib/shared";
import { shikiThemes } from "@/lib/shiki";

const CREATE = "bun create orni-app my-app";

// How the package table reads as a map: the model, the wire, the app around it, and the tools.
const groups = [
  { folders: ["packages/core", "packages/react"], title: "Stores and React" },
  {
    folders: [
      "packages/rpc",
      "packages/transport-memory",
      "packages/transport-message-port",
      "packages/transport-tauri",
      "packages/transport-frames",
      "crates",
    ],
    title: "Edges and transports",
  },
  {
    folders: [
      "packages/navigation",
      "packages/deep-links",
      "packages/scheduling",
    ],
    title: "Screens, links and time",
  },
  {
    folders: ["packages/devtools", "packages/create-orni-app"],
    title: "Tools",
  },
] as const;

const primaryButton =
  "inline-flex h-11 items-center rounded-[10px] bg-fd-primary px-5 text-[15px] font-semibold text-fd-primary-foreground transition-[filter] hover:brightness-110";
const secondaryButton =
  "inline-flex h-11 items-center rounded-[10px] border border-fd-border px-5 text-[15px] font-semibold text-fd-foreground transition-colors hover:bg-fd-accent";

const PackageItem = ({ row }: { readonly row: PackageRow }) => (
  <li>
    <Link
      className="group block rounded-lg py-2.5"
      href={routeOf(row.folder) ?? "/docs"}
    >
      <span className="text-fd-foreground decoration-fd-primary/50 font-mono text-[14px] underline-offset-4 group-hover:underline">
        {row.names.join(", ")}
      </span>
      <span className="text-fd-muted-foreground mt-1 block text-[14px] leading-relaxed">
        <RichText spans={row.summary} />
      </span>
    </Link>
  </li>
);

const Home = async () => {
  const readme = await readReadme();
  const example = await highlight(readme.example, {
    components: { pre: Pre },
    // Both themes as CSS variables, like the docs pages, so the page theme picks the colors.
    defaultColor: false,
    lang: "tsx",
    themes: shikiThemes,
  });
  const byFolder = new Map(readme.packages.map((row) => [row.folder, row]));

  return (
    <main className="mx-auto w-full max-w-(--fd-layout-width) px-4">
      <section className="grid items-center gap-14 pt-14 pb-24 sm:pt-20 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-16 lg:pt-24 lg:pb-32">
        <div>
          <h1 className="font-wide max-w-[15ch] text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.035em] text-balance sm:text-[3.4rem] lg:text-[3.85rem]">
            {tagline}
          </h1>
          <p className="text-fd-muted-foreground mt-6 max-w-[34rem] text-[1.0625rem] leading-[1.7] sm:text-lg">
            <RichText spans={readme.pitch} />
          </p>
          <div className="mt-9">
            <CopyCommand command={CREATE} />
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link className={primaryButton} href="/docs">
              Read the docs
            </Link>
            <a className={secondaryButton} href={githubUrl}>
              View on GitHub
            </a>
          </div>
        </div>
        <DemandDemo />
      </section>

      <section className="border-fd-border grid gap-10 border-t py-20 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-16 lg:py-24">
        <div>
          <h2 className="font-wide text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
            One file, end to end
          </h2>
          <p className="text-fd-muted-foreground mt-4 text-[16px] leading-[1.7]">
            <RichText spans={readme.exampleIntro} />
          </p>
          <p className="text-fd-muted-foreground mt-4 text-[16px] leading-[1.7]">
            <RichText spans={readme.exampleOutro} />
          </p>
          <Link
            className="text-fd-primary decoration-fd-primary/40 hover:decoration-fd-primary mt-6 inline-block text-[15px] font-semibold underline underline-offset-4"
            href="/docs/concepts"
          >
            How stores, commits and demand work
          </Link>
        </div>
        <CodeBlock
          className="my-0 min-w-0 text-[13.5px]"
          title="notes.tsx"
          viewportProps={{ className: "max-h-none" }}
        >
          {example}
        </CodeBlock>
      </section>

      <section className="border-fd-border grid gap-x-12 gap-y-12 border-t py-20 sm:grid-cols-2 lg:grid-cols-3 lg:py-24">
        <div>
          <h2 className="font-wide text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
            Why Orni
          </h2>
          <p className="text-fd-muted-foreground mt-4 max-w-[22rem] text-[16px] leading-[1.7]">
            For apps whose data lives somewhere else, and whose screens should
            only ask for what they show.
          </p>
        </div>
        {readme.reasons.map((reason) => (
          <article
            className="border-fd-primary/70 border-t-2 pt-5"
            key={reason.title}
          >
            <h3 className="font-wide text-[1.125rem] font-semibold tracking-[-0.01em]">
              {reason.title}
            </h3>
            <p className="text-fd-muted-foreground mt-3 text-[15px] leading-[1.7]">
              <RichText spans={reason.body} />
            </p>
          </article>
        ))}
      </section>

      <section className="border-fd-border border-t py-20 lg:py-24">
        <div>
          <h2 className="font-wide text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
            The packages
          </h2>
          <p className="text-fd-muted-foreground mt-4 max-w-[36rem] text-[16px] leading-[1.7]">
            Take the ones you need. The core has no React and no DOM, so the
            same stores run in a worker or a main process.
          </p>
        </div>
        <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((group) => (
            <div key={group.title}>
              <h3 className="border-fd-border border-b pb-3 text-[15px] font-semibold">
                {group.title}
              </h3>
              <ul className="mt-2">
                {group.folders.map((folder) => {
                  const row = byFolder.get(folder);
                  return row === undefined ? null : (
                    <PackageItem key={folder} row={row} />
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="border-fd-border bg-fd-card mb-24 grid items-center gap-10 rounded-[18px] border px-6 py-12 sm:px-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:py-16">
        <div className="min-w-0">
          <h2 className="font-wide max-w-[20ch] text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] sm:text-[2.1rem]">
            Start from a working app
          </h2>
          <p className="text-fd-muted-foreground mt-4 max-w-[36rem] text-[16px] leading-[1.7]">
            The starter has a store, a backend worker, two screens, tests and
            the devtools. Its{" "}
            <code className="bg-fd-muted text-fd-foreground rounded-[5px] px-1.5 py-0.5 font-mono text-[0.86em]">
              AGENTS.md
            </code>{" "}
            tells a coding agent how to grow it.
          </p>
          <div className="mt-8">
            <CopyCommand command={CREATE} />
          </div>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-3 text-[15px] font-semibold">
            <Link
              className="text-fd-primary decoration-fd-primary/40 hover:decoration-fd-primary underline underline-offset-4"
              href="/docs/agents/building-an-app"
            >
              Building an app on Orni
            </Link>
            <Link
              className="text-fd-primary decoration-fd-primary/40 hover:decoration-fd-primary underline underline-offset-4"
              href="/docs/testing"
            >
              Testing apps
            </Link>
          </div>
        </div>
        <OrniMark className="text-fd-primary/90 hidden size-40 lg:block" />
      </section>

      <footer className="border-fd-border text-fd-muted-foreground flex flex-wrap items-center justify-between gap-4 border-t py-8 text-[14px]">
        <span className="flex items-center gap-2.5">
          <OrniMark className="text-fd-primary size-5" />
          {tagline}
        </span>
        <span className="flex gap-6">
          <Link className="hover:text-fd-foreground" href="/docs">
            Docs
          </Link>
          <a className="hover:text-fd-foreground" href={githubUrl}>
            GitHub
          </a>
        </span>
      </footer>
    </main>
  );
};

export default Home;
