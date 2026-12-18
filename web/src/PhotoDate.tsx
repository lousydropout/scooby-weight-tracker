import { useState } from "react";
import {
  CalendarBlankIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import { dayInput, dayNumber, parseDay } from "./dates";
import { formatDay } from "./data";
import { dayDate, dayOf } from "./gallery";
import { Sheet } from "./Sheet";

export type WeighIns = { counts: Map<string, number>; dates: string[] };
const label = (day: string) => formatDay(dayDate(day));
export function weighInLabel(count = 0) {
  return count
    ? count + (count === 1 ? " weigh-in" : " weigh-ins")
    : "No weigh-in";
}

// Dates are sorted ascending. Compare the camera's calendar day, not its UTC instant.
export function closestDates(dates: string[], day: string) {
  if (!day || !dates.length) return [];
  const i = dates.findIndex((d) => d >= day);
  if (dates[i] === day) return [];
  const anchor = parseDay(day);
  const options = (
    i < 0 ? dates.slice(-1) : dates.slice(Math.max(0, i - 1), i + 1)
  )
    .map((date) => ({ date, delta: parseDay(date) - anchor }))
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
  // For sparse histories show only the closest date, with the actual distance.
  return options.filter(({ delta }, index) => !index || Math.abs(delta) <= 7);
}

type Props = {
  triggerRef?: React.Ref<HTMLButtonElement>;
  history: WeighIns;
  day: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  name?: string;
  index?: number;
  captured?: string;
};

const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString("en-US", { month: "long" }),
);

function Calendar({
  history,
  day,
  onChange,
  close,
}: Props & { close: () => void }) {
  const today = dayOf(new Date());
  const [view, setView] = useState(() =>
    dayDate(day || history.dates.at(-1) || today),
  );
  const year = view.getFullYear();
  const month = view.getMonth();
  const first = new Date(year, month, 1, 12);
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const maxYear = Math.max(new Date().getFullYear() + 1, year);
  function show(y: number, m: number) {
    setView(new Date(y, m, 1, 12));
  }
  return (
    <Sheet title="Gallery date" busy={false} close={close}>
      <div className="calendar-nav row spread">
        <button
          type="button"
          aria-label="Previous month"
          disabled={year === 1900 && month === 0}
          onClick={() => show(year, month - 1)}
        >
          <CaretLeftIcon />
        </button>
        <select
          aria-label="Month"
          value={month}
          onChange={(e) => show(year, Number(e.target.value))}
        >
          {months.map((m, i) => (
            <option key={m} value={i}>
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label="Year"
          value={year}
          onChange={(e) => show(Number(e.target.value), month)}
        >
          {Array.from({ length: maxYear - 1899 }, (_, i) => (
            <option key={i}>{maxYear - i}</option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Next month"
          disabled={year === 9999 && month === 11}
          onClick={() => show(year, month + 1)}
        >
          <CaretRightIcon />
        </button>
      </div>
      <div
        className="calendar-grid"
        role="group"
        aria-label={months[month] + " " + year}
      >
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <small key={d} aria-hidden="true">
            {d}
          </small>
        ))}
        {Array.from({ length }, (_, i) => {
          const date = dayInput(dayNumber(first) + i);
          const count = history.counts.get(date);
          return (
            <button
              type="button"
              key={date}
              style={i ? undefined : { gridColumnStart: first.getDay() + 1 }}
              className={count ? "has-reading" : undefined}
              aria-label={label(date) + ", " + weighInLabel(count)}
              aria-pressed={date === day}
              onClick={() => onChange(date)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="calendar-key row spread">
        <small>
          <i /> Weigh-in
        </small>
        <button type="button" className="link" onClick={() => onChange(today)}>
          Today
        </button>
      </div>
      <small>
        Photos appear with all weigh-ins on the selected date. You can also
        choose a day without a weigh-in.
      </small>
    </Sheet>
  );
}

export default function PhotoDate({
  triggerRef,
  history,
  day,
  onChange,
  disabled,
  name = "Gallery date",
  index,
  captured = "",
}: Props) {
  const [open, setOpen] = useState(false);
  const taken = captured.slice(0, 10);
  const anchor = taken || day;
  const count = history.counts.get(day);
  const options = closestDates(history.dates, anchor);
  return (
    <div className="photo-date">
      <button
        type="button"
        className="date-trigger"
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        aria-label={
          (index ? name + " " + index : name) +
          ", " +
          (day ? label(day) + ", " + weighInLabel(count) : "Choose date")
        }
        onClick={() => setOpen(true)}
      >
        <CalendarBlankIcon size={23} />
        <span>
          <small>{name}</small>
          {day ? label(day) : "Choose date"}
        </span>
        {day && (
          <small className={count ? "match" : ""}>{weighInLabel(count)}</small>
        )}
      </button>
      {taken && taken !== day && (
        <button
          type="button"
          className="link"
          disabled={disabled}
          onClick={() => onChange(taken)}
        >
          Use capture date · {weighInLabel(history.counts.get(taken))}
        </button>
      )}
      {options.length > 0 && (
        <div className="nearby">
          <small>
            {Math.abs(options[0].delta) > 7
              ? "Closest weigh-in to "
              : "Weigh-ins near "}
            {label(anchor)}
          </small>
          <div>
            {options.map(({ date, delta }) => (
              <button
                type="button"
                key={date}
                disabled={disabled}
                aria-pressed={date === day}
                onClick={() => onChange(date)}
              >
                {label(date)}{" "}
                <small>
                  {Math.abs(delta)} {Math.abs(delta) === 1 ? "day" : "days"}{" "}
                  {delta < 0 ? "earlier" : "later"}
                </small>
              </button>
            ))}
          </div>
        </div>
      )}
      {open && (
        <Calendar
          history={history}
          day={day}
          close={() => setOpen(false)}
          onChange={(date) => {
            onChange(date);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
