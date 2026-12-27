import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Alegreya_Sans, IM_Fell_English } from "next/font/google";
import type { ReactNode } from "react";
import { DB } from "@/lib/progress.ts";
import { HOME_TITLE, OG_IMAGE, SITE_NAME, SITE_URL } from "@/lib/site.ts";
import "./globals.css";

const fell = IM_Fell_English({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-fell" });
const alegreya = Alegreya_Sans({ weight: ["400", "500", "700"], style: ["normal", "italic"], subsets: ["latin"], variable: "--font-alegreya" });

const TITLE = HOME_TITLE;
const DESCRIPTION =
  "Interactive Queen's Domain map of all silver skulls, Orbewa eggs, data modules, secret doors, chests and weapons. Open your save to see which you're missing.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "Queen's Domain", "Queens Domain", "Queen's Domain map", "Queen's Domain interactive map",
    "Queen's Domain 3D map", "Queen's Domain collectibles", "Queen's Domain collectible tracker",
    "Queen's Domain silver skulls", "Queen's Domain silver etched skull locations",
    "Queen's Domain egg locations", "Queen's Domain Orbewa eggs", "Queen's Domain data module locations",
    "Queen's Domain energy cell locations", "Queen's Domain secret doors", "Queen's Domain chest locations",
    "Queen's Domain weapon locations", "Queen's Domain book locations", "Queen's Domain tiara locations",
    "Queen's Domain wind gem locations", "Queen's Domain treasures", "Queen's Domain save file location",
    "Queen's Domain save checker", "Queen's Domain 100% checklist",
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
    images: [OG_IMAGE],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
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
      featureList: [
        "Interactive 2D and 3D maps of every area",
        ...DB.categories.map((c) => `Locations of ${c}`),
        "Reads your save file to show which collectibles are missing",
        "Checklist to tick off by hand on console",
      ],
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
