// Every store declaration in the app. Add a feature's declaration here when you create it.
import { notes } from "@/features/notes/store";
import { settings } from "@/features/settings/store";

export const declarations = [notes, settings] as const;
