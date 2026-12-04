# 全体の構成

## 概要

個人用の英語学習アプリ。YouTube の字幕を貼り付けると、「知らない語が1〜3個だけの文」を探して例文カードにし、
間隔をあけて繰り返す記憶テストで覚える。和訳や解説は、API を使わずにチャット AI（claude.ai など）へ
プロンプトをコピーし、答えを貼り付けて取り込む（無料で使うため）。

## 動かし方（Docker）

```mermaid
flowchart LR
  B[ブラウザ] -- http://localhost:3000 --> APP
  B -. "http://localhost:3100（npm run test:ui のときだけ）" .-> APP
  subgraph docker compose
    APP["app<br/>Node.js 22 + Next.js 15<br/>(npm run dev)"]
    DB[("db<br/>PostgreSQL 17")]
  end
  APP -- pg --> DB
  APP -. "oEmbed（動画タイトル）" .-> YT[(YouTube)]
```

| サービス | 役割 | 備考 |
| --- | --- | --- |
| `app` | 画面とサーバー処理（Next.js） | ソースは bind mount。`node_modules` と `.next` はコンテナ内のもの。テスト実行ツール（3100、このパソコンからだけ）もここで動かす |
| `db` | PostgreSQL 17 | データは volume `db_data` |
| `e2e` | 画面のテスト（Playwright + Chromium）とテスト結果レポート | ふだんは起動しない（profile `e2e`）。`docker compose run --rm e2e` のときだけ。中でテスト用の DB（`flashcard_e2e`）につないだアプリを 3200 で動かす（外には出さない）。`node_modules` は volume `e2e_node_modules` |

- Mac に Node.js は入れない。`npm` はすべてコンテナの中で動かす（`docker compose exec app ...`）
- 起動時（`npm run dev`）に `scripts/migrate.mjs` が、まだ当てていない `db/migrations/*.sql` を番号順に当てる
- 環境変数は `compose.yaml`。管理者の ID などは `.env`（git に入れない。例は `.env.example`）

| 環境変数 | 用途 | 既定値 |
| --- | --- | --- |
| `DATABASE_URL` | DB の接続先 | `postgres://flashcard:flashcard@db:5432/flashcard` |
| `APP_URL` | リダイレクト先の URL・パスキーのドメイン。`https:` なら Cookie に Secure を付ける | `http://localhost:3000` |
| `ADMIN_USERNAMES` | 管理者の画面（`/admin`）を見られる人のログインの ID（カンマ区切り） | 空（だれも見られない） |

## インターネットに公開するとき（Vercel ＋ Neon）

Docker の代わりに、アプリは Vercel、DB は Neon（どちらも無料の枠）で動かせる。手順は [deploy.md](deploy.md)。

- Vercel のビルドは `package.json` の `vercel-build`（先に `scripts/migrate.mjs` で DB のマイグレーションを当ててから `next build`）
- 実行中に `fs` で読む `data/` の語のリストは、`next.config.mjs` の `outputFileTracingIncludes` で公開するファイルに含める
- 単語帳の画面は `maxDuration = 120`（秒）。絵の自動生成で、画像生成サービスを最大90秒待つため

## ディレクトリ

```
app/                 画面（Next.js App Router）
  layout.js          共通のヘッダー（ログイン中は「設定」とログアウト）。「戻る」で開いた画面を読み直す（components/RefreshOnBack.js。学習の答えの保存中なら終わってから。components/pendingSaves.js）
  page.js            トップ: 単語帳の一覧（タグで絞り込み、理解度）
  actions.js         単語帳の作成・削除、カードの追加
  auth/              ログイン・登録などの Server Action とフォーム
  login/ signup/ forgot-password/ account/   ログイン・登録・パスワードを忘れたとき（復旧コード）・アカウント
  try/               登録せずに試す（おためしユーザーを作る・終える）
  terms/             利用規約（ログインしなくても読める）
  releases/          リリースノート「新しくなったこと」（ログインしなくても読める）
  requests/          機能の要望を出す（ログインしなくても出せる）
  agree/             利用規約への同意（まだ同意していない人は、ほかの画面を開くとここへ）
  decks/[id]/        単語帳画面（カード一覧、解説の取り込み、動画プレーヤー、物語の通し読み・スライド）
    import/          字幕の解析と、候補の文からカードを登録
    study/           記憶テスト
    edit/            単語帳の編集・削除
  cards/[id]/edit/   カードの編集・削除
  stories/new/       覚えた語で物語を作る
  settings/          設定の画面（学習・アカウント・AI とつなぐ をタブで切り替え。?tab=account など）
  account/           設定の画面のアカウントの部品（表示名・API の鍵・Claude との接続）と操作。/account は /settings?tab=account へ転送
  stats/             統計（勉強時間と、手で時間を足すフォームも）
  admin/             管理者の画面（ユーザーの数・使われ方の集計、利用者の一覧と一人ずつの動き（users/[id]）、機能の要望（requests）。ADMIN_USERNAMES の人だけ）
  api/study-time/    画面から勉強時間を受け取る（POST。sendBeacon で送ってくる）
  api/scenes/[id]/image/  物語の場面の絵を見る（GET）・取り込む（POST）。自分の場面だけ
  api/cron/cleanup-guests/  期限の過ぎたおためしユーザーを削除する（GET。Vercel の Cron が1日1回呼ぶ）
  api/mcp/           AI のアプリ（MCP のクライアント）の窓口（POST。Cookie ではなく API の鍵か OAuth のトークンで、だれかを決める）
  oauth/             Claude とつなぐ: 許可の画面（authorize）と、トークンの窓口（token。POST）
  .well-known/       Claude が読む、許可のもらい方の情報（GET。ログインは要らない）
  components/        共通の部品（読み上げ、強調表示、タグ、動画プレーヤー、勉強時間の計測など）
lib/                 サーバー側のロジック（画面から独立。単体テストの主な対象）
db/migrations/       テーブルの変更履歴（番号順）
data/                単語の頻出度リスト・イディオムのリスト、おためしの最初の単語帳（starter/）
scripts/migrate.mjs  マイグレーションの実行
scripts/export-deck.mjs  手元の単語帳を1冊、JSON に書き出す（おためしの最初の単語帳を作るとき）
middleware.js        ログインしていない人をログイン画面へ送る
vercel.json          Vercel の Cron（おためしユーザーの片付けを1日1回）
test/                単体テスト（Vitest）
e2e/                 画面のテスト（Playwright）
tools/test-runner/   ブラウザで単体テストを1件ずつ実行するツール（npm run test:ui）
tools/report/        テスト結果レポートを作る（docker compose run --rm e2e → reports/）
docs/                設計書
```

## 処理の流れ

画面は Server Component で DB を直接読み、変更は Server Action（`"use server"` の関数）で行う。API のエンドポイントは
`app/api/` の4つだけ（勉強時間の記録 `study-time`、場面の絵 `scenes/[id]/image`、期限の過ぎたおためしユーザーを消す `cron/cleanup-guests`、AI のアプリの窓口 `mcp`）。
ほかに、Claude とつなぐための `oauth/token` と `.well-known/`（3つ）がある（`lib/oauth.js`。[auth.md](auth.md#claude-とつなぐoauth)）。
`mcp` は `lib/apiKeys.js`（鍵の確認と回数の制限）と `lib/mcp.js`（JSON-RPC のやりとりとツール）を使う。
記憶テストの記録は `lib/reviewRecord.js` にまとめ、学習の画面の Server Action と `mcp` の両方が使う。
「AI に解説を頼む」（試作）の依頼・受け渡し・保存は `lib/cardAiRequests.js` にまとめ、単語帳の画面の Server Action と `mcp` の両方が使う。

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant M as middleware.js
  participant P as 画面 / Server Action
  participant L as lib/
  participant D as PostgreSQL
  B->>M: リクエスト（Cookie: flashcard_session）
  alt Cookie がない（公開ページ以外）
    M-->>B: /login?next=... へ転送
  else
    M->>P: 通す
    P->>L: requireUser()（セッションを DB で確認）
    L->>D: user_sessions JOIN users
    alt 無効
      P-->>B: /login へ転送
    else
      P->>D: user_id で絞って読み書き
      P-->>B: 画面 / 結果
    end
  end
```

- `middleware.js` は Cookie があるかだけを見る（Edge で DB を使わないため）。本当に有効かは各画面・各 Action の `requireUser()` が確かめる
- 画面は `export const dynamic = "force-dynamic"` で毎回 DB から読む。Action のあとは `revalidatePath` で表示を更新する
  （学習中の画面は読み直さないよう、`study/actions.js` だけは呼ばない）

## lib/ の役割

| ファイル | 役割 | DB |
| --- | --- | --- |
| `db.js` | 接続プール（ホットリロードで増えないよう globalThis に1つ） | ○ |
| `auth.js` | セッション、`getCurrentUser` / `requireUser`、持ち主の確認 | ○ |
| `uiPrefs.js` | 画面の小さな好み（説明を閉じたか）を覚える Cookie の名前。画面の部品からも使う | |
| `onboarding.js` | トップの「はじめの4ステップ」（終わったかの判定・閉じる） | ○ |
| `userAdmin.js` | アカウントを作る・パスワードを作り直す・ID を変える・アカウントの一覧・データを消して最初の状態に戻す（`scripts/create-user.mjs` / `rename-user.mjs` / `reset-user.mjs` から使う） | |
| `passwordHash.js` / `username.js` / `recovery.js` | パスワードの決まりとハッシュ / ID の決まり / 復旧コードを作る・ハッシュにする。Next.js の外の道具からも使うので、server-only にしない | |
| `admin.js` | 管理者をログインの ID で決める（環境変数 `ADMIN_USERNAMES`。空ならだれも管理者でない）、`requireAdmin` | |
| `adminStats.js` | 管理者の画面の集計（全体の数・日ごとの推移）。数だけを返す | ○ |
| `adminUsers.js` | 管理者の画面の、利用者の一覧（`listAdminUsers`）と、一人ずつの情報・数・動き（`getAdminUser`） | ○ |
| `accounts.js` | 登録（ID の重複・登録の回数の制限・以前のデータの引き継ぎ）、ID で探す、復旧コードを新しくする | ○ |
| `password.js` | パスワードのハッシュ（scrypt） | |
| `appUrl.js` | このアプリの URL（`APP_URL`、なければ Vercel の本番の URL、なければ localhost）。画面の部品からも使う | |
| `passkeys.js` | パスキーの登録・ログイン・一覧・削除（`@simplewebauthn/server`） | ○ |
| `guest.js` | おためしユーザー（作る・削除する・始められる回数と作れる量の制限・使えない機能） | ○ |
| `featureRequests.js` | 機能の要望を保存する（接続元ごとの回数の制限）、接続元のハッシュを消す、管理者の画面の集計と一覧。選ぶものの一覧とフォームの確かめ方は `featureRequestOptions.js`（画面でも使う） | ○ |
| `releaseNotes.js` | リリースノート（新しく使えるようになった機能のお知らせ）の中身と、日付の書き方 | |
| `terms.js` | 利用規約の版（`TERMS_VERSION`）と日付、同意が必要か（`needsTermsAgreement`） | |
| `starterDeck.js` | おためしユーザーに最初から入れる単語帳（動画の単語帳の書き出し・物語）を入れる | ○ |
| `sampleVideos.js` | おためしユーザーに出す、サンプルの動画（URL・題名・長さ）。画面の部品からも使う | |
| `transcript.js` | 字幕を区間・文に分け、知らない語を数えて段階に分ける | |
| `vocab.js` | 単語の原形と頻出順位（`data/en-words.txt`、wink-lemmatizer） | |
| `idioms.js` | イディオムの照合（`data/idioms.tsv`） | |
| `sentences.js` | 字幕を文に整えるプロンプト、AI の答えの読み取り、カードの上書き | ○ |
| `cardPrompts.js` | カードの解説のプロンプトと、答えの読み取り | |
| `comprehension.js` | ユーザーの設定・語の状態で字幕を解析（理解度） | ○ |
| `settings.js` | レベル設定、知っている語・学習中の語 | ○ |
| `review.js` | 記憶テストの間隔、覚え具合の区分 | |
| `targets.js` | カードの覚えたい語（複数）の読み書き | ○ |
| `tags.js` | タグの整形と保存 | ○ |
| `scenes.js` | 物語の場面（作る・指示文）と絵（保存・自動で作る・見る・消す） | ○ |
| `imageGen.js` | 無料の画像生成サービス（Pollinations、キー不要）で絵を作る | |
| `sceneUtils.js` | 場面の分け方、絵の指示文、自動で作る URL、画像の種類の見分け。画面の部品からも使う | |
| `studyTime.js` | 勉強時間の記録・手で足す・消す・集計 | ○ |
| `studyClock.js` | 勉強時間の時計（操作・再生のあった間だけ数える）、時間の書き方。画面の部品から使う | |
| `swipe.js` | 左右のスワイプとタップを ← / → キーに置きかえる計算（iPhone・iPad 用）。画面の部品から使う | |
| `tagCandidates.js` | 単語帳の一覧で、さらに絞り込めるタグの候補（件数の多い順、同じ件数なら文字コード順）。画面の部品から使う | |
| `story.js` / `storyPrompt.js` | 物語のプロンプト、答えから単語帳を作る | ○ |
| `keywordStory.js` | キーワードから作る物語: 1つ上の段と、候補の語を選ぶ | ○ |
| `due.js` | 今日出すカード（新しいカードの1日の上限） | ○ |
| `streak.js` | 続けた日数と、今日答えた数 | ○ |
| `weakCards.js` | 苦手なカード（単語帳をまたぐ） | ○ |
| `growth.js` | 覚えた語の伸び（月ごと）と、次のレベルまで | ○ |
| `exportCards.js` | カードの書き出し（CSV・Anki） | ○ |
| `studyModes.js` | 記憶テストの出し方（穴埋め・聞き取り）の計算 | ○ |
| `fsrs.js` | 復習の間隔をカードごとに決める計算（FSRS） | ○ |
| `sharedFit.js` | みんなの単語帳のレベルに合う順 | ○ |
| `push.js` | 毎日のお知らせ（Web プッシュ） | ○ |
| `youtube.js` / `videoTitle.js` / `format.js` / `levels.js` | 小さな道具 | |

`import "server-only"` が付いたファイルは、ブラウザ側に入らない（Next.js がビルド時に止める）。
`youtube.js` / `format.js` / `levels.js` / `review.js` / `tagCandidates.js` / `studyClock.js` / `swipe.js` / `sceneUtils.js` / `uiPrefs.js` / `sampleVideos.js` は画面の部品からも使う。

## 外部とのつながり

| 相手 | 使い方 | 失敗したとき |
| --- | --- | --- |
| YouTube oEmbed | 単語帳の名前が空のとき、動画タイトルを取る（API キー不要、5秒で打ち切り） | タイトルなし（手で入力） |
| YouTube の埋め込み（youtube-nocookie.com） | 単語帳の画面などで、カードの場面から動画を再生する | — |
| チャット AI | アプリからは呼ばない。ユーザーがプロンプトをコピーし、答えを貼り付ける | — |
| Web Speech API | ブラウザの読み上げ（声と速さは localStorage に保存） | ボタンを出さない |
