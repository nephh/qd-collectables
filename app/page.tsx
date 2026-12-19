import { DB } from "@/lib/progress.ts";

export default function Page() {
  return <main className="p-8 text-amber-200">{DB.items.length} collectibles</main>;
}
