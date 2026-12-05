// The backend: a web worker serving the app's edges over its MessagePort. Swap this for a Rust core
// (@usespice/transport-tauri) or a server without touching a store or a screen.
import { createPortServer } from "@usespice/transport-message-port";

import { serveNotes } from "@/backend/notes";

const server = createPortServer<"page">();
serveNotes(server.transport);
server.connect(self, "page");
