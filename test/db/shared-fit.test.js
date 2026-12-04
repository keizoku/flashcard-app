import { beforeEach, describe, expect, test } from "vitest";
import { pool } from "@/lib/db";
import { addLevelFit, sortByFit } from "@/lib/sharedFit";
import { listPublicDecks } from "@/lib/sharing";
import { createDeck, createUser, loginAs, resetDb } from "../helpers.js";

let me;
let other;
beforeEach(async () => {
  await resetDb();
  me = await createUser();
  other = await createUser({ username: "other" });
  await loginAs(me);
});

const publish = async (name, transcript, kind = "video") => {
  const id = await createDeck(other.id, { name, transcript, kind });
  await pool.query("UPDATE decks SET published_at = now() WHERE id = $1", [id]);
  return id;
};

describe("みんなの単語帳をレベルに合う順に", () => {
  test("SL-01 字幕を見ている人のレベルで解析し、知らない語が1つの文が多い順に並べる。字幕のない単語帳は後ろ", async () => {
    // 英検2級（5,000語）の人にとって: easy はすべてわかる文、fit は知らない語が1つの文
    const easy = await publish("Easy", "0:00 I like this song.\n0:03 We go home now.");
    const fit = await publish("Fit", "0:00 I was skeptical about it.\n0:03 She felt very melancholy today.");
    const story = await publish("Story", null, "story");
    const decks = sortByFit(await addLevelFit(await listPublicDecks(me.id), me.id));
    expect(decks.map((d) => d.name)).toEqual(["Fit", "Easy", "Story"]);
    expect(decks[0].fit.oneUnknown).toBeGreaterThan(decks[1].fit.oneUnknown);
    expect(decks[1].fit.understood).toBe(100);
    expect(decks[2].fit).toBeNull();
    expect([easy, fit, story].length).toBe(3);
  });

  test("SL-02 「知ってる」にした語は、知っている語として数える（見ている人ごとに違う）", async () => {
    await publish("Fit", "0:00 I was skeptical about it.");
    const before = (await addLevelFit(await listPublicDecks(me.id), me.id))[0].fit;
    await pool.query("INSERT INTO known_words (user_id, word) VALUES ($1, 'skeptical')", [me.id]);
    const after = (await addLevelFit(await listPublicDecks(me.id), me.id))[0].fit;
    const theirs = (await addLevelFit(await listPublicDecks(other.id), other.id))[0].fit;
    expect([before.understood, after.understood, theirs.understood]).toEqual([0, 100, 0]);
  });

  test("SL-03 公開していない単語帳の字幕は解析しない", async () => {
    const hidden = await createDeck(other.id, { name: "Hidden", transcript: "0:00 I was skeptical." });
    expect(await addLevelFit([{ id: hidden, name: "Hidden" }], me.id)).toEqual([{ id: hidden, name: "Hidden", fit: null }]);
  });
});
