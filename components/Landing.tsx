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
        <p className="mt-4 max-w-[60ch] text-[19px] leading-relaxed text-ash">
          Choose your Queen&rsquo;s Domain world save. The site reads it and shows every missing collectible on a map,
          with the nearest save point to travel from.
        </p>

        <ol className="mt-8 space-y-7">
          <li className="flex gap-4">
            <Step n={1} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Find your save folder</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="block min-w-0 break-all rounded-[3px] border border-seam bg-crypt px-2.5 py-1.5 text-[15px] text-bone">
                  <span className="select-all">{SAVE_PATH}</span>
                  <span className="select-none whitespace-nowrap text-ash">\&lt;your Steam ID&gt;\</span>
                </code>
                <button type="button" className="btn text-[15px]" onClick={copy}>{copied ? "Copied" : "Copy path"}</button>
              </div>
              <p className={STEP_TEXT}>Paste that into the File Explorer address bar, then open the folder named with your Steam ID (a long number).</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={2} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Open your world save</p>
              <button type="button" className="btn btn-primary mt-2.5 px-6 py-2.5 text-[17px]" onClick={onPickWorld}>Choose your world save</button>
              <p className={STEP_TEXT}>Pick <code>World0.sav</code>. You can also drop the files, or the whole folder, onto this page.</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={3} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Then add your <code>Challenges</code> file</p>
              <p className={STEP_TEXT}>
                It&rsquo;s in the same folder. Once your save is open, press <strong className="font-semibold text-gilt">Add Challenges file</strong> at
                the top of the page. The game updates this file the moment you collect something, but only updates your world save
                when it saves, so without it recent finds can still show as missing.
              </p>
            </div>
          </li>
        </ol>

        {error && <p role="alert" className="mt-6 rounded-[3px] border border-blood/50 bg-blood/10 px-3 py-2 font-semibold text-blood">{error}</p>}

        <p className="mt-8 text-[15px] leading-relaxed text-ash">
          Or <button type="button" onClick={onPickFolder} className="text-gilt underline underline-offset-2 hover:text-bone">choose the whole save folder</button> at
          once. Chrome and Edge then ask <q>Upload files to this site?</q>: that&rsquo;s the browser&rsquo;s standard wording for any folder
          picker. Nothing is uploaded.
        </p>
        <p className="mt-4 border-l-2 border-brass/60 pl-3 text-[16px] text-bone/90">
          Everything happens in your browser. Your saves are only read, never changed or uploaded.
        </p>
      </div>
    </section>
  );
}

const STEP_TITLE = "m-0 text-[19px] font-semibold leading-snug text-bone";
const STEP_TEXT = "m-0 mt-2 max-w-[60ch] text-[16px] leading-relaxed text-ash";

function Step({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-brass/70 text-[17px] font-semibold text-gilt">
      {n}
    </span>
  );
}
