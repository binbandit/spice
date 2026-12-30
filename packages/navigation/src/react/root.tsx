import { StoresProvider, useStoreValue } from "@usespice/react";
import {
  Activity,
  addTransitionType,
  memo,
  startTransition,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from "react";
import type { ComponentType, ReactNode, ViewTransitionClass } from "react";

import type { SpiceApp } from "@/app";
import {
  HOME_ACTIVITY,
  SURFACE_ATTRIBUTE,
  VIEW_TRANSITION_PREFIX,
} from "@/brand";
import { hasSlot, slotNames } from "@/catalog/surfaces";
import { locationText } from "@/links/link";
import type { Link } from "@/links/link";
import {
  FrameContext,
  RootContext,
  ScopeContext,
  SlotContext,
  useFrame,
  useRoot,
} from "@/react/context";
import type { Frame, RootValue } from "@/react/context";
import { EntrypointView } from "@/react/entrypoint-view";
import { HomeAndIndexError } from "@/react/home-and-index-error";
import { SlotNotDeclaredError } from "@/react/slot-not-declared-error";
import { HOME_SUBJECT, TracedView } from "@/react/traced";
import { internalsOf } from "@/runtime/internals";
import type { RuntimeInternals } from "@/runtime/internals";
import { linksOf, topOf } from "@/state/committed";
import type { NavigationStore } from "@/state/store";

export interface SlotTransition {
  readonly enter?: ViewTransitionClass;
  readonly exit?: ViewTransitionClass;
  readonly update?: ViewTransitionClass;
}

const frameOf = (store: NavigationStore): Frame => ({
  canonical: store.getCanonicalSnapshot(),
  presented: store.getState(),
});

/**
 * Mirrors the navigation store into React state: default commits land at once, transition commits inside
 * `startTransition`, tagged with their view-transition types.
 */
const useNavigationFrame = (store: NavigationStore): Frame => {
  const [frame, setFrame] = useState(() => frameOf(store));
  useLayoutEffect(() => {
    const sync = () =>
      setFrame((current) =>
        current.canonical === store.getCanonicalSnapshot()
          ? current
          : frameOf(store)
      );
    // Whatever changed between the first render and this subscription is caught up now.
    sync();
    return store.subscribe((event) => {
      if (event.kind === "default") {
        sync();
        return;
      }
      const next = frameOf(store);
      startTransition(() => {
        for (const type of event.types) {
          addTransitionType(type);
        }
        setFrame(next);
      });
    });
  }, [store]);
  return frame;
};

/** While mounted, the runtime's `navigation` store shows what this root committed. */
const usePresenter = (internals: RuntimeInternals, frame: Frame): void => {
  const presenter = useRef<ReturnType<
    RuntimeInternals["attachPresenter"]
  > | null>(null);
  useLayoutEffect(() => {
    const attached = internals.attachPresenter();
    presenter.current = attached;
    return () => {
      presenter.current = null;
      attached.detach();
    };
  }, [internals]);
  useLayoutEffect(() => {
    presenter.current?.publish(frame.presented);
  }, [frame]);
};

const Root = ({
  app,
  children,
  home,
}: {
  readonly app: SpiceApp;
  readonly home?: ComponentType;
  readonly children?: ReactNode;
}) => {
  const index = app.catalog.entrypoints.find(
    (entry) => entry.surface === "workspace" && entry.index === true
  );
  if (home !== undefined && index !== undefined) {
    throw new HomeAndIndexError(index.id);
  }
  const internals = internalsOf(app.runtime);
  const frame = useNavigationFrame(app.runtime.store);
  usePresenter(internals, frame);
  const root = useMemo<RootValue>(
    () => ({ app, home: home ?? null, internals }),
    [app, home, internals]
  );
  const tree = (
    <RootContext value={root}>
      <FrameContext value={frame}>{children}</FrameContext>
    </RootContext>
  );
  return app.stores === undefined ? (
    tree
  ) : (
    <StoresProvider stores={app.stores}>{tree}</StoresProvider>
  );
};

const typeOf = (name: string): string => `${VIEW_TRANSITION_PREFIX}:${name}`;
const ANIMATED = ["open", "replace", "back", "forward", "close"].map(typeOf);

/**
 * A slot animates navigations (`auto`, or the given class) and nothing else; a change that only touched
 * another slot (`<prefix>:<other>-only`) leaves it alone.
 */
const classesFor = (
  slot: string,
  slots: readonly string[],
  given: ViewTransitionClass | undefined
): ViewTransitionClass => {
  const quiet = Object.fromEntries(
    slots
      .filter((other) => other !== slot)
      .map((other) => [typeOf(`${other}-only`), "none"])
  );
  if (given !== undefined && typeof given !== "string") {
    return {
      ...Object.fromEntries(ANIMATED.map((type) => [type, "auto"])),
      ...quiet,
      // A class map always names its own `default`.
      ...given,
    };
  }
  const animation = given ?? "auto";
  return {
    default: "none",
    ...Object.fromEntries(ANIMATED.map((type) => [type, animation])),
    ...quiet,
  };
};

// Links without a text still need a stable layer key while they live.
const anonymousKeys = new WeakMap<Link, string>();
let anonymousCount = 0;
const layerKey = (link: Link): string => {
  const text = locationText(link);
  if (text !== null) {
    return text;
  }
  let key = anonymousKeys.get(link);
  if (key === undefined) {
    anonymousCount += 1;
    key = `anonymous-${String(anonymousCount)}`;
    anonymousKeys.set(link, key);
  }
  return key;
};

/** One link of a slot; its guard scope keeps its identity while the link does. */
const SlotLayer = ({
  link,
  revision,
  slot,
}: {
  readonly link: Link;
  readonly revision: number;
  readonly slot: string;
}) => {
  const scope = useMemo(
    () => ({ kind: "slot", link, surface: slot }) as const,
    [link, slot]
  );
  return <EntrypointView link={link} revision={revision} scope={scope} />;
};

/**
 * A slot's links as `<Activity>` layers keyed by text: what it shows (a stack bottom first) visible, its retained
 * recents hidden, so a reopened recent comes back with its state.
 */
const SlotView = ({
  name,
  transition,
}: {
  readonly name: string;
  readonly transition?: SlotTransition;
}) => {
  const { app } = useRoot("<Spice.Slot>");
  const { canonical } = useFrame("<Spice.Slot>");
  const { surfaces } = app.catalog;
  if (!hasSlot(surfaces, name)) {
    throw new SlotNotDeclaredError(name);
  }
  const revision = canonical.revisions[name] ?? 0;
  const seen = new Set<string>();
  const layers = [
    ...linksOf(canonical.surfaces[name]?.committed ?? null).map((link) => ({
      link,
      visible: true,
    })),
    ...(canonical.recent[name] ?? []).map((link) => ({ link, visible: false })),
  ].filter(({ link }) => {
    const key = layerKey(link);
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
  const slots = slotNames(surfaces);
  return (
    <div {...{ [SURFACE_ATTRIBUTE]: name }}>
      <SlotContext value={name}>
        <ViewTransition
          enter={classesFor(name, slots, transition?.enter)}
          exit={classesFor(name, slots, transition?.exit)}
          update={classesFor(name, slots, transition?.update)}
        >
          {layers.map(({ link, visible }) => (
            <Activity
              key={layerKey(link)}
              mode={visible ? "visible" : "hidden"}
            >
              <SlotLayer link={link} revision={revision} slot={name} />
            </Activity>
          ))}
        </ViewTransition>
      </SlotContext>
    </div>
  );
};

/** Whether the workspace shows nothing, so the home component is what the user sees. */
export const workspaceIsHome = (link: Link | null | undefined): boolean =>
  link === null || link === undefined;

const TracedHome = ({ Home }: { readonly Home: ComponentType }) => (
  <TracedView presents subject={HOME_SUBJECT}>
    <Home />
  </TracedView>
);

/** The home component, profiled as `home`; memoized so opening a screen only hides it. */
const HomeView = memo(TracedHome);

const Workspace = ({
  transition,
}: {
  readonly transition?: SlotTransition;
}) => {
  const { home: Home } = useRoot("<Spice.Workspace>");
  const { canonical } = useFrame("<Spice.Workspace>");
  const slot = (
    <SlotView
      name="workspace"
      {...(transition === undefined ? {} : { transition })}
    />
  );
  if (Home === null) {
    return slot;
  }
  const atHome = workspaceIsHome(
    topOf(canonical.surfaces.workspace?.committed ?? null)
  );
  return (
    <>
      <Activity mode={atHome ? "visible" : "hidden"} name={HOME_ACTIVITY}>
        <HomeView Home={Home} />
      </Activity>
      {slot}
    </>
  );
};

const Overlay = ({ transition }: { readonly transition?: SlotTransition }) => (
  <SlotView
    name="overlay"
    {...(transition === undefined ? {} : { transition })}
  />
);

const Slot = ({ name }: { readonly name: string }) => <SlotView name={name} />;

/**
 * One tab's view inside a tileset: visible while active, hidden but mounted while its slot keeps it (slots without
 * `keep` keep every tile), unmounted once the keep-alive lets it go.
 */
const Tile = ({
  active,
  link,
}: {
  readonly link: Link;
  readonly active: boolean;
}) => {
  const { internals } = useRoot("<Spice.Tile>");
  const slot = useContext(SlotContext);
  const within = useContext(ScopeContext);
  const { keep, loaders } = internals;

  const key = layerKey(link);
  const mounted = useStoreValue(keep.mounted(slot));
  useLayoutEffect(
    () => keep.present(slot, key, active),
    [active, keep, key, slot]
  );
  const scope = useMemo(
    () => ({ kind: "tile", link, within }) as const,
    [link, within]
  );
  const rendered = active || !keep.limits(slot) || mounted.includes(key);
  // Activity detaches the view effects when hidden, but the tile still holds its loader result.
  useLayoutEffect(
    () => (rendered ? loaders.view(link) : undefined),
    [rendered, loaders, link]
  );
  if (!rendered) {
    return null;
  }
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <EntrypointView
        link={link}
        revision={loaders.tileRevision(link)}
        scope={scope}
      />
    </Activity>
  );
};

export const Spice = { Overlay, Root, Slot, Tile, Workspace };
