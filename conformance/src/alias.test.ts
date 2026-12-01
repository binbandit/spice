import { expect, test } from "bun:test";

import { coreMarker } from "@dune/core";
import { rpcMarker } from "@dune/rpc";

test("each package resolves its own @/ alias", () => {
  expect([coreMarker, rpcMarker]).toEqual(["core", "rpc"]);
});
