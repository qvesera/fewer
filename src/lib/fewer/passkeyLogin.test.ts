import { test, expect, afterEach } from "bun:test";
import { PASSKEY_RP_ID } from "./features";
import {
  b64u,
  deserializeCreationOptions,
  deserializeRequestOptions,
  listPasskeys,
  loginWithPasskey,
  passkeyAuthOf,
  registerLoginPasskey,
  removePasskey,
  rpIdProblem,
  serializeCredential,
  withPrfExtension,
  type CreationOptionsJson,
  type PasskeyAuth,
  type RequestOptionsJson,
} from "./passkeyLogin";

const salt = new Uint8Array(32).fill(9);

type WithPrf = { prf: { eval: { first: Uint8Array } } };

function prfOf(extensions: unknown): WithPrf {
  return extensions as WithPrf;
}

test("withPrfExtension adds the PRF eval salt without mutating the input", () => {
  const options = { challenge: "abc", rpId: "fewer.directory", extensions: { uvm: true } };
  const out = withPrfExtension(options, salt);

  expect(prfOf(out.extensions).prf.eval.first).toBe(salt);
  // Existing extension inputs survive.
  expect((out.extensions as { uvm?: boolean }).uvm).toBe(true);
  // The server's options are untouched: Supabase owns that object.
  expect(options).toEqual({ challenge: "abc", rpId: "fewer.directory", extensions: { uvm: true } });
});

test("withPrfExtension keeps the rest of the options identical", () => {
  const options = { challenge: "abc", rpId: "fewer.directory", allowCredentials: [] as unknown[] };
  const out = withPrfExtension(options, salt);
  expect(out.challenge).toBe("abc");
  expect(out.rpId).toBe("fewer.directory");
  expect(out.allowCredentials).toEqual([]);
});

test("withPrfExtension works when the server sent no extensions at all", () => {
  const out = withPrfExtension({ challenge: "abc" }, salt);
  expect(prfOf(out.extensions).prf.eval.first).toBe(salt);
});

test("rpIdProblem accepts a matching relying-party id", () => {
  expect(rpIdProblem("fewer.directory", "fewer.directory")).toBeNull();
});

test("rpIdProblem flags a mismatch, because passkeys cannot cross RP ids", () => {
  const problem = rpIdProblem("rzzbhboedvezamqjjuoe.supabase.co", "fewer.directory");
  expect(problem).toContain("mismatch");
  expect(problem).toContain("fewer.directory");
});

test("rpIdProblem flags a missing relying-party id", () => {
  expect(rpIdProblem(undefined, "fewer.directory")).toContain("no relying-party id");
});

// ── JSON ↔ binary conversion ───────────────────────────────────────────────

const challenge = new Uint8Array([1, 2, 3, 4, 250, 251, 252, 253]);
const userId = new Uint8Array([9, 8, 7, 6]);
const credId = new Uint8Array([5, 6, 7, 8, 9, 10]);

const creationJson: CreationOptionsJson = {
  challenge: b64u(challenge),
  // The configured RP id, never a literal: the guard compares against it, so a
  // hardcoded domain makes these tests pass or fail on the developer's .env.
  rp: { id: PASSKEY_RP_ID, name: "fewer" },
  user: { id: b64u(userId), name: "a@b.c", displayName: "a@b.c" },
  pubKeyCredParams: [{ type: "public-key", alg: -7 }],
  timeout: 60_000,
  authenticatorSelection: { residentKey: "preferred" },
  excludeCredentials: [{ id: b64u(credId), type: "public-key" }],
};

test("creation options decode challenge, user id and excluded ids to bytes", () => {
  const out = deserializeCreationOptions(creationJson);
  expect(Array.from(new Uint8Array(out.challenge as ArrayBuffer))).toEqual(Array.from(challenge));
  expect(Array.from(new Uint8Array(out.user.id as ArrayBuffer))).toEqual(Array.from(userId));
  expect(out.rp.id).toBe(PASSKEY_RP_ID);
  expect(out.timeout).toBe(60_000);
  // Everything the browser needs to honour the server's choice survives.
  expect(out.pubKeyCredParams).toEqual([{ type: "public-key", alg: -7 }]);
  expect(Array.from(new Uint8Array(out.excludeCredentials![0].id as ArrayBuffer))).toEqual(
    Array.from(credId),
  );
});

test("request options decode the allowed credential ids and keep rpId", () => {
  const out = deserializeRequestOptions({
    challenge: b64u(challenge),
    rpId: "fewer.directory",
    allowCredentials: [{ id: b64u(credId), type: "public-key", transports: ["internal"] }],
    userVerification: "preferred",
  });
  expect(out.rpId).toBe("fewer.directory");
  expect(Array.from(new Uint8Array(out.allowCredentials![0].id as ArrayBuffer))).toEqual(
    Array.from(credId),
  );
  expect(out.allowCredentials![0].transports).toEqual(["internal"]);
});

// ── Enrolment and sign-in, driven by a fake Supabase + fake browser ────────

type Restore = () => void;

/** Replace `navigator.credentials` for one test, then put it back. */
function fakeCredentials(impl: {
  create?: (options: CredentialCreationOptions) => Promise<PublicKeyCredential | null>;
  get?: (options: CredentialRequestOptions) => Promise<PublicKeyCredential | null>;
}): Restore {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const base = (original?.value as Navigator | undefined) ?? ({} as Navigator);
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: { ...base, credentials: impl },
  });
  return () => {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, "navigator");
  };
}

const restores: Restore[] = [];
afterEach(() => {
  while (restores.length) restores.pop()!();
});

const prfBytes = new Uint8Array(32).fill(3);
const enc = new TextEncoder();

/** A registration credential carrying an optional create-time PRF output. */
function attestation(prf?: Uint8Array): PublicKeyCredential {
  return {
    id: b64u(credId),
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

function authClient(overrides: Partial<PasskeyAuth> = {}): PasskeyAuth {
  return {
    startRegistration: async () => ({
      data: { challenge_id: "reg-1", options: creationJson },
      error: null,
    }),
    verifyRegistration: async () => ({ error: null }),
    startAuthentication: async () => ({
      data: {
        challenge_id: "auth-1",
        options: { challenge: b64u(challenge), rpId: PASSKEY_RP_ID, allowCredentials: [] },
      },
      error: null,
    }),
    verifyAuthentication: async () => ({
      data: { session: { access_token: "t" }, user: {} },
      error: null,
    }),
    ...overrides,
  };
}
test("enrolment asks for user verification and PRF, then verifies the credential", async () => {
  let seen: PublicKeyCredentialCreationOptions | undefined;
  let verified: { challengeId: string; credential: { rawId: string } } | undefined;
  restores.push(
    fakeCredentials({
      create: async (options) => {
        seen = options.publicKey!;
        return attestation(prfBytes);
      },
    }),
  );

  const outcome = await registerLoginPasskey(
    authClient({
      verifyRegistration: async (params) => {
        verified = params as typeof verified;
        return { error: null };
      },
    }),
    new Uint8Array(32).fill(9),
  );

  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  // One credential for both jobs: the id is returned, the PRF seals the key.
  expect(outcome.credentialId).toBe(b64u(credId));
  expect(Array.from(outcome.prfSecret!)).toEqual(Array.from(prfBytes));
  // PRF is gated on UV, at the same level the unlock path asks for.
  expect(seen!.authenticatorSelection!.userVerification).toBe("required");
  const ext = seen!.extensions as { prf: { eval: { first: Uint8Array } } };
  expect(ext.prf.eval.first.length).toBe(32);
  // The server sees base64url, never raw bytes.
  expect(verified!.challengeId).toBe("reg-1");
  expect(verified!.credential.rawId).toBe(b64u(credId));
});

test("a relying-party mismatch refuses before the browser is touched", async () => {
  let created = false;
  restores.push(
    fakeCredentials({
      create: async () => {
        created = true;
        return attestation();
      },
    }),
  );
  const outcome = await registerLoginPasskey(
    authClient({
      startRegistration: async () => ({
        data: {
          challenge_id: "reg-1",
          options: { ...creationJson, rp: { id: "someone-else.example", name: "x" } },
        },
        error: null,
      }),
    }),
    new Uint8Array(32).fill(9),
  );

  expect(outcome.ok).toBe(false);
  if (outcome.ok) return;
  expect(outcome.message).toContain("mismatch");
  // No credential may be minted against the wrong scope.
  expect(created).toBe(false);
});

test("a passkey without PRF still signs in, so enrolment is not a failure", async () => {
  restores.push(fakeCredentials({ create: async () => attestation(), get: async () => null }));
  const outcome = await registerLoginPasskey(authClient(), new Uint8Array(32).fill(9));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.prfSecret).toBeNull();
});

test("sign-in returns the session and the PRF secret from the same gesture", async () => {
  restores.push(
    fakeCredentials({
      get: async () =>
        ({
          id: b64u(credId),
          rawId: credId.buffer as ArrayBuffer,
          type: "public-key",
          getClientExtensionResults: () => ({ prf: { results: { first: prfBytes.buffer } } }),
          response: {
            clientDataJSON: enc.encode("{}").buffer as ArrayBuffer,
            authenticatorData: enc.encode("ad").buffer as ArrayBuffer,
            signature: enc.encode("sig").buffer as ArrayBuffer,
            userHandle: null,
          },
        }) as unknown as PublicKeyCredential,
    }),
  );

  const outcome = await loginWithPasskey(authClient(), new Uint8Array(32).fill(9));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.session).not.toBeNull();
  expect(Array.from(outcome.prfSecret!)).toEqual(Array.from(prfBytes));
});

test("a dismissed prompt is reported as cancelled, not as a failure", async () => {
  restores.push(fakeCredentials({ get: async () => null }));
  const outcome = await loginWithPasskey(authClient(), new Uint8Array(32).fill(9));
  expect(outcome.ok).toBe(false);
  if (outcome.ok) return;
  expect(outcome.reason).toBe("cancelled");
});

test("serializeCredential emits base64url for both credential kinds", () => {
  const reg = serializeCredential(attestation()) as {
    rawId: string;
    response: { clientDataJSON: string; attestationObject: string };
  };
  expect(reg.rawId).toBe(b64u(credId));
  expect(reg.response.clientDataJSON).toBe(b64u(enc.encode("{}")));

  const assertion = serializeCredential({
    id: b64u(credId),
    rawId: credId.buffer as ArrayBuffer,
    type: "public-key",
    getClientExtensionResults: () => ({}),
    response: {
      clientDataJSON: enc.encode("{}").buffer as ArrayBuffer,
      authenticatorData: enc.encode("ad").buffer as ArrayBuffer,
      signature: enc.encode("sig").buffer as ArrayBuffer,
      userHandle: null,
    },
  } as unknown as PublicKeyCredential) as {
    response: { clientDataJSON: string; signature: string; userHandle?: string };
  };
  expect(assertion.response.signature).toBe(b64u(enc.encode("sig")));
  expect(assertion.response.userHandle).toBeUndefined();
});

test("a credential the server does not know is 'not-registered', not a shrug", async () => {
  const enc2 = new TextEncoder();
  restores.push(
    fakeCredentials({
      get: async () =>
        ({
          id: b64u(credId),
          rawId: credId.buffer as ArrayBuffer,
          type: "public-key",
          getClientExtensionResults: () => ({}),
          response: {
            clientDataJSON: enc2.encode("{}").buffer as ArrayBuffer,
            authenticatorData: enc2.encode("ad").buffer as ArrayBuffer,
            signature: enc2.encode("sig").buffer as ArrayBuffer,
            userHandle: null,
          },
        }) as unknown as PublicKeyCredential,
    }),
  );

  const outcome = await loginWithPasskey(
    authClient({
      verifyAuthentication: async () => ({ data: null, error: new Error("Credential not found") }),
    }),
    new Uint8Array(32).fill(9),
  );

  expect(outcome.ok).toBe(false);
  if (outcome.ok) return;
  // A 400 from verify means re-enrol, not "try again".
  expect(outcome.reason).toBe("not-registered");
});

// ── Where the passkey API actually lives ───────────────────────────────────

test("passkeyAuthOf reads auth.passkey, because auth.startAuthentication is undefined", () => {
  // The bug this pins: `auth.startAuthentication()` is undefined in
  // supabase-js 2.118 — the API is namespaced. Calling the missing property
  // throws synchronously, so sign-in failed with no network request at all.
  const passkey = {
    startRegistration: async () => ({ data: null, error: null }),
    verifyRegistration: async () => ({ error: null }),
    startAuthentication: async () => ({ data: null, error: null }),
    verifyAuthentication: async () => ({ data: null, error: null }),
  };
  const client = { auth: { passkey } };
  expect(passkeyAuthOf(client)).toBe(passkey);

  // A client without the namespace is reported, never thrown from.
  expect(passkeyAuthOf({ auth: {} })).toBeNull();
  expect(passkeyAuthOf({ auth: { passkey: {} } })).toBeNull();
  expect(passkeyAuthOf({ auth: null })).toBeNull();
});

test("a manager that says it cannot derive a key is reported as such", async () => {
  // It answered the assertion (so nobody dismissed anything) — the response
  // simply carries no PRF, which is what "this authenticator cannot" means.
  const answered = {
    id: b64u(credId),
    rawId: credId.buffer as ArrayBuffer,
    type: "public-key",
    getClientExtensionResults: () => ({ prf: {} }),
  } as unknown as PublicKeyCredential;
  restores.push(fakeCredentials({ create: async () => attestation(), get: async () => answered }));
  const outcome = await registerLoginPasskey(authClient(), new Uint8Array(32).fill(9));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.prfSecret).toBeNull();
  // attestation() without a PRF reports { prf: {} } — no claim, no dismissal.
  expect(outcome.prfSupported).toBeUndefined();
  expect(outcome.prfDismissed).toBe(false);
});

test("dismissing the PRF prompt is not reported as incapability", async () => {
  restores.push(
    fakeCredentials({
      create: async () => attestation(),
      get: async () => {
        throw Object.assign(new Error("The operation either timed out or was not allowed."), {
          name: "NotAllowedError",
        });
      },
    }),
  );
  const outcome = await registerLoginPasskey(authClient(), new Uint8Array(32).fill(9));
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.prfSecret).toBeNull();
  expect(outcome.prfDismissed).toBe(true);
});

test("listPasskeys reports what the API returns and degrades quietly", async () => {
  const listed = await listPasskeys(
    authClient({
      list: async () => ({
        data: [{ id: "p1", friendly_name: "  Bitwarden  ", created_at: "2026-12-05" }],
        error: null,
      }),
    }),
  );
  expect(listed).toHaveLength(1);
  expect(listed[0].name).toBe("Bitwarden");

  // Wrong shape, an error, or a client without list() must not break the panel.
  const failing = authClient({ list: async () => ({ data: null, error: new Error("nope") }) });
  expect(await listPasskeys(failing)).toEqual([]);
  expect(await listPasskeys(authClient())).toEqual([]);
});

test("removePasskey reports success and never throws", async () => {
  let asked = "";
  const ok = await removePasskey(
    authClient({
      delete: async ({ passkeyId }) => {
        asked = passkeyId;
        return { error: null };
      },
    }),
    "p1",
  );
  expect(ok).toBe(true);
  expect(asked).toBe("p1");

  expect(await removePasskey(authClient(), "p1")).toBe(false);
  expect(
    await removePasskey(authClient({ delete: async () => ({ error: new Error("nope") }) }), "p1"),
  ).toBe(false);
});
