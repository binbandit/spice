// An app's current location. Navigation runtimes report slots, history and a cause, shown as a table; any other
// app's location falls back to the value tree.
import type { EncodedValue } from "@/collector/encode";
import { ValueTree } from "@/panel/value-tree";

interface Slot {
  readonly name: string;
  readonly kind: string;
  /** One location text, a stack or tabs of them, or null when the slot is empty. */
  readonly committed: string | readonly (string | null)[] | null;
  readonly pending: { readonly text: string; readonly ticket: number } | null;
}

interface NavigationLocation {
  readonly slots: readonly Slot[];
  readonly history: { readonly index: number; readonly entries: number };
  readonly cause: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCommitted = (value: unknown): boolean =>
  value === null ||
  typeof value === "string" ||
  (Array.isArray(value) &&
    value.every((text) => text === null || typeof text === "string"));

const isPending = (value: unknown): boolean =>
  value === null ||
  (isRecord(value) &&
    typeof value.text === "string" &&
    typeof value.ticket === "number");

const isSlot = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.kind === "string" &&
  isCommitted(value.committed) &&
  isPending(value.pending);

// Encoded values keep plain objects, arrays, strings and numbers as they are, so the shape can be read directly.
const asNavigationLocation = (
  value: EncodedValue
): NavigationLocation | null => {
  if (
    isRecord(value) &&
    Array.isArray(value.slots) &&
    value.slots.every(isSlot) &&
    isRecord(value.history) &&
    typeof value.history.index === "number" &&
    typeof value.history.entries === "number" &&
    typeof value.cause === "string"
  ) {
    return value as unknown as NavigationLocation;
  }
  return null;
};

const Empty = () => <span className="sd-faint">-</span>;

const Committed = ({
  committed,
}: {
  readonly committed: Slot["committed"];
}) => {
  if (committed === null || committed.length === 0) {
    return <Empty />;
  }
  if (typeof committed === "string") {
    return <span className="sd-name">{committed}</span>;
  }
  return (
    <span className="sd-stack">
      {committed.map((text, index) => (
        // Entries of a stack or tab row are positional: the same text can appear twice.
        // oxlint-disable-next-line react/no-array-index-key
        <span className="sd-name" key={index}>
          {text ?? <Empty />}
        </span>
      ))}
    </span>
  );
};

const NavigationView = ({
  location,
}: {
  readonly location: NavigationLocation;
}) => (
  <>
    <table className="sd-table">
      <thead>
        <tr>
          <th className="sd-fit">Slot</th>
          <th className="sd-fit">Kind</th>
          <th className="sd-fit">Location</th>
          <th>Pending</th>
        </tr>
      </thead>
      <tbody>
        {location.slots.map((slot) => (
          <tr key={slot.name}>
            <td>
              <span className="sd-name">{slot.name}</span>
            </td>
            <td className="sd-muted">{slot.kind}</td>
            <td>
              <Committed committed={slot.committed} />
            </td>
            <td>
              {slot.pending === null ? (
                <Empty />
              ) : (
                <>
                  <span className="sd-name">{slot.pending.text}</span>
                  <span className="sd-faint">
                    {" "}
                    ticket {slot.pending.ticket}
                  </span>
                </>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <dl className="sd-facts">
      <dt>History</dt>
      <dd>
        {location.history.entries === 0
          ? "empty"
          : `entry ${location.history.index + 1} of ${location.history.entries}`}
      </dd>
      <dt>Cause</dt>
      <dd>
        <span className="sd-name">{location.cause}</span>
      </dd>
    </dl>
  </>
);

export const LocationView = ({ value }: { readonly value: EncodedValue }) => {
  const location = asNavigationLocation(value);
  if (location === null) {
    return (
      <div className="sd-detail-body">
        <ValueTree value={value} />
      </div>
    );
  }
  return <NavigationView location={location} />;
};
