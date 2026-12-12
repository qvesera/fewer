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
const disableE2ee = mock(async () => {});

const actualKeys = await import("@/lib/fewer/e2eeKeys");
mock.module("@/lib/fewer/e2eeKeys", () => ({
  ...actualKeys,
  unlockE2ee,
  unlockWithRecoveryCode,
  rewrapAllGraphs,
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

const originalFetch = globalThis.fetch;

beforeEach(() => {
  unlockE2ee.mockClear();
  unlockWithRecoveryCode.mockClear();
  rewrapAllGraphs.mockClear();
  disableE2ee.mockClear();
  toast.mockClear();
  e2eeStatus = "unlocked";
  globalThis.fetch = (async () => Response.json({ passkeys: [] })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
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

// The warning is the price of the feature, so it has to be impossible to miss:
// bold, above the state-specific controls, and in the tense that matches the
// account right now (off → "once you turn this on").
describe("The encryption warning", () => {
  const boldText = (re: RegExp) => screen.getByText(re);

  test("says what the server can still read, and that a lost passphrase loses the graphs", () => {
    render(<E2eePanel />);
    const sealed = boldText(/your saved graphs are encrypted on this device before they are uploaded/i);
    expect(sealed.textContent).toContain("so the server can't read them.");
    expect(sealed.textContent).toContain("Only technical details like IDs and timestamps stay unencrypted.");
    expect(sealed.className).toContain("font-bold");

    const lost = boldText(/synced graphs can't be recovered/i);
    expect(lost.textContent).toContain("You enter this passphrase once on each new device.");
    expect(lost.textContent).toContain("Save it in your password manager");
    expect(lost.className).toContain("font-bold");

    // Both live in the one block, so a tight layout cannot drop half of it.
    const block = screen.getByTestId("e2ee-warning");
    expect(block.contains(sealed)).toBe(true);
    expect(block.contains(lost)).toBe(true);
  });

  test("uses the future tense while encryption is still off", () => {
    e2eeStatus = "disabled";
    render(<E2eePanel />);
    expect(boldText(/^Once you turn this on/i)).toBeTruthy();
    expect(screen.queryByText(/^Your saved graphs are encrypted on this device/i)).toBeNull();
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
});
