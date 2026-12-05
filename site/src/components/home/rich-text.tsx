import type { Span } from "@/lib/readme";

/** README text with its inline code and bold kept. */
export const RichText = ({ spans }: { readonly spans: readonly Span[] }) =>
  spans.map((span, index) => {
    const key = `${index}-${span.text}`;
    if (span.kind === "code") {
      return (
        <code
          className="bg-fd-muted text-fd-foreground rounded-[5px] px-1.5 py-0.5 font-mono text-[0.86em]"
          key={key}
        >
          {span.text}
        </code>
      );
    }
    return span.kind === "strong" ? (
      <strong className="text-fd-foreground font-semibold" key={key}>
        {span.text}
      </strong>
    ) : (
      span.text
    );
  });
