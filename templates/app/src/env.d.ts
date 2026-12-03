// The module the orni() Vite plugin generates from src/features/**.
declare module "virtual:orni/catalog" {
  import type { CatalogModule } from "@orni/navigation";

  export const modules: readonly CatalogModule[];
}
