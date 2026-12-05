# @usespice/deep-links

A strict URL grammar for links that cross a trust boundary (OS open-url events, argv, a browser handing off to the app): `scheme://authority/v<N>/<route>?key=value`. Parsing is total and deterministic, every parsed link has exactly one canonical URL, and nothing here depends on React or the DOM, so the same declaration runs in a main process.

- **Declarations** are validated up front: lowercase authority and route names, versioned kebab-case paths, declared params only, web schemes (`http`, `file`, ...) refused.
- **Parsing** refuses, in order: non-strings, empty or over-long input, non-printable characters, fragments, backslashes, malformed or path percent-encoding, dot segments, undeclared schemes, unparseable URLs, userinfo, ports, a wrong authority, unknown paths, undeclared, duplicate, empty or invalid params, and missing required ones. Decoded values may not carry control characters or lone surrogates.
- **Intake** sits in the main process: it drops the same link within 2 s, queues up to 16 links until the renderer is ready, then rate-limits to 16 per 2 s, and asks for focus after a quiet period.

## API

| Export | What it does |
| --- | --- |
| `declareDeepLinkSurface({ authority, schemes, maxUrlLength, routes })` | `parse`, `buildUrl`, `buildLocationUrl`, `isDeepLink`. |
| `deepLinkRoute(path, params)` | A versioned route; `parse` returns `{ version, route, ...params }`, typed per route. |
| `locationRoute(path = "/v1/location", { maxDecodedLength = 4096 })` | One `location` param carrying an app location text; `buildLocationUrl` uses it. |
| `routeString(pattern \| { pattern?, oneOf?, maxDecodedLength?, lineBreaks? })`, `routeOptional(param)` | Param validators (Standard Schema v1). |
| `createDeepLinkIntake(surface, { dispatch, focus, onRejected, onDropped, clock? })` | `handleCandidate`, `handleArgv`, `markRendererReady`, `markRendererNotReady`, `hasPendingActivation`. |
| `DeepLinkDeclarationError`, `DeepLinkBuildError` | A bad declaration; a URL `buildUrl` cannot build. |

## Example

```ts
import {
  createDeepLinkIntake,
  declareDeepLinkSurface,
  deepLinkRoute,
  routeString,
} from "@usespice/deep-links";

export const links = declareDeepLinkSurface({
  authority: "app",
  schemes: ["acme"],
  maxUrlLength: 4096,
  routes: {
    open: deepLinkRoute("/v1/open", { id: routeString(/[a-z0-9-]{1,64}/) }),
  },
});

links.buildUrl("open", { id: "note-7" }); // "acme://app/v1/open?id=note-7"

// Main process: hand accepted links to the renderer once it is ready.
export const intake = createDeepLinkIntake(links, {
  dispatch: (parsed) => console.info("open", parsed.link),
  focus: () => console.info("focus the window"),
  onDropped: (reason) => console.info("dropped", reason),
  onRejected: (reason) => console.info("rejected", reason),
});
intake.handleArgv(process.argv, "argv");
intake.markRendererReady();
```

## Notes

- `locationRoute()` is the one piece the original build does not ship (tree-shaken), so its signature is ours.
- Route params share the shape of `@usespice/rpc` validators (`expects`, `check`, Standard Schema), without depending on it.
