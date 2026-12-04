import { describe, expect, test } from "vitest";
import { findSpans } from "@/app/components/Highlighted";
import { blankHint, clipSeconds, clozeParts } from "@/lib/studyModes";

describe("記憶テストの出し方", () => {
  test("CZ-01 穴埋め: 覚えたい語（単語の区切りで探す）を空欄にする。複数の語も、文の順に", () => {
    const text = "The cat sat on the category mat.";
    expect(clozeParts(text, findSpans(text, ["mat", "cat"], true))).toEqual([
      { text: "The " },
      { blank: "cat" },
      { text: " sat on the category " },
      { blank: "mat" },
      { text: "." },
    ]);
  });

  test("CZ-02 空欄は1文字目だけ見せ、長さのめやすを出す（長い語は12文字まで）", () => {
    expect(blankHint("cat")).toBe("c__");
    expect(blankHint("a")).toBe("_");
    expect(blankHint("internationalization")).toBe(`i${"_".repeat(12)}`);
  });

  test("CZ-03 聞き取りで動画を流す秒数は、語の数から決める（3〜15秒）", () => {
    expect(clipSeconds("Hi.")).toBe(3);
    expect(clipSeconds("one two three four five six seven eight nine ten")).toBe(6);
    expect(clipSeconds(Array(60).fill("word").join(" "))).toBe(15);
  });
});
