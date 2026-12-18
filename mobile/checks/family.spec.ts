import { test, expect } from "bun:test";
import { Client, type Session } from "../src/client";
import { makeWrite } from "../src/model";
import { startingSelection } from "../../web/src/weigh.ts";

test("the mobile client and real Lambda handlers agree on family data", async () => {
  const proc = Bun.spawn([process.env.PYTHON || "python3", "tests/server.py"], {
    env: { ...process.env, SCOOBY_QA_PORT: "0" },
    stdout: "pipe",
    stderr: "inherit",
  });
  try {
    const first = await proc.stdout.getReader().read();
    const port = Number(new TextDecoder().decode(first.value));
    if (!Number.isInteger(port) || port < 1)
      throw new Error("Local Moto fixture server failed to start");
    const base = "http://127.0.0.1:" + port;
    const config = {
      api: base + "/mock",
      auth: base + "/cognito",
      clientId: "test-client",
    };
    const sessions: Array<Session | null> = [];
    const store = {
      write: async (s: Session | null) => {
        sessions.push(s);
      },
    };
    const auth = new Client(config, store);
    const email = "qa@example.org";
    const challenge = await auth.start(email);
    await expect(auth.verify(email, "000000", challenge)).rejects.toMatchObject(
      { status: 400 },
    );
    const viewer = await auth.verify(email, "123456", challenge);
    expect(viewer.profile).toBe("vincent");
    const c = new Client(config, store);
    c.restore(sessions[0]!);
    const token = crypto.randomUUID();
    const id = await c.addPet("Waffles", token);
    expect(await c.addPet("Waffles", token)).toBe(id);
    await expect(
      c.addPet(" WAFFLES ", crypto.randomUUID()),
    ).rejects.toMatchObject({ status: 409 });
    const page = await c.history(id);
    expect(page.pets[id]).toBe("Waffles");
    expect(page.records).toBeEmpty();
    const choice = startingSelection(page, id, page.viewer);
    const at = new Date("2025-09-25T18:00:39.127Z");
    const photo = { jpeg: "/9j/2Q==", thumb: "/9j/2Q==", captured: "" };
    const write = makeWrite(
      { ...choice, method: "together" },
      "",
      "162.5",
      "151.1",
      at,
      "At the park",
      crypto.randomUUID(),
      photo,
    );
    const row = await c.save(write.target, write.change);
    expect(row.weight).toBe("11.4");
    expect(await c.save(write.target, write.change)).toEqual(row);
    const pet = await c.history(id);
    expect(pet.records).toHaveLength(1);
    expect(pet.images).toHaveLength(1);
    const person = await c.history();
    expect(person.records).toHaveLength(viewer.records.length + 1);
    expect(person.records.find((r) => r.id === row.id)?.weight).toBe("151.1");
    expect(person.images).toBeEmpty();
    expect(await c.photo(id, pet.images[0].id, true)).toBe(
      "data:image/jpeg;base64," + photo.thumb,
    );
    await expect(
      c.photo("scooby", pet.images[0].id, false),
    ).rejects.toMatchObject({ status: 404 });
    const edit = makeWrite(
      choice,
      row.weight,
      "",
      "",
      at,
      "Just home",
      crypto.randomUUID(),
      undefined,
      row,
    );
    const changed = await c.save(id, edit.change);
    expect(changed.note).toBe("Just home");
    await expect(
      c.save(id, { ...edit.change, requestId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ status: 409 });
    const gone = await c.save(id, {
      action: "delete",
      version: changed.version,
      id: row.id,
      requestId: crypto.randomUUID(),
    });
    expect(gone.deleted).toBe(true);
    expect((await c.history(id)).images).toHaveLength(1);
    expect(
      (
        await c.save(id, {
          action: "restore",
          version: gone.version,
          id: row.id,
          requestId: crypto.randomUUID(),
        })
      ).deleted,
    ).toBe(false);
    await c.clear(true);
    expect(sessions.at(-1)).toBeNull();
  } finally {
    proc.kill();
    await proc.exited;
  }
}, 20000);
