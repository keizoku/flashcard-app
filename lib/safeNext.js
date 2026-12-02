// ログイン・規約への同意のあとに戻る先。このアプリの中のパスだけを許し、ほかは "/" にする。
// ブラウザは「/\」を「//」と同じに読み、途中のタブや改行を飛ばすので、URL として読んで確かめる
export function safeNext(raw) {
  const next = typeof raw === "string" ? raw : "";
  if (!next.startsWith("/") || /[\\\u0000-\u001f]/.test(next)) return "/";
  try {
    const url = new URL(next, "http://app.invalid");
    return url.origin === "http://app.invalid" && !next.startsWith("//") ? next : "/";
  } catch {
    return "/";
  }
}
