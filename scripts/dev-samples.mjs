// Dev only: copy saves from samples/ (gitignored) to public/samples/ so ?load=/samples/World0.sav works.
import { cpSync, existsSync } from "node:fs";
if (existsSync("samples")) cpSync("samples", "public/samples", { recursive: true });
