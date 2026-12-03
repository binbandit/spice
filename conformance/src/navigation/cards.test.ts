// Transcript cards: `<feature>/cards/<entryKind>/<entryType>/card.ts` plus a lazy `view.tsx`, discovered with the
// entrypoints and keyed by protocol key (research/01b-dune-navigation.md 2.2).

import { describe, expect, test } from "bun:test";

import type {
  CatalogModule,
  TranscriptCardDeclaration,
} from "@/impl/navigation-types";
import { navigation } from "@/support/navigation";
import { required } from "@/support/required";

const { buildCatalogFromModules, defineTranscriptCard } = navigation;
const loadTranscriptCard = required(
  navigation.loadTranscriptCard,
  "navigation.loadTranscriptCard"
);

const CardView = () => null;
const cardModules = (folder: string, declaration: unknown): CatalogModule[] => [
  { module: { default: declaration }, path: `${folder}/card.ts` },
  {
    module: () => Promise.resolve({ default: CardView }),
    path: `${folder}/view.tsx`,
  },
];
const runCard = (): TranscriptCardDeclaration =>
  defineTranscriptCard({ frame: "message", placeholderHeight: 40 });

const discoveryError = (
  modules: readonly CatalogModule[],
  options?: Parameters<typeof buildCatalogFromModules>[1]
) => {
  try {
    buildCatalogFromModules(modules, options);
  } catch (error) {
    expect((error as Error).name).toBe("CatalogValidationError");
    return (error as Error).message;
  }
  throw new Error("expected discovery to fail");
};

describe("transcript cards", () => {
  test("defineTranscriptCard returns a frozen declaration", () => {
    const card = runCard();
    expect(card).toEqual({
      frame: "message",
      kind: "transcript-card",
      placeholderHeight: 40,
    });
    expect(Object.isFrozen(card)).toBe(true);
  });

  test("discovery lists each card with its feature, entry kind and type, keyed by protocol key", () => {
    const catalog = buildCatalogFromModules(
      cardModules("/features/chat/cards/tool/run", runCard())
    );
    expect(catalog.transcriptCards).toHaveLength(1);
    expect(catalog.transcriptCardsByProtocolKey["tool:run"]).toBe(
      catalog.transcriptCards[0]
    );
    expect(catalog.transcriptCards[0]).toMatchObject({
      entryKind: "tool",
      entryType: "run",
      feature: "chat",
      frame: "message",
      kind: "transcript-card",
      placeholderHeight: 40,
      protocolKey: "tool:run",
      sourcePath: "/features/chat/cards/tool/run/card.ts",
    });
  });

  test("frame defaults to timeline", () => {
    const catalog = buildCatalogFromModules(
      cardModules(
        "/features/chat/cards/tool/run",
        defineTranscriptCard({ placeholderHeight: 1 })
      )
    );
    expect(catalog.transcriptCards[0]?.frame).toBe("timeline");
  });

  test("loadTranscriptCard resolves with the default export of the card's view.tsx", async () => {
    const catalog = buildCatalogFromModules(
      cardModules("/features/chat/cards/tool/run", runCard())
    );
    const card = catalog.transcriptCardsByProtocolKey["tool:run"];
    if (card === undefined) {
      throw new Error("expected the tool:run card");
    }
    await expect(loadTranscriptCard(card)).resolves.toBe(CardView);
  });

  test("a card needs a view.tsx and a default export made by defineTranscriptCard", () => {
    expect(
      discoveryError([
        {
          module: { default: runCard() },
          path: "/features/chat/cards/tool/run/card.ts",
        },
      ])
    ).toContain(
      '/features/chat/cards/tool/run/card.ts is missing lazy sibling "/features/chat/cards/tool/run/view.tsx"; add view.tsx'
    );
    expect(
      discoveryError(
        cardModules(
          "/features/chat/cards/tool/run",
          navigation.defineEntrypoint()
        )
      )
    ).toContain(
      "/features/chat/cards/tool/run/card.ts default export must be created with defineTranscriptCard(...)"
    );
  });

  test("placeholderHeight must be a finite positive number", () => {
    expect(
      discoveryError(
        cardModules(
          "/features/chat/cards/tool/run",
          defineTranscriptCard({ placeholderHeight: -1 })
        )
      )
    ).toContain(
      "/features/chat/cards/tool/run/card.ts must declare placeholderHeight as a finite positive number"
    );
  });

  test("two cards with one protocol key fail discovery", () => {
    expect(
      discoveryError([
        ...cardModules("/features/chat/cards/tool/run", runCard()),
        ...cardModules("/features/other/cards/tool/run", runCard()),
      ])
    ).toContain(
      'Duplicate transcript-card protocol key "tool:run" is declared by /features/chat/cards/tool/run/card.ts and /features/other/cards/tool/run/card.ts'
    );
  });

  test("a transcript schema rejects cards for unknown entry kinds or types", () => {
    const modules = cardModules("/features/chat/cards/tool/run", runCard());
    expect(
      discoveryError(modules, {
        transcriptCardSchema: new Map([["message", new Set(["text"])]]),
      })
    ).toContain(
      '/features/chat/cards/tool/run/card.ts claims entry kind "tool", which the transcript schema does not define; known kinds are message'
    );
    expect(
      discoveryError(modules, {
        transcriptCardSchema: new Map([["tool", new Set(["edit"])]]),
      })
    ).toContain(
      '/features/chat/cards/tool/run/card.ts claims "tool:run", which is not a transcript tool type; nothing would ever dispatch to this card. Known types: edit'
    );
    expect(
      buildCatalogFromModules(modules, {
        transcriptCardSchema: new Map([["tool", new Set(["run"])]]),
      }).transcriptCards
    ).toHaveLength(1);
  });
});
