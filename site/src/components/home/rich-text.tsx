import type { Span } from "@/lib/readme";

/** README text with its inline code and bold kept as elements; home.css sets them in the sentence's type. */
export const RichText = ({ spans }: { readonly spans: readonly Span[] }) =>
  spans.map((span, index) => {
    const key = `${index}-${span.text}`;
    if (span.kind === "code") {
      return <code key={key}>{span.text}</code>;
    }
    return span.kind === "strong" ? (
      <strong key={key}>{span.text}</strong>
    ) : (
      span.text
    );
  });
