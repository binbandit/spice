import type { NavigationApi } from "@/impl/navigation-types";
import { impl } from "@/support/harness";
import { required } from "@/support/required";

export const navigation: NavigationApi = required(
  impl.navigation,
  "navigation"
);
