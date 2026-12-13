import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { readTestTitles } from "../specDoc.mjs";

// 画面設計書（docs/screens.md）が、app/ にある画面と食い違っていないかを確かめる。
// 画面を足したのに設計書に書き忘れると、ここで失敗する

const md = readFileSync(path.join(process.cwd(), "docs/screens.md"), "utf8");
const cellsOf = (line) => line.split("|").slice(1, -1).map((c) => c.trim());
const code = (cell) => cell.replace(/`/g, "");

// 「画面の一覧」の行
const screens = md
  .split("\n")
  .filter((l) => /^\| G-\d{2} \|/.test(l))
  .map((l) => {
    const [id, name, url, , file, tests] = cellsOf(l);
    return { id, name, url: code(url), file: code(file), tests };
  });
// 「転送だけの URL」の行
const redirects = md
  .split("\n")
  .filter((l) => /^\| `\/.*page\.js` \|$/.test(l))
  .map((l) => ({ url: code(cellsOf(l)[0]), file: code(cellsOf(l)[2]) }));

// app/ にある画面のファイル（"app/decks/[id]/page.js" など）
const pageFiles = readdirSync(path.join(process.cwd(), "app"), { recursive: true })
  .map((f) => `app/${String(f).split(path.sep).join("/")}`)
  .filter((f) => /(^|\/)page\.js$/.test(f));

const urlOf = (file) => file.replace(/^app/, "").replace(/\/page\.js$/, "") || "/";

describe("画面設計書（docs/screens.md）", () => {
  test("DOC-06 app/ の画面が、すべて画面の一覧にある（なくなった画面も残っていない）。URL がファイルの場所と同じ", () => {
    const listed = [...screens, ...redirects];
    expect([...new Set(listed.map((s) => s.file))].sort()).toEqual([...pageFiles].sort());
    for (const s of listed) expect(s.url, s.file).toBe(urlOf(s.file));
  });

  test("DOC-07 一覧の画面すべてに同じ名前の節があり、書いてある画面の番号とテストの ID が本当にある", () => {
    const ids = screens.map((s) => s.id);
    expect(new Set(ids).size, "番号が重なっている").toBe(ids.length);
    const sections = [...md.matchAll(/^### (G-\d{2}) (.+)$/gm)].map((m) => `${m[1]} ${m[2]}`);
    expect(sections).toEqual(screens.map((s) => `${s.id} ${s.name}`));

    // 本文の「→ G-09」など。G-00 は「見方」の例
    const mentioned = new Set(md.match(/\bG-\d{2}\b/g));
    mentioned.delete("G-00");
    expect([...mentioned].filter((id) => !ids.includes(id))).toEqual([]);

    const testIds = new Set(readTestTitles().map((t) => t.title.split(" ")[0]));
    for (const s of screens) {
      if (s.tests === "未") continue;
      const missing = s.tests.split("、").filter((id) => !testIds.has(id));
      expect(missing, `${s.id} のテストの ID`).toEqual([]);
    }
  });

  test("DOC-08 一覧の画面すべてに写真があり、載せた写真のファイルがある。使っていない写真が残っていない", () => {
    const used = [...md.matchAll(/src="images\/screens\/([^"]+)"/g)].map((m) => m[1]);
    const files = readdirSync(path.join(process.cwd(), "docs/images/screens")).filter((f) => f.endsWith(".png"));
    expect([...used].sort()).toEqual([...files].sort());
    expect(screens.filter((s) => !used.includes(`${s.id}.png`)).map((s) => s.id)).toEqual([]);
  });
});
