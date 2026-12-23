import type { InsertableType } from "@block-editor/template";
import { Braces, Code, Heading, Image, List, type LucideIcon, Pilcrow, Quote, Sigma, Table } from "lucide-react";

/** The icon for a block type in the insert and block menus. */
export const BLOCK_ICONS: Record<InsertableType, LucideIcon> = {
  section: Heading,
  paragraph: Pilcrow,
  list: List,
  figure: Image,
  table: Table,
  equation: Sigma,
  quote: Quote,
  code: Code,
  field: Braces,
};
