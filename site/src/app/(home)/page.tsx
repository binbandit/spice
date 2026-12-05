// The landing is one sortie over the desert: take-off, instruments, flight lines, terrain, ground control,
// landing. Every word on it comes from README.md and the docs at build time.
import { highlight } from "fumadocs-core/highlight";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import Link from "next/link";

import { Checklist } from "@/components/home/checklist";
import { CopyCommand } from "@/components/home/copy-command";
import { FlightLinesMap } from "@/components/home/flight-lines";
import { Tower } from "@/components/home/ground-control";
import { Instrument } from "@/components/home/instrument";
import { Live } from "@/components/home/live";
import { RichText } from "@/components/home/rich-text";
import { Manifest, StageHeader } from "@/components/home/stage";
import { ScreenTree, TerrainChart } from "@/components/home/terrain-map";
import { OrniMark } from "@/components/mark";
import { RidgeEdge } from "@/components/scene/edge";
import { Hero } from "@/components/scene/hero";
import { LandingScene } from "@/components/scene/landing";
import {
  readReadme,
  readScreenTree,
  readVersion,
  splitFirstSentence,
  wrapComments,
} from "@/lib/readme";
import { githubUrl, tagline } from "@/lib/shared";
import { shikiThemes } from "@/lib/shiki";

const CREATE = "bun create orni-app my-app";

const code = (source: string, lang: "tsx" | "ts") =>
  highlight(source, {
    components: { pre: Pre },
    // Both themes as CSS variables, like the docs pages, so the page theme picks the colors.
    defaultColor: false,
    lang,
    themes: shikiThemes,
  });

const Home = async () => {
  const [readme, version, tree] = await Promise.all([
    readReadme(),
    readVersion(),
    readScreenTree(),
  ]);
  const edgeSource = /export const notesEdge[\s\S]+?\n\}\);/u.exec(
    readme.example
  )?.[0];
  if (edgeSource === undefined) {
    throw new Error("README.md's example no longer declares notesEdge");
  }
  const [example, edge] = await Promise.all([
    code(wrapComments(readme.example, 72), "tsx"),
    code(edgeSource, "ts"),
  ]);
  const reason = (title: string) => {
    const found = readme.reasons.find((entry) => entry.title.startsWith(title));
    if (found === undefined) {
      throw new Error(`README.md's "Why Orni" lost "${title}"`);
    }
    return found;
  };
  const rows = new Map(readme.packages.map((row) => [row.folder, row]));
  const packagesIn = (...folders: string[]) =>
    folders.map((folder) => rows.get(folder));
  // The hero says the first sentence of the pitch; Take-off goes on from there.
  const pitch = splitFirstSentence(readme.pitch);

  return (
    <>
      <Hero
        command={CREATE}
        crates={
          readme.packages
            .filter((row) => row.folder === "crates")
            .flatMap((row) => row.names).length
        }
        packages={
          readme.packages.filter((row) => row.folder !== "crates").length
        }
        pitch={pitch.first.map((span) => span.text).join("")}
        title={tagline}
        version={version}
      />

      <section aria-labelledby="take-off" className="stage stage-takeoff">
        <RidgeEdge seed={3} />
        <Live />
        <div className="stage-inner">
          <StageHeader
            id="take-off"
            name="Take-off"
            stage={1}
            title="Airborne in sixty seconds"
          >
            <p>
              <RichText spans={pitch.rest} />
            </p>
          </StageHeader>
          <div className="takeoff-grid">
            <div className="takeoff-brief">
              <Checklist commands={readme.commands} />
              <p>
                <RichText spans={readme.exampleIntro} />
              </p>
              <p>
                <RichText spans={readme.exampleOutro} />
              </p>
              <Manifest rows={packagesIn("packages/create-orni-app")} />
            </div>
            <CodeBlock
              className="stage-code"
              title="notes.tsx"
              viewportProps={{ className: "max-h-none" }}
            >
              {example}
            </CodeBlock>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="instruments"
        className="stage stage-instruments"
      >
        <RidgeEdge contours seed={5} />
        <Live />
        <div className="stage-inner">
          <StageHeader
            id="instruments"
            name="Instruments"
            stage={2}
            title="Demand-driven stores, two kinds of commit"
          >
            {[reason("Demand-driven"), reason("Two kinds")].map((entry) => (
              <p key={entry.title}>
                <strong>{entry.title}.</strong> <RichText spans={entry.body} />
              </p>
            ))}
          </StageHeader>
          <Instrument />
          <Manifest rows={packagesIn("packages/core", "packages/react")} />
        </div>
      </section>

      <section aria-labelledby="flight-lines" className="stage stage-lines">
        <RidgeEdge seed={7} />
        <Live />
        <div className="stage-inner">
          <div className="split">
            <StageHeader
              id="flight-lines"
              name="Flight lines"
              stage={3}
              title="Typed RPC edges"
            >
              <p>
                <RichText spans={reason("Typed RPC").body} />
              </p>
              <CodeBlock
                className="stage-code"
                title="the contract both sides import"
              >
                {edge}
              </CodeBlock>
            </StageHeader>
            <FlightLinesMap />
          </div>
          <Manifest
            rows={packagesIn(
              "packages/rpc",
              "packages/transport-memory",
              "packages/transport-message-port",
              "packages/transport-tauri",
              "packages/transport-frames",
              "crates"
            )}
          />
        </div>
      </section>

      <section aria-labelledby="terrain" className="stage stage-terrain">
        <RidgeEdge contours seed={11} />
        <Live />
        <div className="stage-inner">
          <div className="split">
            <StageHeader
              id="terrain"
              name="Terrain"
              stage={4}
              title="Screens are files"
            >
              <p>
                <RichText spans={reason("File-based").body} />
              </p>
              <ScreenTree tree={tree} />
            </StageHeader>
          </div>
          <TerrainChart />
          <Manifest
            rows={packagesIn(
              "packages/navigation",
              "packages/deep-links",
              "packages/scheduling"
            )}
          />
        </div>
      </section>

      <section aria-labelledby="ground-control" className="stage stage-tower">
        <RidgeEdge seed={13} />
        <Live />
        <div className="stage-inner">
          <StageHeader
            id="ground-control"
            name="Ground control"
            stage={5}
            title="Inspectable while it runs"
          >
            <p>
              <RichText spans={reason("Inspectable").body} />
            </p>
          </StageHeader>
          <Tower />
          <Manifest rows={packagesIn("packages/devtools")} />
        </div>
      </section>

      <section aria-labelledby="landing" className="stage stage-landing">
        <RidgeEdge seed={17} />
        <Live />
        <div className="stage-inner landing-copy">
          <StageHeader
            id="landing"
            name="Landing"
            stage={6}
            title="Start from a working app"
          >
            <p>
              The starter has a store, a backend worker, two screens, tests and
              the devtools. Its <code>AGENTS.md</code> tells a coding agent how
              to grow it.
            </p>
          </StageHeader>
          <div className="landing-actions">
            <CopyCommand command={CREATE} tone="hud" />
            <Link className="hero-link" href="/docs/agents/building-an-app">
              Building an app on Orni
            </Link>
            <Link className="hero-link" href="/docs/testing">
              Testing apps
            </Link>
          </div>
        </div>
        <LandingScene />
        <footer className="site-footer">
          <span className="site-footer-mark">
            <OrniMark className="size-5" />
            {tagline}
          </span>
          <span className="site-footer-links">
            <Link href="/docs">Docs</Link>
            <a href={githubUrl}>GitHub</a>
          </span>
        </footer>
      </section>
    </>
  );
};

export default Home;
