import { createSignal, createMemo } from "solid-js";
import type { Entry, Trail } from "./care";
import { exerciseRoute } from "./api";

// Project locally in metres. No external tile requests, no bridging signal gaps.
export function project(trail: Trail) {
  const origin = trail[0][0];
  const scale = Math.max(0.00001, Math.cos((origin[0] * Math.PI) / 18000000));
  const paths = trail.map((segment) =>
    segment.map(([lat, lon]) => [
      (((lon - origin[1] + 54000000) % 36000000) - 18000000) * scale * 1.11195,
      (origin[0] - lat) * 1.11195,
    ]),
  );
  const points = paths.flat(),
    xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const k = Math.min(266 / Math.max(w, 1), 122 / Math.max(h, 1));
  const lines = paths.map((p) =>
    p.map(([a, b]) => [150 + (a - x - w / 2) * k, 80 + (b - y - h / 2) * k]),
  );
  const meters = 10 ** Math.floor(Math.log10(60 / k));
  return {
    lines,
    meters,
    width: meters * k,
    first: lines[0][0],
    last: lines.at(-1)!.at(-1)!,
  };
}
export function WalkTrail(props: { route: Trail }) {
  const plot = createMemo(() => project(props.route));
  return (
    <figure class="walk-trail">
      <svg
        viewBox="0 0 300 160"
        role="img"
        aria-label="GPS route, north up. Hollow circle marks the start."
      >
        <path
          d="M0 40H300 M0 80H300 M0 120H300 M50 0V160 M100 0V160 M150 0V160 M200 0V160 M250 0V160"
          stroke="var(--line)"
        />
        {plot().lines.map((path) => (
          <polyline
            points={path.map((p) => p.join(",")).join(" ")}
            stroke="var(--mint)"
            stroke-width="3"
            fill="none"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        ))}
        <circle
          cx={plot().first[0]}
          cy={plot().first[1]}
          r="5.5"
          stroke="var(--mint)"
          stroke-width="2"
          fill="var(--field)"
        />
        <circle
          cx={plot().last[0]}
          cy={plot().last[1]}
          r="4"
          fill="var(--text)"
        />
        <path
          d={"M10 150h" + plot().width}
          stroke="currentColor"
          stroke-width="2"
        />
        <text x={15 + plot().width} y="153" fill="currentColor" font-size="10">
          {plot().meters} m
        </text>
        <text x="267" y="15" font-size="11" fill="currentColor">
          N ↑
        </text>
      </svg>
      <figcaption>○ Start · ● End · Gaps omitted</figcaption>
    </figure>
  );
}
export function SavedTrail(props: { entry: Entry; profile: string }) {
  const [data, set] = createSignal<Trail>(),
    [loading, wait] = createSignal(false),
    [error, report] = createSignal(false);
  async function toggle() {
    if (data()) {
      set(undefined);
      return;
    }
    if (loading()) return;
    wait(true);
    report(false);
    try {
      set(
        await exerciseRoute(props.profile, props.entry.id, props.entry.version),
      );
    } catch {
      report(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div class="saved-trail">
      <button type="button" class="link" disabled={loading()} onClick={toggle}>
        {data() ? "Hide route" : loading() ? "Loading route…" : "View route"}
      </button>
      {error() && (
        <small role="alert">
          Can’t open this route. Reconnect and refresh the journal.
        </small>
      )}
      {data() && <WalkTrail route={data()!} />}
    </div>
  );
}
