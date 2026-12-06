/**
 * Signup confirmation must return through /auth/callback (T-310).
 *
 * The PKCE link arrives carrying `?code=`, and only that route exchanges it for
 * a session — so signUp() has to name it explicitly. Without an emailRedirectTo
 * Supabase falls back to the project Site URL, the code is never exchanged, and
 * a confirmed account lands signed out.
 */
import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { clearPendingPasskey } from "@/lib/fewer/pendingPasskey";

const toast = mock((_arg?: unknown) => {});
mock.module("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
mock.module("@/hooks/use-profile", () => ({
  invalidateProfileCache: () => {},
  useProfile: () => ({ profile: null, loading: false }),
}));

const signUp = mock(async (_creds: { email: string; password: string; options?: { emailRedirectTo?: string } }) => ({
  data: { user: { id: "u1" }, session: null },
  error: null,
}));

const actualSupabase = await import("@/lib/supabase");
mock.module("@/lib/supabase", () => ({
  ...actualSupabase,
  getBrowserSupabase: () => ({
    auth: {
      signUp,
      signInWithOtp: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ error: null }),
      signInWithOAuth: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      passkey: {},
    },
  }),
}));

const { AuthDialog } = await import("@/components/fewer/AuthDialog");

function fillSignup(): void {
  fireEvent.change(screen.getByLabelText(/email/i, { selector: "input" }), { target: { value: "new@example.com" } });
  const password = screen.getByLabelText(/^password/i, { selector: "input" });
  fireEvent.change(password, { target: { value: "Str0ng!Pass" } });
  const confirm = screen.getByLabelText(/confirm/i, { selector: "input" });
  fireEvent.change(confirm, { target: { value: "Str0ng!Pass" } });
}

afterEach(() => {
  cleanup();
  signUp.mockClear();
  toast.mockClear();
  // submitSignup parks the passkey-onboarding intent (no session yet); leaving
  // it behind leaks into whichever suite runs next in this process.
  clearPendingPasskey();
});

describe("AuthDialog signup", () => {
  test("asks Supabase to confirm through /auth/callback", async () => {
    render(
      <TooltipProvider>
        <AuthDialog open onOpenChange={() => {}} initialMode="signup" />
      </TooltipProvider>,
    );
    fillSignup();
    fireEvent.submit(screen.getByLabelText(/email/i, { selector: "input" }).closest("form")!);

    await screen.findByRole("button", { name: /create account|sign up/i });
    await Promise.resolve();

    expect(signUp).toHaveBeenCalled();
    const call = signUp.mock.calls[0][0];
    expect(call.email).toBe("new@example.com");
    // The whole point: an explicit redirect, not the project Site URL.
    expect(call.options?.emailRedirectTo).toBe(`${window.location.origin}/auth/callback`);
  });
});