import { createEffect, createMemo, createSignal } from "solid-js";
import { type RefObject } from "./reactive";
import { CalendarBlankIcon, CaretLeftIcon, CaretRightIcon } from "./icons";
import { dayInput, dayNumber, parseDay } from "./dates";
import { formatDay } from "./data";
import { dayDate, dayOf } from "./gallery";
import { Sheet } from "./Sheet";
export type WeighIns = {
  unavailable?: boolean;
  counts: Map<string, number>;
  dates: string[];
};
const matchLabel = (history: WeighIns, count?: number) =>
  history.unavailable ? "History offline" : weighInLabel(count);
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
    .map((date) => ({
      date,
      delta: parseDay(date) - anchor,
    }))
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
  // For sparse histories show only the closest date, with the actual distance.
  return options.filter(({ delta }, index) => !index || Math.abs(delta) <= 7);
}
type Props = {
  triggerRef?: RefObject<HTMLButtonElement | null>;
  history: WeighIns;
  day: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  name?: string;
  index?: number;
  captured?: string;
};
const months = Array.from(
  {
    length: 12,
  },
  (_, i) =>
    new Date(2000, i, 1).toLocaleDateString("en-US", {
      month: "long",
    }),
);
function Calendar(
  props: Props & {
    close: () => void;
  },
) {
  const today = createMemo(() => dayOf(new Date()));
  const [view, setView] = createSignal(
    dayDate(props.day || props.history.dates.at(-1) || today()),
  );
  const year = createMemo(() => view().getFullYear());
  const month = createMemo(() => view().getMonth());
  const first = createMemo(() => new Date(year(), month(), 1, 12));
  const length = createMemo(() =>
    new Date(Date.UTC(year(), month() + 1, 0)).getUTCDate(),
  );
  const maxYear = createMemo(() =>
    Math.max(new Date().getFullYear() + 1, year()),
  );
  function show(y: number, m: number) {
    setView(new Date(y, m, 1, 12));
  }
  return (
    <Sheet title="Gallery date" busy={false} close={props.close}>
      <div class="calendar-nav row spread">
        <button
          type="button"
          aria-label="Previous month"
          disabled={year() === 1900 && month() === 0}
          onClick={() => show(year(), month() - 1)}
        >
          <CaretLeftIcon />
        </button>
        <select
          aria-label="Month"
          value={month()}
          onChange={(e) => show(year(), Number(e.target.value))}
        >
          {months.map((m, i) => (
            <option value={i}>{m}</option>
          ))}
        </select>
        <select
          aria-label="Year"
          value={year()}
          onChange={(e) => show(Number(e.target.value), month())}
        >
          {Array.from(
            {
              length: maxYear() - 1899,
            },
            (_, i) => (
              <option>{maxYear() - i}</option>
            ),
          )}
        </select>
        <button
          type="button"
          aria-label="Next month"
          disabled={year() === 9999 && month() === 11}
          onClick={() => show(year(), month() + 1)}
        >
          <CaretRightIcon />
        </button>
      </div>
      <div
        class="calendar-grid"
        role="group"
        aria-label={months[month()] + " " + year()}
      >
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <small aria-hidden="true">{d}</small>
        ))}
        {Array.from(
          {
            length: length(),
          },
          (_, i) => {
            const date = dayInput(dayNumber(first()) + i);
            const count = props.history.counts.get(date);
            return (
              <button
                type="button"
                style={
                  i
                    ? undefined
                    : {
                        "grid-column-start": first().getDay() + 1,
                      }
                }
                class={count ? "has-reading" : undefined}
                aria-label={
                  label(date) + ", " + matchLabel(props.history, count)
                }
                aria-pressed={date === props.day ? "true" : "false"}
                onClick={() => props.onChange(date)}
              >
                {i + 1}
              </button>
            );
          },
        )}
      </div>
      <div class="calendar-key row spread">
        <small>
          {props.history.unavailable ? (
            "History offline"
          ) : (
            <>
              <i /> Weigh-in
            </>
          )}
        </small>
        <button
          type="button"
          class="link"
          onClick={() => props.onChange(today())}
        >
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
export default function PhotoDate(props: Props) {
  let trigger!: HTMLButtonElement;
  createEffect(
    () => props.triggerRef,
    (ref) => {
      if (!ref) return;
      ref.current = trigger;
      return () => {
        if (ref.current === trigger) ref.current = null;
      };
    },
  );
  const name = createMemo(() => props.name ?? "Gallery date");
  const captured = createMemo(() => props.captured ?? "");
  const [open, setOpen] = createSignal(false);
  const taken = createMemo(() => captured().slice(0, 10));
  const anchor = createMemo(() => taken() || props.day);
  const count = createMemo(() => props.history.counts.get(props.day));
  const options = createMemo(() => closestDates(props.history.dates, anchor()));
  return (
    <div class="photo-date">
      <button
        type="button"
        class="date-trigger"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open() ? "true" : "false"}
        disabled={props.disabled}
        aria-label={
          (props.index ? name() + " " + props.index : name()) +
          ", " +
          (props.day
            ? label(props.day) + ", " + matchLabel(props.history, count())
            : "Choose date")
        }
        onClick={() => setOpen(true)}
      >
        <CalendarBlankIcon size={23} />
        <span>
          <small>{name()}</small>
          {props.day ? label(props.day) : "Choose date"}
        </span>
        {props.day && (
          <small class={count() ? "match" : ""}>
            {matchLabel(props.history, count())}
          </small>
        )}
      </button>
      {taken() && taken() !== props.day && (
        <button
          type="button"
          class="link"
          disabled={props.disabled}
          onClick={() => props.onChange(taken())}
        >
          Use capture date ·{" "}
          {matchLabel(props.history, props.history.counts.get(taken()))}
        </button>
      )}
      {options().length > 0 && (
        <div class="nearby">
          <small>
            {Math.abs(options()[0].delta) > 7
              ? "Closest weigh-in to "
              : "Weigh-ins near "}
            {label(anchor())}
          </small>
          <div>
            {options().map(({ date, delta }) => (
              <button
                type="button"
                disabled={props.disabled}
                aria-pressed={date === props.day ? "true" : "false"}
                onClick={() => props.onChange(date)}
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
      {open() && (
        <Calendar
          history={props.history}
          day={props.day}
          close={() => setOpen(false)}
          onChange={(date) => {
            props.onChange(date);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
