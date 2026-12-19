import {
  untrack,
  createSignal,
  createMemo,
  onSettled,
  createEffect,
  Show,
  lazy,
  Loading,
} from "solid-js";
import {
  createOffline,
  QueueContext,
  RecoveryContext,
  type Offline,
} from "./offline";
import { useUpdates, AppUpdates } from "./AppUpdates";
import { cell, createMachineActor, watch } from "./reactive";
import type { JSX } from "@solidjs/web";
import { waitFor } from "xstate";
import { profileMachine } from "./flows/profile";
import { noticeMachine } from "./flows/weights";
import {
  createSignIn,
  denied,
  sessionMachine,
  type TrackerPage,
} from "./flows/auth";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowLeftIcon,
  ArrowClockwiseIcon,
  CalendarDotsIcon,
  CameraIcon,
  ChartLineIcon,
  CaretRightIcon,
  ScalesIcon,
  CaretDownIcon,
  CheckCircleIcon,
  GearIcon,
  DownloadSimpleIcon,
  LockSimpleIcon,
  MinusIcon,
  PencilSimpleIcon,
  PlusIcon,
  PlayIcon,
  PawPrintIcon,
  PlusSquareIcon,
  SignOutIcon,
  TrashIcon,
  ClockCounterClockwiseIcon,
} from "./icons";
import "@fontsource-variable/dm-sans";
import { milestones } from "./memoryData";
import { latestWalk } from "./timeline";
import * as api from "./api";
import { ThemePicker, useAppearance } from "./ThemePicker";
import { Sheet } from "./Sheet";
import { chartWeight, photoPoint, samples, type Picture } from "./playback";
import PetEditor from "./PetEditor";
import { ageAt, type PetChange, type PetDetails } from "./pets";
import { byDay, dayDate, dayOf, jpegUrl } from "./gallery";
import { Editor, AddPet } from "./Editor";
import { activity, noGoals, type Goals } from "./activity";
import { signed } from "./insightData";
import { Dashboard, ActivityPanel } from "./ActivityPanel";
import type { Target } from "./insightData";
import { people } from "./weigh";
import { SavedPhoto } from "./Photo";
import { InstallSteps, useInstallGuide } from "./InstallGuide";
import {
  type Reading,
  type HistoryPage,
  pairedWeights,
  nameOf,
  type Change,
  formatDay,
  formatTime,
  dateOf,
  month,
  weightText,
  newest,
  keyMonth,
} from "./data";
// History and Photos are the two common entry views. Avoid waiting for a
// separate chunk and a Loading fallback when opening either one.
import Gallery from "./Gallery";
import Trend from "./Trend";
import "./style.css";
function Avatar() {
  return (
    <div class="avatar">
      <img src="/icons/icon-192x192.png" alt="" />
    </div>
  );
}
function SignIn(props: { done: () => void; banner: JSX.Element }) {
  const [email, setEmail] = createSignal(""),
    [code, setCode] = createSignal("");
  const challengeId = cell("");
  const fields = cell({
    email: "",
    code: "",
  });
  const logic = createSignIn({
    async request() {
      challengeId.current = await api.sendCode(fields.current.email);
      setCode("");
    },
    verify: () =>
      api.signIn(
        fields.current.email,
        fields.current.code,
        challengeId.current,
      ),
    complete: props.done,
  });
  const [login, dispatch] = createMachineActor(logic);

  const challenge = createMemo(
    () => login().matches("code") || login().matches("resending"),
  );
  const busy = createMemo(
    () =>
      !login().matches("email") &&
      !login().matches({
        code: {
          form: "editing",
        },
      }),
  );
  function send() {
    dispatch({
      type: "REQUEST",
    });
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    fields.current = {
      email: email().trim(),
      code: code(),
    };
    dispatch({
      type: challenge() ? "VERIFY" : "REQUEST",
    });
  }
  return (
    <main class="login">
      <Avatar />
      <h1>{challenge() ? "Check your email" : "Scooby"}</h1>
      <p>
        {challenge() ? (
          <>
            If <strong>{email()}</strong> is on the guest list, enter the code
            sent to that address.
          </>
        ) : (
          "Sign in to Scooby’s private weight tracker."
        )}
      </p>
      <form onSubmit={submit}>
        {!challenge() ? (
          <label>
            Email address
            <input
              disabled={busy()}
              autocomplete="email"
              type="email"
              required
              placeholder="you@example.com"
              value={email()}
              onInput={(e) => setEmail(e.target.value)}
            />
          </label>
        ) : (
          <label>
            Email code
            <input
              type="text"
              inputmode="numeric"
              readonly={busy()}
              autocomplete="one-time-code"
              autofocus
              required
              minlength={4}
              maxlength={10}
              value={code()}
              onInput={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
        )}
        {login().context.error && <p role="alert">{login().context.error}</p>}
        <button class="primary" disabled={busy()}>
          {busy()
            ? "Please wait…"
            : challenge()
              ? "Sign in"
              : "Email me a code"}
        </button>
      </form>
      {challenge() ? (
        <div class="row spread">
          <button
            class="link"
            disabled={busy()}
            onClick={() => {
              challengeId.current = "";
              dispatch({
                type: "CHANGE",
              });
              setCode("");
            }}
          >
            Change email
          </button>
          <button
            class="link"
            disabled={busy() || login().context.wait > 0}
            onClick={send}
          >
            {login().context.wait > 0
              ? "Resend in " + login().context.wait + "s"
              : "Resend code"}
          </button>
        </div>
      ) : (
        <small class="row">
          <LockSimpleIcon /> Only approved email addresses can sign in.
        </small>
      )}
      {!challenge() && props.banner}
    </main>
  );
}
const Timeline = lazy(() => import("./Timeline"));
const OfflinePanel = lazy(() => import("./OfflinePanel"));
const Health = lazy(() => import("./Health"));
const Memories = lazy(() => import("./Memories"));
const Insights = lazy(() => import("./Insights"));
const ExportProfile = lazy(() => import("./ExportProfile"));
const Presentation = lazy(() => import("./Presentation"));
type Panel =
  | {
      mode: "export";
      rows: Reading[];
      images: import("./gallery").PhotoMeta[];
      title: string;
    }
  | {
      mode: "new";
      day?: string;
    }
  | {
      mode: "settings" | "addPet";
    }
  | {
      mode: "edit" | "delete";
      row: Reading;
    };
function makeRoster(page: HistoryPage) {
  const details = page.petDetails ?? {};
  const pets = Object.fromEntries(
    Object.entries(page.pets)
      .filter(([key]) => !details[key]?.archived)
      .map(([key, name]) => [key, details[key]?.name ?? name]),
  );
  return {
    pets,
    details,
    profiles: page.profiles.filter((id) => !details[id]?.archived),
  };
}
function Tracker(props: {
  local: Offline;
  appearance: JSX.Element;
  page: TrackerPage;
  target?: Target;
  setTarget: (value?: Target) => void;
  switchTo: (data: TrackerPage) => void;
  exit: () => void;
  logout: () => void;
  signingOut: boolean;
  logoutFailed: boolean;
  banner: JSX.Element;
  onInstall?: () => void;
}) {
  const [roster, setRoster] = createSignal(makeRoster(props.page));

  createEffect(
    watch(() => [props.local.owner()?.viewer, roster()]),
    ([viewer, { profiles, pets }]) => {
      if (viewer === props.page.viewer)
        void props.local.remember({ profiles, pets, viewer });
    },
  );
  const pet = createMemo(() => roster().details[props.page.profile]);
  const archived = createMemo(() =>
    Object.entries(roster().details).filter(([, p]) => p.archived),
  );
  const [editingPet, setEditingPet] = createSignal<{
    title: string;
    pet?: PetDetails;
  }>();
  const title = createMemo(() => nameOf(props.page.profile, roster().pets));
  const isPet = createMemo(() =>
    Object.hasOwn(roster().pets, props.page.profile),
  );
  const [gallery, setGallery] = createSignal<{
    day: string;
    editId?: string;
  }>({
    day: "",
  });
  const [care, setCare] = createSignal(props.page.care ?? []);
  const updates = useUpdates();
  const [goals, setGoals] = createSignal(props.page.activityGoals ?? noGoals);
  const [showActivity, setActivity] = createSignal(
    untrack(isPet) && !!props.page.activity,
  );
  const [exercise, startExercise] = createSignal(false);
  const [view, setView] = createSignal<
    "history" | "photos" | "insights" | "memories" | "health" | "timeline"
  >(
    props.page.health && untrack(isPet)
      ? "health"
      : props.page.insights
        ? "insights"
        : "history",
  );
  const [images, setImages] = createSignal(props.page.images ?? []);
  const [saved, setSaved] = createSignal(props.page.milestones ?? []);
  const [today, setToday] = createSignal(dayOf(new Date()));
  onSettled(() => {
    function update() {
      setToday(dayOf(new Date()));
    }
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  });
  const data = createMemo(() => activity(care(), today()));
  const eventsData = createMemo(() => milestones(saved(), pet(), today()));
  const groups = createMemo(() => byDay(images()));
  const [rows, setRows] = createSignal(props.page.records.slice().sort(newest));
  const [preview, setPreview] = createSignal<Picture>();
  const [displayed, setDisplayed] = createSignal<Picture>();
  const photo = createMemo(() => preview() ?? displayed());
  const [chosen, setChosen] = createSignal<string | null>(
    props.page.records.find((r) => !r.deleted)?.id ?? null,
  );
  const [bin, setBin] = createSignal(false),
    [filter, setFilter] = createSignal(""),
    [limit, setLimit] = createSignal(40);
  const [presenting, setPresenting] = createSignal<
    boolean | import("./dates").WindowDays
  >(false);
  const trendRange = cell<import("./dates").WindowDays | undefined>(undefined);
  const [panel, setPanel] = createSignal<Panel | null>(null);
  const [error, setError] = createSignal(""),
    [sync, setSync] = createSignal("");
  const [notice, notify] = createMachineActor(
    noticeMachine.provide({
      actions: {
        restore: (_, row) => act("restore", row),
      },
    }),
    {
      input: {
        confirmation: props.page.confirmation,
      },
    },
  );
  const toast = createMemo(() => notice().context.notice);
  function setToast(
    value: {
      text: string;
      undo?: Reading;
    } | null,
  ) {
    notify(
      value
        ? {
            type: "SHOW",
            notice: value,
          }
        : {
            type: "DISMISS",
          },
    );
  }
  const [operation, send, coordinator] = createMachineActor(
    profileMachine.provide({
      actions: {
        logout: props.logout,
        clearError: () => setError(""),
        startWrite: () => {
          setToast(null);
          setError("");
          setSync("");
        },
        failure: (_, { stage, error }) => {
          if (authFailed(error)) return;
          if (stage === "refresh")
            setSync("Refresh failed. Showing the last loaded history.");
          else if (stage === "switch")
            setSync("Couldn’t switch profiles. Still viewing " + title() + ".");
          else
            setError(
              stage === "added"
                ? "Pet added. Retry to open this profile."
                : (error as Error).message,
            );
        },
        refreshed: (_, fresh) => {
          if (fresh.profile !== props.page.profile) {
            props.switchTo(fresh);
            return;
          }
          setRoster(makeRoster(fresh));
          setRows(fresh.records.slice().sort(newest));
          setPreview(undefined);
          setImages(fresh.images ?? []);
          setSaved(fresh.milestones ?? []);
          setCare(fresh.care ?? []);
          setGoals(fresh.activityGoals ?? noGoals);
          setSync("");
        },
        opened: (_, { page: fresh, confirmation, switched }) => {
          if (fresh.petDetails?.[fresh.profile]?.archived) {
            setSync("This pet was archived. Refresh to update the list.");
            return;
          }
          props.switchTo({
            ...fresh,
            confirmation,
            insights: switched && view() === "insights",
            activity: switched && view() === "insights" && showActivity(),
          });
          setEditingPet(undefined);
          setPanel(null);
          window.scrollTo(0, 0);
        },
        edited: (_, result) => {
          setRoster((old) => ({
            ...old,
            pets: {
              ...old.pets,
              [props.page.profile]: result.name,
            },
            details: {
              ...old.details,
              [props.page.profile]: result,
            },
          }));
          setEditingPet(undefined);
          setToast({
            text: "Profile saved",
          });
        },
        measured: (
          _,
          { change, target, saved, error: e, page: fresh, images },
        ) => {
          if (e && authFailed(e)) return;
          if (!saved) {
            const message = (e as Error).message;
            if (
              e instanceof api.ApiError &&
              e.status === 409 &&
              panel()?.mode !== "edit" &&
              panel()?.mode !== "new"
            ) {
              setPanel(null);
              setSync(message);
            } else if (panel()) setError(message);
            else setSync(message);
            return;
          }
          const pair = change.pair;
          const confirmation = pair
            ? "Both weights saved · " +
              nameOf(pair.pet, roster().pets) +
              " " +
              weightText(Number(pairedWeights(pair.combined, pair.human).pet)) +
              " lb · " +
              nameOf(pair.person, roster().pets) +
              " " +
              weightText(Number(pair.human)) +
              " lb"
            : "Weight saved";
          if (target !== props.page.profile) {
            setPanel(null);
            if (fresh) {
              props.switchTo({
                ...fresh,
                confirmation,
              });
              window.scrollTo(0, 0);
            } else
              setSync(
                "Saved. Select " +
                  nameOf(target, roster().pets) +
                  " to view the new weight.",
              );
            return;
          }
          if (images) setImages(images);
          else if (change.galleryPhoto)
            setSync("Photo saved. Refresh to load it.");
          setRows((prev) =>
            [saved, ...prev.filter((r) => r.id !== saved.id)].sort(newest),
          );
          setPanel(null);
          setPreview(undefined);
          setChosen(saved.deleted ? null : saved.id);
          if (change.action === "add") {
            setFilter("");
            setBin(false);
            setLimit(40);
          }
          if (
            change.action === "edit" &&
            filter() &&
            keyMonth(dateOf(saved)) !== filter()
          ) {
            setFilter("");
          }
          if (change.action === "restore" && bin()) {
            setBin(false);
            setFilter("");
          }
          const message = {
            delete: "Weigh-in deleted",
            restore: "Weigh-in restored",
            edit: "Changes saved",
            add: confirmation,
          }[change.action];
          setToast({
            text:
              presenting() && !pair
                ? message +
                  " · " +
                  weightText(Number(saved.weight)) +
                  " lb · " +
                  formatDay(dateOf(saved))
                : message,
            undo: saved.deleted ? saved : undefined,
          });
        },
      },
    }),
    {
      input: {
        profile: props.page.profile,
        viewer: props.page.viewer,
        offline: !navigator.onLine,
      },
    },
  );
  const [storing, store] = createSignal(false);
  const busy = createMemo(
    () => storing() || !operation().matches("available") || props.signingOut,
  );
  const offline = createMemo(() => operation().context.offline);
  const visible = createMemo(() => rows().filter((r) => !r.deleted));
  const subset = createMemo(() =>
    bin() ? rows().filter((r) => r.deleted) : visible(),
  );
  const choices = createMemo(() => [
    ...new Set(subset().map((r) => keyMonth(dateOf(r)))),
  ]);
  const filtered = createMemo(() =>
    filter()
      ? subset().filter((r) => keyMonth(dateOf(r)) === filter())
      : subset(),
  );
  const latest = createMemo(() => visible()[0]);
  const points = createMemo(() => samples(visible()));
  const summary = createMemo(() =>
    photo() ? photoPoint(points(), photo()!, chosen()) : points().at(-1),
  );
  function browsePhoto(photo?: Picture) {
    setPreview(photo);
    if (!photo) return;
    const reading = photoPoint(points(), photo, chosen())?.row;
    setChosen(reading?.id ?? null);
    if (reading) revealReading(reading);
  }
  function addOn(day: string) {
    show({
      mode: "new",
      day,
    });
  }
  function show(next: Panel | null) {
    setError("");
    setSync("");
    setToast(null);
    setPanel(next);
  }
  function edit(row: Reading) {
    show({
      mode: "edit",
      row,
    });
  }
  const presentationRange = createMemo(() => {
    const value = presenting();
    return typeof value === "object" ? value : undefined;
  });
  function present(range?: import("./dates").WindowDays) {
    setToast(null);
    setPresenting(range ?? true);
  }
  function authFailed(e: unknown) {
    if (denied(e)) {
      props.exit();
      return true;
    }
    return false;
  }
  function createPet(name: string, token: string) {
    send({
      type: "CREATE",
      create: {
        name,
        token,
      },
    });
  }
  function changeProfile(next: string) {
    if (next === "add-pet")
      show({
        mode: "addPet",
      });
    else
      send({
        type: "SWITCH",
        destination: next,
      });
  }
  async function reload() {
    send({
      type: "REFRESH",
    });
    // The timeline uses this promise for its pull-to-refresh indicator.
    await waitFor(
      coordinator,
      (s) =>
        !s.matches({
          available: "refreshing",
        }),
    ).catch(() => {
      /* profile closed */
    });
  }
  createEffect(
    watch(() => [send]),
    () => {
      function online() {
        send({
          type: "ONLINE",
        });
        send({
          type: "REFRESH",
        });
      }
      function offlineNow() {
        send({
          type: "OFFLINE",
        });
      }
      function focus() {
        if (document.visibilityState === "visible")
          send({
            type: "REFRESH",
          });
      }
      window.addEventListener("online", online);
      window.addEventListener("offline", offlineNow);
      document.addEventListener("visibilitychange", focus);
      return () => {
        window.removeEventListener("online", online);
        window.removeEventListener("offline", offlineNow);
        document.removeEventListener("visibilitychange", focus);
      };
    },
  );
  // Refresh history once for a batch, including a partial batch stopped by an error.
  let lastSync = untrack(props.local.refresh);
  createEffect(
    watch(() => [props.local.refresh(), props.local.busy()]),
    ([count, sending]) => {
      if (!sending && count !== lastSync) {
        lastSync = count;
        void reload();
      }
    },
  );
  function commit(change: Change, target = props.page.profile) {
    if (change.action === "add" && props.local.available()) {
      if (storing()) return;
      store(true);
      void props.local
        .queue(target, change)
        .then(
          () => show(null),
          (e) => setError(e.message),
        )
        .finally(() => store(false));
      return;
    }
    send({
      type: "WEIGHT",
      weight: {
        change,
        target,
        profile: props.page.profile,
      },
    });
  }
  function openPet() {
    show(null);
    setEditingPet({
      title: title(),
      pet: pet(),
    });
  }
  function savePet(change: PetChange) {
    send({
      type: "CHANGE",
      change,
    });
  }
  function signOut() {
    send({
      type: "LOGOUT",
    });
  }
  createEffect(
    watch(() => [props.logoutFailed, send]),
    ([failed]) => {
      if (failed) {
        send({
          type: "REVOKE_FAILED",
        });
        setError("Reconnect to finish signing out.");
      }
    },
  );
  function act(action: "restore" | "delete", row: Reading) {
    commit({
      action,
      id: row.id,
      version: row.version,
      requestId: crypto.randomUUID(),
    });
  }
  function switchBin(v: boolean) {
    setView("history");
    setPreview(undefined);
    setBin(v);
    setFilter("");
    setLimit(40);
    setChosen(null);
    show(null);
    window.scrollTo(0, 0);
  }
  function revealReading(r: Reading) {
    setFilter("");
    setLimit(Math.max(40, visible().findIndex((x) => x.id === r.id) + 1));
  }
  function choose(r: Reading) {
    setView("history");
    setPreview(undefined);
    setBin(false);
    revealReading(r);
    setChosen(r.id);
    requestAnimationFrame(() => {
      const entry = document.getElementById("reading-" + r.id);
      entry?.querySelector<HTMLButtonElement>(".readingLine")?.focus({
        preventScroll: true,
      });
      entry?.scrollIntoView({
        block: "center",
      });
    });
  }
  function openPetView(
    destination: "health" | "insights" | "photos" | "timeline" | "history",
  ) {
    setPreview(undefined);
    setActivity(destination === "insights");
    setView(destination);
    window.scrollTo(0, 0);
  }
  function editPhoto(p: import("./gallery").PhotoMeta) {
    setGallery({
      day: p.day,
      editId: p.id,
    });
    openPetView("photos");
  }
  const walk = createMemo(() => latestWalk(care(), today()));
  const dashboard = createMemo(() => ({
    data: data(),
    today: today(),
    goals: goals(),
    profile: props.page.profile,
    title: title(),
    authFailed,
    health: () => openPetView("health"),
    onGoals: (next: Goals) => {
      send({
        type: "INVALIDATE",
      });
      setGoals(next);
    },
  }));
  return (
    <main class="tracker">
      <header class="row">
        {isPet() ? (
          <button
            class="pet-portrait"
            aria-label="Edit pet profile"
            onClick={openPet}
            disabled={busy()}
          >
            {pet()?.avatar ? (
              <span class="avatar">
                <img src={jpegUrl(pet()!.avatar!)} alt="" />
              </span>
            ) : props.page.profile === "scooby" ? (
              <Avatar />
            ) : (
              <span class="person-icon pet-icon" aria-hidden="true">
                <PawPrintIcon weight="fill" />
              </span>
            )}
            <PencilSimpleIcon class="portrait-edit" />
          </button>
        ) : (
          <div class="person-icon" aria-hidden="true">
            {title()[0]}
          </div>
        )}
        <div class="profile-select">
          <h1>
            <span>{title()}</span> <CaretDownIcon size={20} weight="bold" />
          </h1>
          <small>
            {isPet()
              ? [pet()?.breed, ageAt(pet()?.birthday, dayOf(new Date()))]
                  .filter(Boolean)
                  .join(" · ") || "Pet history"
              : props.page.profile === props.page.viewer
                ? "Your history"
                : "Shared history"}
          </small>
          <select
            aria-label="Choose profile"
            value={props.page.profile}
            disabled={busy()}
            onChange={(e) => changeProfile(e.target.value)}
          >
            <optgroup label="Pets">
              {Object.entries(roster().pets).map(([id, name]) => (
                <option value={id} selected={id === props.page.profile}>
                  {name}
                </option>
              ))}
              <option value="add-pet">＋ Add pet</option>
            </optgroup>
            <optgroup label="People">
              {people(roster()).map((p) => (
                <option value={p} selected={p === props.page.profile}>
                  {nameOf(p)}
                  {props.page.viewer === p ? " (me)" : ""}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <button
          type="button"
          class="settings"
          disabled={busy()}
          aria-label="Settings"
          onClick={() =>
            show({
              mode: "settings",
            })
          }
        >
          <GearIcon size={26} />
          {updates.available() && (
            <span
              class="update-dot"
              role="status"
              aria-label="Update available"
            />
          )}
        </button>
      </header>
      {!bin() && props.banner}
      {props.local.owner() &&
      (offline() ||
        props.local.items().length > 0 ||
        props.local.walks().length > 0) ? (
        <button class="offline-banner" onClick={() => props.local.show(true)}>
          {props.local.walks().length
            ? "Review unfinished exercise"
            : offline()
              ? "Offline recording"
              : props.local.busy()
                ? "Syncing…"
                : props.local.error() ||
                    props.local.items().some((i) => i.issue)
                  ? "Review offline recordings"
                  : "Offline recordings"}{" "}
          · {props.local.items().length} pending
        </button>
      ) : offline() ? (
        <p role="status">Offline. Reconnect to save or refresh.</p>
      ) : null}
      {sync() && (
        <div class="row notice" role="alert">
          {sync()}
          <button class="link" onClick={reload}>
            Refresh
          </button>
        </div>
      )}
      {!bin() && (
        <div class="profile-tabs" role="group" aria-label="Profile views">
          <button
            disabled={busy()}
            aria-pressed={
              view() === "history" || view() === "timeline" ? "true" : "false"
            }
            onClick={() => setView("history")}
          >
            History
          </button>
          <button
            disabled={busy()}
            aria-pressed={view() === "photos" ? "true" : "false"}
            onClick={() => {
              setGallery({
                day: "",
              });
              setPreview(undefined);
              setView("photos");
            }}
          >
            <CameraIcon />
            Photos
          </button>
          <button
            disabled={busy()}
            aria-pressed={view() === "insights" ? "true" : "false"}
            onClick={() => {
              setPreview(undefined);
              setView("insights");
            }}
          >
            <ChartLineIcon />
            Insights
          </button>
          <button
            disabled={busy()}
            aria-pressed={view() === "memories" ? "true" : "false"}
            onClick={() => {
              setPreview(undefined);
              setView("memories");
            }}
          >
            Memories
          </button>
          {isPet() && (
            <button
              disabled={busy()}
              aria-pressed={view() === "health" ? "true" : "false"}
              onClick={() => {
                setPreview(undefined);
                setView("health");
              }}
            >
              Health
              {care().some((e) => !e.deleted && e.due && e.due <= today()) && (
                <span class="due-dot" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      )}
      {isPet() && view() === "timeline" ? (
        <Loading fallback={<p role="status">Opening timeline…</p>}>
          <Timeline
            {...{
              today: today(),
              profile: props.page.profile,
              images: images(),
              saved: saved(),
            }}
            entries={care()}
            rows={visible()}
            birthday={pet()?.birthday}
            edit={editPhoto}
            back={() => openPetView("history")}
            refresh={reload}
          />
        </Loading>
      ) : isPet() && view() === "health" ? (
        <Loading fallback={<p role="status">Opening health journal…</p>}>
          <Health
            {...{
              title: title(),
              profile: props.page.profile,
              viewer: props.page.viewer,
              family: people(roster()),
              today: today(),
              images: images(),
              pet: pet(),
              exercise: exercise(),
              startExercise,
              authFailed,
            }}
            entries={care()}
            rows={visible()}
            visits={saved().filter((e) => !e.deleted && e.kind === "vet")}
            gallery={(day) => {
              setGallery({
                day,
              });
              setView("photos");
            }}
            updated={(item) => {
              send({
                type: "INVALIDATE",
              });
              setCare((old) => [item, ...old.filter((e) => e.id !== item.id)]);
            }}
          />
        </Loading>
      ) : view() === "memories" ? (
        <Loading fallback={<p role="status">Opening memories…</p>}>
          <Memories
            {...{
              saved: saved(),
              events: eventsData().events,
              upcoming: eventsData().upcoming,
              profile: props.page.profile,
              images: images(),
              title: title(),
              today: today(),
              isPet: isPet(),
              authFailed,
            }}
            birthday={pet()?.birthday}
            rows={visible()}
            gallery={(day, editId) => {
              setGallery({
                day,
                editId,
              });
              setView("photos");
            }}
            updated={(event) => {
              send({
                type: "INVALIDATE",
              });
              setSaved((old) => [
                event,
                ...old.filter((e) => e.id !== event.id),
              ]);
            }}
          />
        </Loading>
      ) : view() === "photos" ? (
        <Show keyed when={"key:" + gallery().day}>
          {(_key) => (
            <Gallery
              title={title()}
              initialDay={gallery().day}
              editId={gallery().editId}
              birthday={pet()?.birthday}
              profile={props.page.profile}
              images={images()}
              rows={visible()}
              present={present}
              updated={(list) => {
                send({
                  type: "INVALIDATE",
                });
                setImages(list);
              }}
              authFailed={authFailed}
            />
          )}
        </Show>
      ) : view() === "insights" ? (
        <>
          {isPet() && (
            <div class="activity-tabs" role="group" aria-label="Insight type">
              <button
                aria-pressed={!showActivity() ? "true" : "false"}
                onClick={() => setActivity(false)}
              >
                Weight
              </button>
              <button
                aria-pressed={showActivity() ? "true" : "false"}
                onClick={() => setActivity(true)}
              >
                Activity
              </button>
            </div>
          )}
          {isPet() && showActivity() ? (
            <ActivityPanel {...dashboard()} />
          ) : (
            <Loading fallback={<p role="status">Opening insights…</p>}>
              <Insights
                events={eventsData().events}
                points={points()}
                rows={visible()}
                title={title()}
                choose={choose}
                photos={{
                  profile: props.page.profile,
                  images: images(),
                }}
                edit={edit}
                add={addOn}
                present={present}
                target={props.target}
                setTarget={props.setTarget}
              />
            </Loading>
          )}
        </>
      ) : (
        <>
          {!bin() && latest() && (
            <div class="summary">
              <div class="current">
                {summary() && (
                  <div class="now">
                    {!summary()!.row && "≈"}
                    {chartWeight(summary()!.y)} <span>lb</span>
                  </div>
                )}
                {photo() && (
                  <small class="reading-date-label">
                    {!summary()
                      ? "No weigh-in"
                      : summary()!.row
                        ? "Weigh-in"
                        : "Estimated"}
                  </small>
                )}
                <div>
                  {formatDay(
                    photo() ? dayDate(photo()!.day) : dateOf(latest()),
                  )}
                </div>
                {isPet() && !photo() && visible().length > 1 && (
                  <small class="weight-change">
                    {signed(
                      Number(latest().weight) - Number(visible()[1].weight),
                    )}{" "}
                    lb since last weigh-in
                  </small>
                )}
                {photo() && summary()?.row !== latest() && (
                  <small class="latest-reading">
                    Latest · {chartWeight(Number(latest().weight))} lb
                  </small>
                )}
                <button
                  class="present-button"
                  onClick={() => present(trendRange.current)}
                  aria-haspopup="dialog"
                >
                  <PlayIcon weight="fill" />
                  Present
                </button>
              </div>
              <Trend
                events={eventsData().events}
                reportRange={trendRange}
                photos={{
                  profile: props.page.profile,
                  images: images(),
                }}
                title={title()}
                rows={visible()}
                add={addOn}
                preview={preview()}
                displayed={displayed()}
                onDisplay={setDisplayed}
                highlight={photo() ? summary() : undefined}
                onBrowse={browsePhoto}
                choose={choose}
                edit={edit}
                present={present}
              />
            </div>
          )}
          {isPet() && !bin() && (
            <Dashboard
              {...dashboard()}
              entries={care()}
              rows={visible()}
              images={images()}
              birthday={pet()?.birthday}
              edit={editPhoto}
              walk={walk()}
              refresh={reload}
              timeline={() => openPetView("timeline")}
              analytics={() => openPetView("insights")}
            />
          )}
          {(bin() || latest()) && (
            <div class="row spread history-heading">
              {bin() ? (
                <button class="link row" onClick={() => switchBin(false)}>
                  <ArrowLeftIcon /> History
                </button>
              ) : (
                <h2>Weigh-ins</h2>
              )}
              {choices().length > 0 && (
                <div class="select months">
                  <CalendarDotsIcon size={21} />
                  <span>
                    {filter()
                      ? month(new Date(filter() + "-01T12:00"))
                      : "All dates"}
                  </span>
                  <CaretDownIcon size={16} />
                  <select
                    aria-label="Filter history by month"
                    value={filter()}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setLimit(40);
                      setPreview(undefined);
                      setChosen(null);
                    }}
                  >
                    <option value="">All dates</option>
                    {choices().map((m) => (
                      <option value={m}>
                        {month(new Date(m + "-01T12:00"))}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          {bin() && <h2>Deleted weigh-ins</h2>}
          {!filtered().length &&
            (bin() || filter() ? (
              <p class="empty">
                {bin() ? "No deleted weigh-ins." : "No entries in this month."}
              </p>
            ) : (
              <section class="first-reading">
                <ScalesIcon weight="duotone" size={48} />
                <h2>No weigh-ins for {title()} yet</h2>
                <p>
                  {isPet()
                    ? "Log a weight or weigh together to start a trend."
                    : "This is " + title() + "’s personal weight history."}
                </p>
                {!isPet() && roster().pets.scooby && (
                  <button
                    disabled={busy()}
                    onClick={() => changeProfile("scooby")}
                  >
                    <Avatar />
                    View {roster().pets.scooby}’s history
                    <CaretRightIcon />
                  </button>
                )}
              </section>
            ))}
          <div class="timeline">
            {filtered()
              .slice(0, limit())
              .map((row, i) => {
                const date = dateOf(row);
                const selected = () => row.id === chosen();
                const count = bin()
                  ? 0
                  : (groups().get(dayOf(date))?.length ?? 0);
                const prev = bin()
                  ? undefined
                  : visible()[visible().indexOf(row) + 1];
                const delta = prev
                  ? Math.round(
                      (Number(row.weight) - Number(prev.weight)) * 1000,
                    )
                  : 0;
                const Icon =
                  delta === 0
                    ? MinusIcon
                    : delta > 0
                      ? ArrowUpIcon
                      : ArrowDownIcon;
                const starts =
                  i === 0 ||
                  keyMonth(dateOf(filtered()[i - 1])) !== keyMonth(date);
                return (
                  <div>
                    {starts && <h3>{month(date)}</h3>}
                    <div class="entry" id={"reading-" + row.id}>
                      <div class={"reading" + (selected() ? " selected" : "")}>
                        <button
                          type="button"
                          class="readingLine"
                          aria-expanded={selected() ? "true" : "false"}
                          onClick={() => {
                            setPreview(undefined);
                            setChosen(selected() ? null : row.id);
                          }}
                        >
                          <b>
                            {formatDay(date)}
                            {(row.hasPhoto || count > 0) && (
                              <CameraIcon
                                class="photo-flag"
                                aria-label="Photo attached"
                              />
                            )}
                            {ageAt(pet()?.birthday, dayOf(date)) && (
                              <small class="entry-age">
                                Age · {ageAt(pet()?.birthday, dayOf(date))}
                              </small>
                            )}
                          </b>
                          <time datetime={row.at}>{formatTime(date)}</time>
                          <span class="value">
                            {!bin() && prev && (
                              <Icon
                                aria-label={
                                  delta === 0
                                    ? "Unchanged"
                                    : delta > 0
                                      ? "Increased"
                                      : "Decreased"
                                }
                                weight="bold"
                                class={
                                  delta < 0 ? "down" : delta > 0 ? "up" : ""
                                }
                              />
                            )}
                            <strong>
                              {weightText(Number(row.weight))} <span>lb</span>
                            </strong>
                          </span>
                        </button>
                        {selected() && (
                          <>
                            {row.hasPhoto && (
                              <SavedPhoto
                                profile={props.page.profile}
                                row={row}
                              />
                            )}
                            {count > 0 && (
                              <button
                                class="link day-photos"
                                onClick={() => {
                                  setGallery({
                                    day: dayOf(date),
                                  });
                                  setPreview(undefined);
                                  setView("photos");
                                  window.scrollTo(0, 0);
                                }}
                              >
                                <CameraIcon />
                                {count} {count === 1 ? "photo" : "photos"} on
                                this day
                              </button>
                            )}
                            {row.note && <p class="note">{row.note}</p>}
                            <div class="actions">
                              {bin() ? (
                                <button
                                  onClick={() => act("restore", row)}
                                  disabled={busy()}
                                >
                                  <ClockCounterClockwiseIcon /> Restore
                                </button>
                              ) : (
                                <>
                                  <button
                                    disabled={busy()}
                                    onClick={() => edit(row)}
                                  >
                                    <PencilSimpleIcon /> Edit
                                  </button>
                                  <button
                                    disabled={busy()}
                                    class="danger"
                                    onClick={() =>
                                      show({
                                        mode: "delete",
                                        row,
                                      })
                                    }
                                  >
                                    <TrashIcon /> Delete
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
          {filtered().length > limit() && (
            <button class="link more" onClick={() => setLimit((v) => v + 60)}>
              Show older weigh-ins
            </button>
          )}
        </>
      )}
      {view() !== "photos" && view() !== "memories" && view() !== "health" && (
        <footer>
          {toast() && !presenting() && (
            <div class="toast row" role="status">
              <CheckCircleIcon />
              {toast()!.text}
              {toast()!.undo && (
                <button
                  class="link"
                  disabled={busy()}
                  onClick={() =>
                    notify({
                      type: "UNDO",
                    })
                  }
                >
                  Undo
                </button>
              )}
            </div>
          )}
          {bin() ? (
            <button class="primary" onClick={() => switchBin(false)}>
              Return to history
            </button>
          ) : (
            <div class={isPet() ? "pet-actions" : undefined}>
              {isPet() && (
                <button
                  disabled={busy()}
                  onClick={() => {
                    setPreview(undefined);
                    startExercise(true);
                    setView("health");
                  }}
                >
                  Exercise
                </button>
              )}
              <button
                class="primary"
                disabled={busy()}
                onClick={() =>
                  show({
                    mode: "new",
                  })
                }
              >
                <PlusIcon weight="bold" /> Log weight
              </button>
            </div>
          )}
        </footer>
      )}
      {presenting() && (visible().length > 0 || groups().size > 0) && (
        <Loading fallback={<div role="status">Opening presentation…</div>}>
          <Presentation
            events={eventsData().events}
            chartRange={presentationRange()}
            birthday={pet()?.birthday}
            isPet={isPet()}
            title={title()}
            images={images()}
            rows={visible()}
            profile={props.page.profile}
            add={addOn}
            edit={edit}
            notice={toast()?.text}
            close={() => setPresenting(false)}
          />
        </Loading>
      )}
      {editingPet() && (
        <PetEditor
          {...editingPet()!}
          id={props.page.profile}
          busy={busy()}
          error={error()}
          save={savePet}
          close={() => {
            setEditingPet(undefined);
            setError("");
          }}
        />
      )}
      <Show keyed when={panel()}>
        {(activePanel) => (
          <Sheet
            busy={busy()}
            close={() => show(null)}
            title={
              {
                settings: "Settings",
                export: "Export history",
                addPet: "Add pet",
                new: "Log weight",
                edit: "Edit weigh-in",
                delete: "Delete weigh-in?",
              }[activePanel.mode]
            }
          >
            {activePanel.mode === "export" ? (
              <Loading fallback={<p role="status">Opening export…</p>}>
                <ExportProfile
                  profile={props.page.profile}
                  rows={activePanel.rows}
                  images={activePanel.images}
                  title={activePanel.title}
                  authFailed={authFailed}
                />
              </Loading>
            ) : activePanel.mode === "addPet" ? (
              <AddPet busy={busy()} error={error()} create={createPet} />
            ) : activePanel.mode === "settings" ? (
              <>
                {props.appearance}
                <AppUpdates
                  updates={updates}
                  busy={busy() || props.local.busy()}
                />
                <div class="options">
                  {isPet() && (
                    <button disabled={busy()} onClick={openPet}>
                      <PencilSimpleIcon />
                      Edit pet profile
                    </button>
                  )}
                  {archived().map(([id, p]) => (
                    <button
                      disabled={busy()}
                      onClick={() =>
                        savePet({
                          id,
                          action: "restorePet",
                          requestId: crypto.randomUUID(),
                          version: p.version,
                        })
                      }
                    >
                      <ClockCounterClockwiseIcon /> Restore {p.name}
                    </button>
                  ))}
                  <button
                    disabled={busy()}
                    onClick={() =>
                      show({
                        mode: "addPet",
                      })
                    }
                  >
                    <PawPrintIcon /> Add pet
                  </button>
                  <button
                    disabled={busy()}
                    onClick={() =>
                      show({
                        mode: "export",
                        rows: visible(),
                        images: images(),
                        title: title(),
                      })
                    }
                  >
                    <DownloadSimpleIcon /> Export history
                  </button>
                  <button onClick={() => switchBin(true)}>
                    <TrashIcon /> Deleted weigh-ins{" "}
                    <span>{rows().length - visible().length}</span>
                  </button>
                  <button
                    onClick={() => {
                      show(null);
                      reload();
                    }}
                  >
                    <ArrowClockwiseIcon /> Refresh history
                  </button>
                  {props.onInstall && (
                    <button
                      disabled={busy()}
                      onClick={() => {
                        show(null);
                        props.onInstall?.();
                      }}
                    >
                      <PlusSquareIcon /> Add to Home Screen
                    </button>
                  )}
                  <button
                    disabled={busy()}
                    onClick={() => {
                      show(null);
                      props.local.show(true);
                    }}
                  >
                    <DownloadSimpleIcon /> Offline recording
                  </button>
                  <button disabled={busy()} onClick={signOut}>
                    <SignOutIcon /> Sign out
                  </button>
                </div>
                <small>
                  Signed in as {nameOf(props.page.viewer)}. All three members
                  can manage every profile. Weights are in pounds. Times are
                  local to this device.
                </small>
                {error() && <p role="alert">{error()}</p>}
              </>
            ) : activePanel.mode === "delete" ? (
              <>
                <p>
                  {title()} · {weightText(Number(activePanel.row.weight))} lb ·{" "}
                  {formatDay(dateOf(activePanel.row))} at{" "}
                  {formatTime(dateOf(activePanel.row))}
                </p>
                <p>
                  You can restore this entry from Settings under Deleted
                  weigh-ins.
                </p>
                {error() && <p role="alert">{error()}</p>}
                <div class="actions">
                  <button disabled={busy()} onClick={() => show(null)}>
                    Cancel
                  </button>
                  <button
                    class="danger"
                    disabled={busy()}
                    onClick={() => act("delete", activePanel.row)}
                  >
                    {busy() ? "Deleting…" : "Delete"}
                  </button>
                </div>
              </>
            ) : (
              <Editor
                page={{
                  ...props.page,
                  ...roster(),
                }}
                initialDay={
                  activePanel.mode === "new" ? activePanel.day : undefined
                }
                row={activePanel.mode === "edit" ? activePanel.row : undefined}
                commit={commit}
                busy={busy()}
                error={error()}
              />
            )}
          </Sheet>
        )}
      </Show>
    </main>
  );
}
export function App() {
  const appearance = useAppearance();
  const install = useInstallGuide();
  const [targets, setTargets] = createSignal<
    Record<string, Target | undefined>
  >({});
  const [session, send] = createMachineActor(
    sessionMachine.provide({
      actions: {
        reset: () => setTargets({}),
      },
    }),
  );

  const state = createMemo(() => session().value);
  const local = createOffline(
    () => session().context.page,
    () => String(state()),
    open,
  );
  function open() {
    send({
      type: "OPEN",
    });
  }
  return (
    <RecoveryContext value={local}>
      {state() === "login" ||
      state() === "ready" ||
      state() === "signingOut" ? (
        <>
          {state() === "login" ? (
            <SignIn done={open} banner={install.banner} />
          ) : (
            <Show keyed when={session().context.page}>
              {(page) => (
                <QueueContext
                  value={() => (local.available() ? local.queue : undefined)}
                >
                  <Tracker
                    local={local}
                    page={page}
                    switchTo={(page) =>
                      send({
                        type: "SWITCH",
                        page,
                      })
                    }
                    target={targets()[page.profile]}
                    setTarget={(value) =>
                      setTargets((previous) => ({
                        ...previous,
                        [page.profile]: value,
                      }))
                    }
                    exit={() =>
                      send({
                        type: "EXPIRED",
                      })
                    }
                    logout={() =>
                      send({
                        type: "LOGOUT",
                      })
                    }
                    signingOut={state() === "signingOut"}
                    logoutFailed={session().context.logoutFailed}
                    banner={install.banner}
                    onInstall={install.show}
                    appearance={<ThemePicker {...appearance} />}
                  />
                </QueueContext>
              )}
            </Show>
          )}
          {install.open && (
            <Sheet title="Install Scooby" close={install.close} busy={false}>
              <InstallSteps done={install.dismiss} />
            </Sheet>
          )}
        </>
      ) : (
        <main class="login">
          <Avatar />
          <h1>Scooby</h1>
          {state() === "loading" ? (
            <p role="status">Opening your tracker…</p>
          ) : local.owner() && !local.online() ? (
            <>
              <p role="status">
                You’re offline. You can still record weights, exercise and
                photos. History will return when you reconnect.
              </p>
              <button class="primary" onClick={() => local.show(true)}>
                Offline recording
              </button>
              {local.walks().length > 0 && (
                <small>Unfinished exercise saved on this phone</small>
              )}
              {local.items().length > 0 && (
                <small>{local.items().length} pending on this phone</small>
              )}
              <button onClick={open}>Try again</button>
            </>
          ) : (
            <>
              <p role="alert">
                Can’t load your tracker right now. Check your connection.
              </p>
              <button class="primary" onClick={open}>
                Try again
              </button>
              {local.owner() && (
                <button onClick={() => local.show(true)}>
                  Offline recording
                </button>
              )}
              {local.error() && <small>{local.error()}</small>}
            </>
          )}
        </main>
      )}
      {local.opened() && (
        <Loading fallback={<p role="status">Opening offline recording…</p>}>
          <OfflinePanel
            local={local}
            profile={session().context.page?.profile}
          />
        </Loading>
      )}
    </RecoveryContext>
  );
}
