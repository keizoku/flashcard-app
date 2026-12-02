import "server-only";
import { pool } from "./db.js";
import { words } from "./sentences.js";
import { MAX_TRANSCRIPT_LENGTH, parseSegments } from "./transcript.js";
import { requestTranscriptSentences } from "./transcriptAiRequests.js";
import { parseVideoId } from "./youtube.js";

// AI のアプリ（MCP の save_deck_transcript）から、単語帳に字幕を入れる。
// 字幕を貼り付ける手間をなくすため。AI のアプリが、YouTube の「文字起こしを表示」を読んで送ってくる想定。
// 取り込みの画面で「文を探す」を押したときと同じ所（decks.transcript・video_id）に入れる。

export const TRANSCRIPT_MODES = ["set", "replace", "append"];
// 英語の言葉がこれより少なければ、字幕ではないとみなす
const MIN_WORDS = 5;
// 日本語（漢字・ひらがな・カタカナ）の文字がこの割合をこえたら、英語の字幕ではないとみなす
const MAX_JAPANESE_RATIO = 0.1;
const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;

// 英語の字幕として使えるか → エラーの文 / null
export function checkTranscriptText(text) {
  // 時刻の読み上げ用の「4 秒」「1 分 2 秒」は、日本語に数えない
  const body = text.replace(/\d+\s*(?:時間|分|秒)/g, "");
  const letters = body.replace(/[\s\d:[\]().,!?'"-]/g, "").length;
  const japanese = (body.match(JAPANESE) ?? []).length;
  if (letters > 0 && japanese / letters > MAX_JAPANESE_RATIO) {
    return "英語の字幕ではないようです。YouTube の字幕（文字起こし）の言語を英語にしてから、もう一度送ってください";
  }
  const segments = parseSegments(text);
  const englishWords = words(segments.map((s) => s.text).join(" ")).length;
  if (segments.length === 0 || englishWords < MIN_WORDS) return "字幕の英語が見つかりません。字幕の文をそのまま送ってください";
  return null;
}

// → { deck_id, mode, segments, words, has_times, transcript_chars, video_id, tidy_parts } / { error }
//   mode: set（字幕がまだないときだけ。同じ字幕なら何もしない）/ replace（入れ替える）/ append（続きを足す。長い字幕を何回かに分けるとき）
export async function saveDeckTranscript(userId, args) {
  const deckId = args?.deck_id;
  if (!Number.isSafeInteger(deckId) || deckId <= 0) return { error: "deck_id は単語帳の ID（1 以上の整数）にしてください" };
  const mode = args?.mode ?? "set";
  if (!TRANSCRIPT_MODES.includes(mode)) return { error: `mode は ${TRANSCRIPT_MODES.join(" / ")} のどれかにしてください` };
  if (typeof args?.transcript !== "string") return { error: "transcript は字幕の文字列にしてください" };
  const text = args.transcript.replace(/\r\n?/g, "\n").trim();
  if (!text) return { error: "transcript が空です" };
  if (text.length > MAX_TRANSCRIPT_LENGTH) return { error: `字幕が長すぎます（${MAX_TRANSCRIPT_LENGTH.toLocaleString()} 文字まで）` };
  const problem = checkTranscriptText(text);
  if (problem) return { error: problem };

  let videoId = null;
  if (args?.video_url !== undefined && args.video_url !== null && String(args.video_url).trim()) {
    videoId = parseVideoId(String(args.video_url));
    if (!videoId) return { error: "video_url から YouTube の動画を読み取れませんでした" };
  }
  if (args?.tidy !== undefined && typeof args.tidy !== "boolean") return { error: "tidy は true か false にしてください" };

  const client = await pool.connect();
  let saved;
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      "SELECT kind, video_id, transcript FROM decks WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [deckId, userId]
    );
    const deck = rows[0];
    if (!deck) {
      await client.query("ROLLBACK");
      return { error: "その単語帳は見つかりません" };
    }
    const fail = async (error) => {
      await client.query("ROLLBACK");
      return { error };
    };
    if (deck.kind !== "video") return await fail("物語の単語帳には、字幕を入れられません");
    const current = deck.transcript?.trim() ?? "";
    if (videoId && deck.video_id && videoId !== deck.video_id && mode !== "replace") {
      return await fail("この単語帳には、別の動画が入っています。入れ替えるときは mode を replace にしてください（利用者に確かめてから）");
    }

    let next;
    if (mode === "set") {
      if (current && current !== text) {
        return await fail(
          "この単語帳には、もう字幕が入っています。入れ替えるときは replace、続きを足すときは append にしてください（入れ替えは利用者に確かめてから）"
        );
      }
      next = text;
    } else if (mode === "append") {
      if (!current) return await fail("まだ字幕がないので、append ではなく set にしてください");
      next = `${current}\n${text}`;
      if (next.length > MAX_TRANSCRIPT_LENGTH) {
        return await fail(`足すと字幕が長すぎます（全部で ${MAX_TRANSCRIPT_LENGTH.toLocaleString()} 文字まで）`);
      }
    } else {
      next = text;
    }

    await client.query("UPDATE decks SET transcript = $2, video_id = COALESCE($3, video_id) WHERE id = $1", [
      deckId,
      next,
      videoId,
    ]);
    await client.query("COMMIT");
    const segments = parseSegments(next);
    saved = {
      deck_id: deckId,
      mode,
      segments: segments.length,
      words: words(segments.map((s) => s.text).join(" ")).length,
      has_times: segments.some((s) => s.start !== null),
      transcript_chars: next.length,
      video_id: videoId ?? deck.video_id,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  // 続けて、字幕の整えを頼む（このあと get_ai_requests で受け取れる）
  if (args?.tidy) {
    const r = await requestTranscriptSentences(userId, deckId);
    return { ...saved, tidy_parts: r.error ? 0 : r.parts, ...(r.error ? { tidy_error: r.error } : {}) };
  }
  return { ...saved, tidy_parts: 0 };
}
