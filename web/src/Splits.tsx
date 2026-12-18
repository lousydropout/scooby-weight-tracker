import { duration, miles, type CareFields } from "./care";

export function splitRows(
  time: string,
  seconds: number,
  splits: NonNullable<CareFields["splits"]>,
) {
  const [hour, minute] = time.split(":").map(Number);
  let clock = hour * 3600 + minute * 60 + splits.second;
  const end = clock + seconds;
  return splits.meters.map((meters) => {
    const from = clock;
    clock = Math.min(end, from + 300 - (from % 300));
    return {
      from: duration(from % 86400),
      to: duration(clock % 86400),
      seconds: clock - from,
      meters,
    };
  });
}

export default function Splits({
  entry,
}: {
  entry: Pick<
    CareFields,
    "splits" | "startTime" | "seconds" | "distanceSource"
  >;
}) {
  if (!entry.splits || !entry.startTime || !entry.seconds) return null;
  const rows = splitRows(entry.startTime, entry.seconds, entry.splits);
  return (
    <details className="walk-splits">
      <summary>5-minute splits · {rows.length}</summary>
      <table>
        <thead>
          <tr>
            <th>Local time</th>
            <th>Elapsed</th>
            <th>Miles</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              <td>
                {row.from}–{row.to}
              </td>
              <td>{duration(row.seconds).slice(3)}</td>
              <td>{row.meters === null ? "—" : miles(row.meters)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {entry.distanceSource === "partial" ? "GPS was interrupted. " : ""}A
        dash means no measured distance.
      </small>
    </details>
  );
}
