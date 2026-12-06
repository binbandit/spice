# Deep links

`@usespice/deep-links` handles links that cross a trust boundary: an OS "open URL" event, a command-line argument, a browser handing off to your desktop app. The grammar is strict on purpose: `scheme://authority/v<N>/<route>?key=value`. Parsing is total and deterministic, every parsed link has exactly one canonical URL, and nothing depends on React or the DOM, so the same declaration runs in a main process.

## Declaring a surface

```ts file=src/deep-links.ts
// src/deep-links.ts: shared by the main process and the UI
import {
  declareDeepLinkSurface,
  deepLinkRoute,
  locationRoute,
  routeOptional,
  routeString,
} from "@usespice/deep-links";

export const links = declareDeepLinkSurface({
  authority: "app",
  schemes: ["acme"], // the first is canonical; web schemes are refused
  maxUrlLength: 4096,
  routes: {
    open: deepLinkRoute("/v1/open", {
      id: routeString(/[a-z0-9-]{1,64}/),
      tab: routeOptional(routeString({ oneOf: ["body", "history"] })),
    }),
    location: locationRoute(), // carries an app location text
  },
});

links.buildUrl("open", { id: "note-7" }); // "acme://app/v1/open?id=note-7"

const result = links.parse("acme://app/v1/open?id=note-7");
if (result.ok) {
  console.info(result.parsed.link); // { version: 1, route: "open", id: "note-7" }
}
```

- Route paths are versioned kebab-case (`/v1/open`). Bump the version instead of changing a route's meaning.
- Params are declared with `routeString({ pattern | oneOf, maxDecodedLength, lineBreaks })` and `routeOptional(...)` (Standard Schema v1). Undeclared, duplicate, empty and invalid params are refused.
- Parsing refuses, among others: fragments, backslashes, malformed percent-encoding, dot segments, userinfo, ports, a wrong authority, unknown paths, control characters and lone surrogates.
- `locationRoute()` adds a route with one `location` param, so `buildLocationUrl(locationText)` can deep link to any screen: pair it with `parseLocation` from `@usespice/navigation`.

## Intake (main process)

```ts
import { createDeepLinkIntake } from "@usespice/deep-links";

import { links } from "@/deep-links";

// The parts of an Electron main process the intake touches.
interface MainProcess {
  readonly argv: readonly string[];
  readonly window: {
    readonly webContents: { send: (channel: string, value: unknown) => void };
    readonly focus: () => void;
  };
  readonly onOpenUrl: (listener: (url: string) => void) => void;
}

export const startDeepLinks = ({ argv, window, onOpenUrl }: MainProcess) => {
  const intake = createDeepLinkIntake(links, {
    dispatch: (parsed) => window.webContents.send("deep-link", parsed.link),
    focus: () => window.focus(),
    onRejected: (reason, source) =>
      console.warn("rejected deep link", reason, source),
    onDropped: (reason, source) =>
      console.warn("dropped deep link", reason, source),
  });
  intake.handleArgv(argv, "argv");
  onOpenUrl((url) => intake.handleCandidate(url, "open-url"));
  // Call once the UI can receive links.
  return () => intake.markRendererReady();
};
```

The intake drops the same link seen again within 2 s, queues up to 16 links until the renderer is ready, then rate-limits to 16 per 2 s, and asks for focus after a quiet period.
