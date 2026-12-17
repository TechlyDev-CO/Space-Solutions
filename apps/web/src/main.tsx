import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SharedView } from "./job/ShareView";
import { App } from "./App";
import { getBackend } from "./backend";
import "./styles.css";
import "./studio.css";

const isKit = location.hash === "#/kit";
const root = createRoot(document.getElementById("root")!);

const viewToken = new URLSearchParams(location.search).get("view");
if(viewToken) {
  root.render(<SharedView token={viewToken}/>);
} else if (isKit) {
  // Component kit: typed URL only, no backend.
  window.addEventListener("hashchange", () => (location.hash === "#/kit") !== isKit && location.reload());
  void import("./ui/Kit").then(({ Kit }) => root.render(<StrictMode><Kit /></StrictMode>));
} else {
  getBackend();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
