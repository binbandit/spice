// Copies the brand files the site serves (favicons, the mark) from assets/logo into public/brand, so the
// logo has one home in the repository.
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";

const from = path.resolve(import.meta.dir, "../../assets/logo");
const to = path.resolve(import.meta.dir, "../public/brand");

await mkdir(to, { recursive: true });
await Promise.all(
  [
    "orni-mark.svg",
    "favicon-16.png",
    "favicon-32.png",
    "orni-logo-light.png",
    "orni-logo-dark.png",
  ].map((file) => cp(path.join(from, file), path.join(to, file)))
);
