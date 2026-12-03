// 取り込みの画面の「Claude に頼んで字幕を入れる」で、コピーして Claude に貼る文。
// Claude（Chrome の拡張機能 Claude in Chrome）が YouTube の文字起こしを読み、
// MCP の save_deck_transcript でこの単語帳に保存する（docs/features.md）。
// 単語帳の ID も入れて、Claude が list_decks で迷わないようにする
export function aiCaptionRequestText({ deckId, deckName, videoUrl }) {
  const target = `フラッシュカードの単語帳「${deckName}」（ID: ${deckId}）`;
  const video = videoUrl ? `YouTube の動画 ${videoUrl} ` : "いま開いている YouTube の動画";
  return `${video}の英語の字幕（文字起こし）を、${target}に入れて、整えてください。`;
}
