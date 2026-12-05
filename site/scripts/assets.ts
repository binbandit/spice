// Copies the brand files the site serves (favicons, the mark) from assets/logo into public/brand, so the
// logo has one home in the repository.
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const from = path.resolve(import.meta.dir, "../../assets/logo");
const to = path.resolve(import.meta.dir, "../public/brand");

await mkdir(to, { recursive: true });
await Promise.all(
  [
    "spice-mark.svg",
    "favicon-16.png",
    "favicon-32.png",
    "spice-logo-light.png",
    "spice-logo-dark.png",
  ].map((file) => cp(path.join(from, file), path.join(to, file)))
);
