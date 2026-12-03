// Type flow from route declarations to parsed links and URL building, and the location route (which the suite
// cannot prove against the original, where it is tree-shaken).
import { expect, expectTypeOf, test } from "bun:test";

import { DeepLinkBuildError } from "@/build-error";
import {
  declareDeepLinkSurface,
  deepLinkRoute,
  locationRoute,
} from "@/declaration";
import { routeOptional, routeString } from "@/schema";

const surface = declareDeepLinkSurface({
  authority: "app",
  maxUrlLength: 2048,
  routes: {
    location: locationRoute(),
    open: deepLinkRoute("/v1/open", {
      id: routeString(/[a-z0-9]+/u),
      tab: routeOptional(routeString()),
    }),
  },
  schemes: ["test-app"],
});

test("parsed links are typed per route", () => {
  const result = surface.parse("test-app://app/v1/open?id=n1&tab=notes");
  expect(result.ok && result.parsed.link).toEqual({
    id: "n1",
    route: "open",
    tab: "notes",
    version: 1,
  });
  if (result.ok && result.parsed.link.route === "open") {
    expectTypeOf(result.parsed.link.id).toEqualTypeOf<string>();
    expectTypeOf(result.parsed.link.tab).toEqualTypeOf<string | undefined>();
  }
});

test("buildUrl requires the params a route requires", () => {
  expect(surface.buildUrl("open", { id: "n1" })).toBe(
    "test-app://app/v1/open?id=n1"
  );
  // @ts-expect-error `open` requires an id
  expect(() => surface.buildUrl("open")).toThrow(DeepLinkBuildError);
});

test("a location route round-trips an app location text", () => {
  const url = surface.buildLocationUrl('workspace:view:chat?{"id":"a b"}');
  expect(url).toBe(
    "test-app://app/v1/location?location=workspace%3Aview%3Achat%3F%7B%22id%22%3A%22a%20b%22%7D"
  );
  const parsed = surface.parse(url);
  expect(parsed.ok && parsed.parsed.link).toEqual({
    location: 'workspace:view:chat?{"id":"a b"}',
    route: "location",
    version: 1,
  });
});
