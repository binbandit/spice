import Link from "next/link";

import { SpiceMark, SpiceWordmark } from "@/components/mark";

const SIZES = {
  /** The nav: the mark at 21px, the wordmark's x-height level with 17px text. */
  nav: { mark: "h-[21px] w-auto", wordmark: "h-4 w-auto" },
  footer: { mark: "h-[19px] w-auto", wordmark: "h-[14px] w-auto" },
} as const;

export const BrandLink = ({ size }: { readonly size: keyof typeof SIZES }) => (
  <Link aria-label="Spice home" className="brand-link" href="/">
    <SpiceMark className={`spice-mark ${SIZES[size].mark}`} />
    <SpiceWordmark className={`spice-wordmark ${SIZES[size].wordmark}`} />
  </Link>
);
