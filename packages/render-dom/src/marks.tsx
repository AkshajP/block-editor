import type { ReactNode } from "react";
import type { ResolvedMark } from "@block-editor/resolver";

export function wrapWithMarks(
  content: ReactNode,
  marks: ResolvedMark[] | undefined,
  key: string
): ReactNode {
  if (!marks || marks.length === 0) return content;

  return marks.reduce<ReactNode>((acc, mark, idx) => {
    const markKey = `${key}-mark-${idx}`;
    switch (mark.t) {
      case "bold":
        return <strong key={markKey}>{acc}</strong>;
      case "italic":
        return <em key={markKey}>{acc}</em>;
      case "underline":
        return <u key={markKey}>{acc}</u>;
      case "strike":
        return <s key={markKey}>{acc}</s>;
      case "code":
        return <code key={markKey}>{acc}</code>;
      case "sup":
        return <sup key={markKey}>{acc}</sup>;
      case "sub":
        return <sub key={markKey}>{acc}</sub>;
      case "link":
        return (
          <a key={markKey} href={mark.href}>
            {acc}
          </a>
        );
      default:
        return acc;
    }
  }, content);
}
