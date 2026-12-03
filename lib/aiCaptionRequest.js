import { APP_NAME } from "./appName.js";

// 取り込みの画面の、字幕の入れ方の見出し。
// 方法1（Claude に取ってきてもらう）を先に、方法2（自分でコピーして貼る）をあとに出す
export const AI_CAPTION_TITLE = "方法1: Claude に字幕を取ってきてもらう";
export const CAPTION_HELP_TITLE = "方法2: 自分で字幕をコピーして貼る";
// おためし中は方法1を出さないので、番号を付けない
export const CAPTION_HELP_TITLE_ONLY = "YouTube の字幕をコピーする方法";

// 取り込みの画面の「Claude に頼んで字幕を入れる」で、コピーして Claude に貼る文。
// Claude（Chrome の拡張機能 Claude in Chrome）が YouTube の文字起こしを読み、
// MCP の save_deck_transcript でこの単語帳に保存する（docs/features.md）。
// 単語帳の ID も入れて、Claude が list_decks で迷わないようにする
export function aiCaptionRequestText({ deckId, deckName, videoUrl }) {
  const target = `${APP_NAME}の「${deckName}」（単語帳の ID: ${deckId}）`;
  const video = videoUrl ? `YouTube の動画 ${videoUrl} ` : "いま開いている YouTube の動画";
  return `${video}の英語の字幕（文字起こし）を、${target}に入れて、整えてください。`;
}
