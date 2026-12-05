import type { DeepLinksApi } from "@/impl/deep-link-types";
import { impl } from "@/support/harness";
import { required } from "@/support/required";

export const deepLinks: DeepLinksApi = required(impl.deepLinks, "deepLinks");
