import {
  appearanceOptions,
  parseAppearance,
} from "../../web/src/appearance.ts";
import { useEffect, useState } from "react";
import { Alert, Switch, View } from "react-native";
import {
  Bell,
  SunMoon,
  LogOut,
  RotateCcw,
  ScanFace,
  Trash2,
  CloudUpload,
} from "lucide-react-native";
import { randomUUID } from "expo-crypto";
import {
  nameOf,
  formatTime,
  formatDay,
  weightText,
  type HistoryPage,
} from "../../web/src/data.ts";
import { reminder, schedule } from "./device";
import { type Household, describe } from "./useHousehold";
import { Action, Tap, T, Sheet, When, Segments } from "./ui";
import { useTheme } from "./theme";

export function Pending({ h }: { h: Household }) {
  const { s, accent, red, muted } = useTheme();
  const pending = h.state?.pending ?? [];
  if (!pending.length) return null;
  return (
    <View style={s.panel}>
      <View style={s.row}>
        <CloudUpload color={accent} size={20} />
        <T face="bold">Waiting to sync ({pending.length})</T>
      </View>
      {pending.map((w) => {
        const id = w.change.requestId;
        return (
          <View key={id} style={s.spread}>
            <View style={{ flex: 1 }}>
              <T size={14}>
                {nameOf(w.target, h.page?.pets)} · {w.change.action}
                {w.change.weight ? " · " + w.change.weight + " lb" : ""}
              </T>
              {w.change.at && (
                <T size={13} color={muted}>
                  {formatDay(new Date(w.change.at))} ·{" "}
                  {formatTime(new Date(w.change.at))}
                </T>
              )}
            </View>
            <Tap
              label="Discard pending change"
              disabled={h.busy}
              style={{ padding: 10 }}
              on={() =>
                Alert.alert(
                  "Discard local change?",
                  "This removes the unsynced copy from this phone. Any change already received by the server will stay.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Discard",
                      style: "destructive",
                      onPress: () => void h.drop(id),
                    },
                  ],
                )
              }
            >
              <Trash2 size={21} color={red} />
            </Tap>
          </View>
        );
      })}
      <Action title="Retry sync" secondary on={h.refresh} busy={h.busy} />
    </View>
  );
}

export function Settings({
  h,
  page,
  close,
}: {
  h: Household;
  page: HistoryPage;
  close: () => void;
}) {
  const { s, accent, red, muted, choice, select, unsaved } = useTheme();
  const [time, setTime] = useState<Date | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [trash, setTrash] = useState(false);
  const removed = page.records.filter((r) => r.deleted);
  useEffect(() => {
    void reminder()
      .then(setTime)
      .catch(() => setError("Couldn’t load scheduled reminders."));
  }, []);
  async function run(fn: () => Promise<void>) {
    setWorking(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(describe(e));
    } finally {
      setWorking(false);
    }
  }
  const change = (date: Date | null) =>
    run(async () => {
      await schedule(date);
      setTime(date);
    });
  const pending = !!h.state?.pending.length;
  const busy = h.busy || working;
  return (
    <Sheet title="Settings" close={close} masked={h.covered} hidden={h.locked}>
      <T color={muted}>Signed in as {nameOf(page.viewer)} · Family access</T>
      <View style={s.panel}>
        <View style={s.row}>
          <SunMoon color={accent} size={22} />
          <T face="bold">Appearance</T>
        </View>
        <Segments
          items={appearanceOptions}
          value={choice}
          on={(v) => select(parseAppearance(v))}
        />
        {unsaved && (
          <T size={14} color={red}>
            Couldn’t save this preference. It will apply until you close the
            app.
          </T>
        )}
        <View style={s.divider} />
        <View style={s.spread}>
          <ScanFace color={accent} size={22} />
          <T style={{ flex: 1 }} face="bold">
            App lock
          </T>
          <Switch
            accessibilityLabel="App lock"
            value={h.guarded}
            onValueChange={() => run(h.toggle)}
            disabled={busy}
          />
        </View>
        <T size={14} color={muted}>
          Use Face ID, fingerprint or device passcode when returning to Scooby.
        </T>
        <View style={s.divider} />
        <View style={s.spread}>
          <Bell size={21} color={accent} />
          <T style={{ flex: 1 }} face="bold">
            Daily reminder
          </T>
          <Switch
            accessibilityLabel="Daily reminder"
            disabled={busy}
            value={!!time}
            onValueChange={(v) => {
              const d = new Date();
              d.setHours(8, 0, 0, 0);
              void change(v ? d : null);
            }}
          />
        </View>
        {time && <When timeOnly value={time} on={change} />}
      </View>
      {error ? <T color={red}>{error}</T> : null}
      <View style={s.panel}>
        <Tap
          on={() => setTrash(!trash)}
          style={{ ...s.row, justifyContent: "flex-start", minHeight: 42 }}
        >
          <Trash2 size={20} color={accent} />
          <T face="bold">
            Trash · {nameOf(page.profile, page.pets)} ({removed.length})
          </T>
        </Tap>
        {trash &&
          removed.map((r) => (
            <View key={r.id} style={s.spread}>
              <T size={14}>
                {formatDay(new Date(r.at))} · {weightText(Number(r.weight))} lb
              </T>
              <Tap
                style={{ ...s.row, minHeight: 42 }}
                disabled={busy}
                on={() =>
                  h.change(
                    {
                      target: page.profile,
                      change: {
                        action: "restore",
                        id: r.id,
                        version: r.version,
                        requestId: randomUUID(),
                      },
                    },
                    close,
                  )
                }
              >
                <RotateCcw color={accent} size={17} />
                <T size={14} face="bold">
                  Restore
                </T>
              </Tap>
            </View>
          ))}
        {trash && !removed.length && <T color={muted}>No deleted weigh-ins.</T>}
      </View>
      <Pending h={h} />
      {pending && (
        <T size={14} color={muted}>
          Sync or discard your local changes before signing out.
        </T>
      )}
      <Action
        secondary
        icon={LogOut}
        title="Sign out"
        disabled={busy || pending}
        on={() =>
          Alert.alert(
            "Sign out of Scooby?",
            "This clears your saved history and reminders from this phone.",
            [{ text: "Cancel" }, { text: "Sign out", onPress: h.signOut }],
          )
        }
      />
    </Sheet>
  );
}
