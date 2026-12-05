import type { Brand } from "@/impl/types";
import { impl } from "@/support/harness";
import { required } from "@/support/required";

export const brand: Brand = required(impl.brand, "brand");
