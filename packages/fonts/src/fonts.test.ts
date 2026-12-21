import { describe, expect, it } from "vitest";
import { facesFor, familyOfFile, FONT_FAMILIES, fontFaceCss, fontFamily } from "./index";
import { fontDataUrl, fontFilePath, FONTS_VERSION } from "./node";

describe("font registry", () => {
  it("offers a serif, a sans and a mono family", () => {
    expect(FONT_FAMILIES.map((f) => [f.family, f.generic])).toEqual([
      ["Source Serif 4", "serif"],
      ["Source Sans 3", "sans-serif"],
      ["Source Code Pro", "monospace"],
    ]);
    expect(fontFamily("Comic Sans")).toBeUndefined();
  });

  it("lists regular/bold × upright/italic faces per subset, skipping unknown families", () => {
    const faces = facesFor(["Source Serif 4", "Source Serif 4", "Nope"]);
    expect(faces).toHaveLength(8);
    expect(faces.map((f) => f.file)).toContain("source-serif-4-latin-700-italic.woff2");
    expect(familyOfFile("source-code-pro-latin-ext-400-normal.woff2")?.family).toBe("Source Code Pro");
    expect(familyOfFile("../../etc/passwd")).toBeUndefined();
  });

  it("writes @font-face rules with the caller's URLs", () => {
    const css = fontFaceCss(facesFor(["Source Sans 3"]).slice(0, 1), (file) => `/vendor/fonts/${file}`);
    expect(css).toBe(
      '@font-face { font-family: "Source Sans 3"; font-style: normal; font-weight: 400; font-display: block; ' +
        'src: url("/vendor/fonts/source-sans-3-latin-400-normal.woff2") format("woff2"); unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD; }'
    );
  });
});

describe("font files", () => {
  it("ships every registered face", () => {
    for (const face of facesFor(FONT_FAMILIES.map((f) => f.family))) expect(fontFilePath(face.file)).toBeTruthy();
    expect(fontFilePath("missing.woff2")).toBeUndefined();
  });

  it("embeds a face as a woff2 data URL", async () => {
    const url = await fontDataUrl("source-serif-4-latin-400-normal.woff2");
    expect(url.startsWith("data:font/woff2;base64,d09GMg")).toBe(true); // "wOF2"
  });

  it("reports the font package versions", () => {
    expect(FONTS_VERSION).toMatch(/^source-serif-4@\d+\.\d+\.\d+,source-sans-3@.+,source-code-pro@.+$/);
  });
});
