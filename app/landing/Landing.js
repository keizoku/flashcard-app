import Link from "next/link";
import { formatReleaseDate, RELEASE_NOTES } from "@/lib/releaseNotes";
import DemoCard from "./DemoCard";
import "./landing.css";

// ホームページ（ログインしていない人がトップを開いたときに出す）。
// 「イマージョン学習（英語の動画にひたる学び方）を支える単語帳」として紹介する。
// アプリでできることだけを書く（利用者の数・声・効果の数字などは作らない）。
export default function Landing() {
  return (
    <main className="lp lp-layout">
      {/* はじめの画面 */}
      <section className="lp-hero">
        <div className="lp-hero-text">
          <p className="lp-eyebrow">イマージョン学習のための単語帳</p>
          <h1>
            英語の動画に、
            <br />
            ひたるほど、
            <br />
            <span className="lp-keep">
              <span className="lp-em">わかる</span>が増えていく。
            </span>
          </h1>
          <p className="lp-lead">
            見ている動画の字幕から、いまのあなたに<strong>ちょうどいい1語</strong>だけを拾って、
            覚えるまで出し直します。次にその動画を見たとき、聞き取れる文が増えている。
            ひたる時間を「わかる時間」に変える、イマージョン学習の相棒です。
          </p>
          <div className="lp-cta-row">
            <Link href="/signup" className="lp-button lp-primary">
              無料で始める
            </Link>
            <Link href="/try" className="lp-button lp-ghost">
              登録せずに試す（1日）
            </Link>
            <a href="#loop" className="lp-button lp-ghost">
              しくみを見る
            </a>
          </div>
          <p className="lp-fine">
            登録は ID とパスワードだけ。メールアドレスはいりません。料金もかかりません。
            個人が作っている実験中のサービスです（<Link href="/terms">利用規約</Link>）。
          </p>
        </div>
        <div className="lp-hero-visual">
          <DemoCard />
        </div>
      </section>

      {/* 新しくなったこと（リリースノートの新しい3つ。くわしくは /releases）。
          広い画面では右の列に、スクロールしても見えるように出す。狭い画面では、はじめの画面のすぐ下に出す */}
      <aside className="lp-aside" aria-labelledby="lp-news">
        <div className="lp-aside-inner">
          <h2 id="lp-news">新しくなったこと</h2>
          <ul className="lp-news">
            {RELEASE_NOTES.slice(0, 3).map((r) => (
              <li key={`${r.date}-${r.title}`}>
                <time dateTime={r.date}>{formatReleaseDate(r.date)}</time>
                <p className="lp-news-title">{r.title}</p>
                <p className="lp-news-summary">{r.summary}</p>
              </li>
            ))}
          </ul>
          <p className="lp-news-more">
            <Link href="/releases">すべてのお知らせを見る →</Link>
          </p>
          <p className="lp-request">
            ほしい機能はありますか？ <Link href="/requests">機能の要望を送る →</Link>
          </p>
        </div>
      </aside>

      {/* イマージョン学習とは */}
      <section className="lp-section">
        <div className="lp-split">
          <div>
            <p className="lp-eyebrow">イマージョン学習とは</p>
            <h2>教科書ではなく、好きな動画で英語を身につける</h2>
            <p>
              イマージョン（immersion）は「ひたること」。英語のドラマ・YouTube・ポッドキャストなど、
              ネイティブ向けの本物の英語を、たくさん見て聞いて身につける学び方です。
            </p>
            <p>
              カギは、<strong>「だいたいわかる」英語を、たくさん浴びること</strong>。
              わからなすぎる英語は、聞いても音が流れていくだけで、身につきにくいと言われています。
            </p>
          </div>
          <div className="lp-compare" role="table" aria-label="教科書の学習と、イマージョン学習のちがい">
            <div className="lp-compare-row lp-compare-head" role="row">
              <span role="columnheader"></span>
              <span role="columnheader">教科書の学習</span>
              <span role="columnheader">イマージョン学習</span>
            </div>
            <div className="lp-compare-row" role="row">
              <span role="rowheader">教材</span>
              <span role="cell">学習者向けの文</span>
              <span role="cell">ネイティブ向けの動画</span>
            </div>
            <div className="lp-compare-row" role="row">
              <span role="rowheader">選び方</span>
              <span role="cell">決められた順番</span>
              <span role="cell">見たいものを、自分で</span>
            </div>
            <div className="lp-compare-row" role="row">
              <span role="rowheader">ゴール</span>
              <span role="cell">テストの点</span>
              <span role="cell">字幕なしで楽しめる</span>
            </div>
          </div>
        </div>
      </section>

      {/* ひたるだけの壁 */}
      <section className="lp-section lp-band">
        <h2>でも、ひたるだけでは、こんな壁にぶつかります</h2>
        <div className="lp-grid lp-grid-3">
          <div className="lp-pain">
            <p className="lp-pain-title">わからなすぎて、流れていく</p>
            <p>知らない単語が多い動画は、何時間見ても「なんとなく」のまま。だいたいわかる量に届かない。</p>
          </div>
          <div className="lp-pain">
            <p className="lp-pain-title">同じ単語を、何度も聞き逃す</p>
            <p>そのとき調べても、次に出てきたときには忘れている。調べるたびに動画も止まる。</p>
          </div>
          <div className="lp-pain">
            <p className="lp-pain-title">伸びているのか、わからない</p>
            <p>見た時間も、わかるようになった量も見えないので、続ける気持ちが折れてしまう。</p>
          </div>
        </div>
        <p className="lp-answer">
          このアプリは、ひたる時間のとなりで、<strong>その3つをしくみで</strong>解決します。
        </p>
      </section>

      {/* イマージョンのループ */}
      <section className="lp-section" id="loop">
        <p className="lp-eyebrow">しくみ</p>
        <h2>見る → 拾う → 覚える → また見る。この輪を回すだけ</h2>
        <ol className="lp-loop">
          <li>
            <span className="lp-step-num">1</span>
            <p className="lp-step-title">見る</p>
            <p>好きな YouTube の動画を選んで、アプリの中で再生。見た時間は「リスニングの時間」として自動で記録されます。</p>
          </li>
          <li>
            <span className="lp-step-num">2</span>
            <p className="lp-step-title">拾う</p>
            <p>字幕を貼るだけで、あなたのレベルで<strong>「知らない単語がひとつだけ」</strong>の文を自動で選びます。</p>
          </li>
          <li>
            <span className="lp-step-num">3</span>
            <p className="lp-step-title">覚える</p>
            <p>実際に聞いたセリフのままカードに。忘れるころに出し直し、答えの面から動画のその場面にすぐ戻れます。</p>
          </li>
          <li>
            <span className="lp-step-num">4</span>
            <p className="lp-step-title">また見る</p>
            <p>覚えるほど、その動画の「理解度」が上がります。100% になったら、その動画はクリア。次の動画へ。</p>
          </li>
        </ol>
        <p className="lp-loop-note">
          単語帳は主役ではありません。主役は、あなたが楽しんで見る動画。単語帳は、その時間を「わかる時間」にするための道具です。
        </p>
      </section>

      {/* i+1 */}
      <section className="lp-section lp-band">
        <div className="lp-split">
          <div>
            <p className="lp-eyebrow">いちばんの特長</p>
            <h2>「わかる文 ＋ 新しい単語 1つ」だけを拾う</h2>
            <p>
              ほとんどわかる文の中に、知らない単語がひとつだけ。言語学習で「i+1」と呼ばれる、
              いちばん身につきやすい難しさです。イマージョン学習で大切な「だいたいわかる英語」を、
              1語ずつ広げていけます。
            </p>
            <p>
              あなたのレベル（英検 3級〜1級、TOEIC の点数）に合わせて、動画の字幕の中から
              そんな文だけを選びます。知っている単語は「知ってる」を押せば、次から数えません。
            </p>
          </div>
          <div className="lp-stage-demo" aria-label="字幕の文を、知らない語の数で分けた例">
            <div className="lp-stage-tabs" aria-hidden="true">
              <span className="active">i+1</span>
              <span>i+2</span>
              <span>i+3</span>
            </div>
            <ul>
              <li>
                I was <mark>skeptical</mark> about the plan at first.
                <span>知らない語: skeptical</span>
              </li>
              <li>
                We finally <mark>figured it out</mark> together.
                <span>イディオム: figure sth out</span>
              </li>
              <li>
                That was a <mark>reasonable</mark> price for the tickets.
                <span>知らない語: reasonable</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 伸びが見える */}
      <section className="lp-section">
        <div className="lp-split">
          <div>
            <p className="lp-eyebrow">続けられる理由</p>
            <h2>ひたった時間と、わかるようになった量が見える</h2>
            <p>
              イマージョン学習は、長く続けた人が伸びる学び方。だから、積み上がっていく様子が見えることが大切です。
            </p>
            <p>
              統計の画面では、<strong>リスニングの時間</strong>と<strong>単語を覚えた時間</strong>を分けて、
              日ごとに記録します。アプリの外で見た時間も、手で足せます。
              動画ごとの理解度・覚えた単語の数も、ひと目でわかります。
            </p>
          </div>
          <div className="lp-meter" aria-label="見え方の例">
            <div className="lp-meter-row">
              <span className="lp-meter-label">動画の理解度</span>
              <span className="lp-meter-bar" aria-hidden="true">
                <span style={{ width: "72%" }} />
              </span>
              <span className="lp-meter-value">72%</span>
            </div>
            <div className="lp-meter-row">
              <span className="lp-meter-label">リスニング</span>
              <span className="lp-meter-bar lp-meter-listening" aria-hidden="true">
                <span style={{ width: "60%" }} />
              </span>
              <span className="lp-meter-value">今日 45分</span>
            </div>
            <div className="lp-meter-row">
              <span className="lp-meter-label">単語</span>
              <span className="lp-meter-bar" aria-hidden="true">
                <span style={{ width: "20%" }} />
              </span>
              <span className="lp-meter-value">今日 12分</span>
            </div>
            <p className="lp-meter-caption">↑ 画面のイメージです（数字は例）</p>
          </div>
        </div>
      </section>

      {/* 機能 */}
      <section className="lp-section lp-band">
        <h2>ひたる学習を支える工夫が、ぜんぶ入っています</h2>
        <div className="lp-grid lp-grid-3">
          <Feature title="動画のその場面に戻れる" icon="▶">
            カードの答えの面から、そのセリフの時刻で動画を再生。音と場面ごと思い出せるので、記憶に残ります。
          </Feature>
          <Feature title="忘れるころに、もう一度" icon="↻">
            覚えている間隔に合わせて、1日後・3日後・1週間後…と出し直します。切り替わりは毎朝 4 時。
          </Feature>
          <Feature title="和訳と解説も、無料で" icon="✎">
            お手持ちのチャット AI（claude.ai など）に頼む文章を、ボタン1つでコピー。
            答えを貼れば、和訳・意味・例文・豆知識がカードに入ります。
          </Feature>
          <Feature title="耳でも覚える" icon="♪">
            例文を、ふつうの速さとゆっくりで読み上げ。カードが出たら自動で読む設定もできます。
          </Feature>
          <Feature title="覚えた単語で、読む材料を作る" icon="❋">
            覚えた単語・覚え中の単語を使った短い物語を AI に書いてもらい、読み上げつきで読み返せます。
            多読・多聴の材料が、自分の単語で増えていきます。
          </Feature>
          <Feature title="みんなの単語帳" icon="⇄">
            ほかの人が公開した動画の単語帳を、そのまま取り込めます。あなたの単語帳も公開できます。
          </Feature>
        </div>
      </section>

      {/* 1日の流れ */}
      <section className="lp-section">
        <div className="lp-split">
          <div>
            <h2>いつもの動画の時間に、10 分足すだけ。</h2>
            <p>
              新しく勉強の時間を作らなくても大丈夫。好きな動画を見る時間のとなりで、今日のカードに答えるだけです。
              パソコンなら矢印キーだけで、手を止めずにどんどん進められます。
            </p>
          </div>
          <div className="lp-day">
            <div className="lp-day-row">
              <span className="lp-day-time">朝</span>
              <span>今日のカードに答える（覚えている・覚えていない を押すだけ）</span>
            </div>
            <div className="lp-day-row">
              <span className="lp-day-time">昼</span>
              <span>ゆうべ見た動画の字幕を貼って、気になった文を 5 つ拾う</span>
            </div>
            <div className="lp-day-row">
              <span className="lp-day-time">夜</span>
              <span>理解度が上がった動画を、もう一度見て「聞こえる」を確かめる</span>
            </div>
          </div>
        </div>
      </section>

      {/* よくある質問 */}
      <section className="lp-section lp-band">
        <h2>よくある質問</h2>
        <div className="lp-faq">
          <details>
            <summary>イマージョン学習に、単語帳はいらないのでは？</summary>
            <p>
              見るだけで身につく部分もありますが、知らない単語が多すぎると「だいたいわかる」に届きません。
              このアプリは、見た動画に出てきた単語だけを、少しずつ覚えるためのものです。主役は動画で、単語帳はその手助けです。
            </p>
          </details>
          <details>
            <summary>字幕は、オンとオフ、どちらで見ればいいですか？</summary>
            <p>
              見るときは自由です。字幕（文字起こし）は、カードを作るために使います。
              カードで覚えたあとに、字幕なしでもう一度見ると、聞こえるようになった実感が得られます。
            </p>
          </details>
          <details>
            <summary>本当に無料ですか？</summary>
            <p>
              はい。アプリの利用は無料です。和訳や解説は、あなたが使っているチャット AI に文章をコピーして頼む方式なので、
              アプリ側で料金はかかりません。
            </p>
          </details>
          <details>
            <summary>どのくらいのレベルから使えますか？</summary>
            <p>
              英検 3級（中学卒業程度）から 1級、TOEIC の点数でも選べます。あとから変えることもでき、
              選んだレベルに合わせて「知らない単語」の判定が変わります。
            </p>
          </details>
          <details>
            <summary>どんな動画が使えますか？</summary>
            <p>
              字幕（文字起こし）がある YouTube の動画なら、どれでも使えます。好きなジャンルの動画を選ぶのが、続けるいちばんのコツです。
            </p>
          </details>
          <details>
            <summary>スマートフォンでも使えますか？</summary>
            <p>ブラウザで動くので、スマートフォンでもパソコンでも使えます。字幕の貼り付けはパソコンが楽です。</p>
          </details>
        </div>
      </section>

      {/* 最後の呼びかけ */}
      <section className="lp-final">
        <h2>次に見る動画を、あなたの教材に。</h2>
        <p>登録は 1 分。最初の 1 枚を作るまで、5 分もかかりません。</p>
        <div className="lp-cta-row lp-center">
          <Link href="/signup" className="lp-button lp-primary">
            無料で始める
          </Link>
          <Link href="/login" className="lp-button lp-ghost">
            ログイン
          </Link>
          <Link href="/try" className="lp-button lp-ghost">
            登録せずに試す（1日）
          </Link>
        </div>
      </section>
    </main>
  );
}

function Feature({ title, icon, children }) {
  return (
    <div className="lp-feature">
      <span className="lp-feature-icon" aria-hidden="true">
        {icon}
      </span>
      <p className="lp-feature-title">{title}</p>
      <p>{children}</p>
    </div>
  );
}
