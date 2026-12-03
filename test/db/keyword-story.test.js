import { beforeEach, describe, expect, test } from "vitest";
import { createKeywordStory, makeKeywordStoryPrompt } from "@/app/stories/new/actions";
import { pool } from "@/lib/db";
import { idiomsInLevel } from "@/lib/idioms";
import { CANDIDATE_WORDS, nextLevelBand, pickKeywordCandidates } from "@/lib/keywordStory";
import { getSettings } from "@/lib/settings";
import { usedStoryWords } from "@/lib/story";
import { buildKeywordStoryPrompt } from "@/lib/storyPrompt";
import { getTargetsByCard } from "@/lib/targets";
import { lemmasInRank } from "@/lib/vocab";
import { createCard, createDeck, createUser, loginAs, resetDb, runAction } from "../helpers.js";

// キーワードから作る物語（いまのレベルの1つ上の段の語を使う）。docs/features.md「6. 物語」
let me;
let other;
beforeEach(async () => {
  await resetDb();
  me = await createUser({ username: "me" });
  other = await createUser({ username: "other" });
  await loginAs(me);
});

const setLevel = (userId, levelKey, vocabSize) =>
  pool.query("INSERT INTO settings (user_id, level_key, vocab_size) VALUES ($1, $2, $3)", [userId, levelKey, vocabSize]);

describe("1つ上の段", () => {
  test("KS-01 いまの語彙数より大きい、いちばん近いレベルまでを1つ上の段にする。名前は同じ種類（英検 / TOEIC）。いちばん上より上は 4,000 語先まで", () => {
    expect(nextLevelBand({ levelKey: "eiken-2", vocabSize: 5000 })).toEqual({
      from: 5001,
      to: 8000,
      label: "英検準1級（5,001〜8,000 番の単語）",
    });
    expect(nextLevelBand({ levelKey: "eiken-3", vocabSize: 2000 }).label).toBe("英検準2級（2,001〜3,500 番の単語）");
    expect(nextLevelBand({ levelKey: "toeic-750", vocabSize: 5000 }).label).toBe("TOEIC 750〜900点（5,001〜8,000 番の単語）");
    // 語彙数を直接指定: 英検の名前
    expect(nextLevelBand({ levelKey: "custom", vocabSize: 6400 })).toMatchObject({ from: 6401, to: 8000, label: "英検準1級（6,401〜8,000 番の単語）" });
    expect(nextLevelBand({ levelKey: "custom", vocabSize: 100 })).toMatchObject({ to: 2000, label: "英検3級（101〜2,000 番の単語）" });
    // いちばん上（12,000 語）より上
    expect(nextLevelBand({ levelKey: "eiken-1", vocabSize: 12000 })).toEqual({ from: 12001, to: 16000, label: "上位 12,001〜16,000 番の単語" });
  });
});

describe("候補の語", () => {
  test("KS-02 1つ上の段の語から、知っている語・学習中の語を除いて選ぶ（自分の語だけを見る）。イディオムも1つ上の段のもの", async () => {
    await setLevel(me.id, "eiken-2", 5000);
    const band = lemmasInRank(5001, 8000).filter((w) => /^[a-z]{3,}$/.test(w));
    // 1つ上の段の語を、最後の5語のほかは全部「知ってる」にする
    const keep = band.slice(-5);
    const known = band.slice(0, -5);
    await pool.query("INSERT INTO known_words (user_id, word) SELECT $1, unnest($2::text[])", [me.id, known]);
    // 残りの1語はカードにして学習中
    const deck = await createDeck(me.id);
    await createCard(deck, { targets: [{ word: keep[0], form: keep[0] }], reviewBox: 1 });
    // ほかの人が「知ってる」にした語は、関係ない
    await pool.query("INSERT INTO known_words (user_id, word) SELECT $1, unnest($2::text[])", [other.id, keep]);

    const r = await pickKeywordCandidates(me.id, await getSettings(me.id));
    expect(r.band).toMatchObject({ from: 5001, to: 8000 });
    expect(r.words).toEqual(keep.slice(1).sort());
    for (const i of r.idioms) expect(i.level).toBeGreaterThan(5000);
    for (const i of r.idioms) expect(i.level).toBeLessThanOrEqual(8000);
  });

  test("KS-03 候補は80語まで（ランダム、並びはアルファベット順）、イディオムは8個まで", async () => {
    await setLevel(me.id, "eiken-2", 5000);
    const r = await pickKeywordCandidates(me.id, await getSettings(me.id));
    expect(r.words).toHaveLength(CANDIDATE_WORDS);
    expect([...r.words].sort()).toEqual(r.words);
    const band = new Set(lemmasInRank(5001, 8000));
    for (const w of r.words) expect(band.has(w)).toBe(true);
    expect(r.idioms.length).toBeLessThanOrEqual(8);
    expect(r.idioms.length).toBe(Math.min(8, idiomsInLevel(5000, 8000).length));
  });
});

describe("プロンプトと取り込み", () => {
  test("KS-04 プロンプトに、キーワード・候補の語句（sth → ...）・選ぶ数（長さごと）・いまのレベルと1つ上の段・固有名詞を選ばないことを入れる", () => {
    const prompt = buildKeywordStoryPrompt({
      keywords: "近未来 AIに追われる 人間が弱者",
      words: ["pursue", "vulnerable"],
      idioms: [{ key: "figure sth out" }],
      levelLabel: "英検2級（約 5,000 語）",
      nextLabel: "英検準1級（5,001〜8,000 番の単語）",
      length: "short",
    });
    expect(prompt).toContain("近未来 AIに追われる 人間が弱者");
    expect(prompt).toContain("- pursue\n- vulnerable\n- figure ... out");
    expect(prompt).toContain("8 個ほど選び");
    expect(prompt).toContain("短め（約150語）");
    expect(prompt).toContain("英検2級（約 5,000 語）");
    expect(prompt).toContain("英検準1級（5,001〜8,000 番の単語）");
    expect(prompt).toContain("固有名詞");
    expect(buildKeywordStoryPrompt({ keywords: "x", words: ["a"], length: "long" })).toContain("16 個ほど選び");
  });

  const ANSWER = [
    "タイトル: The Hunt",
    "[1] The machines began to pursue the last humans.",
    "訳: 機械は、最後の人間たちを追い始めた。",
    "語句: pursue = 動詞「追う」【追い】",
    "[2] Without power, they felt vulnerable.",
    "訳: 力のない彼らは、無防備だと感じた。",
    "語句: vulnerable = 形容詞「無防備な」【無防備】",
    "[3] But Kai finally figured it out.",
    "訳: しかしカイは、ついにそれを解き明かした。",
    "語句: figured it out = 句動詞「解き明かす」【解き明かした】",
    "[4] They ran.",
  ].join("\n");

  test("KS-05 usedStoryWords: 候補のうち、物語で使われた語（イディオムも）だけを返す", () => {
    expect(usedStoryWords(ANSWER, ["pursue", "vulnerable", "figure sth out", "meadow", "lure"])).toEqual([
      "pursue",
      "vulnerable",
      "figure sth out",
    ]);
    expect(usedStoryWords("hello", ["pursue"])).toEqual([]);
  });

  test("KS-06 makeKeywordStoryPrompt: キーワードが空・100文字をこえるとエラー。正しければプロンプトと候補を返す", async () => {
    expect((await makeKeywordStoryPrompt({ keywords: "  " })).error).toMatch(/キーワード/);
    expect((await makeKeywordStoryPrompt({ keywords: "あ".repeat(101) })).error).toMatch(/100 文字/);
    const r = await makeKeywordStoryPrompt({ keywords: "近未来  AIに追われる", length: "medium" });
    expect(r.error).toBeNull();
    expect(r.prompt).toContain("近未来 AIに追われる");
    expect(r.prompt).toContain("12 個ほど選び");
    // 設定がまだなければ、英検2級として、英検準1級の段
    expect(r.band.label).toBe("英検準1級（5,001〜8,000 番の単語）");
    expect(r.candidates.length).toBeGreaterThan(CANDIDATE_WORDS);
    for (const w of r.candidates.slice(0, 5)) expect(r.prompt).toContain(`- ${w}`);
  });

  test("KS-07 createKeywordStory: 答えの形がちがう・候補がない・候補が使われていなければエラー。正しければ、使われた語だけをカードにした物語の単語帳を作る", async () => {
    const candidates = ["pursue", "vulnerable", "figure sth out", "meadow"];
    expect((await createKeywordStory({ answer: "hello", candidates })).error).toMatch(/\[1\]/);
    expect((await createKeywordStory({ answer: ANSWER, candidates: [] })).error).toMatch(/プロンプト/);
    expect((await createKeywordStory({ answer: ANSWER, candidates: ["meadow"] })).error).toMatch(/見つかりません/);

    const { redirectTo } = await runAction(createKeywordStory({ answer: ANSWER, candidates }));
    expect(redirectTo).toMatch(/^\/decks\/\d+$/);
    const deck = (await pool.query("SELECT * FROM decks WHERE user_id = $1", [me.id])).rows[0];
    expect(deck).toMatchObject({ name: "物語: The Hunt", kind: "story" });
    expect(deck.story_words).toEqual(["pursue", "vulnerable", "figure sth out"]);
    const cards = (await pool.query("SELECT id, front FROM cards WHERE deck_id = $1 ORDER BY id", [deck.id])).rows;
    expect(cards.map((c) => c.front)).toEqual([
      "The machines began to pursue the last humans.",
      "Without power, they felt vulnerable.",
      "But Kai finally figured it out.",
    ]);
    const targets = await getTargetsByCard(cards.map((c) => c.id));
    expect(targets.get(cards[0].id)[0]).toMatchObject({ word: "pursue", meaning: expect.stringContaining("追う") });
    // ほかの人には作らない
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM decks WHERE user_id = $1", [other.id])).rows[0].n).toBe(0);
  });
});
