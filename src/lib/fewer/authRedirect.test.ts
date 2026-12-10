import { describe, expect, test } from "bun:test";
import { AUTH_CALLBACK_PATH, authCallbackForward, authErrorMessage } from "./authRedirect";

// T-321: Supabase falls back to the project Site URL when the requested
// redirect is not allowlisted, so the PKCE code can land on /app — a page that
// cannot exchange it. The app page forwards it to the route that can.

describe("authCallbackForward", () => {
  test("forwards a code that landed on a page other than the callback route", () => {
    expect(authCallbackForward({ code: "42727cd6-527a-40e9-9b0f-fb2ed9fa28bb" })).toBe(
      `${AUTH_CALLBACK_PATH}?code=42727cd6-527a-40e9-9b0f-fb2ed9fa28bb`,
    );
  });

  test("forwards a provider error with its description", () => {
    expect(
      authCallbackForward({ error: "access_denied", error_description: "User denied access" }),
    ).toBe(`${AUTH_CALLBACK_PATH}?error=access_denied&error_description=User+denied+access`);
  });

  test("nothing auth-related means no forward", () => {
    expect(authCallbackForward({})).toBeNull();
    expect(authCallbackForward({ code: undefined, view: "graph" })).toBeNull();
  });

  test("an empty code is not a code", () => {
    expect(authCallbackForward({ code: "" })).toBeNull();
  });

  test("Next hands a repeated param as an array — the first value wins", () => {
    expect(authCallbackForward({ code: ["first", "second"] })).toBe(`${AUTH_CALLBACK_PATH}?code=first`);
  });

  test("unrelated params are not carried into the callback", () => {
    expect(authCallbackForward({ code: "abc", ref: "invite-9" })).toBe(`${AUTH_CALLBACK_PATH}?code=abc`);
  });
});

describe("authErrorMessage", () => {
  test("reads the failure the callback route parked on the URL", () => {
    expect(authErrorMessage({ authError: "Email link is invalid or has expired" })).toBe(
      "Email link is invalid or has expired",
    );
  });

  test("blank or absent means nothing to report", () => {
    expect(authErrorMessage({})).toBeNull();
    expect(authErrorMessage({ authError: "   " })).toBeNull();
    expect(authErrorMessage({ authError: undefined })).toBeNull();
  });
});
