// Test setup: a DOM for component tests, and the screen catalog the spice() Vite plugin provides in the app.
import { afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { plugin } from "bun";

GlobalRegistrator.register();

// Unmount what each test rendered, so the next one starts from an empty document.
const { cleanup } = await import("@testing-library/react");
afterEach(cleanup);

const isLazy = (file: string) =>
  file.endsWith("/view.tsx") || file.endsWith("/layout.tsx");

// Same record as the Vite plugin: declarations, loading and error views eager; views and layouts lazy.
plugin({
  name: "spice-catalog",
  setup: (build) => {
    build.module("virtual:spice/catalog", () => {
      const root = `${import.meta.dir}/..`;
      const files = [
        ...new Bun.Glob(
          "src/features/**/{entrypoint.ts,card.ts,view.tsx,layout.tsx,loading.tsx,error.tsx}"
        ).scanSync(root),
      ];
      const entries = files.map((file, index) =>
        isLazy(file)
          ? `{ path: "/${file}", module: () => import("${root}/${file}") }`
          : `{ path: "/${file}", module: m${index} }`
      );
      const imports = files.flatMap((file, index) =>
        isLazy(file) ? [] : [`import * as m${index} from "${root}/${file}";`]
      );
      return {
        contents: `${imports.join("\n")}\nexport const modules = [${entries.join(",\n")}];`,
        loader: "js",
      };
    });
  },
});
