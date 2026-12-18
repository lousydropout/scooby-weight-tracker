import { render } from "@solidjs/web";
import { App } from "./App";
render(() => <App />, document.getElementById("root")!);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/service-worker.js", { updateViaCache: "none" })
    .catch(() => {});
