import { pine, gold } from "./palette";
import { useState, useEffect } from "react";
import {
  View,
  FlatList,
  Image,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ChartSpline,
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Images,
  Plus,
  Settings2,
  Weight,
} from "lucide-react-native";
import {
  formatDay,
  formatTime,
  nameOf,
  newest,
  weightText,
  type Reading,
  type HistoryPage,
} from "../../web/src/data.ts";
import {
  byDay,
  dayOf,
  dayDate,
  type PhotoMeta,
} from "../../web/src/gallery.ts";
import { people } from "../../web/src/weigh.ts";
import { randomUUID } from "expo-crypto";
import { client } from "./device";
import { type Household } from "./useHousehold";
import { Chart } from "./Chart";
import { Editor } from "./Editor";
import { Settings, Pending } from "./Settings";
import { Action, Avatar, Round, Tap, T, Sheet } from "./ui";
import { useTheme } from "./theme";

function Photo({
  profile,
  id,
  large = false,
}: {
  profile: string;
  id: string;
  large?: boolean;
}) {
  const { s, line, muted, accent } = useTheme();
  const [uri, setUri] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void client
      .photo(profile, id, !large)
      .then((v) => {
        if (live) setUri(v);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [profile, id, large]);
  return (
    <View
      style={[
        s.center,
        {
          backgroundColor: line,
          width: "100%",
          aspectRatio: 1,
          borderRadius: 16,
          overflow: "hidden",
        },
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          resizeMode={large ? "contain" : "cover"}
        />
      ) : failed ? (
        <CloudOff color={muted} size={20} />
      ) : (
        <ActivityIndicator color={accent} />
      )}
    </View>
  );
}
function Profiles({
  h,
  page,
  close,
}: {
  h: Household;
  page: HistoryPage;
  close: () => void;
}) {
  const { s, surface, accent, muted } = useTheme();
  const [newPet, setNewPet] = useState(false);
  const [name, setName] = useState("");
  const [request, setRequest] = useState(() => randomUUID());
  const render = (id: string) => (
    <Tap
      key={id}
      disabled={h.busy}
      on={() => {
        close();
        void h.select(id);
      }}
      selected={id === page.profile}
      style={{
        ...s.row,
        padding: 11,
        backgroundColor: surface,
        borderRadius: 20,
      }}
    >
      <Avatar size={43} name={nameOf(id, page.pets)} pet={!!page.pets[id]} />
      <T face="bold" style={{ flex: 1 }}>
        {nameOf(id, page.pets)}
        {id === page.viewer ? " (you)" : ""}
      </T>
      {id === page.profile && <Check size={20} color={accent} />}
    </Tap>
  );
  return (
    <Sheet
      title="Switch profile"
      masked={h.covered}
      hidden={h.locked}
      close={close}
    >
      <T color={muted} face="bold">
        Pets
      </T>
      {Object.keys(page.pets).map(render)}
      {newPet ? (
        <View style={{ gap: 10 }}>
          <TextInput
            placeholder="Pet name"
            placeholderTextColor={muted}
            accessibilityLabel="Pet name"
            style={s.input}
            maxLength={32}
            autoFocus
            editable={!h.busy}
            value={name}
            onChangeText={(text) => {
              setRequest(randomUUID());
              setName(text);
              h.setIssue("");
            }}
          />
          <T size={14} color={muted}>
            This adds a permanent profile for everyone in your family.
          </T>
          {h.issue ? <T size={14}>{h.issue}</T> : null}
          <Action
            title="Create pet profile"
            on={() => h.addPet(name, request, close)}
            busy={h.busy}
            disabled={!name.trim()}
          />
        </View>
      ) : (
        <Action
          title="Add pet"
          icon={Plus}
          secondary
          on={() => {
            h.setIssue("");
            setNewPet(true);
          }}
        />
      )}
      <T color={muted} face="bold">
        People
      </T>
      {people(page).map(render)}
    </Sheet>
  );
}
type Screen = "profiles" | "edit" | "settings" | "image";
export function Home({ h, page }: { h: Household; page: HistoryPage }) {
  const { s, surface, tint, warning, accent, muted, line } = useTheme();
  const [screen, setScreen] = useState<Screen>();
  const [original, setOriginal] = useState<Reading>();
  const [photo, setPhoto] = useState<PhotoMeta>();
  const [gallery, setGallery] = useState(false);
  const id = page.profile;
  const name = nameOf(id, page.pets);
  const rows = page.records.filter((r) => !r.deleted).sort(newest);
  const groups = byDay(page.images);
  const dates = Array.from(groups.keys()).sort().reverse();
  const close = () => setScreen(undefined);
  const edit = (r?: Reading) => {
    setOriginal(r);
    setScreen("edit");
  };
  const view = (image: PhotoMeta) => {
    setPhoto(image);
    setScreen("image");
  };
  function row(r: Reading) {
    const d = new Date(r.at);
    const thumb = groups.get(dayOf(d))?.[0];
    const waiting = h.state?.pending.some(
      (w) => w.target === id && w.change.id === r.id,
    );
    return (
      <Tap
        key={r.id}
        on={() => edit(r)}
        disabled={waiting}
        style={{
          ...s.row,
          gap: 12,
          backgroundColor: surface,
          padding: 15,
          borderRadius: 19,
          marginBottom: 9,
        }}
      >
        <View
          style={[
            s.center,
            {
              height: 45,
              width: 45,
              borderRadius: 15,
              backgroundColor: tint,
            },
          ]}
        >
          {thumb ? (
            <Photo key={thumb.id} id={thumb.id} profile={id} />
          ) : (
            <Weight size={21} color={accent} />
          )}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <T face="bold" size={15}>
            {formatDay(d)}
          </T>
          <T size={13} lines={2} color={muted}>
            {formatTime(d)}
            {r.note ? " · " + r.note : ""}
          </T>
        </View>
        <T face="heavy" size={18}>
          {weightText(Number(r.weight))}
          <T color={muted} face="bold" size={13}>
            {" "}
            lb
          </T>
        </T>
        <ChevronRight color={muted} size={16} />
      </Tap>
    );
  }
  function day(date: string) {
    return (
      <View style={{ gap: 12, marginBottom: 20 }}>
        <T face="bold">{formatDay(dayDate(date))}</T>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {groups.get(date)!.map((p) => (
            <Tap
              label={p.caption || "View photo"}
              key={p.id}
              on={() => view(p)}
              style={{ width: "31.5%" }}
            >
              <Photo id={p.id} profile={id} />
            </Tap>
          ))}
        </View>
      </View>
    );
  }
  const header = (
    <View style={{ gap: 16, marginBottom: 13 }}>
      {h.issue ? (
        <Tap
          on={h.refresh}
          style={{
            ...s.row,
            backgroundColor: warning,
            padding: 14,
            borderRadius: 16,
          }}
        >
          <CloudOff size={18} color={accent} />
          <T style={{ flex: 1 }} size={14}>
            {h.issue} Tap to retry.
          </T>
        </Tap>
      ) : null}
      <Pending h={h} />
      {!gallery && <Chart rows={rows} />}
      <View style={[s.spread, { marginTop: 4 }]}>
        <T face="heavy" size={23}>
          {gallery ? "Photos" : "Weigh-ins"}
        </T>
        <T size={14} color={muted}>
          {gallery
            ? dates.length + (dates.length === 1 ? " day" : " days")
            : rows.length + " total"}
        </T>
      </View>
      {gallery && !dates.length && (
        <View style={[s.panel, s.center, { paddingVertical: 40 }]}>
          <Images size={38} color={muted} />
          <T face="bold" size={19}>
            No photos yet
          </T>
          <T color={muted} style={{ textAlign: "center" }}>
            Attach a photo to a weigh-in to start {name}’s gallery.
          </T>
        </View>
      )}
    </View>
  );
  return (
    <SafeAreaView style={s.screen}>
      <View style={[s.spread, { paddingHorizontal: 20, paddingVertical: 16 }]}>
        <Tap
          label="Switch profile"
          on={() => setScreen("profiles")}
          style={{ ...s.row, flexShrink: 1 }}
        >
          <Avatar pet={!!page.pets[id]} name={name} size={49} />
          <View style={{ flexShrink: 1 }}>
            <T
              size={11}
              face="heavy"
              color={muted}
              style={{ letterSpacing: 1.7 }}
            >
              SCOOBY
            </T>
            <View style={[s.row, { gap: 5 }]}>
              <T lines={1} face="heavy" size={25} style={{ flexShrink: 1 }}>
                {name}
              </T>
              <ChevronDown color={accent} size={19} />
            </View>
          </View>
        </Tap>
        <Round
          icon={Settings2}
          on={() => setScreen("settings")}
          label="Settings"
        />
      </View>
      <FlatList
        key={String(gallery)}
        data={gallery ? dates : (rows as (Reading | string)[])}
        initialNumToRender={8}
        windowSize={5}
        refreshControl={
          <RefreshControl
            refreshing={h.busy && !screen}
            onRefresh={h.refresh}
            tintColor={accent}
          />
        }
        keyExtractor={(item) => (typeof item === "string" ? item : item.id)}
        renderItem={({ item }) =>
          typeof item === "string" ? day(item) : row(item)
        }
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingHorizontal: 19, paddingBottom: 22 }}
        showsVerticalScrollIndicator={false}
      />
      <View
        style={[
          s.spread,
          {
            paddingHorizontal: 18,
            paddingVertical: 10,
            borderTopWidth: 1,
            borderColor: line,
            backgroundColor: surface,
          },
        ]}
      >
        <Tap
          selected={!gallery}
          style={{ flex: 1, gap: 4 }}
          on={() => setGallery(false)}
        >
          <ChartSpline color={!gallery ? accent : muted} size={24} />
          <T
            color={!gallery ? accent : muted}
            face={!gallery ? "heavy" : "medium"}
            size={13}
          >
            History
          </T>
        </Tap>
        <Tap
          label="New weigh-in"
          on={() => edit()}
          style={{
            backgroundColor: gold,
            width: 60,
            height: 60,
            borderRadius: 30,
          }}
        >
          <Plus color={pine} size={31} strokeWidth={2.5} />
        </Tap>
        <Tap
          selected={gallery}
          style={{ flex: 1, gap: 4 }}
          on={() => setGallery(true)}
        >
          <Images color={gallery ? accent : muted} size={23} />
          <T
            color={gallery ? accent : muted}
            face={gallery ? "heavy" : "medium"}
            size={13}
          >
            Photos
          </T>
        </Tap>
      </View>
      {screen === "profiles" && <Profiles h={h} page={page} close={close} />}
      {screen === "edit" && (
        <Editor h={h} page={page} original={original} close={close} />
      )}
      {screen === "settings" && <Settings h={h} page={page} close={close} />}
      {screen === "image" && photo && (
        <Sheet
          title={formatDay(dayDate(photo.day))}
          close={close}
          masked={h.covered}
          hidden={h.locked}
        >
          <Photo id={photo.id} profile={id} large />
          {photo.caption ? <T>{photo.caption}</T> : null}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
