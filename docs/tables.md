# テーブル定義書

PostgreSQL 17。全テーブルの全列を書く。テーブル同士の関係（図）とマイグレーションの履歴は [data-model.md](data-model.md) にある。

- この文書は `db/migrations/` を全部当てた DB と同じでなければならない。
  テーブルや列を足す・消すと、単体テスト（`test/db/schema-doc.test.js`）が失敗して教えてくれる
- 「NULL」の列: ○ = NULL を入れられる、空欄 = 必ず値が入る（`NOT NULL`）
- 日時はすべて `timestamptz`（タイムゾーンつき。DB には UTC で入る）

## 一覧

| テーブル | 内容 | 作ったマイグレーション |
| --- | --- | --- |
| [users](#users) | ユーザー（おためしユーザーも） | 013（014・019・022・025・026 で列を変更） |
| [user_sessions](#user_sessions) | ログイン中のセッション | 013 |
| [passkeys](#passkeys) | パスキー（端末の公開鍵） | 021 |
| [passkey_challenges](#passkey_challenges) | パスキーの登録・ログインの合言葉 | 021 |
| [guest_starts](#guest_starts) | おためしを始めた記録（回数の制限のため） | 022 |
| [guest_daily](#guest_daily) | おためしを始めた回数（日ごと。管理者の画面のため） | 024 |
| [signup_starts](#signup_starts) | 登録した記録（回数の制限のため） | 025 |
| [decks](#decks) | 単語帳 | 001（003・005・012・013・014・023 などで列を追加） |
| [cards](#cards) | カード | 001 |
| [card_targets](#card_targets) | カードの覚えたい語 | 011 |
| [review_logs](#review_logs) | 「覚えている / 覚えていない」の記録 | 008 |
| [tags](#tags) | タグ | 010 |
| [deck_tags](#deck_tags) | 単語帳とタグの対応 | 010 |
| [settings](#settings) | 学習の設定（レベル・新しいカードの枚数・復習の間隔） | 002（034・035 で列を追加） |
| [known_words](#known_words) | 「知ってる」を押した語 | 002 |
| [study_time](#study_time) | 勉強時間（単語・リスニング） | 017 |
| [story_scenes](#story_scenes) | 物語の場面と、場面の絵 | 018 |
| [api_keys](#api_keys) | API の鍵（AI のアプリとつなぐ） | 027（028・029 で列を変更） |
| [api_rate](#api_rate) | API の鍵ごと・1分ごとの呼び出しの回数 | 027 |
| [feature_requests](#feature_requests) | 機能の要望 | 030 |
| [card_ai_requests](#card_ai_requests) | 「AI に頼む」カードの解説の依頼（試作） | 031 |
| [transcript_ai_requests](#transcript_ai_requests) | 「AI に頼む」字幕の整えの依頼（試作） | 033 |
| [push_subscriptions](#push_subscriptions) | 毎日のお知らせ（Web プッシュ）の送り先 | 036 |
| [oauth_clients](#oauth_clients) | つなぎに来るアプリの情報の控え（OAuth） | 032 |
| [oauth_connections](#oauth_connections) | 利用者が許可した接続（OAuth） | 032 |
| [oauth_codes](#oauth_codes) | 許可のコード（OAuth） | 032 |
| [oauth_tokens](#oauth_tokens) | トークン（OAuth） | 032 |
| [schema_migrations](#schema_migrations) | 当てたマイグレーション | `scripts/migrate.mjs` |

---

## users

ユーザー。ID とパスワードでログインする（[auth.md](auth.md)）。メールアドレスなどの個人情報は持たない。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| username | text | | | ログインの ID（025）。英小文字・数字・「_」「-」で3〜20文字（小文字にして保存）。一意。025 より前からのアカウントは、メールアドレス（小文字）がそのまま入っている |
| password_hash | text | | | `scrypt$<salt>$<hash>`。パスワードそのものは保存しない |
| recovery_code_hash | text | ○ | | 復旧コードの sha256（025）。コードそのものは保存しない。NULL = まだ作っていない（ID に切り替える前からのアカウント・おためしユーザー） |
| created_at | timestamptz | | now() | 登録した日時 |
| display_name | text | ○ | | 表示名（30文字まで）。公開した単語帳に、作った人として出す。NULL = まだ決めていない |
| onboarding_dismissed_at | timestamptz | ○ | | トップの「はじめの4ステップ」を「閉じる」で消した日時（019）。NULL = まだ閉じていない |
| guest_expires_at | timestamptz | ○ | | おためしユーザーの期限（022）。この日時を過ぎたら、アカウントごと削除する。NULL = ふつうのユーザー |
| terms_version | integer | ○ | | 同意した利用規約の版（026。`lib/terms.js` の `TERMS_VERSION`）。NULL = まだ同意していない（前からのアカウント・管理用の道具で作ったアカウント）。今の版と違えば、同意の画面（/agree）を出す |
| terms_agreed_at | timestamptz | ○ | | 利用規約に同意した日時（026） |
| last_active_at | timestamptz | | now() | 最後に使った日時（037）。画面を開く・AI のアプリから使うと、1時間に1回まで書き直す。180日より前なら、アカウントごと自動で削除する（管理者・おためしユーザーは除く）。037 より前からのアカウントは、037 を当てた日時 |
| inactive_warned_at | timestamptz | ○ | | 自動で削除する前の予告（お知らせ）を送った日時（037）。使ったら NULL に戻す。NULL = まだ送っていない |

- 主キー: `id`
- インデックス: `users_username_idx`（一意、`username`）、`users_guest_expires_idx`（`guest_expires_at`、おためしユーザーだけ）、`users_last_active_idx`（`last_active_at`）
- おためしユーザーの `username` は `guest-<ランダム>`（ふつうの人は「guest」で始まる ID を使えない）、`password_hash` はどのパスワードとも合わない値（パスワードではログインできない）

## user_sessions

ログイン中のセッション。ブラウザの Cookie と対応する。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| token_hash | text | | | Cookie の値の sha256。値そのものは保存しない |
| user_id | integer | | | ログインしているユーザー |
| expires_at | timestamptz | | | 有効期限。作ってから30日 |
| created_at | timestamptz | | now() | ログインした日時 |

- 主キー: `token_hash`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- インデックス: `user_sessions_user_id_idx`（`user_id`）

## passkeys

パスキー（端末の指紋・顔・PIN でログインする。[auth.md](auth.md#パスキーlibpasskeysjsappauthpasskeyactionsjsappauthpasskeybuttonsjs)）。公開鍵だけを保存する。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | text | | | 端末が決めた ID（credential ID、base64url） |
| user_id | integer | | | 持ち主 |
| public_key | bytea | | | 公開鍵（COSE の形） |
| counter | bigint | | 0 | 端末が数える使用回数。前より戻ったらログインさせない（0 のままの端末もある） |
| transports | text[] | | '{}' | 端末とのつなぎ方（internal・hybrid など）。登録の options で使う |
| name | text | | | 利用者が付けた名前。30文字まで、空なら「パスキー」 |
| created_at | timestamptz | | now() | 登録した日時 |
| last_used_at | timestamptz | ○ | | 最後にログインに使った日時 |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- インデックス: `passkeys_user_idx`（`user_id`）

## passkey_challenges

パスキーの登録・ログインのときに出した合言葉（challenge）。5分まで、1回だけ使える。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| token_hash | text | | | Cookie `flashcard_passkey` の値の sha256 |
| challenge | text | | | 端末が署名する合言葉 |
| purpose | text | | | `register`（登録）/ `login`（ログイン） |
| user_id | integer | ○ | | 登録を始めた人（ログインのときは NULL） |
| expires_at | timestamptz | | | 有効期限（作ってから5分）。期限切れは、次に合言葉を作るときに消す |

- 主キー: `token_hash`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- チェック: `purpose IN ('register', 'login')`

## guest_starts

おためしを始めた記録。同じ接続元から1日に始められる回数と、全体で1日に始められる回数を数える（[auth.md](auth.md#おためしユーザー)）。
おためしを終えて（ユーザーを消して）も、この記録は残るので、回数は戻らない。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | bigint | | 連番 | 主キー |
| ip_hash | text | | | 接続元（IP アドレス）の sha256。IP アドレスそのものは保存しない |
| created_at | timestamptz | | now() | 始めた日時。1日たったら、片付けのときに消す |

- 主キー: `id`
- インデックス: `guest_starts_ip_idx`（`ip_hash, created_at`）

## guest_daily

おためしを始めた回数を、日ごと（日本時間）に数える。管理者の画面（[features.md](features.md#15-管理者の画面appadminlibadminstatsjslibadminusersjs)）の「日ごとの推移」で使う。
おためしユーザーと `guest_starts` は1日で消えるので、回数だけをここに残す。だれが始めたか（ユーザー・接続元）は残さない。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| day | date | | | 日付（日本時間） |
| starts | integer | | 0 | その日におためしを始めた回数。0以上 |

- 主キー: `day`
- チェック: `starts >= 0`


## signup_starts

登録した記録。同じ接続元から1日に登録できる回数（5回）を数える（[auth.md](auth.md#登録の回数いたずら対策)）。025 で作った。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | bigint | | 連番 | 主キー |
| ip_hash | text | | | 接続元（IP アドレス）の sha256。IP アドレスそのものは保存しない |
| created_at | timestamptz | | now() | 登録した日時。1日たったら、次に登録するときに消す |

- 主キー: `id`
- インデックス: `signup_starts_ip_idx`（`ip_hash, created_at`）

## decks

単語帳。動画1本ぶんの字幕、または AI に書いてもらった物語1つ。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| name | text | | | 単語帳の名前（100文字まで） |
| created_at | timestamptz | | now() | 作った日時 |
| video_id | text | ○ | | YouTube の動画 ID（11文字） |
| transcript | text | ○ | | 貼り付けた字幕（200,000文字まで）。物語なら AI の答えの全文 |
| sentences | jsonb | ○ | | AI で整えた文 `[{ start, text, translation, glosses, original }]` |
| sentences_hash | text | ○ | | `sentences` を作ったときの字幕の sha256。字幕が変わったら `sentences` は使わない |
| kind | text | | 'video' | `video`（動画の字幕から）/ `story`（物語） |
| story_words | jsonb | ○ | | 物語で使ってもらった語 |
| user_id | integer | ○ | | 持ち主。NULL はユーザー管理を入れる前のデータ（最初に登録したユーザーが引き継ぐ） |
| published_at | timestamptz | ○ | | 公開した日時（みんなの単語帳に出す）。NULL = 公開していない |
| source_deck_id | integer | ○ | | 取り込み元の単語帳（みんなの単語帳から取り込んだとき）。元を消すと NULL |
| is_sample | boolean | | false | おためしユーザーに最初から入れた単語帳（サンプル）か（023）。はじめのステップで、自分で作った単語帳と分けて数える |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）、`source_deck_id` → `decks.id`（元を消すと NULL）
- チェック: `kind` は `video` か `story`
- インデックス: `decks_user_id_idx`（`user_id`）、`decks_published_at_idx`（`published_at`、公開中のものだけ）、`decks_source_deck_id_idx`（`source_deck_id`）

## cards

カード。表に例文、裏に自由記入。AI の解説（和訳・意味・例文・豆知識）と記憶テストの状態も持つ。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| deck_id | integer | | | 入っている単語帳 |
| front | text | | | 表（例文）。500文字まで |
| back | text | | | 裏（自由記入）。500文字まで |
| created_at | timestamptz | | now() | 作った日時 |
| target_word | text | ○ | | 1つ目の覚えたい語の見出し（`card_targets` のコピー。古い画面との互換） |
| target_form | text | ○ | | 1つ目の覚えたい語の、例文の中の形（同上） |
| video_id | text | ○ | | 例文が話された動画 |
| start_seconds | integer | ○ | | 例文が話された時刻（秒）。YouTube をその時刻で開く |
| ai_translation | text | ○ | | 例文の和訳 |
| ai_meaning | text | ○ | | 1つ目の覚えたい語の意味（`card_targets` のコピー） |
| ai_examples | jsonb | ○ | | ほかの例文 `[{ en, ja }]` |
| ai_trivia | text | ○ | | 豆知識 |
| ai_generated_at | timestamptz | ○ | | AI の解説を入れた日時 |
| review_box | smallint | | 0 | 記憶テストの段階 0〜6（[features.md](features.md#4-記憶テスト)） |
| review_due_at | timestamptz | ○ | | 次に出す日時（N日後の朝4時）。NULL = まだ一度も学習していない |
| last_reviewed_at | timestamptz | ○ | | 最後に答えた日時 |
| review_count | integer | | 0 | 答えた回数 |
| lapse_count | integer | | 0 | 「覚えていない」を押した回数 |
| ai_translation_form | text | ○ | | 1つ目の覚えたい語に対応する、和訳の中の部分（`card_targets` のコピー） |
| fsrs_stability | real | ○ | | FSRS の安定度（思い出せる確率が 90% に下がるまでの日数）。まだ答えていなければ NULL（[features.md](features.md#復習の間隔の決め方libfsrsjs)） |
| fsrs_difficulty | real | ○ | | FSRS の難しさ（1〜10） |

- 主キー: `id`
- 外部キー: `deck_id` → `decks.id`（単語帳を消すと消える）
- インデックス: `cards_deck_id_idx`（`deck_id`）、`cards_review_due_idx`（`deck_id, review_due_at`。今日出すカードを探す）

## card_targets

カードの覚えたい語。1枚に複数持てる。覚えたい語は、こちらが正しい値（`cards.target_*` はそのコピー）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| card_id | integer | | | カード |
| position | smallint | | 0 | 並び順（0 から） |
| word | text | | | 見出し（原形、またはイディオムのキー `figure sth out`） |
| form | text | | | 例文の中の形（`figured it out`）。必ず `cards.front` に含まれる |
| meaning | text | ○ | | この文での意味 |
| translation_form | text | ○ | | 和訳の中で対応する部分。必ず `cards.ai_translation` に含まれる（含まれなければ NULL） |

- 主キー: `id`
- 外部キー: `card_id` → `cards.id`（カードを消すと消える）
- インデックス: `card_targets_card_id_idx`（`card_id, position`）、`card_targets_word_idx`（`word`。登録ずみの語を探す）

## review_logs

記憶テストで「覚えている / 覚えていない」を押した記録。統計と、答えの取り消しに使う。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | bigint | | 連番 | 主キー |
| card_id | integer | ○ | | 答えたカード。カードを消すと NULL になる（記録は残す） |
| deck_id | integer | | | カードが入っていた単語帳。ユーザーの絞り込みに使う |
| remembered | boolean | | | true = 覚えている、false = 覚えていない |
| reviewed_at | timestamptz | | now() | 答えた日時 |
| prev_box | smallint | ○ | | 答える前の `cards.review_box`（取り消し用） |
| prev_due_at | timestamptz | ○ | | 答える前の `cards.review_due_at`（取り消し用） |
| prev_last_reviewed_at | timestamptz | ○ | | 答える前の `cards.last_reviewed_at`（取り消し用）。NULL = 初めて答えた（新しいカード。1日の上限の数に入る） |
| prev_stability | real | ○ | | 答える前の `cards.fsrs_stability`（取り消し用） |
| prev_difficulty | real | ○ | | 答える前の `cards.fsrs_difficulty`（取り消し用） |

- 主キー: `id`
- 外部キー: `card_id` → `cards.id`（カードを消すと NULL）、`deck_id` → `decks.id`（単語帳を消すと消える）
- インデックス: `review_logs_reviewed_at_idx`（`reviewed_at`。日ごとの集計）

## tags

タグの名前。全ユーザーで共有する。どの単語帳にも使われなくなったら消す。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| name | text | | | タグの名前 |

- 主キー: `id`
- 一意: `name`

## deck_tags

どの単語帳にどのタグを付けたか。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| deck_id | integer | | | 単語帳 |
| tag_id | integer | | | タグ |

- 主キー: `deck_id, tag_id`
- 外部キー: `deck_id` → `decks.id`、`tag_id` → `tags.id`（どちらも、消すと消える）
- インデックス: `deck_tags_tag_id_idx`（`tag_id`）

## settings

ユーザーごとの学習の設定。行がなければ英検2級（5,000語）・新しいカードは1日20枚・決まった間隔とみなす。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| level_key | text | | | レベルの種類（`eiken-2` など） |
| vocab_size | integer | | | 知っているとみなす語の数 |
| user_id | integer | ○ | | ユーザー。NULL はユーザー管理を入れる前のデータ |
| new_per_day | integer | ○ | 20 | 単語帳ごとに、1日に新しく出すカードの上限。NULL = 上限なし |
| scheduler | text | | 'fixed' | 復習の間隔の決め方。`fixed`（決まった間隔）/ `fsrs`（カードごとに合わせる） |

- 主キー: なし（`user_id` の一意インデックスで1人1行にする）
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- チェック: `vocab_size` は 1 以上。`new_per_day` は NULL か 1〜1000。`scheduler` は `fixed` か `fsrs`
- インデックス: `settings_user_id_idx`（一意、`user_id`）

## known_words

「知ってる」を押した語。字幕の解析で、知らない語の候補から外す。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| word | text | | | 語（原形） |
| created_at | timestamptz | | now() | 押した日時 |
| user_id | integer | ○ | | ユーザー。NULL はユーザー管理を入れる前のデータ |

- 主キー: なし（`user_id, word` の一意インデックス）
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- インデックス: `known_words_user_word_idx`（一意、`user_id, word`）

## study_time

勉強時間（[features.md](features.md#12-勉強時間libstudytimejslibstudyclockjs)）。単語を覚えた時間（記憶テストの画面で操作していた時間）と、
リスニングの時間（アプリの中で動画を再生していた時間）。画面から30秒ごとなどに少しずつ送られてくるので、
1行は「その間に勉強した秒数」。統計の画面で手で足した分も入る。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | bigint | | 連番 | 主キー |
| user_id | integer | | | 勉強した人 |
| deck_id | integer | ○ | | 勉強した単語帳。手で足した分・単語帳を消したあとは NULL |
| kind | text | | | `vocab`（単語）か `listening`（リスニング） |
| source | text | | 'auto' | `auto`（画面が測った）か `manual`（手で足した） |
| seconds | integer | | | 秒数。1以上（画面からは1回 600 秒まで、手で足すのは 600 分まで） |
| recorded_at | timestamptz | | now() | 記録した日時。日ごとの集計は日本時間で区切る |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）、`deck_id` → `decks.id`（単語帳を消すと NULL。時間の記録は残す）
- インデックス: `study_time_user_recorded_at_idx`（`user_id, recorded_at`。日ごとの集計）、`study_time_deck_id_idx`（`deck_id`）

## story_scenes

物語の場面（[features.md](features.md#6-覚えた語で物語を作るlibstoryjslibstorypromptjs)）。物語の単語帳の文を4文くらいずつの場面に分け、
場面ごとに絵を付ける。物語の単語帳を初めて開いたときに作る。絵は画像そのものを入れる（取り込んだ画像か、無料の画像生成サービスで作った画像）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| deck_id | integer | | | 物語の単語帳 |
| position | integer | | | 場面の順番（0から） |
| first_sentence | integer | | | 場面の最初の文（`decks.sentences` の番号、0から） |
| last_sentence | integer | | | 場面の最後の文 |
| prompt | text | | | 絵の指示文（英語）。初めは「絵のスタイル＋場面の英文」。利用者が直せる |
| image | bytea | ○ | | 絵（5MB まで）。NULL = まだない |
| image_type | text | ○ | | 画像の種類（`image/png` など）。中身の先頭のバイトで見分けたもの |
| image_source | text | ○ | | `upload`（取り込んだ）か `generated`（自動で作った） |
| image_updated_at | timestamptz | ○ | | 絵を変えた日時。画像の URL に付けて、古い絵がキャッシュで出ないようにする |

- 主キー: `id`
- 外部キー: `deck_id` → `decks.id`（単語帳を消すと消える）
- 一意: `(deck_id, position)`

## api_keys

API の鍵（[features.md](features.md#17-ai-のアプリとつなぐlibapikeysjslibmcpjsappapimcp)）。AI のアプリ（MCP のクライアント）から、
自分の単語帳・カードを読み、記憶テストの結果と、頼まれたカードの解説を書くときに使う。鍵そのものは保存しない（作ったときに一度だけ画面に出す）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| user_id | integer | | | 鍵の持ち主 |
| name | text | | | 鍵の名前（どの AI のアプリで使うか。30文字まで） |
| key_hash | text | | | 鍵の sha256（16進） |
| key_prefix | text | | | 鍵の先頭の8文字（`fck_` ＋4文字）。一覧で見分けるため |
| created_at | timestamptz | | now() | 作った日時 |
| last_used_at | timestamptz | ○ | | 最後に使った日時。NULL = まだ使っていない |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- 一意: `api_keys_hash_idx`（`key_hash`）
- インデックス: `api_keys_user_idx`（`user_id`）
- 1人5個まで（`lib/apiKeys.js`）

## api_rate

API の鍵ごとの、1分ごとの呼び出しの回数。使いすぎを止める（1分に60回まで）。1時間より古い行は、呼ばれたときに消す。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| key_id | integer | | | API の鍵 |
| window_start | timestamptz | | | その1分の始まり（`date_trunc('minute', now())`） |
| count | integer | | 0 | その1分に呼んだ回数 |

- 主キー: `(key_id, window_start)`
- 外部キー: `key_id` → `api_keys.id`（鍵を消すと消える）

## feature_requests

機能の要望（[features.md](features.md#18-機能の要望libfeaturerequestsjsapprequests)）。利用者が `/requests` から、分類された形で出す。ログインしていなくても出せる。
返事はしない（吸い上げのための仕組み）。管理者の画面（`/admin/requests`）で読む。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | bigint | | 連番 | 主キー |
| user_id | integer | ○ | | 出した人。ログインしていなければ NULL。アカウントを消すと NULL になる（要望は残す） |
| category | text | | | 何についての要望か（`make` 字幕からカードを作る / `study` 記憶テスト / `video` 動画・リスニング / `speech` 読み上げ / `translate` 和訳・解説 / `story` 物語 / `stats` 統計・勉強時間 / `shared` みんなの単語帳 / `mobile` スマートフォン・タブレット / `account` 登録・ログイン / `other` その他。`lib/featureRequestOptions.js`） |
| kind | text | | | どんな要望か（`new` 新しい機能 / `improve` 今の機能を良く / `confusing` わかりにくい / `bug` うまく動かない） |
| importance | smallint | | | どのくらい大事か（1 あるとうれしい / 2 ないと不便 / 3 ないと使い続けにくい） |
| situation | text | | | どんなときに困るか（1〜300文字。改行と空白はまとめる） |
| wish | text | | | どうなるとうれしいか（1〜300文字） |
| devices | text[] | | '{}' | 使っている端末（`pc` / `phone` / `tablet`。なくてもよい） |
| ip_hash | text | ○ | | 接続元のハッシュ（同じ接続元から1日5件までにするため）。1日たったら、1日1回の片付けで NULL にする |
| created_at | timestamptz | | now() | 出した日時 |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと NULL）
- チェック: `importance` は 1〜3、`situation`・`wish` は1〜300文字
- インデックス: `feature_requests_created_at_idx`（`created_at`）、`feature_requests_ip_idx`（`ip_hash, created_at`。ハッシュのある行だけ）

## card_ai_requests

カードの解説を、つないだ AI のアプリに頼んだ記録（試作。[features.md](features.md#17-ai-のアプリとつなぐlibapikeysjslibmcpjsappapimcp)）。
1枚に1行。もう一度頼むと同じ行を使う。だれの依頼かは、カード → 単語帳の持ち主（`decks.user_id`）で決まる。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| card_id | integer | | | 頼んだカード |
| requested_at | timestamptz | | now() | 頼んだ日時（この順に AI へ渡す） |
| done_at | timestamptz | ○ | | AI が解説を保存した日時。NULL = まだ（ほかの方法で解説がそろったカードは、NULL でも待ちに数えない） |

- 主キー: `card_id`
- 外部キー: `card_id` → `cards.id`（カードを消すと消える）
- インデックス: `card_ai_requests_pending_idx`（`requested_at, card_id`。`done_at` が NULL の行だけ）

## transcript_ai_requests

字幕の整えを、つないだ AI のアプリに頼んだ記録（試作。[features.md](features.md#字幕の整えを-ai-に頼む試作libtranscriptairequestsjsappdecksidimporttranscriptaipaneljs)）。
1冊に1行。もう一度頼むと同じ行を使う。長い字幕は何回かに分けて渡し、全部の回がそろったら単語帳の整えた文（`decks.sentences`）に入れる。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| deck_id | integer | | | 頼んだ単語帳 |
| transcript_hash | text | | | 頼んだときの字幕の sha256。今の字幕とちがえば、この依頼は使わない |
| level_label | text | | | 頼んだときのレベル（「英検2級（約 5,000 語）」など。AI に渡す） |
| parts | integer | | | 何回に分けて渡すか |
| results | jsonb | | | 回ごとの答え（整えた文の配列）。まだの回は null |
| requested_at | timestamptz | | now() | 頼んだ日時 |
| done_at | timestamptz | ○ | | 全部の回がそろって、整えた文に入れた日時。NULL = まだ |

- 主キー: `deck_id`
- 外部キー: `deck_id` → `decks.id`（単語帳を消すと消える）
- チェック: `parts` は 1〜200

## oauth_clients

つなぎに来るアプリの情報の控え（[auth.md](auth.md#claude-とつなぐoauth)）。`client_id` の URL から読み、1日は読み直さない。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| client_id | text | | | アプリの ID（`https://claude.ai/...` の URL） |
| name | text | | | アプリの名前（60文字まで） |
| redirect_uris | text[] | | | 許可のあとに戻ってよい URL（このほかに、アプリ側で決めた2種類だけに絞る） |
| fetched_at | timestamptz | | now() | 読んだ日時 |

- 主キー: `client_id`

## oauth_connections

利用者が許可した接続。消すと、その接続のトークンも消えて、すぐに使えなくなる。1人10個まで（こえたら、長く使っていないものを消す）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| user_id | integer | | | 許可した人 |
| client_id | text | | | つないだアプリ |
| resource | text | | | 使ってよい窓口の URL（このアプリの `/api/mcp`。ちがえば通さない） |
| created_at | timestamptz | | now() | つないだ日時 |
| last_used_at | timestamptz | ○ | | 最後に使った日時。NULL = まだ使っていない |
| rate_window | timestamptz | ○ | | 呼び出しを数えている1分の始まり |
| rate_count | integer | | 0 | その1分に呼んだ回数（60回まで） |

- 主キー: `id`
- 外部キー: `user_id` → `users.id`、`client_id` → `oauth_clients.client_id`（どちらも、消すと消える）
- インデックス: `oauth_connections_user_idx`（`user_id`）

## oauth_codes

許可したときにアプリへ渡すコード。5分で切れ、1回だけ使える。コードそのものは保存しない。期限から1日たったら、1日1回の片付けで消す。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| code_hash | text | | | コードの sha256（16進） |
| user_id | integer | | | 許可した人 |
| client_id | text | | | 許可したアプリ |
| redirect_uri | text | | | 戻った先（トークンに替えるとき、同じか確かめる） |
| code_challenge | text | | | PKCE（S256）の値 |
| resource | text | | | 使ってよい窓口の URL |
| expires_at | timestamptz | | | 期限 |
| used_at | timestamptz | ○ | | 使った日時。NULL = まだ使っていない |
| connection_id | integer | ○ | | 使ってできた接続（コードがまた使われたときに消す） |

- 主キー: `code_hash`
- 外部キー: `user_id` → `users.id`、`client_id` → `oauth_clients.client_id`（消すと消える）、`connection_id` → `oauth_connections.id`（消すと NULL）

## oauth_tokens

接続のトークン。トークンそのものは保存しない。期限が切れたら消す。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| token_hash | text | | | トークンの sha256（16進） |
| connection_id | integer | | | 接続 |
| kind | text | | | `access`（窓口を呼ぶ。1時間）/ `refresh`（更新用。30日） |
| expires_at | timestamptz | | | 期限 |
| used_at | timestamptz | ○ | | 更新用のトークンを使った日時（`access` では使わない） |

- 主キー: `token_hash`
- 外部キー: `connection_id` → `oauth_connections.id`（接続を消すと消える）
- チェック: `kind` は `access` / `refresh`
- インデックス: `oauth_tokens_connection_idx`（`connection_id`）

## push_subscriptions

毎日のお知らせ（Web プッシュ）の送り先。端末（ブラウザ）ごとに1行（[features.md](features.md#20-ホーム画面に追加と毎日のお知らせ)）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| id | integer | | 連番 | 主キー |
| user_id | integer | | | ユーザー |
| endpoint | text | | | ブラウザの会社のプッシュの窓口の URL（端末ごとに違う） |
| p256dh | text | | | お知らせの中身を暗号にする鍵（ブラウザが作る） |
| auth | text | | | 同上 |
| created_at | timestamptz | | now() | 登録した日時 |
| last_sent_on | date | ○ | | 最後にお知らせを送った日（日本時間、朝4時区切り）。1日1回までにする |

- 主キー: `id`
- 一意: `endpoint`
- 外部キー: `user_id` → `users.id`（ユーザーを消すと消える）
- インデックス: `push_subscriptions_user_id_idx`（`user_id`）

## schema_migrations

当てたマイグレーションのファイル名。`scripts/migrate.mjs` が作る（`db/migrations/` には入っていない）。

| 列 | 型 | NULL | 初期値 | 説明 |
| --- | --- | --- | --- | --- |
| name | text | | | ファイル名（`013_users.sql` など） |
| applied_at | timestamptz | | now() | 当てた日時 |

- 主キー: `name`
