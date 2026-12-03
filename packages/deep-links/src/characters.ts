// Control characters are C0, DEL and C1 (`\p{Cc}`); with the u flag a surrogate only matches when it is unpaired.
const CONTROL = /\p{Cc}/u;
const CONTROL_BUT_LINE_BREAKS = /(?![\t\n\r])\p{Cc}/u;
const LONE_SURROGATE = /\p{Surrogate}/u;
const PRINTABLE_ASCII = /^[!-~]*$/u;

/** C0 and C1 controls (and DEL); tab, LF and CR pass only with `lineBreaks`. */
export const hasControlCharacters = (
  value: string,
  lineBreaks = false
): boolean => (lineBreaks ? CONTROL_BUT_LINE_BREAKS : CONTROL).test(value);

/** Unpaired UTF-16 surrogates, which have no well-formed encoding. */
export const hasLoneSurrogates = (value: string): boolean =>
  LONE_SURROGATE.test(value);

/** Raw deep links are visible ASCII only: anything else must arrive percent-encoded. */
export const isPrintableAscii = (value: string): boolean =>
  PRINTABLE_ASCII.test(value);
