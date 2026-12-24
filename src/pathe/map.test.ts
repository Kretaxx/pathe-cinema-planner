import { describe, expect, it } from "vitest";
import { classifyMovie, mapMovie, markClassic, mergeMovie, parseClassicSlugs } from "./map";

const now = new Date(2026, 11, 24);

describe("classic classification", () => {
  it("keeps Pathé classics even when the cinema date is current", () => {
    expect(
      classifyMovie(
        {
          slug: "home-alone-44261",
          title: "Home Alone",
          type: "Classics",
          releaseAt: { NL_NL: "2026-12-24" },
          specialEvent: true,
        },
        now,
      ),
    ).toBe("classic");
  });

  it("tags untitled Pathé re-releases from the original year in the title", () => {
    const movie = mapMovie(
      {
        slug: "good-will-hunting-1997-44221",
        title: "Good Will Hunting (1997)",
        type: null,
        releaseAt: { NL_NL: "2027-01-07" },
        isComingSoon: true,
        specialEvent: true,
      },
      now,
    );
    expect(movie.isClassic).toBe(true);
    expect(movie.kind).toBe("classic");
    expect(movie.year).toBe(1997);
  });

  it("tags movies whose Pathé release date is over two years old", () => {
    expect(
      classifyMovie(
        {
          slug: "home-alone-2-lost-in-new-york-44086",
          title: "Home Alone 2: Lost in New York",
          type: null,
          releaseAt: { NL_NL: "1992-12-17" },
          specialEvent: true,
        },
        now,
      ),
    ).toBe("classic");
  });

  it("does not tag current or upcoming new films as classics", () => {
    expect(
      classifyMovie(
        {
          slug: "club-kid-1",
          title: "Club Kid",
          releaseAt: { NL_NL: "2026-11-12" },
        },
        now,
      ),
    ).toBe("now");
    expect(
      classifyMovie(
        {
          slug: "the-rescue-2027-55322",
          title: "The Rescue (2027)",
          releaseAt: { NL_NL: "2027-01-28" },
          isComingSoon: true,
        },
        now,
      ),
    ).toBe("upcoming");
  });

  it("reads classic slugs from Pathé’s classics listing and ignores footer films", () => {
    const html = `
      <a class="tw:me-4 tw:h-28 tw:w-20 tw:overflow-hidden tw:rounded-xs" href="/nl/films/the-secret-life-of-walter-mitty-57335"><img alt="Poster"></a>
      <a class="tw:me-4 tw:h-28 tw:w-20 tw:overflow-hidden tw:rounded-xs" href="/nl/films/up-ov-57347"><img alt="Poster"></a>
      <a href="/nl/films/dune-part-three-49620">Dune: Part Three</a>
    `;
    expect(parseClassicSlugs(html)).toEqual([
      "the-secret-life-of-walter-mitty-57335",
      "up-ov-57347",
    ]);
  });

  it("keeps a Pathé classics-page title classic after detail merge", () => {
    const listed = markClassic(
      mapMovie(
        {
          slug: "the-pursuit-of-happyness-57336",
          title: "The Pursuit of Happyness",
          releaseAt: { NL_NL: "2027-01-28" },
          isComingSoon: true,
          specialEvent: true,
        },
        now,
      ),
    );
    const merged = mergeMovie(listed, {
      slug: listed.slug,
      title: listed.title,
      releaseAt: { NL_NL: "2027-01-28" },
      isComingSoon: true,
      specialEvent: true,
      tags: [],
    });
    expect(listed.isClassic).toBe(true);
    expect(merged.isClassic).toBe(true);
    expect(merged.kind).toBe("classic");
  });

  it("does not treat long-running live events as classic movies", () => {
    expect(
      classifyMovie(
        {
          slug: "opera-tosca-38674",
          title: "Opera: Tosca",
          releaseAt: { NL_NL: "2024-11-23" },
          specialEvent: true,
        },
        now,
      ),
    ).toBe("special");
  });
});
