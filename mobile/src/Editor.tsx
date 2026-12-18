import { pine, mint } from "./palette";
import { useState } from "react";
import { Alert, TextInput, Image, View } from "react-native";
import { Camera, Images, Trash2, X } from "lucide-react-native";
import { randomUUID } from "expo-crypto";
import {
  nameOf,
  pairedWeights,
  weightText,
  type HistoryPage,
  type Reading,
} from "../../web/src/data.ts";
import { jpegUrl, type Prepared } from "../../web/src/gallery.ts";
import {
  destination,
  people,
  startingSelection,
  type Method,
} from "../../web/src/weigh.ts";
import { makeWrite } from "./model";
import { choose } from "./device";
import { describe, type Household } from "./useHousehold";
import { Action, Round, Tap, T, Segments, Sheet, When } from "./ui";
import { useTheme } from "./theme";

const methods: Record<string, Method> = {
  Person: "person",
  Pet: "pet",
  Together: "together",
};
function Pounds({
  label,
  value,
  update,
}: {
  label: string;
  value: string;
  update: (v: string) => void;
}) {
  const { s, accent, muted } = useTheme();
  return (
    <View style={{ gap: 7, flex: 1 }}>
      <T size={14} face="bold">
        {label}
      </T>
      <View style={[s.input, s.row, { minHeight: 66 }]}>
        <TextInput
          style={{ flex: 1, fontSize: 28, fontFamily: "bold", color: accent }}
          placeholder="0.0"
          placeholderTextColor={muted}
          keyboardType="decimal-pad"
          accessibilityLabel={label}
          value={value}
          onChangeText={update}
          maxLength={7}
        />
        <T color={muted} face="bold">
          lb
        </T>
      </View>
    </View>
  );
}
export function Editor({
  h,
  page,
  original,
  close,
}: {
  h: Household;
  page: HistoryPage;
  original?: Reading;
  close: () => void;
}) {
  const { s, surface, accent, muted, red, ink } = useTheme();
  const [choice, setChoice] = useState(() =>
    startingSelection(page, page.profile, page.viewer),
  );
  const [weight, setWeight] = useState(
    original ? weightText(Number(original.weight)) : "",
  );
  const [combined, setCombined] = useState("");
  const [alone, setAlone] = useState("");
  const [note, setNote] = useState(original?.note ?? "");
  const [at, setAt] = useState(() =>
    original ? new Date(original.at) : new Date(),
  );
  const [photo, setPhoto] = useState<Prepared>();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const label = (id: string) => nameOf(id, page.pets);
  const together = choice.method === "together";
  const busy = h.busy || picking;
  async function take(camera: boolean) {
    setError("");
    setPicking(true);
    try {
      const p = await choose(camera);
      if (p) setPhoto(p);
    } catch (e) {
      setError(describe(e));
    } finally {
      setPicking(false);
    }
  }
  function submit() {
    setError("");
    try {
      const write = makeWrite(
        choice,
        weight,
        combined,
        alone,
        at,
        note,
        randomUUID(),
        photo,
        original,
      );
      if (
        h.state?.pending.some(
          (w) =>
            w.change.id &&
            w.change.id === original?.id &&
            w.target === write.target,
        )
      )
        throw new Error("Sync the pending change first.");
      void h.change(write, close);
    } catch (e) {
      setError(describe(e));
    }
  }
  function remove() {
    if (!original) return;
    Alert.alert(
      "Move to trash?",
      "You can restore this reading in Settings. Gallery photos stay on their date.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Move to trash",
          style: "destructive",
          onPress: () =>
            void h.change(
              {
                target: page.profile,
                change: {
                  action: "delete",
                  id: original.id,
                  version: original.version,
                  requestId: randomUUID(),
                },
              },
              close,
            ),
        },
      ],
    );
  }
  let result = "";
  if (combined && alone)
    try {
      result = weightText(Number(pairedWeights(combined, alone).pet)) + " lb";
    } catch {
      /* show validation on save */
    }
  function options(type: "person" | "pet", entries: string[]) {
    return (
      <View style={{ gap: 8 }}>
        <T size={14} face="bold">
          {type === "pet" ? "Pet" : "Person"}
        </T>
        <View style={[s.row, { flexWrap: "wrap", gap: 7 }]}>
          {entries.map((id) => (
            <Tap
              key={id}
              selected={choice[type] === id}
              on={() => setChoice({ ...choice, [type]: id })}
              style={{
                minHeight: 42,
                backgroundColor: choice[type] === id ? mint : surface,
                paddingHorizontal: 16,
                borderRadius: 21,
              }}
            >
              <T color={choice[type] === id ? pine : ink} size={15} face="bold">
                {label(id)}
              </T>
            </Tap>
          ))}
        </View>
      </View>
    );
  }
  return (
    <Sheet
      title={original ? "Edit weigh-in" : "New weigh-in"}
      masked={h.covered}
      hidden={h.locked}
      close={() => {
        if (!picking) close();
      }}
    >
      {!original && (
        <>
          <Segments
            items={Object.keys(methods)}
            value={Object.keys(methods).find(
              (k) => methods[k] === choice.method,
            )!}
            on={(key) => setChoice({ ...choice, method: methods[key] })}
          />
          {choice.method !== "person" && options("pet", Object.keys(page.pets))}
          {choice.method !== "pet" && options("person", people(page))}
        </>
      )}
      {together ? (
        <>
          <View style={s.row}>
            <Pounds label="Combined" value={combined} update={setCombined} />
            <Pounds
              label={label(choice.person) + " alone"}
              value={alone}
              update={setAlone}
            />
          </View>
          <T size={15} color={muted}>
            {result ? label(choice.pet) + " weighs " + result + ". " : ""}Both
            weights will be saved. Notes and photos go to{" "}
            {label(destination(choice))}.
          </T>
        </>
      ) : (
        <Pounds
          label={label(destination(choice)) + "’s weight"}
          value={weight}
          update={setWeight}
        />
      )}
      <When value={at} on={setAt} />
      <TextInput
        accessibilityLabel="Note"
        value={note}
        onChangeText={setNote}
        placeholder="Add a note (optional)"
        placeholderTextColor={muted}
        style={[
          s.input,
          { minHeight: 72, paddingVertical: 14, textAlignVertical: "top" },
        ]}
        maxLength={500}
        multiline
      />
      {photo ? (
        <View style={s.spread}>
          <Image
            source={{ uri: jpegUrl(photo.thumb) }}
            style={{ height: 68, width: 68, borderRadius: 15 }}
          />
          <T style={{ flex: 1 }} size={14}>
            Added to this date’s gallery
          </T>
          <Round
            icon={X}
            on={() => setPhoto(undefined)}
            label="Remove attachment"
          />
        </View>
      ) : (
        <View style={s.row}>
          {[true, false].map((camera) => (
            <Tap
              key={String(camera)}
              disabled={picking}
              on={() => take(camera)}
              style={{
                ...s.row,
                backgroundColor: surface,
                flex: 1,
                borderRadius: 16,
                minHeight: 51,
              }}
            >
              {camera ? (
                <Camera color={accent} size={19} />
              ) : (
                <Images size={19} color={accent} />
              )}
              <T size={15} face="bold">
                {camera ? "Camera" : "Library"}
              </T>
            </Tap>
          ))}
        </View>
      )}
      {error || (h.issue && h.issue.includes("storage")) ? (
        <T color={red}>{error || h.issue}</T>
      ) : null}
      <Action
        busy={busy}
        title={
          original
            ? "Save changes"
            : together
              ? "Save both weights"
              : "Save weigh-in"
        }
        on={submit}
      />
      {original && (
        <Tap style={{ ...s.row, minHeight: 42 }} disabled={busy} on={remove}>
          <Trash2 size={18} color={red} />
          <T color={red} face="bold">
            Move to trash
          </T>
        </Tap>
      )}
    </Sheet>
  );
}
