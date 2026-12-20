"use client";
import { useState } from "react";
import { Emblem } from "./icons.tsx";

// What Copy path puts on the clipboard: a path File Explorer and the file picker open as is.
// The Steam ID folder inside it is shown on the page but left out, since it differs per player.
const SAVE_PATH = "%LOCALAPPDATA%\\QueensDomain\\Saved\\SaveGames";

export function Landing({ error, onPickWorld, onPickFolder, onOpenMap }: {
  error: string | null; onPickWorld: () => void; onPickFolder: () => void;
  /** The interactive map, for players without a save file (consoles). */
  onOpenMap: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SAVE_PATH);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the path is selectable anyway */ }
  };

  return (
    <section className="mx-auto grid w-full max-w-[1180px] items-center gap-10 py-8 md:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] md:gap-12 md:py-1">
      <div className="relative grid place-items-center">
        {/* The medallion glows faintly behind the rosette. */}
        <img src="/art/medallion.webp" alt="" aria-hidden="true"
          className="absolute w-[min(360px,80vw)] opacity-[0.13] blur-[1px] [mask-image:radial-gradient(circle,black_45%,transparent_70%)]" />
        <div className="relative animate-[emblem-in_1.4s_ease-out_both]">
          <Emblem fraction={1} size={220} />
        </div>
      </div>

      <div>
        <h1 className="m-0 font-display text-[38px] leading-[1.05] font-normal text-bone md:text-[44px]">
          See what you still have left to collect
        </h1>
        <p className="mt-3 max-w-[70ch] text-[17.5px] leading-relaxed text-ash">
          Every Queen&rsquo;s Domain collectible you&rsquo;re missing, on a map, with the nearest save point to travel from.
        </p>

        <ol className="mt-4 space-y-3">
          <li className="flex gap-4">
            <Step n={1} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Find your save and challenges folder</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="block min-w-0 break-all rounded-[3px] border border-seam bg-crypt px-2.5 py-1.5 text-[14px] text-bone">
                  <span className="select-all">{SAVE_PATH}</span>
                  <span className="select-none whitespace-nowrap text-ash">\&lt;your Steam ID&gt;\</span>
                </code>
                <button type="button" className="btn" onClick={copy}>{copied ? "Copied" : "Copy path"}</button>
              </div>
              <p className={STEP_TEXT}>Paste it into File Explorer&rsquo;s address bar, then open your Steam ID folder (a long number).</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={2} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Open your world save</p>
              <button type="button" className="btn btn-primary mt-2 px-5 py-2 text-[16px]" onClick={onPickWorld}>Choose your world save</button>
              <p className={STEP_TEXT}>Pick &gt; <code>World0.sav</code>. You can also drop the files, or the whole folder, onto this page.</p>
            </div>
          </li>
          <li className="flex gap-4">
            <Step n={3} />
            <div className="min-w-0 flex-1">
              <p className={STEP_TITLE}>Then add your <strong className="font-semibold text-gilt">Challenges</strong> file</p>
              <p className={STEP_TEXT}>
                It&rsquo;s in the same folder. Once your save is open, press <strong className="font-semibold text-gilt">Add Challenges file</strong> at
                the top. The game updates it the moment you collect something, so without it recent finds can still show as missing.
              </p>
            </div>
          </li>
        </ol>

        {error && <p role="alert" className="mt-6 rounded-[3px] border border-blood/50 bg-blood/10 px-3 py-2 font-semibold text-blood">{error}</p>}

        <p className="mt-4 border-l-2 border-brass/60 pl-3 text-[14px] leading-relaxed text-ash">
          <span className="text-bone/90">Everything happens in your browser: your saves are only read, never changed or uploaded.</span>{" "}
          You can also <button type="button" onClick={onPickFolder} className="text-gilt underline underline-offset-2 hover:text-bone">choose the whole save folder</button>;
          Chrome and Edge then ask <q>Upload files to this site?</q>, their standard wording for any folder picker.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[3px] border border-seam bg-vault/70 px-3.5 py-2"
          title="Every collectible on the map, to tick off yourself as you find them. Your ticks are kept in this browser.">
          <p className="m-0 min-w-0 flex-1 text-[14.5px] leading-snug text-ash">
            <span className="font-semibold text-bone">Console player?</span> No save file needed.
          </p>
          <button type="button" className="btn shrink-0" onClick={onOpenMap}>Open the interactive map</button>
        </div>
      </div>
    </section>
  );
}

const STEP_TITLE = "m-0 text-[17.5px] font-semibold leading-snug text-bone";
const STEP_TEXT = "m-0 mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-ash";

function Step({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-brass/70 text-[16px] font-semibold text-gilt">
      {n}
    </span>
  );
}
