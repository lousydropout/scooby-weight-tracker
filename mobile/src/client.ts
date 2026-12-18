import type { Change, HistoryPage, Reading } from "../../web/src/data.ts";
export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export type Session = { viewer: string; refresh: string };
export type Credentials = {
  write: (session: Session | null) => Promise<void>;
};
type Tokens = { AccessToken: string; RefreshToken: string; ExpiresIn: number };
type Endpoints = { clientId: string; auth: string; api: string };
export const endpoints = (clientId: string): Endpoints => ({
  clientId,
  auth: "https://cognito-idp.us-west-2.amazonaws.com/",
  api: "https://weights-api.doingcloudstuff.com",
});
const signInAgain = () =>
  new ServiceError(
    "Please sign in again. Unsynced entries stay on this device.",
    401,
  );
const connection = () =>
  new ServiceError("Cannot reach Scooby. Check your connection.", 0);
const badReply = () =>
  new ServiceError("Scooby could not confirm the result. Try again.", 502);

export function validatePage(
  page: HistoryPage,
  profile: string,
  owner?: string,
) {
  if (
    !page ||
    !Array.isArray(page.profiles) ||
    !page.viewer ||
    !page.profiles.includes(page.viewer) ||
    !Array.isArray(page.images) ||
    !Array.isArray(page.records) ||
    page.pets?.scooby !== "Scooby" ||
    Object.hasOwn(page.pets, page.viewer) ||
    (owner && page.viewer !== owner) ||
    page.profile !== (profile === "me" ? page.viewer : profile) ||
    !page.profiles.includes(page.profile) ||
    !Object.keys(page.pets).every(
      (id) => page.profiles.includes(id) && typeof page.pets[id] === "string",
    )
  )
    throw badReply();
  return page;
}

// The installed app is a public Cognito client. Browser cookies are never copied.
export class Client {
  private access = "";
  private expiry = 0;
  private renewing?: Promise<void>;
  private session: Session | null = null;
  private generation = 0;
  constructor(
    private config: Endpoints,
    private store: Credentials,
    private transport: typeof fetch = fetch,
  ) {}
  restore(session: Session) {
    this.session = session;
    this.access = "";
    this.expiry = 0;
  }
  private async request(
    url: string,
    body?: object,
    operation?: string,
    token?: string,
  ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const headers: Record<string, string> = {};
      if (body)
        headers["Content-Type"] = operation
          ? "application/x-amz-json-1.1"
          : "application/json";
      if (operation)
        headers["X-Amz-Target"] =
          "AWSCognitoIdentityProviderService." + operation;
      if (token) headers.Authorization = "Bearer " + token;
      const r = await this.transport(url, {
        headers,
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        if (operation) {
          const kind = String(data?.__type || "")
            .split("#")
            .pop();
          if (
            r.status === 429 ||
            [
              "TooManyRequestsException",
              "LimitExceededException",
              "TooManyFailedAttemptsException",
            ].includes(kind || "")
          )
            throw new ServiceError(
              "Please wait a few minutes before retrying.",
              429,
            );
          if (r.status >= 500)
            throw new ServiceError("Sign-in is temporarily unavailable.", 503);
          if (
            operation === "GetTokensFromRefreshToken" &&
            [
              "NotAuthorizedException",
              "RefreshTokenReuseException",
              "UserNotFoundException",
            ].includes(kind || "")
          )
            throw signInAgain();
          throw new ServiceError(
            operation === "InitiateAuth"
              ? "Check your invited email address."
              : "Check the code or request a new one.",
            400,
          );
        }
        throw new ServiceError(
          data?.message || "Request failed. Try again.",
          r.status,
        );
      }
      if (!data) throw badReply();
      return data;
    } catch (e) {
      if (e instanceof ServiceError) throw e;
      throw connection();
    } finally {
      clearTimeout(timer);
    }
  }
  private cognito(operation: string, fields: object) {
    if (!this.config.clientId)
      throw new ServiceError("Missing sign-in configuration.", 500);
    return this.request(
      this.config.auth,
      { ClientId: this.config.clientId, ...fields },
      operation,
    );
  }
  async start(email: string): Promise<string> {
    const result = await this.cognito("InitiateAuth", {
      AuthFlow: "USER_AUTH",
      AuthParameters: {
        USERNAME: email.trim().toLowerCase(),
        PREFERRED_CHALLENGE: "EMAIL_OTP",
      },
    });
    if (!result.Session || result.ChallengeName !== "EMAIL_OTP")
      throw new ServiceError("Use an invited email address.", 400);
    return result.Session;
  }
  private async accept(viewer: string, tokens: Tokens, gen: number) {
    if (gen !== this.generation) throw signInAgain();
    if (!tokens?.RefreshToken || !tokens.AccessToken || !(tokens.ExpiresIn > 0))
      throw badReply();
    const session = { viewer, refresh: tokens.RefreshToken };
    await this.store.write(session);
    if (gen !== this.generation) throw signInAgain();
    this.session = session;
    this.access = tokens.AccessToken;
    this.expiry = Date.now() + tokens.ExpiresIn * 1000 - 30000;
  }
  async verify(
    email: string,
    code: string,
    challenge: string,
  ): Promise<HistoryPage> {
    const gen = ++this.generation;
    const result = await this.cognito("RespondToAuthChallenge", {
      ChallengeName: "EMAIL_OTP",
      Session: challenge,
      ChallengeResponses: {
        USERNAME: email.trim().toLowerCase(),
        EMAIL_OTP_CODE: code.trim(),
      },
    });
    const t: Tokens = result.AuthenticationResult;
    if (!t?.AccessToken || !t.RefreshToken) throw badReply();
    // Only persist a session once the backend has independently approved the subject.
    const page = validatePage(
      await this.request(
        this.config.api + "/me?format=history&pets=1",
        undefined,
        undefined,
        t.AccessToken,
      ),
      "me",
    );
    await this.accept(page.viewer, t, gen);
    return page;
  }
  private refresh() {
    if (!this.session) throw signInAgain();
    if (!this.renewing) {
      const session = this.session,
        gen = this.generation;
      this.renewing = this.cognito("GetTokensFromRefreshToken", {
        RefreshToken: session.refresh,
      })
        .then((r) => this.accept(session.viewer, r.AuthenticationResult, gen))
        .finally(() => {
          this.renewing = undefined;
        });
    }
    return this.renewing;
  }
  private async call(path: string, body?: object) {
    if (Date.now() >= this.expiry) await this.refresh();
    const token = this.access;
    const send = () =>
      this.request(this.config.api + "/" + path, body, undefined, this.access);
    try {
      return await send();
    } catch (e) {
      if (!(e instanceof ServiceError) || e.status !== 401) throw e;
      if (token === this.access) await this.refresh();
      return send();
    }
  }
  async history(profile = "me"): Promise<HistoryPage> {
    return validatePage(
      await this.call(encodeURIComponent(profile) + "?format=history&pets=1"),
      profile,
      this.session?.viewer,
    );
  }
  async addPet(name: string, requestId: string): Promise<string> {
    const result = await this.call("pets", {
      action: "addPet",
      name: name.trim(),
      requestId,
    });
    if (result.pet?.id !== "pet-" + requestId) throw badReply();
    return result.pet.id;
  }
  async save(profile: string, change: Change): Promise<Reading> {
    const result = await this.call(encodeURIComponent(profile), change);
    const r = result.record;
    if (
      !r?.id ||
      !Number.isFinite(Date.parse(r.at)) ||
      !(Number(r.weight) > 0) ||
      !Number.isInteger(r.version) ||
      typeof r.note !== "string" ||
      typeof r.deleted !== "boolean" ||
      (change.id && r.id !== change.id)
    )
      throw badReply();
    return result.record;
  }
  async photo(profile: string, id: string, small: boolean) {
    const result = await this.call(
      encodeURIComponent(profile) +
        "?format=gallery-photo&id=" +
        encodeURIComponent(id) +
        (small ? "&small=1" : ""),
    );
    if (!result.photo) throw badReply();
    return "data:image/jpeg;base64," + result.photo;
  }
  async clear(revoke = false) {
    this.generation++;
    const session = this.session;
    this.session = null;
    this.access = "";
    this.expiry = 0;
    await this.renewing?.catch(() => {});
    await this.store.write(null);
    if (revoke && session)
      await this.cognito("RevokeToken", { Token: session.refresh }).catch(
        () => {},
      );
  }
}
