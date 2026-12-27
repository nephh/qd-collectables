import type { Metadata } from "next";
import { App } from "@/components/App.tsx";
import { CATEGORY_PAGES } from "@/lib/categories.ts";
import { OG_IMAGE, SITE_NAME, SITE_URL } from "@/lib/site.ts";

/** One static page per category, e.g. /silver-etched-skulls: the same app, which opens the
 * interactive map on the category in the address. Anything else is a 404. */
export const dynamicParams = false;
export const generateStaticParams = () => CATEGORY_PAGES.map((p) => ({ category: p.slug }));

type Props = { params: Promise<{ category: string }> };
const find = async (params: Props["params"]) => {
  const { category } = await params;
  return CATEGORY_PAGES.find((p) => p.slug === category)!;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, title, description } = await find(params);
  // Next replaces these objects whole rather than merging them with the layout's.
  return {
    title, description,
    keywords: null,
    alternates: { canonical: `/${slug}` },
    openGraph: { type: "website", url: `/${slug}`, siteName: SITE_NAME, title, description, locale: "en_US", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

export default async function Page({ params }: Props) {
  const { slug, cat } = await find(params);
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: cat, item: `${SITE_URL}/${slug}` },
    ],
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }} />
      <App />
    </>
  );
}
