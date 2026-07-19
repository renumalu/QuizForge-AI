import { Fragment, type ReactNode } from "react";

type MarkdownNotesProps = {
  content: string;
};

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "code"; lang: string; text: string }
  | { type: "quote"; text: string };

function renderInline(text: string, keyBase: string): ReactNode[] {
  // First handle inline code, bold, italic, links.
  // Tokenize sequentially.
  const nodes: ReactNode[] = [];
  let remaining = text;
  let i = 0;
  const patterns: {
    re: RegExp;
    render: (m: RegExpExecArray, key: string) => ReactNode;
  }[] = [
    {
      re: /`([^`]+)`/,
      render: (m, key) => (
        <code key={key} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
          {m[1]}
        </code>
      ),
    },
    {
      re: /\[([^\]]+)\]\(([^)]+)\)/,
      render: (m, key) => (
        <a
          key={key}
          href={m[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:opacity-80"
        >
          {m[1]}
        </a>
      ),
    },
    {
      re: /\*\*([^*]+)\*\*/,
      render: (m, key) => (
        <strong key={key} className="font-semibold text-foreground">
          {m[1]}
        </strong>
      ),
    },
    {
      re: /__([^_]+)__/,
      render: (m, key) => (
        <strong key={key} className="font-semibold text-foreground">
          {m[1]}
        </strong>
      ),
    },
    {
      re: /\*([^*]+)\*/,
      render: (m, key) => <em key={key}>{m[1]}</em>,
    },
    {
      re: /(https?:\/\/[^\s)]+)/,
      render: (m, key) => (
        <a
          key={key}
          href={m[1]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:opacity-80 break-all"
        >
          {m[1]}
        </a>
      ),
    },
  ];

  while (remaining.length) {
    let earliest: { idx: number; length: number; node: ReactNode } | null = null;
    for (const p of patterns) {
      const m = p.re.exec(remaining);
      if (m && (earliest === null || m.index < earliest.idx)) {
        earliest = {
          idx: m.index,
          length: m[0].length,
          node: p.render(m, `${keyBase}-${i++}`),
        };
      }
    }
    if (!earliest) {
      nodes.push(<Fragment key={`${keyBase}-t-${i++}`}>{remaining}</Fragment>);
      break;
    }
    if (earliest.idx > 0) {
      nodes.push(
        <Fragment key={`${keyBase}-t-${i++}`}>{remaining.slice(0, earliest.idx)}</Fragment>,
      );
    }
    nodes.push(earliest.node);
    remaining = remaining.slice(earliest.idx + earliest.length);
  }
  return nodes;
}

function parseBlocks(content: string): Block[] {
  const blocks: Block[] = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | null = null;
  let code: { lang: string; buf: string[] } | null = null;

  const flushParagraph = () => {
    const text = paragraph.join(" ").replace(/\s+/g, " ").trim();
    if (text) blocks.push({ type: "paragraph", text });
    paragraph = [];
  };
  const flushList = () => {
    if (list?.items.length) blocks.push(list);
    list = null;
  };

  for (const raw of lines) {
    // fenced code block
    const fence = raw.match(/^\s*(```|~~~)(\w+)?\s*$/);
    if (fence) {
      if (code) {
        blocks.push({ type: "code", lang: code.lang, text: code.buf.join("\n") });
        code = null;
      } else {
        flushParagraph();
        flushList();
        code = { lang: fence[2] ?? "", buf: [] };
      }
      continue;
    }
    if (code) {
      code.buf.push(raw);
      continue;
    }

    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    if (/^-{3,}$|^\*{3,}$/.test(line)) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      continue;
    }

    const quote = line.match(/^>\s+(.+)$/);
    if (quote) {
      flushParagraph();
      flushList();
      blocks.push({ type: "quote", text: quote[1] });
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (list?.type !== "ul") flushList();
      list ??= { type: "ul", items: [] };
      list.items.push(bullet[1]);
      continue;
    }
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      if (list?.type !== "ol") flushList();
      list ??= { type: "ol", items: [] };
      list.items.push(numbered[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }
  if (code) blocks.push({ type: "code", lang: code.lang, text: code.buf.join("\n") });
  flushParagraph();
  flushList();
  return blocks;
}

export function MarkdownNotes({ content }: MarkdownNotesProps) {
  const blocks = parseBlocks(content ?? "");

  return (
    <div className="space-y-4 text-sm leading-relaxed text-foreground">
      {blocks.map((block, index) => {
        const key = `b-${index}`;
        if (block.type === "heading") {
          const size =
            block.level <= 1
              ? "text-xl"
              : block.level === 2
              ? "text-lg"
              : block.level === 3
              ? "text-base"
              : "text-sm";
          const Tag = (block.level <= 2 ? "h2" : block.level === 3 ? "h3" : "h4") as
            | "h2"
            | "h3"
            | "h4";
          return (
            <Tag key={key} className={`${size} pt-2 font-semibold text-foreground first:pt-0`}>
              {renderInline(block.text, key)}
            </Tag>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote
              key={key}
              className="border-l-2 border-primary/50 bg-muted/40 px-3 py-2 italic text-muted-foreground"
            >
              {renderInline(block.text, key)}
            </blockquote>
          );
        }
        if (block.type === "code") {
          return (
            <pre
              key={key}
              className="overflow-x-auto rounded-md border border-border/60 bg-muted/50 p-3 text-xs"
            >
              <code className="font-mono text-foreground">{block.text}</code>
            </pre>
          );
        }
        if (block.type === "ul" || block.type === "ol") {
          const ListTag = (block.type === "ul" ? "ul" : "ol") as "ul" | "ol";
          return (
            <ListTag
              key={key}
              className={
                block.type === "ul"
                  ? "space-y-1.5 pl-5 list-disc"
                  : "space-y-1.5 pl-5 list-decimal"
              }
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="pl-1 marker:text-primary">
                  <span className="text-foreground">{renderInline(item, `${key}-i${itemIndex}`)}</span>
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={key} className="text-muted-foreground [&_strong]:text-foreground">
            {renderInline(block.text, key)}
          </p>
        );
      })}
    </div>
  );
}
