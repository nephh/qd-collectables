"use client";
import { useState } from "react";
import { Emblem } from "./icons.tsx";

// What Copy path puts on the clipboard: a path File Explorer and the file picker open as is.
// The Steam ID folder inside it is shown on the page but left out, since it differs per player.
const SAVE_PATH = "%LOCALAPPDATA%\\QueensDomain\\Saved\\SaveGames";

export function Landing({ error, onPickWorld, onPickFolder }: { error: string | null; onPickWorld: () => void; onPickFolder: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SAVE_PATH);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the path is selectable anyway */ }
  };

  return (
    <section className="mx-auto grid w-full max-w-[1100px] items-center gap-10 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:py-16">
      <div className="relative grid place-items-center">
        {/* The medallion glows faintly behind the rosette. */}
        <img src="/art/medallion.webp" alt="" aria-hidden="true"
          className="absolute w-[min(420px,80vw)] opacity-[0.13] blur-[1px] [mask-image:radial-gradient(circle,black_45%,transparent_70%)]" />
        <div className="relative animate-[emblem-in_1.4s_ease-out_both]">
          <Emblem fraction={1} size={260} />
        </div>
      </div>

      <div>
        <h1 className="m-0 font-display text-[44px] leading-[1.05] font-normal text-bone md:text-[56px]">
          See what you still have left to collect
        </h1>
        <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-ash">
          Choose your Queen&rsquo;s Domain world save. The site reads it and shows every missing collectible on a map,
          with the nearest save point to travel from.
        </p>

        <ol className="mt-7 space-y-5">
          <li className="flex gap-4">
            <Step n={1} />
            <div className="min-w-0 flex-1">
              <p className="m-0 font-semibold">Your saves are in</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="block min-w-0 break-all rounded-[3px] border border-seam bg-crypt px-2.5 py-1.5 text-[13px] text-bone">
                  <span className="select-all">{SAVE_PATH}</span>
                  <span className="select-none text-ash">\&lt;your Steam ID&gt;\</span>
                </code>
                <button type="button" className="btn" onClick={copy}>{copied ? "Copied" : "Copy path"}</button>
              </div>
              <p className="m-0 mt-1.5 text-[13.5px] text-ash">Paste it into the address bar of File Explorer or the file picker, then open the folder named with your Steam ID (a long number).</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={2} />
            <div className="min-w-0 flex-1">
              <button type="button" className="btn btn-primary px-5 py-2 text-[15px]" onClick={onPickWorld}>Choose your world save</button>
              <p className="m-0 mt-1.5 text-[13.5px] text-ash">Pick <code>World0.sav</code>. You can also drop the files, or the whole folder, onto this page.</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={3} />
            <p className="m-0 min-w-0 flex-1 pt-1 text-[14.5px] leading-relaxed">
              Once it&rsquo;s open, add your <code>Challenges</code> file from the same folder for the most up-to-date result.
            </p>
          </li>
        </ol>

        {error && <p role="alert" className="mt-6 rounded-[3px] border border-blood/50 bg-blood/10 px-3 py-2 font-semibold text-blood">{error}</p>}

        <p className="mt-7 text-[13.5px] leading-relaxed text-ash">
          Or <button type="button" onClick={onPickFolder} className="text-gilt underline underline-offset-2 hover:text-bone">choose the whole save folder</button> at
          once. Chrome and Edge then ask <q>Upload files to this site?</q>: that&rsquo;s the browser&rsquo;s standard wording for any folder
          picker. Nothing is uploaded.
        </p>
        <p className="mt-4 border-l-2 border-brass/60 pl-3 text-[14px] text-bone/90">
          Everything happens in your browser. Your saves are only read, never changed or uploaded.
        </p>
      </div>
    </section>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-brass/70 text-[15px] font-semibold text-gilt">
      {n}
    </span>
  );
}
