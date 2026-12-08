/**
 * Passkey onboarding after signup (T-304): the offer renders, "Not now"
 * dismisses it for good, a successful ceremony clears the parked intent, and a
 * dismissed prompt leaves the offer available for next time.
 */
import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { clearPendingPasskey, readPendingPasskey, writePendingPasskey } from "@/lib/fewer/pendingPasskey";

type ToastArg = { title?: string; description?: string };
const toast = mock((_arg?: ToastArg) => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const enc = new TextEncoder();
const credId = new Uint8Array([5, 6, 7, 8, 9, 10]);

function fakeCredential(prf?: Uint8Array): PublicKeyCredential {
  return {
    id: "dGVzdC1jcmVkZW50aWFs",
    rawId: credId.buffer as ArrayBuffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    getClientExtensionResults: () =>
      prf ? { prf: { enabled: true, results: { first: prf.buffer } } } : { prf: {} },
    response: {
      clientDataJSON: enc.encode("{}").buffer as ArrayBuffer,
      attestationObject: enc.encode("att").buffer as ArrayBuffer,
      getTransports: () => ["internal"],
    },
  } as unknown as PublicKeyCredential;
}

/** Browser Supabase client: the passkey namespace plus what useAuth reads. */
function authClient() {
  return {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      passkey: {
        startRegistration: async () => ({
          data: {
            challenge_id: "reg-1",
            options: {
              challenge: "AAEC",
              rp: { id: process.env.NEXT_PUBLIC_PASSKEY_RP_ID || "fewer.directory", name: "fewer" },
              user: { id: "dXNlcjE", name: "u1", displayName: "u1" },
              pubKeyCredParams: [],
            },
          },
          error: null,
        }),
        verifyRegistration: async () => ({ error: null }),
        startAuthentication: async () => ({ data: null, error: null }),
        verifyAuthentication: async () => ({ data: null, error: null }),
        list: async () => ({ data: [], error: null }),
      },
    },
  };
}

let supabaseClient: unknown = authClient();
const actualSupabase = await import("@/lib/supabase");
mock.module("@/lib/supabase", () => ({
  ...actualSupabase,
  getBrowserSupabase: () => supabaseClient,
}));

const { PasskeyOnboardingDialog } = await import("@/components/fewer/PasskeyOnboardingDialog");

function installCreate(create: () => Promise<PublicKeyCredential>): void {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { ...(globalThis.navigator as object), credentials: { create } },
  });
}

function renderDialog(onOpenChange: (open: boolean) => void) {
  return render(<PasskeyOnboardingDialog open onOpenChange={onOpenChange} />);
}

afterEach(() => {
  cleanup();
  clearPendingPasskey();
  toast.mockClear();
  supabaseClient = authClient();
});

describe("PasskeyOnboardingDialog", () => {
  test("offers the passkey with an add button and a dismissal", () => {
    installCreate(async () => fakeCredential());
    renderDialog(() => {});
    expect(screen.getByText(/sign in faster with a passkey/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /add passkey/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /not now/i })).toBeTruthy();
  });

  test("'Not now' closes the offer and clears the parked intent", () => {
    writePendingPasskey();
    let closed = false;
    renderDialog(() => (closed = true));
    fireEvent.click(screen.getByRole("button", { name: /not now/i }));
    expect(closed).toBe(true);
    expect(readPendingPasskey()).toBe(false);
  });

  test("a successful add closes the dialog, clears the intent and reports it", async () => {
    installCreate(async () => fakeCredential());
    writePendingPasskey();
    let closed = false;
    renderDialog(() => (closed = true));
    fireEvent.click(screen.getByRole("button", { name: /add passkey/i }));

    // No account key is unlocked here, so the passkey is a sign-in credential.
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const last = toast.mock.calls.at(-1)![0] as ToastArg;
    expect(last.title).toBe("Passkey added for sign-in");
    expect(last.description).toMatch(/signs you in only/i);
    expect(closed).toBe(true);
    expect(readPendingPasskey()).toBe(false);
  });

  test("a dismissed prompt keeps the dialog open and the offer available", async () => {
    installCreate(async () => {
      throw Object.assign(new Error("timed out"), { name: "NotAllowedError" });
    });
    writePendingPasskey();
    let closed = false;
    renderDialog(() => (closed = true));
    fireEvent.click(screen.getByRole("button", { name: /add passkey/i }));

    await waitFor(() => expect(toast).toHaveBeenCalled());
    const last = toast.mock.calls.at(-1)![0] as ToastArg;
    expect(last.title).toBe("Passkey prompt cancelled");
    expect(closed).toBe(false);
    // Not settled: the offer must reappear on the next load.
    expect(readPendingPasskey()).toBe(true);
  });
});