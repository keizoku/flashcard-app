import Link from "next/link";
import PromptBox from "@/app/components/PromptBox";

// 「Claude に頼んで字幕を入れる」。字幕をコピーして貼る代わりに、
// パソコンの Chrome の Claude（Claude in Chrome）に、YouTube の文字起こしを読んで、この単語帳に入れてもらう。
// アプリのボタンから Claude を動かすことはできないので、頼む文をコピーして Claude に貼ってもらう
// connected: AI のアプリとつないでいるか（API の鍵 / Claude との接続）
export default function AiCaptionHint({ connected, requestText }) {
  return (
    <details className="help ai-caption-hint">
      <summary>Claude に頼んで字幕を入れる（パソコンの Chrome）</summary>
      <p>
        Chrome の拡張機能「Claude in Chrome」を使うと、Claude が YouTube の文字起こしを読んで、この単語帳に字幕を入れます。
        入れたあと、この画面を開き直すと、下の欄に字幕が入っています。
        claude.ai の Web 版やスマホの Claude は、YouTube の字幕を読めません。
      </p>
      {connected ? (
        <>
          <p>次の文をコピーして、Claude に貼ってください。</p>
          <PromptBox text={requestText} label="頼む文をコピー" />
        </>
      ) : (
        <p>
          先に、<Link href="/settings?tab=ai">設定の「AI とつなぐ」</Link>で Claude とつないでください。
        </p>
      )}
    </details>
  );
}
