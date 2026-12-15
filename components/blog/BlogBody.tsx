import BlogInlineText from "@/components/blog/BlogInlineText";

type Block = { type: "text"; text: string } | { type: "list"; items: string[] } | { type: "table"; header: string[]; rows: string[][] };

const isTableRow = (text: string) => /^\|.*\|$/.test(text.trim());
const isSeparator = (text: string) => /^\|(\s*:?-+:?\s*\|)+$/.test(text.trim());
const cells = (text: string) => text.trim().slice(1, -1).split("|").map((cell) => cell.trim());

/** Articles store tables and bullets one line per paragraph; group them back together. */
export function groupBlogParagraphs(paragraphs: string[]): Block[] {
  const blocks: Block[] = [];
  for (let index = 0; index < paragraphs.length; index++) {
    const text = paragraphs[index];
    if (isTableRow(text) && isSeparator(paragraphs[index + 1] ?? "")) {
      const rows: string[][] = [];
      let end = index + 2;
      while (end < paragraphs.length && isTableRow(paragraphs[end])) rows.push(cells(paragraphs[end++]));
      blocks.push({ type: "table", header: cells(text), rows });
      index = end - 1;
    } else if (text.startsWith("• ")) {
      const previous = blocks.at(-1);
      if (previous?.type === "list") previous.items.push(text.slice(2));
      else blocks.push({ type: "list", items: [text.slice(2)] });
    } else {
      blocks.push({ type: "text", text });
    }
  }
  return blocks;
}

export default function BlogBody({ paragraphs }: { paragraphs: string[] }) {
  return <>{groupBlogParagraphs(paragraphs).map((block, index) => {
    if (block.type === "list") return (
      <ul key={index} className="mt-4 list-disc space-y-2 ps-6 leading-8 text-ink">
        {block.items.map((item, itemIndex) => <li key={itemIndex}><BlogInlineText text={item} /></li>)}
      </ul>
    );
    if (block.type === "table") return (
      <div key={index} className="mt-6 overflow-x-auto rounded-2xl bg-white shadow-sm" role="region" aria-label={block.header.join(", ")} tabIndex={0}>
        <table className="w-full text-start text-sm text-ink sm:text-base">
          <thead className="bg-ocean-tint text-ocean-dark">
            <tr>{block.header.map((cell, cellIndex) => <th key={cellIndex} scope="col" className="px-4 py-3 text-start font-bold"><BlogInlineText text={cell} /></th>)}</tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-ocean-soft">
                {row.map((cell, cellIndex) => <td key={cellIndex} className={`px-4 py-3 align-top ${cellIndex === 0 ? "font-semibold" : ""}`}><BlogInlineText text={cell} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    return <p key={index} className="mt-4 leading-8 text-ink"><BlogInlineText text={block.text} /></p>;
  })}</>;
}
