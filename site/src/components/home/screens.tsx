// File-based navigation: docs/navigation.md's folder tree, drawn with tree rules, beside the screens it declares
// and the links between them, with a deep link arriving from outside the app.
import { Reveal } from "@/components/home/reveal";

interface TreeRow {
  readonly rule: string;
  readonly name: string;
}

/** Indented lines (two spaces a level, `# comments` allowed) as rows with box-drawing rules before each name. */
const treeRows = (lines: readonly string[]): TreeRow[] => {
  const entries = lines.map((line) => ({
    depth: (line.length - line.trimStart().length) / 2,
    name: line.split("#")[0]?.trim() ?? "",
  }));
  /** Whether the entry at `index` has a later sibling at `depth`, before its parent's level ends. */
  const continues = (index: number, depth: number) => {
    for (const later of entries.slice(index + 1)) {
      if (later.depth < depth) {
        return false;
      }
      if (later.depth === depth) {
        return true;
      }
    }
    return false;
  };
  return entries.map(({ depth, name }, index) => {
    if (depth === 0) {
      return { name, rule: "" };
    }
    const ancestors = Array.from({ length: depth - 1 }, (_, level) =>
      continues(index, level + 1) ? "│   " : "    "
    ).join("");
    return {
      name,
      rule: `${ancestors}${continues(index, depth) ? "├── " : "└── "}`,
    };
  });
};

export const ScreenTree = ({ tree }: { readonly tree: readonly string[] }) => (
  <figure aria-label="Folder structure" className="folder-tree">
    {treeRows(tree).map((row, index) => (
      // The tree is fixed at build time; a row's place is its identity.
      // oxlint-disable-next-line react/no-array-index-key
      <div className="tree-row" key={index}>
        {row.rule === "" ? null : <span className="tree-rule">{row.rule}</span>}
        {row.name.endsWith(".tsx") ? (
          <span className="tree-file-tsx">{row.name}</span>
        ) : (
          row.name
        )}
      </div>
    ))}
  </figure>
);

const DEEP_LINK = "acme://app/v1/open?id=note-7";

// The ids are the ones docs/navigation.md gives these folders.
const SCREENS = [
  { dots: "• • • •", height: 62, id: "view:notes", width: 170, x: 92, y: 162 },
  {
    dots: "• • •",
    height: 58,
    id: "view:notes/archive",
    width: 194,
    x: 92,
    y: 264,
  },
  {
    dots: "• • •",
    height: 62,
    id: "overlay:settings",
    width: 174,
    x: 396,
    y: 162,
  },
] as const;

const LINKS = [
  { d: "M162 84V162", delay: 0 },
  { d: "M162 224V264", delay: 400 },
  { d: "M262 193H396", delay: 500 },
] as const;

export const ScreenGraph = () => (
  <Reveal className="screen-graph-frame">
    <svg
      aria-label={`Screen graph: the deep link ${DEEP_LINK} opens view:notes, which links to view:notes/archive and overlay:settings`}
      className="screen-graph-svg"
      fill="none"
      role="img"
      viewBox="0 0 636 365"
    >
      <defs>
        <pattern
          height="24"
          id="screen-grid"
          patternUnits="userSpaceOnUse"
          width="24"
        >
          <path
            className="graph-grid"
            d="M24 0H0V24"
            fill="none"
            strokeWidth="1"
          />
        </pattern>
      </defs>
      <rect fill="url(#screen-grid)" height="365" width="636" />

      <rect
        className="graph-deep-link"
        height="58"
        rx="7"
        width="268"
        x="28"
        y="26"
      />
      <text
        className="graph-label"
        fontSize="10"
        fontWeight="700"
        letterSpacing="0.4"
        x="42"
        y="45"
      >
        DEEP LINK
      </text>
      <text className="graph-url" x="42" y="67">
        {DEEP_LINK}
      </text>

      <rect
        className="graph-group"
        height="206"
        rx="8"
        strokeDasharray="4 4"
        width="532"
        x="64"
        y="132"
      />
      <rect
        className="graph-group-tab"
        height="20"
        rx="4"
        width="76"
        x="82"
        y="122"
      />
      <text
        className="graph-label"
        fontSize="11"
        textAnchor="middle"
        x="120"
        y="136"
      >
        features/
      </text>

      {LINKS.map((link) => (
        <path
          className="graph-draw-line"
          d={link.d}
          key={link.d}
          style={{ transitionDelay: `${link.delay}ms` }}
        />
      ))}

      {SCREENS.map((screen) => {
        const center = screen.x + screen.width / 2;
        // The id sits just above the middle and the dots below it.
        const middle = screen.y + screen.height / 2;
        return (
          <g key={screen.id}>
            <rect
              className="graph-node"
              height={screen.height}
              rx="5"
              width={screen.width}
              x={screen.x}
              y={screen.y}
            />
            <text
              className="graph-node-id"
              textAnchor="middle"
              x={center}
              y={middle - 3}
            >
              {screen.id}
            </text>
            <text
              className="graph-node-sub"
              textAnchor="middle"
              x={center}
              y={middle + 16}
            >
              {screen.dots}
            </text>
          </g>
        );
      })}
    </svg>
  </Reveal>
);
