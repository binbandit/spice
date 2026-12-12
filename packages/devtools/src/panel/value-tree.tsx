// Renders an encoded store value as a collapsible tree.
import { useState } from "react";
import type { ReactNode } from "react";

import { tagKey } from "@/collector/encode";
import type { EncodedValue } from "@/collector/encode";
import { ChevronIcon } from "@/panel/icons";

type Fields = Readonly<Record<string, EncodedValue>>;

type Shape =
  | { readonly kind: "leaf"; readonly node: ReactNode }
  | {
      readonly kind: "branch";
      readonly summary: ReactNode;
      readonly entries: readonly {
        readonly label: ReactNode;
        readonly value: EncodedValue;
      }[];
      /** Shown after the last entry: a cut list or object. */
      readonly more: number;
    };

const isFields = (value: EncodedValue): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const tagOf = (value: Fields): string | null => {
  const tag = value[tagKey];
  return typeof tag === "string" ? tag : null;
};

const text = (value: EncodedValue | undefined): string =>
  typeof value === "string" ? value : String(value ?? "");

const count = (value: EncodedValue | undefined): number =>
  typeof value === "number" ? value : 0;

const listOf = (value: EncodedValue | undefined): readonly EncodedValue[] =>
  Array.isArray(value) ? value : [];

const fieldsOf = (value: EncodedValue | undefined): Fields =>
  value !== undefined && isFields(value) ? value : {};

const Leaf = ({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) => <span className={className}>{children}</span>;

/** A one-line rendering, for map keys and collapsed summaries. */
const inline = (value: EncodedValue): ReactNode => {
  const shape = shapeOf(value);
  return shape.kind === "leaf" ? shape.node : shape.summary;
};

// Lists may end in a `truncated` node carrying how many items were cut.
const splitCut = (
  items: readonly EncodedValue[]
): { readonly items: readonly EncodedValue[]; readonly more: number } => {
  const last = items.at(-1);
  if (last !== undefined && isFields(last) && tagOf(last) === "truncated") {
    return { items: items.slice(0, -1), more: count(last.omitted) };
  }
  return { items, more: 0 };
};

const fieldEntries = (fields: Fields) =>
  Object.entries(fields).map(([key, value]) => ({
    label: <span className="sd-key">{key}</span>,
    value,
  }));

const indexEntries = (items: readonly EncodedValue[]) =>
  items.map((value, index) => ({
    label: <span className="sd-faint">{index}</span>,
    value,
  }));

const branchSummary = (label: string, size: number): ReactNode => (
  <span className="sd-summary">
    {label}
    <span className="sd-punct">({size})</span>
  </span>
);

// Tags that render on one line.
const leafTags: Readonly<Record<string, (value: Fields) => ReactNode>> = {
  bigint: (value) => <Leaf className="sd-v-number">{text(value.text)}n</Leaf>,
  cycle: (value) => (
    <Leaf className="sd-v-tag">[circular {text(value.path)}]</Leaf>
  ),
  date: (value) => (
    <Leaf className="sd-v-tag">Date {text(value.iso ?? "invalid")}</Leaf>
  ),
  error: (value) => (
    <Leaf className="sd-v-cut">
      {text(value.name)}: {inline(value.message ?? "")}
    </Leaf>
  ),
  function: (value) => (
    <Leaf className="sd-v-tag">ƒ {text(value.name) || "anonymous"}()</Leaf>
  ),
  number: (value) => <Leaf className="sd-v-number">{text(value.text)}</Leaf>,
  symbol: (value) => (
    <Leaf className="sd-v-tag">Symbol({text(value.text)})</Leaf>
  ),
  truncated: (value) =>
    typeof value.head === "string" ? (
      <>
        <Leaf className="sd-v-string">{JSON.stringify(value.head)}</Leaf>
        <Leaf className="sd-v-cut">
          {" "}
          … {count(value.length).toLocaleString()} chars
        </Leaf>
      </>
    ) : (
      <Leaf className="sd-v-cut">… cut ({text(value.reason ?? "size")})</Leaf>
    ),
  undefined: () => <Leaf className="sd-v-null">undefined</Leaf>,
  unreadable: (value) => (
    <Leaf className="sd-v-cut">unreadable: {text(value.error)}</Leaf>
  ),
};

const taggedShape = (tag: string, value: Fields): Shape => {
  switch (tag) {
    case "map": {
      const { items, more } = splitCut(listOf(value.entries));
      return {
        entries: items.map((pair) => {
          const [key, item] = listOf(pair);
          return {
            label: <span>{inline(key ?? null)}</span>,
            value: item ?? null,
          };
        }),
        kind: "branch",
        more,
        summary: branchSummary("Map", items.length + more),
      };
    }
    case "set": {
      const { items, more } = splitCut(listOf(value.values));
      return {
        entries: indexEntries(items),
        kind: "branch",
        more,
        summary: branchSummary("Set", items.length + more),
      };
    }
    case "instance":
    case "object": {
      const fields = fieldsOf(value.fields);
      const more = count(value.omitted);
      const size = Object.keys(fields).length + more;
      return {
        entries: fieldEntries(fields),
        kind: "branch",
        more,
        summary: branchSummary(
          tag === "instance" ? text(value.class) : "Object",
          size
        ),
      };
    }
    default: {
      const leaf = leafTags[tag];
      return {
        kind: "leaf",
        node:
          leaf === undefined ? (
            <Leaf className="sd-v-tag">{tag}</Leaf>
          ) : (
            leaf(value)
          ),
      };
    }
  }
};

const shapeOf = (value: EncodedValue): Shape => {
  if (value === null) {
    return { kind: "leaf", node: <Leaf className="sd-v-null">null</Leaf> };
  }
  if (typeof value === "string") {
    return {
      kind: "leaf",
      node: <Leaf className="sd-v-string">{JSON.stringify(value)}</Leaf>,
    };
  }
  if (typeof value === "number") {
    return { kind: "leaf", node: <Leaf className="sd-v-number">{value}</Leaf> };
  }
  if (typeof value === "boolean") {
    return {
      kind: "leaf",
      node: <Leaf className="sd-v-bool">{String(value)}</Leaf>,
    };
  }
  if (!isFields(value)) {
    const { items, more } = splitCut(value);
    return {
      entries: indexEntries(items),
      kind: "branch",
      more,
      summary: branchSummary("Array", items.length + more),
    };
  }
  const tag = tagOf(value);
  if (tag !== null) {
    return taggedShape(tag, value);
  }
  const size = Object.keys(value).length;
  return {
    entries: fieldEntries(value),
    kind: "branch",
    more: 0,
    summary: branchSummary("Object", size),
  };
};

const TreeNode = ({
  label,
  value,
  depth,
}: {
  readonly label: ReactNode;
  readonly value: EncodedValue;
  readonly depth: number;
}) => {
  const shape = shapeOf(value);
  const [open, setOpen] = useState(depth < 2);
  const prefix =
    label === null ? null : (
      <span>
        {label}
        <span className="sd-punct">: </span>
      </span>
    );
  if (
    shape.kind === "leaf" ||
    (shape.entries.length === 0 && shape.more === 0)
  ) {
    return (
      <li>
        <span className="sd-indent" />
        {prefix}
        {shape.kind === "leaf" ? shape.node : shape.summary}
      </li>
    );
  }
  return (
    <li>
      <button
        aria-expanded={open}
        className="sd-tree-toggle"
        onClick={() => setOpen(!open)}
        type="button"
      >
        <span className="sd-chevron" data-open={open}>
          <ChevronIcon />
        </span>
        {prefix}
        {shape.summary}
      </button>
      {open ? (
        <ul>
          {shape.entries.map(({ label: entryLabel, value: item }, index) => (
            <TreeNode
              depth={depth + 1}
              // Entries have no identity beyond their position in this read.
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              label={entryLabel}
              value={item}
            />
          ))}
          {shape.more > 0 ? (
            <li>
              <span className="sd-indent" />
              <span className="sd-v-cut">
                … {shape.more.toLocaleString()} more
              </span>
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
};

export const ValueTree = ({ value }: { readonly value: EncodedValue }) => (
  <div className="sd-tree">
    <ul>
      <TreeNode depth={0} label={null} value={value} />
    </ul>
  </div>
);
