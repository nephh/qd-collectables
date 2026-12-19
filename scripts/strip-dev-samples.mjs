// Never ship dev saves: remove them from the static build.
import { rmSync } from "node:fs";
rmSync("out/samples", { recursive: true, force: true });
