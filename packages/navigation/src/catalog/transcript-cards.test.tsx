// Transcript cards render through their discovered view: loaded once, shared by the hook and the loader.
import { expect, test } from "bun:test";

import { act, render, screen } from "@testing-library/react";
import { Suspense } from "react";

import { buildCatalogFromModules } from "@/catalog/catalog";
import { loadTranscriptCard } from "@/catalog/transcript-cards";
import { defineTranscriptCard } from "@/entrypoints/transcript-card";
import { useTranscriptCard } from "@/react/hooks";
import type { TranscriptCardProps } from "@/react/props";

const settle = (): Promise<undefined> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, 0);
  return promise;
};

const RunCard = ({ entry }: TranscriptCardProps) => (
  <p>ran {typeof entry === "string" ? entry : "?"}</p>
);

test("useTranscriptCard suspends until the card's view loads, then renders it with the entry", async () => {
  let loads = 0;
  const catalog = buildCatalogFromModules([
    {
      module: { default: defineTranscriptCard({ placeholderHeight: 24 }) },
      path: "/features/chat/cards/tool/run/card.ts",
    },
    {
      module: () => {
        loads += 1;
        return Promise.resolve({ default: RunCard });
      },
      path: "/features/chat/cards/tool/run/view.tsx",
    },
  ]);
  const card = catalog.transcriptCardsByProtocolKey["tool:run"];
  if (card === undefined) {
    throw new Error("expected the tool:run card");
  }
  const Row = () => {
    const View = useTranscriptCard(card);
    // oxlint-disable-next-line react/static-components -- the card's module component, loaded once; not created here
    return <View entry="ls" />;
  };
  await act(async () => {
    render(
      <Suspense fallback={<p>loading</p>}>
        <Row />
      </Suspense>
    );
    await settle();
  });
  expect(screen.getByText("ran ls")).toBeTruthy();
  expect(await loadTranscriptCard(card)).toBe(RunCard);
  expect(loads).toBe(1);
});
