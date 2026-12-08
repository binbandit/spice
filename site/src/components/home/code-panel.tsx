// A code sample as the landing shows it: numbered lines on a dark plate, highlighted by shiki with the site's
// one theme (lib/shiki.ts), and a button that copies the source.
import { codeToTokens } from "shiki";
import type { BundledLanguage } from "shiki";

import { CopyButton } from "@/components/home/copy-button";
import { CheckIcon, CopyIcon } from "@/components/home/icons";
import { spiceTheme } from "@/lib/shiki";

/** TextMate's italic flag. The theme sets no other font style, so a token is italic or plain. */
const ITALIC = 1;

export const CodePanel = async ({
  code,
  label,
  lang = "tsx",
}: {
  readonly code: string;
  /** What the table is, for screen readers. */
  readonly label: string;
  readonly lang?: BundledLanguage;
}) => {
  const { tokens } = await codeToTokens(code, { lang, theme: spiceTheme });
  return (
    <div className="code-panel">
      <CopyButton className="code-copy-btn" label="Copy code" text={code}>
        <CopyIcon className="copy-icon-default" />
        <CheckIcon className="copy-icon-check" />
      </CopyButton>
      <div className="code-scroll">
        <table aria-label={label} className="code-table">
          <tbody>
            {tokens.map((line, index) => (
              // Lines never reorder; the number is the identity.
              // oxlint-disable-next-line react/no-array-index-key
              <tr key={index}>
                <td className="code-ln">{index + 1}</td>
                <td className="code-line">
                  {line.map((token) => (
                    <span
                      key={token.offset}
                      style={{
                        color: token.color,
                        fontStyle:
                          token.fontStyle === ITALIC ? "italic" : undefined,
                      }}
                    >
                      {token.content}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
