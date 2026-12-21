import type { ResolvedBlock } from "@block-editor/resolver";
import { Section } from "./components/Section";
import { Paragraph } from "./components/Paragraph";
import { List } from "./components/List";
import { ListItem } from "./components/ListItem";
import { Figure } from "./components/Figure";
import { Table } from "./components/Table";
import { TableRow } from "./components/TableRow";
import { TableCell } from "./components/TableCell";
import { Equation } from "./components/Equation";
import { Quote } from "./components/Quote";
import { Code } from "./components/Code";
import { Field } from "./components/Field";
import { Generated } from "./components/Generated";

const componentMap: Record<
  string,
  (props: { block: ResolvedBlock }) => React.ReactElement | null
> = {
  section: Section,
  paragraph: Paragraph,
  list: List,
  listItem: ListItem,
  figure: Figure,
  table: Table,
  tableRow: TableRow,
  tableCell: TableCell,
  equation: Equation,
  quote: Quote,
  code: Code,
  field: Field,
  generated: Generated,
};

export function BlockRenderer({ block }: { block: ResolvedBlock }) {
  const Component = componentMap[block.type];
  if (!Component) return null;
  return <Component block={block} />;
}

export function BlockListRenderer({ blocks }: { blocks: ResolvedBlock[] }) {
  return (
    <>
      {blocks.map((block) => (
        <BlockRenderer key={block.id} block={block} />
      ))}
    </>
  );
}
