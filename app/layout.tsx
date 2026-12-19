import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Alegreya_Sans, IM_Fell_English } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const fell = IM_Fell_English({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-fell" });
const alegreya = Alegreya_Sans({ weight: ["400", "500", "700"], style: ["normal", "italic"], subsets: ["latin"], variable: "--font-alegreya" });

export const metadata: Metadata = {
  title: "Queen's Domain – Missing Collectibles",
  description: "See which Queen's Domain collectibles you're still missing, and where they are, from your own save. Runs entirely in your browser.",
  icons: { icon: "/art/emblem.webp" },
};

export const viewport: Viewport = { themeColor: "#16120d" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fell.variable} ${alegreya.variable}`}>
      <body className="flex min-h-dvh flex-col">
        {children}
        <footer className="mt-auto border-t border-seam/70 px-5 py-4 text-center text-xs text-ash">
          Unofficial fan tool. Not affiliated with the developers of Queen&rsquo;s Domain. Game art &copy; its owners.
        </footer>
        {/* Vercel Web Analytics: page views only, no cookies. Save files never leave the browser. */}
        <Analytics />
      </body>
    </html>
  );
}
