import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { expect, afterEach } from "bun:test";

// Register the DOM before touching any @testing-library module: screen binds
// its queries to document.body at import time.
GlobalRegistrator.register({ url: "http://localhost:3000" });

// A clipboard every component test can rely on. happy-dom exposes
// `navigator.clipboard` as a getter on the prototype, and a file that replaced
// the whole global (BugReportDialog does) left a *non-writable* own property
// behind for the rest of the run — so a copy test's `navigator.clipboard.writeText
// = spy` could silently do nothing and die at the 1 s `waitFor`, depending on
// which file ran first. One writable, configurable stub makes the starting state
// the same for every file, whatever the order.
Object.defineProperty(navigator, "clipboard", {
  value: {
    writeText: async () => {},
    readText: async () => "",
  },
  writable: true,
  configurable: true,
});

const { cleanup } = await import("@testing-library/react");
const { toBeInTheDocument, toBeDisabled, toHaveValue } = await import("@testing-library/jest-dom/matchers");
expect.extend({ toBeInTheDocument, toBeDisabled, toHaveValue });
afterEach(cleanup);

