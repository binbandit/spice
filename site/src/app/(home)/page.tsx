// The landing: the hero, then six sections, one for each thing Spice does. The sentences about Spice come from
// README.md and docs/navigation.md at build time; the code samples use the same API, broken to fit the panels.
import Link from "next/link";

import { CodePanel } from "@/components/home/code-panel";
import { CommandChip } from "@/components/home/command-chip";
import { Hero } from "@/components/home/hero";
import { Reveal } from "@/components/home/reveal";
import { RichText } from "@/components/home/rich-text";
import { RpcDiagram } from "@/components/home/rpc-diagram";
import { ScreenGraph, ScreenTree } from "@/components/home/screens";
import { SectionHead } from "@/components/home/section-head";
import { StoreModel } from "@/components/home/store-model";
import { Terminal } from "@/components/home/terminal";
import { readReadme, readScreenTree, splitFirstSentence } from "@/lib/readme";
import { githubUrl, tagline } from "@/lib/shared";

const CREATE = "bun create spice-app my-app";

const STORE = `export const notes = declareStore({
  name: "notes",
  dependencies: [],
  create: ({ name, ports }) =>
    createResourceStore({
      name,
      read: () => ports.notes.list(),
    }),
});`;

const EXAMPLE = `export const notesEdge = declareRpcEdge("notes", {
  methods: {
    list: rpcMethod<readonly Note[]>().noArgs,
  },
});

${STORE}

export const NoteList = () => {
  const list = useStoreValue(notes);
  if (list.status !== "ready") {
    return <p>No notes yet.</p>;
  }
  return (
    <ul>
      {list.value.map((note) => (
        <li key={note.id}>{note.title}</li>
      ))}
    </ul>
  );
};`;

const EDGE = `export const notesEdge = declareRpcEdge("notes", {
  methods: {
    list: rpcMethod<readonly Note[]>().noArgs,
    update: rpcMethod<Note>().args({
      id: rpcString(),
      title: rpcOptional(rpcString()),
    }),
  },
});`;

const Arrow = () => (
  <span aria-hidden="true" className="arrow-glyph">
    &rarr;
  </span>
);

const Home = async () => {
  const [readme, tree] = await Promise.all([readReadme(), readScreenTree()]);
  // The hero says the first sentence of the pitch; the first section goes on from there.
  const pitch = splitFirstSentence(readme.pitch);

  return (
    <main>
      <Hero
        code={<CodePanel code={STORE} label="notes.tsx store declaration" />}
      >
        <div className="hero-headline-mask">
          <h1 className="hero-headline">{tagline}</h1>
        </div>
        <div className="hero-sub-group">
          <p className="hero-summary">
            <RichText spans={pitch.first} />
          </p>
          <div className="hero-chip-row">
            <CommandChip command={CREATE} />
          </div>
          <div className="hero-links">
            <Link className="arrow-link" href="/docs">
              <Arrow />
              <span>Read the docs</span>
            </Link>
            <a
              className="arrow-link"
              href={githubUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <Arrow />
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </Hero>

      <section
        aria-labelledby="quickstart"
        className="doc-section home-container"
      >
        <SectionHead
          id="quickstart"
          number={1}
          title="60 seconds to a running app"
        >
          <RichText spans={pitch.rest} />
        </SectionHead>
        <div className="section-body two-col">
          <div>
            <div className="body-copy">
              <p>
                Run the starter and open the app. Every screen reads a store
                through useStoreValue; nothing loads until a reader mounts.
              </p>
            </div>
            <Reveal className="chip-stack">
              {readme.commands.map((command, index) => (
                <CommandChip
                  className="chip-reveal"
                  command={command}
                  key={command}
                  style={{ transitionDelay: `${index * 80}ms` }}
                />
              ))}
            </Reveal>
          </div>
          <div className="sample-code-478">
            <div className="sample-label">
              A store, a backend edge, and a component that reads both
            </div>
            <CodePanel code={EXAMPLE} label="notes.tsx" />
            <div className="package-line">Package: create-spice-app</div>
          </div>
        </div>
      </section>

      <section aria-labelledby="stores" className="doc-section home-container">
        <SectionHead
          id="stores"
          large
          number={2}
          title="Demand-driven stores, two kinds of commit"
        >
          <RichText spans={readme.reason("Demand-driven")} />
        </SectionHead>
        <div className="section-body two-col store-col">
          <div className="body-copy">
            <p>
              <RichText spans={readme.reason("Two kinds")} />
            </p>
            <p>
              Try it: mount the list, watch the store load and settle, then push
              notes from the server while it is mounted.
            </p>
          </div>
          <StoreModel />
        </div>
      </section>

      <section aria-labelledby="rpc" className="doc-section home-container">
        <SectionHead id="rpc" large number={3} title="Typed RPC edges">
          <RichText spans={readme.reason("Typed RPC")} />
        </SectionHead>
        <div className="section-body two-col">
          <div className="body-copy">
            <p>
              Replies travel as envelopes; the client unwraps them and throws
              EdgeCallFailure when a call fails. In an app, edge clients are
              ports: built once at boot and handed to the stores, which call
              them. Components never do.
            </p>
          </div>
          <div>
            <div className="sample-code-478">
              <div className="sample-label">One edge, declared once</div>
              <CodePanel code={EDGE} label="The notes edge" lang="ts" />
            </div>
            <RpcDiagram />
            <div className="package-line mt-20">
              Packages: @usespice/rpc, @usespice/transport-memory,
              @usespice/transport-message-port, @usespice/transport-tauri,
              @usespice/transport-frames, spice-edge and spice-edge-tauri (Rust
              crates)
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="screens" className="doc-section home-container">
        <SectionHead id="screens" number={4} title="Screens are files">
          <RichText spans={readme.reason("File-based")} />
        </SectionHead>
        <div className="section-body screens-grid">
          <div>
            <div className="body-copy">
              <p>
                Every screen lives in its own folder with an entrypoint, a view
                and optional loading and error states. The spice() Vite plugin
                reads the folders; links are typed values, and a deep link opens
                the same screen from outside the app.
              </p>
            </div>
            <ScreenTree tree={tree} />
          </div>
          <div>
            <ScreenGraph />
            <div className="package-line mt-20">
              Packages: @usespice/navigation, @usespice/deep-links,
              @usespice/scheduling
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="devtools"
        className="doc-section home-container"
      >
        <SectionHead id="devtools" number={5} title="Inspectable while it runs">
          <RichText spans={readme.reason("Inspectable")} /> The overlay opens
          with Alt+Shift+D.
        </SectionHead>
        <div className="section-body two-col">
          <div className="body-copy">
            <p>
              The same state the app renders is readable from outside it. Query
              stores by name, watch them commit, and point an agent at a running
              app instead of a screenshot.
            </p>
          </div>
          <div>
            <div className="sample-label">
              spice-devtools, from a terminal or an agent
            </div>
            <Terminal />
            <div className="package-line mt-20">
              Package: @usespice/devtools
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="starter"
        className="doc-section last-section home-container"
      >
        <SectionHead id="starter" number={6} title="Start from a working app">
          The starter has a store, a backend worker, two screens, tests and the
          devtools. Its AGENTS.md tells a coding agent how to grow it.
        </SectionHead>
        <div className="section-body">
          <div className="body-copy">
            <p>
              Create the app, then change one screen and watch the store commit.
              From here:
            </p>
          </div>
          <div className="starter-actions">
            <CommandChip command={CREATE} />
          </div>
          <div className="starter-links">
            <Link className="arrow-link" href="/docs/agents/building-an-app">
              <Arrow />
              <span>Building an app on Spice</span>
            </Link>
            <Link className="arrow-link" href="/docs/testing">
              <Arrow />
              <span>Testing apps</span>
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
};

export default Home;
