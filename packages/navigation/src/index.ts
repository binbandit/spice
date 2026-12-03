export { VIEW_TRANSITION_PREFIX } from "@/brand";
export {
  available,
  evaluateEntrypointAvailability,
  hidden,
  retained,
  unavailable,
} from "@/availability";
export type { Availability, AvailabilityPolicy } from "@/availability";
export { buildCatalogFromModules } from "@/catalog/catalog";
export type {
  Catalog,
  CatalogEntry,
  CatalogOptions,
  TranscriptCardEntry,
} from "@/catalog/catalog";
export type { CatalogModule } from "@/catalog/modules";
export { declareSurfaces } from "@/catalog/surfaces";
export type {
  KeepPolicy,
  SlotKind,
  SurfaceOptions,
  Surfaces,
} from "@/catalog/surfaces";
export { CatalogValidationError } from "@/catalog/validation-error";
export { defineEntrypoint } from "@/entrypoints/declaration";
export { EntrypointLinkWithoutIdentityError } from "@/entrypoints/identity-error";
export { EntrypointLinkBeforeDiscoveryError } from "@/entrypoints/link-errors";
export { defineTranscriptCard } from "@/entrypoints/transcript-card";
export type {
  TranscriptCardDeclaration,
  TranscriptCardOptions,
} from "@/entrypoints/transcript-card";
export type {
  Disposition,
  EntrypointDeclaration,
  EntrypointOptions,
  NavContext,
  PreloadCause,
  ResolveOutcome,
  TilesetRouteConfig,
} from "@/entrypoints/types";
export { locationText, sameLink } from "@/links/link";
export { parseLocation } from "@/links/location";
export type { ParsedLocation, ParseFailure } from "@/links/location";
export { external, handled, redirect } from "@/links/outcomes";
export type {
  External,
  Handled,
  HistoryMode,
  Redirect,
} from "@/links/outcomes";
export type { Committed } from "@/state/committed";
export type { PresentedState } from "@/state/presented";
export { StackSlotError } from "@/state/stack-slot-error";
export type {
  DispatchKind,
  NavigationEvent,
  NavigationStore,
} from "@/state/store";
export type {
  CanonicalState,
  FollowRows,
  History,
  HistoryEntry,
  HistoryRecord,
  NavCause,
  NavigationCommand,
  PendingOpen,
  SlotState,
  TileFocus,
  TilesFocus,
} from "@/state/types";
export {
  decodeHistory,
  encodeHistory,
  HISTORY_CODEC_VERSION,
} from "@/state/history-codec";
export type {
  DecodedHistory,
  EncodedHistory,
  HistoryDrop,
} from "@/state/history-codec";
export type { Link } from "@/links/link";
