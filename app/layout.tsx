import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Alegreya_Sans, IM_Fell_English } from "next/font/google";
import type { ReactNode } from "react";
import { SITE_NAME, SITE_URL } from "@/lib/site.ts";
import "./globals.css";

const fell = IM_Fell_English({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-fell" });
const alegreya = Alegreya_Sans({ weight: ["400", "500", "700"], style: ["normal", "italic"], subsets: ["latin"], variable: "--font-alegreya" });

const TITLE = `${SITE_NAME}: Queen's Domain Collectibles Map and Save Checker`;
const DESCRIPTION =
  "Find every Queen's Domain collectible you're missing. Open your save to see what's left on a map, with the nearest save point to each one, or, on console, tick them off on the interactive map. Free, and it runs in your browser.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "Queen's Domain", "Queens Domain", "Queen's Domain collectibles", "Queen's Domain map",
    "Queen's Domain interactive map", "Queen's Domain chests", "Queen's Domain 100%",
    "Queen's Domain missing collectibles", "Queen's Domain save", "Queen's Domain checklist",
  ],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/art/emblem.webp", type: "image/webp" },
    ],
    apple: "/apple-icon.png",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_US",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Queen's Collect: every Queen's Domain collectible you're missing, on a map" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.jpg"] },
};

/** Structured data: names the site for Google's results and describes it as a free web app. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE_NAME, alternateName: ["Queens Collect", "queenscollect.com", "Queen's Domain Missing Collectibles"] },
    {
      "@type": "WebApplication",
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: DESCRIPTION,
      applicationCategory: "GameApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      about: { "@type": "VideoGame", name: "Queen's Domain" },
    },
  ],
};

export const viewport: Viewport = { themeColor: "#16120d" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${fell.variable} ${alegreya.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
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
