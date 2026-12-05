import { afterEach } from "bun:test";

// Test preload (bunfig.toml): a DOM for React, and Testing Library cleanup between tests.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();

const { cleanup } = await import("@testing-library/react");
afterEach(cleanup);
