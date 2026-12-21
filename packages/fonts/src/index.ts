/**
 * The fonts a template may use: a closed set, bundled with the app (OFL-1.1
 * fonts from Fontsource), so documents render the same everywhere and a PDF
 * never depends on what the machine has installed or what a URL serves.
 * Templates name a family in `StyleSpec.font`; publish validation rejects
 * any other family.
 *
 * This module is pure data, safe in the browser. `./node` reads the files.
 */

export type GenericFamily = "serif" | "sans-serif" | "monospace";

export interface FontFamilySpec {
  family: string;
  /** The CSS fallback, used while the face loads or for missing glyphs. */
  generic: GenericFamily;
  /** The Fontsource package the files come from. */
  package: string;
  /** File-name prefix inside the package's `files/`. */
  slug: string;
}

export interface FontFace {
  family: string;
  weight: 400 | 700;
  style: "normal" | "italic";
  subset: Subset;
  /** File name, unique across all families, e.g. "source-serif-4-latin-400-normal.woff2". */
  file: string;
  unicodeRange: string;
}

export const FONT_FAMILIES: readonly FontFamilySpec[] = [
  { family: "Source Serif 4", generic: "serif", package: "@fontsource/source-serif-4", slug: "source-serif-4" },
  { family: "Source Sans 3", generic: "sans-serif", package: "@fontsource/source-sans-3", slug: "source-sans-3" },
  { family: "Source Code Pro", generic: "monospace", package: "@fontsource/source-code-pro", slug: "source-code-pro" },
];

type Subset = "latin" | "latin-ext";

/** Fontsource's subset ranges, so the browser loads only what text needs. */
const SUBSETS: Record<Subset, string> = {
  latin:
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext":
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF",
};

/** Regular and bold, upright and italic: what `StyleSpec` can ask for. */
const WEIGHTS = [400, 700] as const;
const STYLES = ["normal", "italic"] as const;

export function fontFamily(family: string): FontFamilySpec | undefined {
  return FONT_FAMILIES.find((f) => f.family === family);
}

export function facesOf(spec: FontFamilySpec): FontFace[] {
  return (Object.keys(SUBSETS) as Subset[]).flatMap((subset) =>
    WEIGHTS.flatMap((weight) =>
      STYLES.map((style) => ({
        family: spec.family,
        weight,
        style,
        subset,
        file: `${spec.slug}-${subset}-${weight}-${style}.woff2`,
        unicodeRange: SUBSETS[subset],
      }))
    )
  );
}

/** Every face of the given families that are bundled; others are skipped. */
export function facesFor(families: Iterable<string>): FontFace[] {
  return [...new Set(families)].flatMap((name) => {
    const spec = fontFamily(name);
    return spec ? facesOf(spec) : [];
  });
}

/** The family that owns a face file, for serving files by name. */
export function familyOfFile(file: string): FontFamilySpec | undefined {
  return FONT_FAMILIES.find((f) => facesOf(f).some((face) => face.file === file));
}

/** `@font-face` rules for `faces`, with `url(file)` giving each file's URL
 * (a served path in the preview, a data URL in the PDF). */
export function fontFaceCss(faces: FontFace[], url: (file: string) => string): string {
  return faces
    .map(
      (f) =>
        `@font-face { font-family: "${f.family}"; font-style: ${f.style}; font-weight: ${f.weight}; ` +
        `font-display: block; src: url("${url(f.file)}") format("woff2"); unicode-range: ${f.unicodeRange}; }`
    )
    .join("\n");
}
