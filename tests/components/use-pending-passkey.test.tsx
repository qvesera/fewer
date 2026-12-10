import { describe, expect, mock, test } from "bun:test";
import { render } from "@testing-library/react";
import { clearPendingPasskey, writePendingPasskey } from "@/lib/fewer/pendingPasskey";

// Supabase env is absent in tests, so useAuth reports signed out. Mock it so
// the hook sees a user; spread the real module so nothing else it exports
// changes.
const actual = await import("@/hooks/use-auth");
mock.module("@/hooks/use-auth", () => ({
  ...actual,
  useAuth: () => ({ user: { id: "u1", email: "u1@example.com" } }),
}));
const { usePendingPasskey } = await import("@/hooks/use-pending-passkey");

function Harness({ setOpen }: { setOpen: (open: boolean) => void }) {
  usePendingPasskey({ setOpen });
  return null;
}

describe("usePendingPasskey", () => {
  test("does not open when there is no parked intent", () => {
    clearPendingPasskey();
    let opened = false;
    render(<Harness setOpen={() => (opened = true)} />);
    expect(opened).toBe(false);
  });

  test("opens the dialog on the first signed-in render when an intent is parked", () => {
    writePendingPasskey();
    let opened = false;
    render(<Harness setOpen={() => (opened = true)} />);
    expect(opened).toBe(true);
    clearPendingPasskey();
  });

  test("does not fire twice within one page load", () => {
    writePendingPasskey();
    let count = 0;
    const App = () => {
      usePendingPasskey({ setOpen: () => (count += 1) });
      return null;
    };
    const { rerender } = render(<App />);
    expect(count).toBe(1);
    rerender(<App />);
    expect(count).toBe(1);
    clearPendingPasskey();
  });

  test("offers again on the next load if the dialog never settled", () => {
    writePendingPasskey();
    let count = 0;
    const App = () => {
      usePendingPasskey({ setOpen: () => (count += 1) });
      return null;
    };
    render(<App />);
    expect(count).toBe(1);
    render(<App />);
    expect(count).toBe(2);
    clearPendingPasskey();
  });
});