/**
 * Turning encryption off is irreversible (every graph is decrypted, every
 * passkey blob revoked), so it takes a confirmation dialog plus a real
 * re-authentication: the typed passphrase or recovery code has to unwrap the
 * account key before anything happens.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = mock((_arg?: unknown) => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
// Mutable so one test can render the panel with encryption still off; the
// factory closes over it, so the value is read at render time.
let e2eeStatus: "unlocked" | "locked" | "disabled" | "unknown" = "unlocked";
mock.module("@/hooks/use-e2ee", () => ({
  useE2ee: () => ({ status: e2eeStatus, remembered: false, userId: "u1" }),
}));

const unlockE2ee = mock(async (_pass: string) => false);
const unlockWithRecoveryCode = mock(async (_code: string) => false);
const rewrapAllGraphs = mock(async (_mode: "seal" | "open") => ({ ok: 0, failed: 0 }));
const decryptAllVersions = mock(async () => ({ ok: 0, failed: 0 }));
const disableE2ee = mock(async () => {});

const actualKeys = await import("@/lib/fewer/e2eeKeys");
mock.module("@/lib/fewer/e2eeKeys", () => ({
  ...actualKeys,
  unlockE2ee,
  unlockWithRecoveryCode,
  rewrapAllGraphs,
  decryptAllVersions,
  disableE2ee,
}));

const actualSupabase = await import("@/lib/supabase");
mock.module("@/lib/supabase", () => ({
  ...actualSupabase,
  getBrowserSupabase: () => ({
    auth: { passkey: { list: async () => ({ data: [], error: null }) } },
  }),
}));

const { E2eePanel } = await import("@/components/fewer/E2eePanel");
const { E2eeUnlockDialog } = await import("@/components/fewer/E2eeUnlockDialog");
const { SavedGraphsPanel } = await import("@/components/fewer/SavedGraphsPanel");
const { useGraphStore } = await import("@/store/graphStore");

const originalFetch = globalThis.fetch;

beforeEach(() => {
  unlockE2ee.mockClear();
  unlockWithRecoveryCode.mockClear();
  rewrapAllGraphs.mockClear();
  decryptAllVersions.mockClear();
  disableE2ee.mockClear();
  toast.mockClear();
  e2eeStatus = "unlocked";
  globalThis.fetch = (async () => Response.json({ passkeys: [] })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  e2eeStatus = "unlocked";
  globalThis.fetch = originalFetch;
});

async function openDisableDialog() {
  render(<E2eePanel />);
  fireEvent.click(screen.getByRole("button", { name: /turn off encryption/i }));
  await waitFor(() => expect(screen.getByRole("alertdialog")).toBeTruthy());
  return screen.getByRole("alertdialog");
}

function confirmButton(dialog: HTMLElement): HTMLButtonElement {
  return within(dialog).getAllByRole("button", { name: /turn off encryption/i }).at(-1) as HTMLButtonElement;
}

// Two forms, one rule: the full block while the decision is still open (off),
// and two one-line claims + a disclosure once encryption is on, the facts stay
// visible, the state's actual job stays on top.
describe("The encryption warning", () => {
  test("an encrypted account gets two bold one-liners with the detail behind a closed disclosure", () => {
    render(<E2eePanel />);
    const strip = screen.getByTestId("e2ee-limits");

    const sealed = within(strip).getByText("Sealed on your device");
    expect(sealed.tagName).toBe("STRONG");
    expect(sealed.className).toContain("font-bold");
    expect(within(strip).getByText(/the server can't read your graphs\. Names, IDs and timestamps stay visible\./)).toBeTruthy();

    const reset = within(strip).getByText("No reset");
    expect(reset.tagName).toBe("STRONG");
    expect(reset.className).toContain("font-bold");
    expect(within(strip).getByText(/lose the passphrase and every device, and the synced graphs are gone\./)).toBeTruthy();

    // The paragraphs are still there: collapsed, one click away, not deleted.
    const details = strip.querySelector("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Only technical details like IDs and timestamps stay unencrypted.");
    expect(details.textContent).toContain("You enter this passphrase once on each new device.");
    expect(details.textContent).toContain("synced graphs can't be recovered");
    expect(details.querySelector("a")?.getAttribute("href")).toBe("/docs/encryption#what-is-protected");
  });

  test("while encryption is off the full block is shown, in the future tense", () => {
    e2eeStatus = "disabled";
    render(<E2eePanel />);
    const block = screen.getByTestId("e2ee-warning");
    expect(block.textContent).toContain("Once you turn this on");
    expect(block.textContent).toContain("synced graphs can't be recovered");
    expect(block.querySelectorAll("p.font-bold")).toHaveLength(2);
    expect(screen.queryByTestId("e2ee-limits")).toBeNull();
  });
});

// The locked state has one job: get back in. The old card opened with a bold
// wall and a paragraph restating "Locked".
describe("Locked state", () => {
  test("the unlock action comes before the limits, and the duplicate sentence is gone", () => {
    e2eeStatus = "locked";
    render(<E2eePanel />);

    expect(screen.getByRole("button", { name: /^unlock$/i })).toBeTruthy();
    const html = screen.getByTestId("e2ee-panel").innerHTML;
    expect(html.indexOf(">Unlock<")).toBeLessThan(html.indexOf("Sealed on your device"));
    expect(screen.queryByText(/This account is encrypted and locked on this device/i)).toBeNull();
  });

  test("no unlockable passkey is one line, not the PRF paragraph", () => {
    e2eeStatus = "locked";
    render(<E2eePanel />);
    const note = screen.getByText(/add a passkey in Account → Passkeys/i);
    expect(note.className).toContain("text-2xs");
    expect(screen.queryByText(/WebAuthn PRF/i)).toBeNull();
  });
});


describe("Turning encryption off", () => {
  test("asks first, and does nothing until it is confirmed", async () => {
    const dialog = await openDisableDialog();
    // The warning names what is lost, and the action waits for a secret.
    expect(within(dialog).getByText(/passkey that unlocks them is revoked/i)).toBeTruthy();
    expect(confirmButton(dialog).disabled).toBe(true);
    expect(disableE2ee).not.toHaveBeenCalled();
    expect(rewrapAllGraphs).not.toHaveBeenCalled();
  });

  test("a wrong passphrase keeps encryption on", async () => {
    const dialog = await openDisableDialog();
    fireEvent.change(within(dialog).getByLabelText(/passphrase or recovery code/i), {
      target: { value: "not-my-passphrase" },
    });
    fireEvent.click(confirmButton(dialog));

    await waitFor(() => expect(unlockE2ee).toHaveBeenCalledWith("not-my-passphrase"));
    await waitFor(() =>
      expect(within(dialog).getByText(/not this account's passphrase or recovery code/i)).toBeTruthy(),
    );
    // Nothing irreversible happened.
    expect(rewrapAllGraphs).not.toHaveBeenCalled();
    expect(disableE2ee).not.toHaveBeenCalled();
  });

  test("a verified passphrase decrypts every graph and then turns it off", async () => {
    unlockE2ee.mockImplementation(async (pass: string) => pass === "Str0ng!Pass");
    const dialog = await openDisableDialog();
    fireEvent.change(within(dialog).getByLabelText(/passphrase or recovery code/i), {
      target: { value: "Str0ng!Pass" },
    });
    fireEvent.click(confirmButton(dialog));

    await waitFor(() => expect(disableE2ee).toHaveBeenCalled());
    expect(rewrapAllGraphs).toHaveBeenCalledWith("open");
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Encryption off" })),
    );
  });

  test("a recovery code is accepted in place of the passphrase", async () => {
    unlockWithRecoveryCode.mockImplementation(async (code: string) => code === "AAAA-BBBB");
    const dialog = await openDisableDialog();
    fireEvent.change(within(dialog).getByLabelText(/passphrase or recovery code/i), {
      target: { value: "AAAA-BBBB" },
    });
    fireEvent.click(confirmButton(dialog));

    await waitFor(() => expect(disableE2ee).toHaveBeenCalled());
    expect(rewrapAllGraphs).toHaveBeenCalledWith("open");
  });

  test("version history is decrypted before the key is dropped, and unreadable snapshots are reported", async () => {
    const order: string[] = [];
    unlockE2ee.mockImplementation(async (pass: string) => {
      if (pass !== "Str0ng!Pass") return false;
      order.push("unlock");
      return true;
    });
    rewrapAllGraphs.mockImplementation(async () => {
      order.push("graphs");
      return { ok: 1, failed: 0 };
    });
    decryptAllVersions.mockImplementation(async () => {
      order.push("versions");
      return { ok: 2, failed: 1 };
    });
    disableE2ee.mockImplementation(async () => {
      order.push("disable");
    });
    const dialog = await openDisableDialog();
    fireEvent.change(within(dialog).getByLabelText(/passphrase or recovery code/i), {
      target: { value: "Str0ng!Pass" },
    });
    fireEvent.click(confirmButton(dialog));

    await waitFor(() => expect(disableE2ee).toHaveBeenCalled());
    expect(order).toEqual(["unlock", "graphs", "versions", "disable"]);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Encryption off",
          description: expect.stringContaining("1 older snapshot could not be decrypted"),
        }),
      ),
    );
  });
});

describe("Unlocking from Saved Graphs", () => {
  test("a correct passphrase unlocks, toasts and closes the dialog", async () => {
    unlockE2ee.mockImplementation(async (pass: string) => pass === "Str0ng!Pass");
    const onOpenChange = mock((_open: boolean) => {});
    render(<E2eeUnlockDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: "Str0ng!Pass" } });
    fireEvent.click(screen.getByRole("button", { name: /^Unlock$/ }));

    await waitFor(() => expect(unlockE2ee).toHaveBeenCalledWith("Str0ng!Pass"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Unlocked" }));
  });

  test("a wrong passphrase reports it and leaves the dialog open", async () => {
    unlockE2ee.mockImplementation(async () => false);
    const onOpenChange = mock((_open: boolean) => {});
    render(<E2eeUnlockDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText("Passphrase"), { target: { value: "wrong-passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /^Unlock$/ }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Wrong passphrase" })),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  test("the recovery code path uses the recovery unlock", async () => {
    unlockWithRecoveryCode.mockImplementation(async (code: string) => code === "AAAA-BBBB");
    const onOpenChange = mock((_open: boolean) => {});
    render(<E2eeUnlockDialog open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
    fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: "AAAA-BBBB" } });
    fireEvent.click(screen.getByRole("button", { name: /Unlock with code/ }));

    await waitFor(() => expect(unlockWithRecoveryCode).toHaveBeenCalledWith("AAAA-BBBB"));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  test("Saved Graphs shows one Unlock button while locked and opens the dialog", async () => {
    e2eeStatus = "locked";
    useGraphStore.setState({ tier: "free" });
    render(<SavedGraphsPanel onRequireAuth={() => {}} />);
    const unlock = await screen.findByRole("button", { name: /Unlock saved graphs/ });
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
    fireEvent.click(unlock);
    await waitFor(() => expect(screen.getByLabelText("Passphrase")).toBeTruthy());
  });
});
