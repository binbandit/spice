import type { ComponentType } from "react";

import type { TranscriptCardEntry } from "@/catalog/catalog";
import { cardRecordOf } from "@/catalog/records";
import type { TranscriptCardProps } from "@/react/props";

/**
 * Loads a discovered card's view (its `view.tsx` default export). The load runs once: later calls, and
 * `useTranscriptCard`, share it.
 */
export const loadTranscriptCard = async (
  card: TranscriptCardEntry
): Promise<ComponentType<TranscriptCardProps>> =>
  await cardRecordOf(card).view.load();
