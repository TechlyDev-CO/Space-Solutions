import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SharedView } from "./job/ShareView";
import { App } from "./App";
import { getBackend } from "./backend";
import "./styles.css";
import "./studio.css";

const isKit = location.hash === "#/kit";
const root = createRoot(document.getElementById("root")!);

const params = new URLSearchParams(location.search);
const viewToken = params.get("view");
if(params.has("share")){
  void import("./access/SharedResource").then(({SharedResource})=>root.render(<SharedResource token={location.hash.slice(1)}/>));
  window.addEventListener("hashchange",()=>location.reload());
} else if (viewToken) {
  root.render(<SharedView token={viewToken} />);
} else if (params.has("guide") && !params.has("token") && !params.has("quote")) {
  void import("./guided/Planner").then(({ Planner }) => root.render(<StrictMode><Planner /></StrictMode>));
} else if (params.has("examples") && !params.has("token") && !params.has("quote")) {
  void import("./examples/Examples").then(({ Examples }) =>
    root.render(
      <StrictMode>
        <Examples />
      </StrictMode>,
    ),
  );
} else if (isKit) {
  // Component kit: typed URL only, no backend.
  window.addEventListener("hashchange", () => (location.hash === "#/kit") !== isKit && location.reload());
  void import("./ui/Kit").then(({ Kit }) =>
    root.render(
      <StrictMode>
        <Kit />
      </StrictMode>,
    ),
  );
} else {
  getBackend();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
