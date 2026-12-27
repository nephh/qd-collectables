import { describe, expect, it } from "vitest";
import { CATEGORY_PAGES, categoryOf } from "../lib/categories.ts";
import { DB } from "../lib/progress.ts";

describe("category pages", () => {
  it("has one page per category, each with its own address, title and description", () => {
    expect(CATEGORY_PAGES.map((p) => p.cat)).toEqual(DB.categories);
    for (const key of ["slug", "title", "description"] as const) {
      expect(new Set(CATEGORY_PAGES.map((p) => p[key])).size, key).toBe(DB.categories.length);
    }
    for (const p of CATEGORY_PAGES) {
      expect(p.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(categoryOf(`/${p.slug}`)).toBe(p.cat);
    }
    expect(categoryOf("/")).toBeNull();
    expect(categoryOf("/nope")).toBeNull();
  });

  it("keeps titles and descriptions short enough for search results", () => {
    for (const p of CATEGORY_PAGES) {
      expect(p.title.length, p.title).toBeLessThanOrEqual(65);
      expect(p.description.length, p.description).toBeLessThanOrEqual(170);
    }
  });

  it("only promises everything on the map when every item has a place", () => {
    for (const p of CATEGORY_PAGES) {
      const all = DB.items.filter((i) => i.category === p.cat).every((i) => i.loc);
      expect(p.title.endsWith("on a Map"), p.cat).toBe(all);
      const challenge = DB.challenges[p.cat];
      const listed = DB.items.filter((i) => i.category === p.cat).length;
      expect(p.title.includes(": All "), p.cat).toBe(!challenge || challenge.max <= listed);
    }
  });
});
