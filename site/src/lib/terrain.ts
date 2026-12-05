// The site's landscapes, generated: dune ridges seen from a low pass, topographic contours and an aerial dune
// field. Everything is seeded, so a build always draws the same desert, and it all runs at build time: the
// scenes ship as static SVG and cost the browser no script.

/* oxlint-disable no-bitwise -- mulberry32 is a 32-bit integer hash; the bit operations are the algorithm. */
/** A seeded generator (mulberry32): the same seed always yields the same sequence in [0, 1). */
export const seeded = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
};
/* oxlint-enable no-bitwise */

// Path data is most of the home page's HTML, so it is written short: one decimal, no leading zeros, a space
// only where no minus sign separates two numbers, and polylines in relative steps.
const fixed = (value: number) => Math.round(value * 10) / 10;
const numbers = (values: readonly number[]) => {
  let text = "";
  for (const value of values) {
    const number = String(fixed(value)).replace(/^(?<sign>-?)0\./u, "$<sign>.");
    text += text === "" || number.startsWith("-") ? number : ` ${number}`;
  }
  return text;
};
const point = (x: number, y: number) => numbers([x, y]);
const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/** An open path through the points. Steps are taken between rounded points, so rounding never drifts. */
export const polyline = (points: readonly (readonly [number, number])[]) => {
  const rounded = points.map(([x, y]) => [fixed(x), fixed(y)] as const);
  const steps = rounded.slice(1).flatMap(([x, y], index) => {
    const [fromX, fromY] = rounded[index] ?? [x, y];
    return [x - fromX, y - fromY];
  });
  const [start] = rounded;
  if (start === undefined) {
    return "";
  }
  return `M${numbers(start)}${steps.length === 0 ? "" : `l${numbers(steps)}`}`;
};

export interface RidgeOptions {
  readonly seed: number;
  /** Left and right ends of the ridge in viewBox units. Overscan both sides for parallax. */
  readonly from: number;
  readonly to: number;
  /** The valley line, and how far crests rise above it. */
  readonly base: number;
  readonly amplitude: number;
  /** Dune spacing, shortest and longest. */
  readonly wavelength: readonly [number, number];
  /** Where the fill ends below the ridge. */
  readonly floor: number;
  /** Lines running toward the viewer fan out from here: a point above the horizon, ahead of the craft. */
  readonly vanish: readonly [number, number];
}

export interface Ridge {
  /** The ridge and everything below it. */
  readonly body: string;
  /** The slip faces turned away from the light, one sub-path per dune. */
  readonly shade: string;
  /** The skyline alone, for a rim of light. */
  readonly crest: string;
}

const SAMPLES_PER_DUNE = 22;

/**
 * A row of dunes seen low and from behind, the sun ahead and to the right. Each dune climbs a short steep slip
 * face to a sharp brink and runs down a long back. Below the skyline, the brink and the trough before it carry
 * on toward the viewer as lines fanning out from the vanishing point; between them lies the slip face, in
 * shade. That pair of lines is what makes a ridge read as a dune.
 */
export const ridge = (options: RidgeOptions): Ridge => {
  const random = seeded(options.seed);
  const [shortest, longest] = options.wavelength;
  const [vx, vy] = options.vanish;
  // Where a line from the vanishing point through (x, y) meets the floor.
  const toFloor = (x: number, y: number): [number, number] => [
    x + ((x - vx) * (options.floor - y)) / (y - vy),
    options.floor,
  ];
  const skyline: [number, number][] = [];
  const shades: string[] = [];
  let x = options.from - random() * longest;
  let valley = options.base;
  while (x < options.to + longest) {
    const span = lerp(shortest, longest, random());
    const rise = options.amplitude * (0.42 + 0.58 * random());
    const face = span * (0.24 + 0.14 * random());
    const nextValley =
      options.base + (random() - 0.5) * options.amplitude * 0.4;
    const brink: [number, number] = [x + face, valley - rise];
    const slipFace: [number, number][] = [];
    for (let step = 0; step <= SAMPLES_PER_DUNE; step += 1) {
      const t = step / SAMPLES_PER_DUNE;
      slipFace.push([x + face * t, lerp(valley, brink[1], t ** 1.7)]);
    }
    skyline.push(...slipFace);
    const back = span - face;
    for (let step = 1; step <= SAMPLES_PER_DUNE; step += 1) {
      const t = step / SAMPLES_PER_DUNE;
      skyline.push([
        brink[0] + back * t,
        lerp(brink[1], nextValley, 1 - (1 - t) ** 1.45),
      ]);
    }
    // The crest line leaves the brink and swings gently as it comes toward the viewer.
    const trough = toFloor(x, valley);
    const crestEnd = toFloor(...brink);
    const sway = (crestEnd[1] - brink[1]) * (0.12 + random() * 0.22);
    const c1: [number, number] = [
      lerp(brink[0], crestEnd[0], 0.3) + sway,
      lerp(brink[1], crestEnd[1], 0.3),
    ];
    const c2: [number, number] = [
      lerp(brink[0], crestEnd[0], 0.7) - sway * 0.6,
      lerp(brink[1], crestEnd[1], 0.7),
    ];
    shades.push(
      `${polyline(slipFace.toReversed())}L${point(...trough)}L${point(...crestEnd)}C${point(...c2)} ${point(...c1)} ${point(...brink)}Z`
    );
    x += span;
    valley = nextValley;
  }
  const visible = skyline.filter(
    ([px]) => px >= options.from - longest && px <= options.to + longest
  );
  const first = visible[0] ?? [options.from, options.base];
  const last = visible.at(-1) ?? [options.to, options.base];
  return {
    body: `${polyline(visible)}L${point(last[0], options.floor)}L${point(first[0], options.floor)}Z`,
    crest: polyline(visible),
    shade: shades.join(""),
  };
};

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Smooth 2D value noise with a few octaves: a terrain height field in roughly [0, 1]. */
const heightField = (seed: number) => {
  const random = seeded(seed);
  const size = 256;
  const lattice = Float64Array.from({ length: size * size }, random);
  const at = (x: number, y: number) =>
    lattice[
      (((y % size) + size) % size) * size + (((x % size) + size) % size)
    ] ?? 0;
  const noise = (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const sx = smoothstep(x - x0);
    const sy = smoothstep(y - y0);
    return lerp(
      lerp(at(x0, y0), at(x0 + 1, y0), sx),
      lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx),
      sy
    );
  };
  return (x: number, y: number) => {
    let total = 0;
    let weight = 0.55;
    let frequency = 1;
    for (let octave = 0; octave < 4; octave += 1) {
      total += noise(x * frequency, y * frequency) * weight;
      weight *= 0.48;
      frequency *= 2.03;
    }
    return total;
  };
};

export interface ContourOptions {
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  /** Grid cell size in viewBox units: smaller is finer and heavier. */
  readonly cell: number;
  /** How many viewBox units one noise unit spans: larger is broader hills. */
  readonly scale: number;
  readonly levels: number;
}

export interface Contour {
  readonly d: string;
  /** Every fifth line is an index contour, drawn heavier on real maps. */
  readonly index: boolean;
}

/** Contour lines of a generated height field, by marching squares, with the segments joined into paths. */
export const contours = (options: ContourOptions): Contour[] => {
  const field = heightField(options.seed);
  const columns = Math.ceil(options.width / options.cell);
  const rows = Math.ceil(options.height / options.cell);
  const values: number[][] = [];
  let low = Infinity;
  let high = -Infinity;
  for (let row = 0; row <= rows; row += 1) {
    const line: number[] = [];
    for (let column = 0; column <= columns; column += 1) {
      const value = field(
        (column * options.cell) / options.scale,
        (row * options.cell) / options.scale
      );
      line.push(value);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    values.push(line);
  }
  const value = (column: number, row: number) => values[row]?.[column] ?? 0;
  const result: Contour[] = [];
  for (let level = 1; level <= options.levels; level += 1) {
    const threshold = lerp(low, high, level / (options.levels + 1));
    for (const chain of isolines({
      cell: options.cell,
      columns,
      rows,
      threshold,
      value,
    })) {
      result.push({ d: polyline(chain), index: level % 5 === 0 });
    }
  }
  return result;
};

/**
 * Marching squares at one threshold: the crossing segments of every cell, joined into chains. Edges are keyed
 * so neighbouring cells meet on the same point: `h<col>,<row>` runs right from a grid point, `v<col>,<row>` down.
 */
const isolines = ({
  cell,
  columns,
  rows,
  threshold,
  value,
}: {
  readonly cell: number;
  readonly columns: number;
  readonly rows: number;
  readonly threshold: number;
  readonly value: (column: number, row: number) => number;
}) => {
  const positions = new Map<string, [number, number]>();
  const links = new Map<string, string[]>();
  const edgePoint = (key: string) => {
    const known = positions.get(key);
    if (known !== undefined) {
      return known;
    }
    const [column = 0, row = 0] = key.slice(1).split(",").map(Number);
    const horizontal = key.startsWith("h");
    const a = value(column, row);
    const b = horizontal ? value(column + 1, row) : value(column, row + 1);
    const t = (threshold - a) / (b - a);
    const position: [number, number] = horizontal
      ? [(column + t) * cell, row * cell]
      : [column * cell, (row + t) * cell];
    positions.set(key, position);
    return position;
  };
  const link = (from: string, to: string) => {
    links.set(from, [...(links.get(from) ?? []), to]);
    links.set(to, [...(links.get(to) ?? []), from]);
  };
  const above = (column: number, row: number) =>
    value(column, row) >= threshold ? 1 : 0;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const top = `h${column},${row}`;
      const bottom = `h${column},${row + 1}`;
      const left = `v${column},${row}`;
      const right = `v${column + 1},${row}`;
      const index =
        above(column, row) * 8 +
        above(column + 1, row) * 4 +
        above(column + 1, row + 1) * 2 +
        above(column, row + 1);
      // Saddles (5 and 10) are resolved by the cell's centre value.
      const centreAbove =
        value(column, row) +
          value(column + 1, row) +
          value(column + 1, row + 1) +
          value(column, row + 1) >=
        threshold * 4;
      const pairs: Record<number, [string, string][]> = {
        1: [[left, bottom]],
        2: [[bottom, right]],
        3: [[left, right]],
        4: [[top, right]],
        5: centreAbove
          ? [
              [top, left],
              [bottom, right],
            ]
          : [
              [top, right],
              [left, bottom],
            ],
        6: [[top, bottom]],
        7: [[top, left]],
        8: [[top, left]],
        9: [[top, bottom]],
        10: centreAbove
          ? [
              [top, right],
              [left, bottom],
            ]
          : [
              [top, left],
              [bottom, right],
            ],
        11: [[top, right]],
        12: [[left, right]],
        13: [[bottom, right]],
        14: [[left, bottom]],
      };
      for (const [from, to] of pairs[index] ?? []) {
        link(from, to);
      }
    }
  }
  // Walk each chain from an open end (or anywhere, for closed loops).
  const visited = new Set<string>();
  const walk = (start: string) => {
    const chain: [number, number][] = [];
    let current: string | undefined = start;
    let previous: string | undefined;
    while (current !== undefined && !visited.has(current)) {
      visited.add(current);
      chain.push(edgePoint(current));
      let next: string | undefined;
      for (const candidate of links.get(current) ?? []) {
        if (candidate !== previous && !visited.has(candidate)) {
          next = candidate;
          break;
        }
      }
      previous = current;
      current = next;
    }
    return chain;
  };
  const keys = [...links.keys()];
  const ends = keys.filter((key) => (links.get(key)?.length ?? 0) === 1);
  const chains: [number, number][][] = [];
  for (const start of [...ends, ...keys]) {
    if (!visited.has(start)) {
      const chain = walk(start);
      if (chain.length > 3) {
        chains.push(chain);
      }
    }
  }
  return chains;
};

export interface AerialOptions {
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  /** Distance between crests. */
  readonly spacing: number;
}

export interface Aerial {
  /** Slip faces: the shaded crescent on the lee of each crest. */
  readonly shade: string;
  /** The brinks themselves, for a line of light. */
  readonly crests: string;
}

/**
 * A dune field seen from straight above: sinuous transverse crests across the wind, each with a crescent of
 * shadow on its lee that swells and thins along the crest.
 */
export const aerial = (options: AerialOptions): Aerial => {
  const random = seeded(options.seed);
  const shade: string[] = [];
  const crests: string[] = [];
  for (
    let base = -options.spacing * 0.5;
    base < options.height + options.spacing;
    base += options.spacing * (0.8 + 0.4 * random())
  ) {
    const waves = [0, 1, 2].map(() => ({
      amplitude: options.spacing * (0.08 + 0.2 * random()),
      frequency: (0.003 + 0.01 * random()) * (1 + random()),
      phase: random() * Math.PI * 2,
    }));
    const swell = {
      frequency: 0.006 + 0.012 * random(),
      phase: random() * Math.PI * 2,
    };
    // Crests break up: draw the line in runs with gaps, like real fields of linked crescents.
    let x = -40 - random() * 200;
    while (x < options.width + 40) {
      const run = 160 + random() * 420;
      const brink: [number, number][] = [];
      const lee: [number, number][] = [];
      for (let px = x; px <= x + run; px += 12) {
        const y =
          base +
          waves.reduce(
            (sum, wave) =>
              sum + wave.amplitude * Math.sin(px * wave.frequency + wave.phase),
            0
          );
        // Taper both ends of a run so each crest arrives and leaves as a point.
        const taper = Math.sin(((px - x) / run) * Math.PI) ** 0.6;
        const width =
          options.spacing *
          0.26 *
          taper *
          (0.45 +
            0.55 * (0.5 + 0.5 * Math.sin(px * swell.frequency + swell.phase)));
        brink.push([px, y]);
        lee.push([px, y + width]);
      }
      shade.push(`${polyline(brink)}L${polyline(lee.toReversed()).slice(1)}Z`);
      crests.push(polyline(brink));
      x += run + 30 + random() * 120;
    }
  }
  return { crests: crests.join(""), shade: shade.join("") };
};
