// Deep links: declaration, the strict URL grammar, canonical URLs and the main-process intake.

import { describe, expect, test } from "bun:test";

import type {
  DeepLinkRejection,
  DropReason,
  ParsedDeepLink,
} from "@/impl/deep-link-types";
import { manualClock } from "@/support/clock";
import { deepLinks } from "@/support/deep-links";

const {
  DeepLinkBuildError,
  DeepLinkDeclarationError,
  createDeepLinkIntake,
  declareDeepLinkSurface,
  deepLinkRoute,
  routeOptional,
  routeString,
} = deepLinks;

const surface = declareDeepLinkSurface({
  authority: "app",
  maxUrlLength: 512,
  routes: {
    open: deepLinkRoute("/v1/open", {
      id: routeString(/[a-z0-9]+/u),
      note: routeOptional(
        routeString({ lineBreaks: true, maxDecodedLength: 64 })
      ),
      tab: routeOptional(routeString({ oneOf: ["files", "chat"] })),
    }),
    ping: deepLinkRoute("/v2/ping", {}),
  },
  schemes: ["spice-app", "spice-app-dev"],
});

const rejection = (raw: unknown) => {
  const result = surface.parse(raw);
  return result.ok ? "ok" : result.reason;
};

const declarationError = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DeepLinkDeclarationError);
    expect((error as Error).name).toBe("DeepLinkDeclarationError");
    return (error as Error).message;
  }
  throw new Error("expected a DeepLinkDeclarationError");
};

describe("parsing", () => {
  test("a valid link parses to { version, route, ...params } and a canonical URL", () => {
    expect(surface.parse("SPICE-APP-DEV://app/v1/open?tab=chat&id=a1")).toEqual(
      {
        ok: true,
        parsed: {
          canonicalUrl: "spice-app://app/v1/open?id=a1&tab=chat",
          link: { id: "a1", route: "open", tab: "chat", version: 1 },
        },
      }
    );
    expect(surface.parse("spice-app://app/v2/ping")).toEqual({
      ok: true,
      parsed: {
        canonicalUrl: "spice-app://app/v2/ping",
        link: { route: "ping", version: 2 },
      },
    });
  });

  test("38. each malformed link is rejected with its reason", () => {
    const cases: [unknown, DeepLinkRejection][] = [
      [42, "not-a-string"],
      ["", "empty"],
      [`spice-app://app/v1/open?id=${"a".repeat(600)}`, "over-length"],
      ["spice-app://app/v1/open?id=a b", "non-printable"],
      ["spice-app://app/v1/open?id=a#x", "fragment"],
      ["spice-app://app\\v1/open?id=a", "backslash"],
      ["spice-app://app/v1/open?id=a%zz", "percent-encoding"],
      ["spice-app://app/v1/op%65n?id=a", "path-encoding"],
      ["spice-app://app/v1/../open?id=a", "dot-segment"],
      ["https://app/v1/open?id=a", "scheme"],
      ["spice-app://user@app/v1/open?id=a", "userinfo"],
      ["spice-app://app:8080/v1/open?id=a", "port"],
      ["spice-app://other/v1/open?id=a", "authority"],
      ["spice-app://app/v1/close?id=a", "path"],
      ["spice-app://app/v1/open?id=a&extra=1", "query-key"],
      ["spice-app://app/v1/open?id=a&id=b", "query-duplicate"],
      ["spice-app://app/v1/open?id=", "query-value"],
      ["spice-app://app/v1/open?id=a&note=%07", "query-value"],
      ["spice-app://app/v1/open?id=A", "param-invalid"],
      ["spice-app://app/v1/open?tab=chat", "query-missing"],
    ];
    expect(cases.map(([raw]) => rejection(raw))).toEqual(
      cases.map(([, reason]) => reason)
    );
  });

  test("line breaks are accepted only by params declared with lineBreaks", () => {
    expect(rejection("spice-app://app/v1/open?id=a&note=one%0Atwo")).toBe("ok");
    expect(rejection("spice-app://app/v1/open?id=a%0A")).toBe("query-value");
  });

  test("a lone surrogate cannot arrive through a URL: invalid UTF-8 decodes to U+FFFD", () => {
    expect(rejection("spice-app://app/v1/open?id=a&note=%ED%A0%80")).toBe("ok");
    expect(
      surface.isDeepLink({ id: "a", note: "\uD800", route: "open", version: 1 })
    ).toBe(false);
    expect(() => surface.buildUrl("open", { id: "a", note: "\uD800" })).toThrow(
      DeepLinkBuildError
    );
  });

  test("canonical expansion past maxUrlLength is rejected as over-length", () => {
    const tight = declareDeepLinkSurface({
      authority: "app",
      maxUrlLength: 32,
      routes: { open: deepLinkRoute("/v1/open", { id: routeString() }) },
      schemes: ["spice-canonical-app", "s"],
    });
    expect(tight.parse("s://app/v1/open?id=123456")).toEqual({
      ok: false,
      reason: "over-length",
    });
  });

  test("isDeepLink accepts exactly the values parse produces", () => {
    const parsed = surface.parse("spice-app://app/v1/open?id=a1");
    expect(parsed.ok && surface.isDeepLink(parsed.parsed.link)).toBe(true);
    expect(surface.isDeepLink({ id: "a1", route: "open", version: 2 })).toBe(
      false
    );
    expect(
      surface.isDeepLink({ extra: "x", id: "a1", route: "open", version: 1 })
    ).toBe(false);
    expect(surface.isDeepLink({ route: "open", version: 1 })).toBe(false);
  });
});

describe("building", () => {
  test("39. buildUrl emits params in declaration order and parsing it yields the same canonical URL", () => {
    const url = surface.buildUrl("open", {
      note: "hi there",
      tab: "files",
      id: "z9",
    });
    expect(url).toBe("spice-app://app/v1/open?id=z9&note=hi%20there&tab=files");
    const reparsed = surface.parse(url);
    expect(reparsed.ok && reparsed.parsed.canonicalUrl).toBe(url);
  });

  test("buildUrl rejects unknown routes, unknown or missing params and invalid values", () => {
    const messages = [
      () => surface.buildUrl("nope", {}),
      () => surface.buildUrl("open", { id: "a", other: "b" }),
      () => surface.buildUrl("open", {}),
      () => surface.buildUrl("open", { id: "A" }),
    ].map((build) => {
      try {
        build();
      } catch (error) {
        expect(error).toBeInstanceOf(DeepLinkBuildError);
        return (error as Error).message;
      }
      return "built";
    });
    expect(messages).toEqual([
      'route "nope" is not declared',
      'route "open" has no param "other"',
      'route "open" requires param "id"',
      'route "open" param "id" must be string matching /[a-z0-9]+/u',
    ]);
  });

  test("buildLocationUrl needs a route declared with locationRoute()", () => {
    expect(() => surface.buildLocationUrl("workspace:view:chat")).toThrow(
      "the surface declares no locationRoute()"
    );
  });
});

describe("declarations", () => {
  test("deepLinkRoute validates the path and the param names", () => {
    expect(deepLinkRoute("/v3/a/b-c", {})).toEqual({
      params: {},
      path: "/v3/a/b-c",
      version: 3,
    });
    expect(declarationError(() => deepLinkRoute("/open", {}))).toBe(
      'route path "/open" must be /v<version>/<segment> with lowercase kebab segments'
    );
    expect(declarationError(() => deepLinkRoute("/v01/open", {}))).toContain(
      "must be /v<version>/<segment>"
    );
    for (const name of ["version", "route", "source", "Bad"]) {
      expect(
        declarationError(() =>
          deepLinkRoute("/v1/x", { [name]: routeString() })
        )
      ).toBe(`route path "/v1/x" has an invalid param name "${name}"`);
    }
  });

  test("declareDeepLinkSurface refuses web schemes, duplicate schemes or paths, and routes not made by deepLinkRoute", () => {
    const route = deepLinkRoute("/v1/x", {});
    const base = {
      authority: "app",
      maxUrlLength: 100,
      routes: { x: route },
      schemes: ["spice"],
    };
    expect(
      declarationError(() =>
        declareDeepLinkSurface({ ...base, schemes: ["https"] })
      )
    ).toBe('scheme "https" is a reserved web scheme');
    expect(
      declarationError(() => declareDeepLinkSurface({ ...base, schemes: [] }))
    ).toBe("schemes must name at least one scheme");
    expect(
      declarationError(() =>
        declareDeepLinkSurface({ ...base, schemes: ["spice", "spice"] })
      )
    ).toBe("schemes must be distinct");
    expect(
      declarationError(() =>
        declareDeepLinkSurface({ ...base, authority: "App" })
      )
    ).toBe('authority "App" must be a lowercase token');
    expect(
      declarationError(() =>
        declareDeepLinkSurface({ ...base, routes: { x: route, y: route } })
      )
    ).toBe('route path "/v1/x" is declared twice');
    expect(
      declarationError(() =>
        declareDeepLinkSurface({
          ...base,
          routes: { x: { params: {}, path: "/v1/x", version: 1 } },
        })
      )
    ).toBe('route "x" must come from deepLinkRoute(...)');
  });

  test("routeString validates its options", () => {
    expect(
      declarationError(() => routeString({ oneOf: ["a"], pattern: /a/u }))
    ).toBe("routeString takes a pattern or a oneOf list, not both");
    expect(declarationError(() => routeString({ oneOf: [] }))).toBe(
      "routeString oneOf must name at least one value"
    );
    expect(declarationError(() => routeString({ maxDecodedLength: 0 }))).toBe(
      "routeString maxDecodedLength must be a positive integer"
    );
  });
});

const intakeHarness = () => {
  const clock = manualClock();
  const log: string[] = [];
  const dispatched: ParsedDeepLink[] = [];
  const intake = createDeepLinkIntake(surface, {
    clock,
    dispatch: (parsed) => {
      dispatched.push(parsed);
      log.push(`dispatch:${parsed.canonicalUrl}`);
    },
    focus: () => log.push("focus"),
    onDropped: (reason: DropReason) => log.push(`dropped:${reason}`),
    onRejected: (reason) => log.push(`rejected:${reason}`),
  });
  return { clock, dispatched, intake, log };
};
const link = (index: number) => `spice-app://app/v1/open?id=n${index}`;

describe("intake", () => {
  test("40. links queued before the renderer is ready dispatch in order once it is", () => {
    const { dispatched, intake, log } = intakeHarness();
    expect(intake.handleCandidate(link(1), "argv")).toBe(true);
    expect(intake.handleCandidate(link(2), "argv")).toBe(true);
    expect(intake.hasPendingActivation()).toBe(true);
    expect(dispatched).toEqual([]);
    intake.markRendererReady();
    expect(dispatched.map((parsed) => parsed.link.id)).toEqual(["n1", "n2"]);
    expect(intake.hasPendingActivation()).toBe(false);
    expect(log[0]).toBe("focus");
  });

  test("40. the same URL twice within 2 s is dropped as duplicate (including at 2000 ms), and accepted at 2001 ms", () => {
    const { clock, intake, log } = intakeHarness();
    intake.markRendererReady();
    intake.handleCandidate(link(1), "a");
    clock.advance(2000);
    expect(intake.handleCandidate(`${link(1)}`, "b")).toBe(false);
    expect(log.at(-1)).toBe("dropped:duplicate");
    clock.advance(1);
    expect(intake.handleCandidate(link(1), "c")).toBe(true);
  });

  test("40. before ready, the 17th distinct link is dropped as queue-full", () => {
    const { intake, log } = intakeHarness();
    const accepted = Array.from({ length: 17 }, (_, index) =>
      intake.handleCandidate(link(index), "argv")
    );
    expect(accepted.filter(Boolean)).toHaveLength(16);
    expect(accepted[16]).toBe(false);
    expect(log.at(-1)).toBe("dropped:queue-full");
  });

  test("once ready, 16 links are accepted per rolling 2 s and the 17th is rate-limited", () => {
    const { clock, intake, log } = intakeHarness();
    intake.markRendererReady();
    const accepted = Array.from({ length: 17 }, (_, index) =>
      intake.handleCandidate(link(index), "url")
    );
    expect(accepted.filter(Boolean)).toHaveLength(16);
    expect(log.at(-1)).toBe("dropped:rate-limited");
    clock.advance(2001);
    expect(intake.handleCandidate(link(99), "url")).toBe(true);
  });

  test("a link queued before ready stays deduplicated past 2 s and across markRendererNotReady", () => {
    const { clock, dispatched, intake, log } = intakeHarness();
    intake.handleCandidate(link(1), "argv");
    clock.advance(5000);
    expect(intake.handleCandidate(link(1), "argv")).toBe(false);
    expect(log.at(-1)).toBe("dropped:duplicate");
    intake.markRendererNotReady();
    expect(intake.hasPendingActivation()).toBe(true);
    expect(intake.handleCandidate(link(1), "argv")).toBe(false);
    intake.markRendererReady();
    expect(dispatched.map((parsed) => parsed.link.id)).toEqual(["n1"]);
  });

  test("focus is requested only when no link was accepted in the last 2 s", () => {
    const { clock, intake, log } = intakeHarness();
    intake.markRendererReady();
    intake.handleCandidate(link(1), "a");
    intake.handleCandidate(link(2), "a");
    clock.advance(2001);
    intake.handleCandidate(link(3), "a");
    expect(log.filter((entry) => entry === "focus")).toHaveLength(2);
  });

  test("a rejected link reports its parse reason and is not dispatched", () => {
    const { dispatched, intake, log } = intakeHarness();
    intake.markRendererReady();
    expect(
      intake.handleCandidate("spice-app://other/v1/open?id=a", "url")
    ).toBe(false);
    expect(log).toEqual(["rejected:authority"]);
    expect(dispatched).toEqual([]);
  });

  test("handleArgv considers only arguments with a declared scheme", () => {
    const { dispatched, intake, log } = intakeHarness();
    intake.markRendererReady();
    expect(
      intake.handleArgv(
        [
          "/usr/bin/app",
          "--flag",
          "SPICE-APP://app/v1/open?id=x1",
          "other://y",
        ],
        "argv"
      )
    ).toBe(true);
    expect(dispatched.map((parsed) => parsed.canonicalUrl)).toEqual([
      "spice-app://app/v1/open?id=x1",
    ]);
    expect(log.filter((entry) => entry.startsWith("rejected"))).toEqual([]);
  });

  test("markRendererNotReady forgets dispatched links, so they are accepted again", () => {
    const { intake } = intakeHarness();
    intake.markRendererReady();
    intake.handleCandidate(link(1), "a");
    intake.markRendererNotReady();
    expect(intake.handleCandidate(link(1), "a")).toBe(true);
    expect(intake.hasPendingActivation()).toBe(true);
  });
});
