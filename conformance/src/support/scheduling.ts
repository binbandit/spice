import type { SchedulingApi } from "@/impl/scheduling-types";
import { impl } from "@/support/harness";
import { required } from "@/support/required";

export const scheduling: SchedulingApi = required(
  impl.scheduling,
  "scheduling"
);
