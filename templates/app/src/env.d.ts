// The module the spice() Vite plugin generates from src/features/**.
declare module "virtual:spice/catalog" {
  import type { CatalogModule } from "@usespice/navigation";

  export const modules: readonly CatalogModule[];
}
