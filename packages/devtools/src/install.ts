// Import first in the app's entry (before any store is created) so devtools see every target.
import { installDevtoolsHook } from "@/collector/hub";

installDevtoolsHook();
