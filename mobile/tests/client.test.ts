import { describe, expect, it } from "bun:test";
import {
  Client,
  validatePage,
  endpoints,
  ServiceError,
  type Session,
} from "../src/client";
import type { HistoryPage } from "../../web/src/data.ts";

const config = endpoints("unit-only");
const page: HistoryPage = {
  viewer: "fiona",
  profile: "fiona",
  profiles: ["scooby", "vincent", "jackie", "fiona"],
  pets: { scooby: "Scooby" },
  images: [],
  records: [],
};
const restored = { viewer: "fiona", refresh: "old-token" };
const tokens = {
  AuthenticationResult: {
    AccessToken: "short-lived",
    RefreshToken: "rotated",
    ExpiresIn: 900,
  },
};
const result = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
type Call = {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  credentials?: string;
};
function setup(...responses: Response[]) {
  const calls: Call[] = [];
  const stored: Array<Session | null> = [];
  const transport = async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: new Headers(init.headers),
      credentials: init.credentials,
      body: JSON.parse(String(init.body || "{}")),
    });
    const r = responses.shift();
    if (!r) throw new Error("offline");
    return r;
  };
  const client = new Client(
    config,
    {
      write: async (s) => {
        stored.push(s);
      },
    },
    transport as unknown as typeof fetch,
  );
  return { client, calls, stored };
}
describe("email access", () => {
  it("uses Cognito email OTP and normalizes the address", async () => {
    const { client, calls } = setup(
      result({ Session: "abc", ChallengeName: "EMAIL_OTP" }),
    );
    expect(await client.start(" Test@Example.org ")).toBe("abc");
    expect(calls[0].body).toEqual({
      ClientId: "unit-only",
      AuthFlow: "USER_AUTH",
      AuthParameters: {
        USERNAME: "test@example.org",
        PREFERRED_CHALLENGE: "EMAIL_OTP",
      },
    });
    expect(calls[0].headers.get("X-Amz-Target")).toEndWith(".InitiateAuth");
    expect(calls[0].credentials).toBe("omit");
  });
  it("fails closed when configuration is absent", async () => {
    const client = new Client(endpoints(""), { write: async () => {} });
    await expect(client.start("a@example.org")).rejects.toThrow(
      "configuration",
    );
  });
  it("declines a password challenge", async () => {
    const { client } = setup(
      result({ ChallengeName: "PASSWORD", Session: "abc" }),
    );
    await expect(client.start("a@example.org")).rejects.toThrow("invited");
  });
  it("never persists a code or access token", async () => {
    const { client, calls, stored } = setup(result(tokens), result(page));
    expect(
      await client.verify(" Test@Example.org ", " 123456 ", "xyz"),
    ).toEqual(page);
    expect(calls[0].body).toMatchObject({
      ChallengeResponses: {
        EMAIL_OTP_CODE: "123456",
        USERNAME: "test@example.org",
      },
      Session: "xyz",
    });
    expect(calls[1].url).toBe(config.api + "/me?format=history&pets=1");
    expect(calls[1].headers.get("Authorization")).toBe("Bearer short-lived");
    expect(stored).toEqual([{ viewer: "fiona", refresh: "rotated" }]);
  });
  it("rejects an unapproved pool member before storing any credentials", async () => {
    const { client, stored } = setup(
      result(tokens),
      result({ message: "Private history." }, 403),
    );
    await expect(
      client.verify("a@example.org", "123456", "xyz"),
    ).rejects.toMatchObject({ status: 403 });
    expect(stored).toEqual([]);
  });
  it("handles a malformed token response", async () => {
    const { client, calls, stored } = setup(
      result({ AuthenticationResult: {} }),
    );
    await expect(
      client.verify("a@example.org", "bad", "xyz"),
    ).rejects.toMatchObject({ status: 502 });
    expect(calls).toHaveLength(1);
    expect(stored).toBeEmpty();
  });
  it("sanitizes Cognito code failures", async () => {
    const { client } = setup(
      result(
        { __type: "CodeMismatchException", message: "internal details" },
        400,
      ),
    );
    await expect(client.verify("a@example.org", "bad", "xyz")).rejects.toThrow(
      "Check the code",
    );
  });
  it("recognizes throttling and temporary failures", async () => {
    const { client } = setup(
      result({ __type: "aws#LimitExceededException" }, 400),
      result(null, 503),
    );
    await expect(client.start("a@example.org")).rejects.toMatchObject({
      status: 429,
    });
    await expect(client.start("a@example.org")).rejects.toMatchObject({
      status: 503,
    });
    await expect(client.start("a@example.org")).rejects.toMatchObject({
      status: 0,
    });
  });
});
describe("rotating sessions", () => {
  it("rejects an unauthenticated history request without touching the API", async () => {
    const { client, calls } = setup();
    await expect(client.history()).rejects.toThrow(ServiceError);
    expect(calls).toBeEmpty();
  });
  it("shares one refresh operation across concurrent requests", async () => {
    const { client, calls, stored } = setup(
      result(tokens),
      result(page),
      result(page),
    );
    client.restore(restored);
    await Promise.all([client.history(), client.history()]);
    expect(calls).toHaveLength(3);
    expect(calls[0].body).toEqual({
      RefreshToken: "old-token",
      ClientId: config.clientId,
    });
    expect(calls[0].headers.get("X-Amz-Target")).toEndWith(
      ".GetTokensFromRefreshToken",
    );
    expect(calls[2].headers.get("Authorization")).toBe("Bearer short-lived");
    expect(stored).toEqual([{ viewer: "fiona", refresh: "rotated" }]);
  });
  it("retries a 401 once with the rotated refresh token", async () => {
    const { client, calls } = setup(
      result(tokens),
      result({}, 401),
      result(tokens),
      result({}, 401),
    );
    client.restore(restored);
    await expect(client.history()).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(4);
    expect(calls[2].body.RefreshToken).toBe("rotated");
  });
  it("does not keep retrying revoked sessions", async () => {
    const { client, calls } = setup(
      result({ __type: "NotAuthorizedException" }, 400),
    );
    client.restore(restored);
    await expect(client.history()).rejects.toMatchObject({ status: 401 });
    expect(calls.length).toBe(1);
  });
  it("revokes the latest credential on sign-out", async () => {
    const { client, calls, stored } = setup(
      result(tokens),
      result(page),
      result({}),
    );
    client.restore(restored);
    await client.history();
    await client.clear(true);
    expect(stored.at(-1)).toBeNull();
    expect(calls.at(-1)?.body.Token).toBe("rotated");
    await expect(client.history()).rejects.toMatchObject({ status: 401 });
  });
  it("clearing during an in-flight refresh cannot resurrect the session", async () => {
    const { client, stored } = setup(result(tokens), result(page));
    client.restore(restored);
    const opening = client.history();
    const clearing = client.clear();
    await expect(opening).rejects.toMatchObject({ status: 401 });
    await clearing;
    expect(stored.at(-1)).toBeNull();
  });
});
describe("history boundary", () => {
  it("accepts custom pets from the authorized roster", () => {
    const extra = {
      ...page,
      profile: "pet-2",
      profiles: [...page.profiles, "pet-2"],
      pets: { ...page.pets, "pet-2": "Waffles" },
    };
    expect(validatePage(extra, "pet-2", "fiona")).toEqual(extra);
  });
  it("rejects the wrong profile or account", () => {
    for (const p of [
      { ...page, viewer: "scooby" },
      { ...page, profile: "scooby" },
      { ...page, profiles: [] },
      { ...page, pets: {} },
    ])
      expect(() => validatePage(p, "me")).toThrow(ServiceError);
    expect(() => validatePage(page, "fiona", "jackie")).toThrow(ServiceError);
  });
  it("preserves the original request on save and propagates conflicts", async () => {
    const row = {
      id: "server-id",
      at: "2025-01-01T00:00:00.000Z",
      weight: "15.2",
      note: "",
      version: 1,
      deleted: false,
    };
    const change = { action: "add" as const, weight: "15.2", requestId: "a" };
    const { client, calls } = setup(
      result(tokens),
      result({ record: row }),
      result({ message: "Newer record" }, 409),
    );
    client.restore(restored);
    expect(await client.save("scooby", change)).toEqual(row);
    expect(calls[1].body).toEqual(change);
    await expect(client.save("scooby", change)).rejects.toMatchObject({
      status: 409,
    });
  });
  it("requires confirmation before removing any queued write", async () => {
    const { client } = setup(result(tokens), result({ record: {} }));
    client.restore(restored);
    await expect(
      client.save("scooby", { action: "add", requestId: "1" }),
    ).rejects.toMatchObject({ status: 502 });
  });
  it("fetches authorized photo bytes without tokens in the URL", async () => {
    const { client, calls } = setup(
      result(tokens),
      result({ photo: "abcd" }),
      result({ photo: "full" }),
    );
    client.restore(restored);
    expect(await client.photo("scooby", "a&b", true)).toBe(
      "data:image/jpeg;base64,abcd",
    );
    expect(calls[1].url).toBe(
      config.api + "/scooby?format=gallery-photo&id=a%26b&small=1",
    );
    await client.photo("scooby", "a&b", false);
    expect(calls[2].url).toEndWith("&id=a%26b");
  });
});

describe("creating pets", () => {
  it("retries creation under the same request ID", async () => {
    const { client, calls } = setup(
      result(tokens),
      result({ pet: { id: "pet-abc" } }),
    );
    client.restore(restored);
    expect(await client.addPet(" Waffles ", "abc")).toBe("pet-abc");
    expect(calls[1].body).toEqual({
      name: "Waffles",
      requestId: "abc",
      action: "addPet",
    });
    expect(calls[1].url).toBe(config.api + "/pets");
  });
  it("won’t open an unexpected profile", async () => {
    const { client } = setup(result(tokens), result({ pet: { id: "scooby" } }));
    client.restore(restored);
    await expect(client.addPet("Pepper", "abc")).rejects.toMatchObject({
      status: 502,
    });
  });
});
