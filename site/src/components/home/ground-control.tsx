// Devtools as a control tower: a radar scope where the running app's stores show up as contacts, and the radio
// log of a coding agent asking the bridge about them. The transcript uses the CLI's real commands and its real
// output shapes (pretty JSON rows, NDJSON commit events) from packages/devtools.

interface Contact {
  readonly name: string;
  readonly kind: string;
  /** Bearing in degrees clockwise from north, and range as a fraction of the scope. */
  readonly bearing: number;
  readonly range: number;
}

const CONTACTS: readonly Contact[] = [
  { bearing: 38, kind: "resource", name: "notes.list", range: 0.62 },
  { bearing: 118, kind: "derived", name: "notes.count", range: 0.4 },
  { bearing: 212, kind: "named", name: "settings", range: 0.72 },
  { bearing: 302, kind: "named", name: "session", range: 0.5 },
];

/** One sweep of the scope, in seconds; contacts flare as it passes them. */
const SWEEP = 4.8;

const TRANSCRIPT = [
  { kind: "command", text: "orni-devtools stores 'notes*'" },
  {
    kind: "output",
    text: `[
  {
    "name": "notes.list",
    "family": "resource",
    "version": 3,
    "lastCommit": "transition",
    "status": "ready",
    "subscribers": 1
  }
]`,
  },
  { kind: "command", text: "orni-devtools watch 'notes*'" },
  {
    kind: "output",
    text: `{"event":"store-commits","page":"page-1","commits":[{"name":"notes.list","version":4,"kind":"transition"}]}`,
  },
] as const;

export const Tower = () => (
  <div className="tower">
    <figure
      aria-label="Stores of a running app as contacts on a radar scope"
      className="radar"
    >
      <div aria-hidden="true" className="radar-scope">
        <svg className="radar-grid" viewBox="-100 -100 200 200">
          {[0.25, 0.5, 0.75, 1].map((ring) => (
            <circle key={ring} r={ring * 98} />
          ))}
          <path d="M-98 0H98M0-98V98" />
          {Array.from({ length: 36 }, (_, index) => (
            <path
              d={`M0 -98V${index % 3 === 0 ? -91 : -95}`}
              key={index}
              transform={`rotate(${index * 10})`}
            />
          ))}
        </svg>
        <div
          className="radar-sweep"
          style={{ animationDuration: `${SWEEP}s` }}
        />
        {CONTACTS.map((contact) => {
          const angle = (contact.bearing * Math.PI) / 180;
          return (
            <span
              className="radar-contact"
              key={contact.name}
              style={{
                animationDelay: `${(contact.bearing / 360) * SWEEP - SWEEP}s`,
                animationDuration: `${SWEEP}s`,
                left: `${50 + Math.sin(angle) * contact.range * 49}%`,
                top: `${50 - Math.cos(angle) * contact.range * 49}%`,
              }}
            >
              <span className="radar-contact-label">
                {contact.name}
                <small>{contact.kind}</small>
              </span>
            </span>
          );
        })}
      </div>
      <figcaption className="hud-label radar-caption">
        <span>Panel</span>
        <span>Alt+Shift+D</span>
      </figcaption>
    </figure>
    <div className="tower-log">
      <div className="tower-log-head hud-label">
        <span>Agent bridge</span>
        <span>orni-devtools</span>
      </div>
      <pre className="tower-log-body">
        {TRANSCRIPT.map((line) =>
          line.kind === "command" ? (
            <span className="tower-command" key={line.text}>
              <span aria-hidden="true">$ </span>
              {line.text}
              {"\n"}
            </span>
          ) : (
            <span className="tower-output" key={line.text}>
              {line.text}
              {"\n"}
            </span>
          )
        )}
        <span aria-hidden="true" className="tower-cursor" />
      </pre>
    </div>
  </div>
);
