import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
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
} from "@phosphor-icons/react";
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
import "./style.css";

function Avatar() {
  return (
    <div className="avatar">
      <img src="/icons/icon-192x192.png" alt="" />
    </div>
  );
}
function SignIn({ done, banner }: { done: () => void; banner: ReactNode }) {
  const [email, setEmail] = useState(""),
    [challenge, setChallenge] = useState(""),
    [code, setCode] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait > 0) {
      const timer = setTimeout(() => setWait((n) => n - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [wait]);
  async function send() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setChallenge(await api.sendCode(email.trim()));
      setWait(45);
      setCode("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!challenge) return send();
    setBusy(true);
    setError("");
    try {
      await api.signIn(email.trim(), code, challenge);
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <Avatar />
      <h1>{challenge ? "Check your email" : "Scooby"}</h1>
      <p>
        {challenge ? (
          <>
            If <strong>{email}</strong> is on the guest list, enter the code
            sent to that address.
          </>
        ) : (
          "Sign in to Scooby’s private weight tracker."
        )}
      </p>
      <form onSubmit={submit}>
        {!challenge ? (
          <label>
            Email address
            <input
              autoComplete="email"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        ) : (
          <label>
            Email code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              minLength={4}
              maxLength={10}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait…" : challenge ? "Sign in" : "Email me a code"}
        </button>
      </form>
      {challenge ? (
        <div className="row spread">
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              setChallenge("");
              setError("");
              setCode("");
            }}
          >
            Change email
          </button>
          <button className="link" disabled={busy || wait > 0} onClick={send}>
            {wait > 0 ? "Resend in " + wait + "s" : "Resend code"}
          </button>
        </div>
      ) : (
        <small className="row">
          <LockSimpleIcon /> Only approved email addresses can sign in.
        </small>
      )}
      {!challenge && banner}
    </main>
  );
}

const Timeline = lazy(() => import("./Timeline"));
const Health = lazy(() => import("./Health"));
const Memories = lazy(() => import("./Memories"));
const Insights = lazy(() => import("./Insights"));
const ExportProfile = lazy(() => import("./ExportProfile"));
const Gallery = lazy(() => import("./Gallery"));
const Presentation = lazy(() => import("./Presentation"));
const Trend = lazy(() => import("./Trend"));
type Panel =
  | {
      mode: "export";
      rows: Reading[];
      images: import("./gallery").PhotoMeta[];
      title: string;
    }
  | { mode: "new"; day?: string }
  | { mode: "settings" | "addPet" }
  | { mode: "edit" | "delete"; row: Reading };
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
type TrackerPage = HistoryPage & {
  health?: boolean;
  confirmation?: string;
  insights?: boolean;
  activity?: boolean;
};
function Tracker({
  page,
  switchTo,
  target,
  setTarget,
  exit,
  banner,
  onInstall,
  appearance,
}: {
  appearance: ReactNode;
  page: TrackerPage;
  target?: Target;
  setTarget: (value?: Target) => void;
  switchTo: (data: TrackerPage) => void;
  exit: () => void;
  banner: ReactNode;
  onInstall?: () => void;
}) {
  const { records: initial, viewer, profile } = page;
  const [roster, setRoster] = useState(() => makeRoster(page));
  const { pets, details } = roster;
  const pet = details[profile];
  const archived = Object.entries(details).filter(([, p]) => p.archived);
  const [editingPet, setEditingPet] = useState<{
    title: string;
    pet?: PetDetails;
  }>();
  const title = nameOf(profile, pets);
  const isPet = Object.hasOwn(pets, profile);

  const [gallery, setGallery] = useState<{ day: string; editId?: string }>({
    day: "",
  });
  const [care, setCare] = useState(page.care ?? []);
  const [goals, setGoals] = useState(page.activityGoals ?? noGoals);
  const [showActivity, setActivity] = useState(isPet && !!page.activity);
  const [exercise, startExercise] = useState(false);
  const [view, setView] = useState<
    "history" | "photos" | "insights" | "memories" | "health" | "timeline"
  >(page.health && isPet ? "health" : page.insights ? "insights" : "history");
  const [images, setImages] = useState(page.images ?? []);
  const [saved, setSaved] = useState(page.milestones ?? []);
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    function update() {
      setToday(dayOf(new Date()));
    }
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const data = useMemo(() => activity(care, today), [care, today]);
  const { events, upcoming } = useMemo(
    () => milestones(saved, pet, today),
    [saved, pet, today],
  );
  const groups = useMemo(() => byDay(images), [images]);
  const [rows, setRows] = useState(() => initial.slice().sort(newest));
  const [preview, setPreview] = useState<Picture>();
  const [displayed, setDisplayed] = useState<Picture>();
  const photo = preview ?? displayed;
  const [chosen, setChosen] = useState<string | null>(
    initial.find((r) => !r.deleted)?.id ?? null,
  );
  const [bin, setBin] = useState(false),
    [filter, setFilter] = useState(""),
    [limit, setLimit] = useState(40);
  const [presenting, setPresenting] = useState<
    boolean | import("./dates").WindowDays
  >(false);
  const trendRange = useRef<import("./dates").WindowDays | undefined>(
    undefined,
  );
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sync, setSync] = useState("");
  const [toast, setToast] = useState<{ text: string; undo?: Reading } | null>(
    page.confirmation ? { text: page.confirmation } : null,
  );
  const [offline, setOffline] = useState(!navigator.onLine);
  const lock = useRef(false);
  const alive = useRef(true);
  const rev = useRef(0);
  const visible = useMemo(() => rows.filter((r) => !r.deleted), [rows]);
  const subset = bin ? rows.filter((r) => r.deleted) : visible;
  const choices = [...new Set(subset.map((r) => keyMonth(dateOf(r))))];
  const filtered = filter
    ? subset.filter((r) => keyMonth(dateOf(r)) === filter)
    : subset;
  const latest = visible[0];
  const points = useMemo(() => samples(visible), [visible]);
  const summary = photo ? photoPoint(points, photo, chosen) : points.at(-1);
  function browsePhoto(photo?: Picture) {
    setPreview(photo);
    if (!photo) return;
    const reading = photoPoint(points, photo, chosen)?.row;
    setChosen(reading?.id ?? null);
    if (reading) revealReading(reading);
  }
  function addOn(day: string) {
    show({ mode: "new", day });
  }
  function show(next: Panel | null) {
    setError("");
    setSync("");
    setToast(null);
    setPanel(next);
  }
  function edit(row: Reading) {
    show({ mode: "edit", row });
  }
  function present(range?: import("./dates").WindowDays) {
    setToast(null);
    setPresenting(range ?? true);
  }
  function authFailed(e: unknown) {
    if (e instanceof api.ApiError && [401, 403].includes(e.status)) {
      api.clearAccess();
      exit();
      return true;
    }
    return false;
  }
  async function createPet(name: string, token: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    rev.current++;
    let added = false;
    try {
      const id = await api.addPet(name, token);
      added = true;
      const fresh = await api.history(id);
      switchTo(fresh);
      window.scrollTo(0, 0);
    } catch (e) {
      if (!authFailed(e))
        setError(
          added
            ? "Pet added. Retry to open this profile."
            : (e as Error).message,
        );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function changeProfile(next: string) {
    if (next === "add-pet") {
      show({ mode: "addPet" });
      return;
    }

    if (lock.current || next === profile) return;
    lock.current = true;
    setBusy(true);
    rev.current++;
    try {
      const updated = await api.history(next);
      if (updated.petDetails?.[next]?.archived) {
        setSync("This pet was archived. Refresh to update the list.");
        return;
      }
      switchTo({
        ...updated,
        insights: view === "insights",
        activity: view === "insights" && showActivity,
      });
      window.scrollTo(0, 0);
    } catch (e) {
      if (!authFailed(e))
        setSync("Couldn’t switch profiles. Still viewing " + title + ".");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function reload() {
    if (lock.current) return;
    const request = ++rev.current;
    try {
      const fresh = await api.history(profile);
      if (request === rev.current && alive.current) {
        if (fresh.petDetails?.[profile]?.archived) {
          const fallback = await api.history(viewer);
          if (request === rev.current && alive.current) switchTo(fallback);
          return;
        }
        setRoster(makeRoster(fresh));
        setRows(fresh.records.sort(newest));
        setPreview(undefined);
        setImages(fresh.images ?? []);
        setSaved(fresh.milestones ?? []);
        setCare(fresh.care ?? []);
        setGoals(fresh.activityGoals ?? noGoals);
        setSync("");
      }
    } catch (e) {
      if (request === rev.current && !authFailed(e))
        setSync("Refresh failed. Showing the last loaded history.");
    }
  }
  useEffect(() => {
    function online() {
      setOffline(false);
      reload();
    }
    function offlineNow() {
      setOffline(true);
    }
    function focus() {
      if (document.visibilityState === "visible") reload();
    }
    window.addEventListener("online", online);
    window.addEventListener("offline", offlineNow);
    document.addEventListener("visibilitychange", focus);
    return () => {
      alive.current = false;
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offlineNow);
      document.removeEventListener("visibilitychange", focus);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 10000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);
  async function commit(change: Change, target = profile) {
    if (lock.current) return;
    lock.current = true;
    rev.current++;
    setBusy(true);
    setToast(null);
    setError("");
    setSync("");
    try {
      const saved = await api.save(target, change);
      const pair = change.pair;
      const confirmation = pair
        ? "Both weights saved · " +
          nameOf(pair.pet, pets) +
          " " +
          weightText(Number(pairedWeights(pair.combined, pair.human).pet)) +
          " lb · " +
          nameOf(pair.person, pets) +
          " " +
          weightText(Number(pair.human)) +
          " lb"
        : "Weight saved";
      if (target !== profile) {
        setPanel(null);
        try {
          const fresh = await api.history(target);
          switchTo({ ...fresh, confirmation });
          window.scrollTo(0, 0);
        } catch (e) {
          if (!authFailed(e))
            setSync(
              "Saved. Select " +
                nameOf(target, pets) +
                " to view the new weight.",
            );
        }
        return;
      }
      if (change.galleryPhoto) {
        try {
          setImages(await api.gallery(profile));
        } catch {
          setSync("Photo saved. Refresh to load it.");
        }
      }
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
        filter &&
        keyMonth(dateOf(saved)) !== filter
      ) {
        setFilter("");
      }
      if (change.action === "restore" && bin) {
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
          presenting && !pair
            ? message +
              " · " +
              weightText(Number(saved.weight)) +
              " lb · " +
              formatDay(dateOf(saved))
            : message,
        undo: saved.deleted ? saved : undefined,
      });
    } catch (e) {
      if (!authFailed(e)) {
        if (e instanceof api.ApiError && e.status === 409) {
          if (panel?.mode === "edit" || panel?.mode === "new") {
            setError(e.message);
          } else {
            setPanel(null);
            setSync(e.message);
          }
        } else if (panel) setError((e as Error).message);
        else setSync((e as Error).message);
      }
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function openPet() {
    show(null);
    setEditingPet({ title, pet });
  }
  async function savePet(body: PetChange) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    rev.current++;
    setError("");
    try {
      const result = await api.changePet(body);
      if (body.action === "editPet") {
        setRoster((old) => ({
          ...old,
          pets: { ...old.pets, [profile]: result.name },
          details: { ...old.details, [profile]: result },
        }));
        setEditingPet(undefined);
        setToast({ text: "Profile saved" });
      } else {
        const destination = result.archived ? viewer : body.id;
        const fresh = await api.history(destination);
        switchTo({
          ...fresh,
          confirmation:
            result.name + (result.archived ? " archived" : " restored"),
        });
        setEditingPet(undefined);
        setPanel(null);
        window.scrollTo(0, 0);
      }
    } catch (e) {
      if (!authFailed(e)) setError((e as Error).message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function signOut() {
    setBusy(true);
    lock.current = true;
    rev.current++;
    try {
      await api.logout();
      exit();
    } catch {
      setError("Reconnect to finish signing out.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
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
    setLimit(Math.max(40, visible.findIndex((x) => x.id === r.id) + 1));
  }
  function choose(r: Reading) {
    setView("history");
    setPreview(undefined);
    setBin(false);
    revealReading(r);
    setChosen(r.id);
    requestAnimationFrame(() => {
      const entry = document.getElementById("reading-" + r.id);
      entry
        ?.querySelector<HTMLButtonElement>(".readingLine")
        ?.focus({ preventScroll: true });
      entry?.scrollIntoView({ block: "center" });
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
    setGallery({ day: p.day, editId: p.id });
    openPetView("photos");
  }
  const walk = useMemo(() => latestWalk(care, today), [care, today]);
  const dashboard = {
    data,
    today,
    goals,
    profile,
    title,
    authFailed,
    health: () => openPetView("health"),
    onGoals: (next: Goals) => {
      rev.current++;
      setGoals(next);
    },
  };
  return (
    <main className="tracker">
      <header className="row">
        {isPet ? (
          <button
            className="pet-portrait"
            aria-label="Edit pet profile"
            onClick={openPet}
            disabled={busy}
          >
            {pet?.avatar ? (
              <span className="avatar">
                <img src={jpegUrl(pet.avatar)} alt="" />
              </span>
            ) : profile === "scooby" ? (
              <Avatar />
            ) : (
              <span className="person-icon pet-icon" aria-hidden="true">
                <PawPrintIcon weight="fill" />
              </span>
            )}
            <PencilSimpleIcon className="portrait-edit" />
          </button>
        ) : (
          <div className="person-icon" aria-hidden="true">
            {title[0]}
          </div>
        )}
        <div className="profile-select">
          <h1>
            <span>{title}</span> <CaretDownIcon size={20} weight="bold" />
          </h1>
          <small>
            {isPet
              ? [pet?.breed, ageAt(pet?.birthday, dayOf(new Date()))]
                  .filter(Boolean)
                  .join(" · ") || "Pet history"
              : profile === viewer
                ? "Your history"
                : "Shared history"}
          </small>
          <select
            aria-label="Choose profile"
            value={profile}
            disabled={busy}
            onChange={(e) => changeProfile(e.target.value)}
          >
            <optgroup label="Pets">
              {Object.entries(pets).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              <option value="add-pet">＋ Add pet</option>
            </optgroup>
            <optgroup label="People">
              {people(roster).map((p) => (
                <option value={p} key={p}>
                  {nameOf(p)}
                  {viewer === p ? " (me)" : ""}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        <button
          type="button"
          className="settings"
          disabled={busy}
          aria-label="Settings"
          onClick={() => show({ mode: "settings" })}
        >
          <GearIcon size={26} />
        </button>
      </header>
      {!bin && banner}
      {offline && <p role="status">Offline. Reconnect to save or refresh.</p>}
      {sync && (
        <div className="row notice" role="alert">
          {sync}
          <button className="link" onClick={reload}>
            Refresh
          </button>
        </div>
      )}
      {!bin && (
        <div className="profile-tabs" role="group" aria-label="Profile views">
          <button
            disabled={busy}
            aria-pressed={view === "history" || view === "timeline"}
            onClick={() => setView("history")}
          >
            History
          </button>
          <button
            disabled={busy}
            aria-pressed={view === "photos"}
            onClick={() => {
              setGallery({ day: "" });
              setPreview(undefined);
              setView("photos");
            }}
          >
            <CameraIcon />
            Photos
          </button>
          <button
            disabled={busy}
            aria-pressed={view === "insights"}
            onClick={() => {
              setPreview(undefined);
              setView("insights");
            }}
          >
            <ChartLineIcon />
            Insights
          </button>
          <button
            disabled={busy}
            aria-pressed={view === "memories"}
            onClick={() => {
              setPreview(undefined);
              setView("memories");
            }}
          >
            Memories
          </button>
          {isPet && (
            <button
              disabled={busy}
              aria-pressed={view === "health"}
              onClick={() => {
                setPreview(undefined);
                setView("health");
              }}
            >
              Health
              {care.some((e) => !e.deleted && e.due && e.due <= today) && (
                <span className="due-dot" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      )}
      {isPet && view === "timeline" ? (
        <Suspense fallback={<p role="status">Opening timeline…</p>}>
          <Timeline
            {...{ today, profile, images, saved }}
            entries={care}
            rows={visible}
            birthday={pet?.birthday}
            edit={editPhoto}
            back={() => openPetView("history")}
            refresh={reload}
          />
        </Suspense>
      ) : isPet && view === "health" ? (
        <Suspense fallback={<p role="status">Opening health journal…</p>}>
          <Health
            {...{
              title,
              profile,
              viewer,
              family: people(roster),
              today,
              images,
              pet,
              exercise,
              startExercise,
              authFailed,
            }}
            entries={care}
            rows={visible}
            visits={saved.filter((e) => !e.deleted && e.kind === "vet")}
            gallery={(day) => {
              setGallery({ day });
              setView("photos");
            }}
            updated={(item) => {
              rev.current++;
              setCare((old) => [item, ...old.filter((e) => e.id !== item.id)]);
            }}
          />
        </Suspense>
      ) : view === "memories" ? (
        <Suspense fallback={<p role="status">Opening memories…</p>}>
          <Memories
            {...{
              saved,
              events,
              upcoming,
              profile,
              images,
              title,
              today,
              isPet,
              authFailed,
            }}
            birthday={pet?.birthday}
            rows={visible}
            gallery={(day, editId) => {
              setGallery({ day, editId });
              setView("photos");
            }}
            updated={(event) => {
              rev.current++;
              setSaved((old) => [
                event,
                ...old.filter((e) => e.id !== event.id),
              ]);
            }}
          />
        </Suspense>
      ) : view === "photos" ? (
        <Suspense fallback={<p role="status">Opening photos…</p>}>
          <Gallery
            title={title}
            key={gallery.day}
            initialDay={gallery.day}
            editId={gallery.editId}
            birthday={pet?.birthday}
            profile={profile}
            images={images}
            rows={visible}
            present={present}
            updated={(list) => {
              rev.current++;
              setImages(list);
            }}
            authFailed={authFailed}
          />
        </Suspense>
      ) : view === "insights" ? (
        <>
          {isPet && (
            <div
              className="activity-tabs"
              role="group"
              aria-label="Insight type"
            >
              <button
                aria-pressed={!showActivity}
                onClick={() => setActivity(false)}
              >
                Weight
              </button>
              <button
                aria-pressed={showActivity}
                onClick={() => setActivity(true)}
              >
                Activity
              </button>
            </div>
          )}
          {isPet && showActivity ? (
            <ActivityPanel {...dashboard} />
          ) : (
            <Suspense fallback={<p role="status">Opening insights…</p>}>
              <Insights
                events={events}
                points={points}
                rows={visible}
                title={title}
                choose={choose}
                photos={{ profile, images }}
                edit={edit}
                add={addOn}
                present={present}
                target={target}
                setTarget={setTarget}
              />
            </Suspense>
          )}
        </>
      ) : (
        <>
          {!bin && latest && (
            <div className="summary">
              <div className="current">
                {summary && (
                  <div className="now">
                    {!summary.row && "≈"}
                    {chartWeight(summary.y)} <span>lb</span>
                  </div>
                )}
                {photo && (
                  <small className="reading-date-label">
                    {!summary
                      ? "No weigh-in"
                      : summary.row
                        ? "Weigh-in"
                        : "Estimated"}
                  </small>
                )}
                <div>
                  {formatDay(photo ? dayDate(photo.day) : dateOf(latest))}
                </div>
                {isPet && !photo && visible.length > 1 && (
                  <small className="weight-change">
                    {signed(Number(latest.weight) - Number(visible[1].weight))}{" "}
                    lb since last weigh-in
                  </small>
                )}
                {photo && summary?.row !== latest && (
                  <small className="latest-reading">
                    Latest · {chartWeight(Number(latest.weight))} lb
                  </small>
                )}
                <button
                  className="present-button"
                  onClick={() => present(trendRange.current)}
                  aria-haspopup="dialog"
                >
                  <PlayIcon weight="fill" />
                  Present
                </button>
              </div>
              <Suspense fallback={<div className="trend" aria-busy="true" />}>
                <Trend
                  events={events}
                  reportRange={trendRange}
                  photos={{ profile, images }}
                  title={title}
                  rows={visible}
                  add={addOn}
                  preview={preview}
                  displayed={displayed}
                  onDisplay={setDisplayed}
                  highlight={photo ? summary : undefined}
                  onBrowse={browsePhoto}
                  choose={choose}
                  edit={edit}
                  present={present}
                />
              </Suspense>
            </div>
          )}
          {isPet && !bin && (
            <Dashboard
              {...dashboard}
              entries={care}
              rows={visible}
              images={images}
              birthday={pet?.birthday}
              edit={editPhoto}
              walk={walk}
              timeline={() => openPetView("timeline")}
              analytics={() => openPetView("insights")}
            />
          )}
          {(bin || latest) && (
            <div className="row spread history-heading">
              {bin ? (
                <button className="link row" onClick={() => switchBin(false)}>
                  <ArrowLeftIcon /> History
                </button>
              ) : (
                <h2>Weigh-ins</h2>
              )}
              {choices.length > 0 && (
                <div className="select months">
                  <CalendarDotsIcon size={21} />
                  <span>
                    {filter
                      ? month(new Date(filter + "-01T12:00"))
                      : "All dates"}
                  </span>
                  <CaretDownIcon size={16} />
                  <select
                    aria-label="Filter history by month"
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setLimit(40);
                      setPreview(undefined);
                      setChosen(null);
                    }}
                  >
                    <option value="">All dates</option>
                    {choices.map((m) => (
                      <option value={m} key={m}>
                        {month(new Date(m + "-01T12:00"))}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          {bin && <h2>Deleted weigh-ins</h2>}
          {!filtered.length &&
            (bin || filter ? (
              <p className="empty">
                {bin ? "No deleted weigh-ins." : "No entries in this month."}
              </p>
            ) : (
              <section className="first-reading">
                <ScalesIcon weight="duotone" size={48} />
                <h2>No weigh-ins for {title} yet</h2>
                <p>
                  {isPet
                    ? "Log a weight or weigh together to start a trend."
                    : "This is " + title + "’s personal weight history."}
                </p>
                {!isPet && pets.scooby && (
                  <button
                    disabled={busy}
                    onClick={() => changeProfile("scooby")}
                  >
                    <Avatar />
                    View {pets.scooby}’s history
                    <CaretRightIcon />
                  </button>
                )}
              </section>
            ))}
          <div className="timeline">
            {filtered.slice(0, limit).map((row, i) => {
              const date = dateOf(row);
              const selected = row.id === chosen;
              const count = bin ? 0 : (groups.get(dayOf(date))?.length ?? 0);
              const prev = bin ? undefined : visible[visible.indexOf(row) + 1];
              const delta = prev
                ? Math.round((Number(row.weight) - Number(prev.weight)) * 1000)
                : 0;
              const Icon =
                delta === 0
                  ? MinusIcon
                  : delta > 0
                    ? ArrowUpIcon
                    : ArrowDownIcon;
              const starts =
                i === 0 || keyMonth(dateOf(filtered[i - 1])) !== keyMonth(date);
              return (
                <div key={row.id}>
                  {starts && <h3>{month(date)}</h3>}
                  <div className="entry" id={"reading-" + row.id}>
                    <div className={"reading" + (selected ? " selected" : "")}>
                      <button
                        type="button"
                        className="readingLine"
                        aria-expanded={selected}
                        onClick={() => {
                          setPreview(undefined);
                          setChosen(selected ? null : row.id);
                        }}
                      >
                        <b>
                          {formatDay(date)}
                          {(row.hasPhoto || count > 0) && (
                            <CameraIcon
                              className="photo-flag"
                              aria-label="Photo attached"
                            />
                          )}
                          {ageAt(pet?.birthday, dayOf(date)) && (
                            <small className="entry-age">
                              Age · {ageAt(pet?.birthday, dayOf(date))}
                            </small>
                          )}
                        </b>
                        <time dateTime={row.at}>{formatTime(date)}</time>
                        <span className="value">
                          {!bin && prev && (
                            <Icon
                              aria-label={
                                delta === 0
                                  ? "Unchanged"
                                  : delta > 0
                                    ? "Increased"
                                    : "Decreased"
                              }
                              weight="bold"
                              className={
                                delta < 0 ? "down" : delta > 0 ? "up" : ""
                              }
                            />
                          )}
                          <strong>
                            {weightText(Number(row.weight))} <span>lb</span>
                          </strong>
                        </span>
                      </button>
                      {selected && (
                        <>
                          {row.hasPhoto && (
                            <SavedPhoto profile={profile} row={row} />
                          )}
                          {count > 0 && (
                            <button
                              className="link day-photos"
                              onClick={() => {
                                setGallery({ day: dayOf(date) });
                                setPreview(undefined);
                                setView("photos");
                                window.scrollTo(0, 0);
                              }}
                            >
                              <CameraIcon />
                              {count} {count === 1 ? "photo" : "photos"} on this
                              day
                            </button>
                          )}
                          {row.note && <p className="note">{row.note}</p>}
                          <div className="actions">
                            {bin ? (
                              <button
                                onClick={() => act("restore", row)}
                                disabled={busy}
                              >
                                <ClockCounterClockwiseIcon /> Restore
                              </button>
                            ) : (
                              <>
                                <button
                                  disabled={busy}
                                  onClick={() => edit(row)}
                                >
                                  <PencilSimpleIcon /> Edit
                                </button>
                                <button
                                  disabled={busy}
                                  className="danger"
                                  onClick={() => show({ mode: "delete", row })}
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
          {filtered.length > limit && (
            <button
              className="link more"
              onClick={() => setLimit((v) => v + 60)}
            >
              Show older weigh-ins
            </button>
          )}
        </>
      )}
      {view !== "photos" && view !== "memories" && view !== "health" && (
        <footer>
          {toast && !presenting && (
            <div className="toast row" role="status">
              <CheckCircleIcon />
              {toast.text}
              {toast.undo && (
                <button
                  className="link"
                  onClick={() => act("restore", toast.undo!)}
                >
                  Undo
                </button>
              )}
            </div>
          )}
          {bin ? (
            <button className="primary" onClick={() => switchBin(false)}>
              Return to history
            </button>
          ) : (
            <div className={isPet ? "pet-actions" : undefined}>
              {isPet && (
                <button
                  disabled={busy}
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
                className="primary"
                disabled={busy}
                onClick={() => show({ mode: "new" })}
              >
                <PlusIcon weight="bold" /> Log weight
              </button>
            </div>
          )}
        </footer>
      )}
      {presenting && (visible.length > 0 || groups.size > 0) && (
        <Suspense fallback={<div role="status">Opening presentation…</div>}>
          <Presentation
            events={events}
            chartRange={typeof presenting === "object" ? presenting : undefined}
            birthday={pet?.birthday}
            isPet={isPet}
            title={title}
            images={images}
            rows={visible}
            profile={profile}
            add={addOn}
            edit={edit}
            notice={toast?.text}
            close={() => setPresenting(false)}
          />
        </Suspense>
      )}
      {editingPet && (
        <PetEditor
          {...editingPet}
          id={profile}
          busy={busy}
          error={error}
          save={savePet}
          close={() => {
            setEditingPet(undefined);
            setError("");
          }}
        />
      )}
      {panel && (
        <Sheet
          key={panel.mode}
          busy={busy}
          close={() => show(null)}
          title={
            {
              settings: "Settings",
              export: "Export history",
              addPet: "Add pet",
              new: "Log weight",
              edit: "Edit weigh-in",
              delete: "Delete weigh-in?",
            }[panel.mode]
          }
        >
          {panel.mode === "export" ? (
            <Suspense fallback={<p role="status">Opening export…</p>}>
              <ExportProfile
                profile={profile}
                rows={panel.rows}
                images={panel.images}
                title={panel.title}
                authFailed={authFailed}
              />
            </Suspense>
          ) : panel.mode === "addPet" ? (
            <AddPet busy={busy} error={error} create={createPet} />
          ) : panel.mode === "settings" ? (
            <>
              {appearance}
              <div className="options">
                {isPet && (
                  <button disabled={busy} onClick={openPet}>
                    <PencilSimpleIcon />
                    Edit pet profile
                  </button>
                )}
                {archived.map(([id, p]) => (
                  <button
                    key={id}
                    disabled={busy}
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
                  disabled={busy}
                  onClick={() => show({ mode: "addPet" })}
                >
                  <PawPrintIcon /> Add pet
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    show({ mode: "export", rows: visible, images, title })
                  }
                >
                  <DownloadSimpleIcon /> Export history
                </button>
                <button onClick={() => switchBin(true)}>
                  <TrashIcon /> Deleted weigh-ins{" "}
                  <span>{rows.length - visible.length}</span>
                </button>
                <button
                  onClick={() => {
                    show(null);
                    reload();
                  }}
                >
                  <ArrowClockwiseIcon /> Refresh history
                </button>
                {onInstall && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      show(null);
                      onInstall();
                    }}
                  >
                    <PlusSquareIcon /> Add to Home Screen
                  </button>
                )}
                <button disabled={busy} onClick={signOut}>
                  <SignOutIcon /> Sign out
                </button>
              </div>
              <small>
                Signed in as {nameOf(viewer)}. All three members can manage
                every profile. Weights are in pounds. Times are local to this
                device.
              </small>
              {error && <p role="alert">{error}</p>}
            </>
          ) : panel.mode === "delete" ? (
            <>
              <p>
                {title} · {weightText(Number(panel.row.weight))} lb ·{" "}
                {formatDay(dateOf(panel.row))} at{" "}
                {formatTime(dateOf(panel.row))}
              </p>
              <p>
                You can restore this entry from Settings under Deleted
                weigh-ins.
              </p>
              {error && <p role="alert">{error}</p>}
              <div className="actions">
                <button disabled={busy} onClick={() => show(null)}>
                  Cancel
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => act("delete", panel.row)}
                >
                  {busy ? "Deleting…" : "Delete"}
                </button>
              </div>
            </>
          ) : (
            <Editor
              page={{ ...page, ...roster }}
              initialDay={panel.mode === "new" ? panel.day : undefined}
              row={panel.mode === "edit" ? panel.row : undefined}
              commit={commit}
              busy={busy}
              error={error}
            />
          )}
        </Sheet>
      )}
    </main>
  );
}

export function App() {
  const appearance = useAppearance();
  const install = useInstallGuide();
  const [state, setState] = useState<"loading" | "login" | "ready" | "failed">(
    "loading",
  );
  const [data, setData] = useState<TrackerPage | null>(null);
  const [targets, setTargets] = useState<Record<string, Target | undefined>>(
    {},
  );
  function exit() {
    setTargets({});
    setData(null);
    setState("login");
  }
  async function open() {
    setState("loading");
    try {
      const target = location.hash.match(
        /^#care=(scooby|pet-[0-9a-f-]{36})$/,
      )?.[1];
      if (target) {
        const page = await api.history(target).catch(() => api.history());
        window.history.replaceState(
          null,
          "",
          location.pathname + location.search,
        );
        setData({ ...page, health: page.profile === target });
      } else {
        const home = await api.history("scooby");
        setData(
          home.petDetails?.scooby?.archived
            ? await api.history(home.viewer)
            : home,
        );
      }
      setState("ready");
    } catch (e) {
      if (e instanceof api.ApiError && [401, 403].includes(e.status)) {
        api.clearAccess();
        exit();
      } else setState("failed");
    }
  }
  useEffect(() => {
    open();
  }, []);
  if (state === "login" || state === "ready")
    return (
      <>
        {state === "login" ? (
          <SignIn done={open} banner={install.banner} />
        ) : (
          <Tracker
            key={data!.profile}
            page={data!}
            switchTo={setData}
            target={targets[data!.profile]}
            setTarget={(value) =>
              setTargets((previous) => ({
                ...previous,
                [data!.profile]: value,
              }))
            }
            exit={exit}
            banner={install.banner}
            onInstall={install.show}
            appearance={<ThemePicker {...appearance} />}
          />
        )}
        {install.open && (
          <Sheet title="Install Scooby" close={install.close} busy={false}>
            <InstallSteps done={install.dismiss} />
          </Sheet>
        )}
      </>
    );
  return (
    <main className="login">
      <Avatar />
      <h1>Scooby</h1>
      {state === "loading" ? (
        <p role="status">Opening your tracker…</p>
      ) : (
        <>
          <p role="alert">
            Can’t load your tracker right now. Check your connection.
          </p>
          <button className="primary" onClick={open}>
            Try again
          </button>
        </>
      )}
    </main>
  );
}
