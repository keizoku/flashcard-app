import Link from "next/link";
import PromptBox from "@/app/components/PromptBox";
import { AI_CAPTION_TITLE } from "@/lib/aiCaptionRequest";

// 字幕の入れ方の1つめ「Claude に取ってきてもらう」。気づきやすいよう、いつも開いて、枠で囲んで出す。
// パソコンの Chrome の Claude（Claude in Chrome）が YouTube の文字起こしを読んで、この単語帳に入れる。
// アプリのボタンから Claude を動かすことはできないので、頼む文をコピーして Claude に貼ってもらう
// connected: AI のアプリとつないでいるか（API の鍵 / Claude との接続）

export default function AiCaptionHint({ connected, requestText }) {
  return (
    <section className="help help-open ai-caption-hint" aria-label={AI_CAPTION_TITLE}>
      <div className="help-head">
        <strong>{AI_CAPTION_TITLE}</strong>
        <span className="badge">試作</span>
      </div>
      <p>
        パソコンの Chrome で、拡張機能「Claude in Chrome」をつないだ Claude に頼むと、Claude が YouTube の文字起こしを読んで、この単語帳に字幕を入れます。
        入れたあと、この画面を開き直すと、下の欄に字幕が入っています。
      </p>
      {connected ? (
        <>
          <p>次の文をコピーして、Claude に貼ってください。</p>
          <PromptBox text={requestText} label="頼む文をコピー" rows={2} />
        </>
      ) : (
        <p>
          先に、<Link href="/settings?tab=ai">設定の「AI とつなぐ」</Link>で Claude とつないでください。
        </p>
      )}
      <p className="note small">claude.ai の Web 版やスマホの Claude は、YouTube の字幕を読めないので使えません。</p>
    </section>
  );
}
