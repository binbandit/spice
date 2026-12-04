import { useLayoutEffect, useRef } from "react";
import type {
  AnchorHTMLAttributes,
  FocusEvent,
  MouseEvent,
  PointerEvent,
} from "react";

import { detach } from "@/detach";
import type { Disposition } from "@/entrypoints/types";
import { locationText, sameLink } from "@/links/link";
import type { Link as LinkValue } from "@/links/link";
import { useFrame, useRoot } from "@/react/context";
import type { LinkPolicy } from "@/react/link-policy";
import type { NavigationActions } from "@/runtime/runtime";

/** `Link` is both the link value type and the component that opens one, as the public API names them. */
// oxlint-disable-next-line eslint/no-redeclare -- a type and a value sharing one public name is deliberate
export type Link<P = unknown> = LinkValue<P>;

export type LinkProps = {
  readonly to?: LinkValue;
  readonly href?: string;
  /** Prepare the target on intent (focus, hover); default true. */
  readonly prepare?: boolean;
  readonly replace?: boolean;
  /** Takes over the open: called instead of `actions.open`. */
  readonly onOpen?: (event: MouseEvent, disposition: Disposition) => void;
} & AnchorHTMLAttributes<HTMLAnchorElement>;

const isModified = (event: MouseEvent): boolean =>
  event.metaKey ||
  event.ctrlKey ||
  event.shiftKey ||
  event.altKey ||
  event.button !== 0;

/** A click that ends a text selection inside the link selects; it does not navigate. */
const endsSelection = (event: MouseEvent<HTMLAnchorElement>): boolean => {
  const selection =
    typeof window === "undefined" ? null : window.getSelection();
  return (
    selection !== null &&
    !selection.isCollapsed &&
    selection.anchorNode !== null &&
    event.currentTarget.contains(selection.anchorNode)
  );
};

interface Resolved {
  readonly target: LinkValue | null;
  /** The URL the policy mapped the target to, if it did. */
  readonly mapped: string | null;
  readonly href: string | undefined;
}

const resolveTarget = (
  policy: LinkPolicy | undefined,
  to: LinkValue | undefined,
  href: string | undefined
): Resolved => {
  const target =
    to ?? (href === undefined ? null : (policy?.fromUrl?.(href) ?? null));
  const mapped = target === null ? null : (policy?.toUrl?.(target) ?? null);
  const fallback = target === null ? href : (locationText(target) ?? href);
  return { href: mapped ?? fallback, mapped, target };
};

type Click = "ignore" | "external" | "browser" | "open";

/** What a click on the anchor does. */
const clickOf = (
  event: MouseEvent<HTMLAnchorElement>,
  resolved: Resolved,
  policy: LinkPolicy | undefined
): Click => {
  if (event.defaultPrevented || endsSelection(event)) {
    return "ignore";
  }
  const { href, mapped, target } = resolved;
  if (target === null) {
    return href !== undefined && policy?.openExternal !== undefined
      ? "external"
      : "browser";
  }
  if (!isModified(event)) {
    return "open";
  }
  const handler =
    policy?.modifiedClick?.({ event, href: href ?? "", to: target }) ??
    (mapped === null ? "app" : "browser");
  return handler === "browser" ? "browser" : "open";
};

/** Prepares the target on intent and cancels when the intent ends (or the link unmounts). */
const useIntent = (
  actions: NavigationActions,
  target: LinkValue | null,
  enabled: boolean
) => {
  const cancel = useRef<(() => void) | null>(null);
  const moved = useRef(false);
  useLayoutEffect(
    () => () => {
      cancel.current?.();
      cancel.current = null;
    },
    []
  );
  const intend = () => {
    if (enabled && target !== null && cancel.current === null) {
      cancel.current = actions.prepare(target, { cause: "intent" });
    }
  };
  const release = () => {
    cancel.current?.();
    cancel.current = null;
    moved.current = false;
  };
  // A mouse passing over a link is not intent yet; its first movement on the link is.
  const pointerEnter = (event: PointerEvent<HTMLAnchorElement>) => {
    if (event.pointerType !== "mouse") {
      intend();
    }
  };
  const pointerMove = (event: PointerEvent<HTMLAnchorElement>) => {
    if (event.pointerType === "mouse" && !moved.current) {
      moved.current = true;
      intend();
    }
  };
  return { intend, pointerEnter, pointerMove, release };
};

/**
 * An anchor that opens a link through the app. Its `href` is the policy's URL (or the location text), so
 * modified clicks can go to the browser; intent (focus, hover) prepares the target, and the anchor reports a
 * pending resolve with `aria-busy` and `data-pending`.
 */
export const Link = ({
  children,
  href,
  onAuxClick,
  onBlur,
  onClick,
  onFocus,
  onOpen,
  onPointerEnter,
  onPointerLeave,
  onPointerMove,
  prepare = true,
  replace = false,
  to,
  ...anchor
}: LinkProps) => {
  const { app, internals } = useRoot("<Link>");
  const { presented } = useFrame("<Link>");
  const { actions } = app.runtime;
  // Connected browser history maps URLs when the app's own link policy does not.
  const urls = internals.urls.current;
  const policy: LinkPolicy | undefined =
    urls === null ? app.links : { ...urls, ...app.links };
  const resolved = resolveTarget(policy, to, href);
  const { target } = resolved;
  const intent = useIntent(actions, target, prepare);

  const openTarget = (link: LinkValue, disposition: Disposition) => {
    detach(
      actions.open(link, {
        disposition,
        ...(replace ? { history: "replace" as const } : {}),
      })
    );
  };

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    const click = clickOf(event, resolved, policy);
    if (click === "ignore" || click === "browser") {
      return;
    }
    event.preventDefault();
    const disposition = policy?.disposition?.(event) ?? "here";
    if (click === "external" || target === null) {
      policy?.openExternal?.(resolved.href ?? "", { disposition });
    } else if (onOpen === undefined) {
      openTarget(target, disposition);
    } else {
      onOpen(event, disposition);
    }
  };

  // A middle click opens beside the current view when the policy says how.
  const handleAuxClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onAuxClick?.(event);
    const decide = policy?.disposition;
    if (
      !event.defaultPrevented &&
      event.button === 1 &&
      target !== null &&
      decide !== undefined
    ) {
      event.preventDefault();
      openTarget(target, decide(event));
    }
  };

  const pending =
    target === null ? null : (presented.pendingLinks[target.surface] ?? null);
  const busy = pending !== null && sameLink(pending, target);
  return (
    <a
      {...anchor}
      {...(busy ? { "aria-busy": true, "data-pending": "" } : {})}
      href={resolved.href}
      onAuxClick={handleAuxClick}
      onBlur={(event: FocusEvent<HTMLAnchorElement>) => {
        onBlur?.(event);
        intent.release();
      }}
      onClick={handleClick}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        onFocus?.(event);
        intent.intend();
      }}
      onPointerEnter={(event: PointerEvent<HTMLAnchorElement>) => {
        onPointerEnter?.(event);
        intent.pointerEnter(event);
      }}
      onPointerLeave={(event: PointerEvent<HTMLAnchorElement>) => {
        onPointerLeave?.(event);
        intent.release();
      }}
      onPointerMove={(event: PointerEvent<HTMLAnchorElement>) => {
        onPointerMove?.(event);
        intent.pointerMove(event);
      }}
    >
      {children}
    </a>
  );
};
