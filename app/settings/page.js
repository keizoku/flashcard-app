import Link from "next/link";
import { ChangePasswordForm, RegenerateRecoveryForm } from "@/app/auth/AuthForms";
import { logout } from "@/app/auth/actions";
import { PasskeyManager } from "@/app/auth/PasskeyButtons";
import ApiKeys from "@/app/account/ApiKeys";
import Connections from "@/app/account/Connections";
import DisplayNameForm from "@/app/account/DisplayNameForm";
import EndGuestButton from "@/app/try/EndGuestButton";
import { listApiKeys, MAX_API_KEY_NAME_LENGTH, MAX_API_KEYS } from "@/lib/apiKeys";
import { appOrigin, isHttpsApp } from "@/lib/appUrl";
import { requireUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { GUEST_LIMITS, guestHoursLeft } from "@/lib/guest";
import { listConnections } from "@/lib/oauth";
import { getOnboarding } from "@/lib/onboarding";
import { listPasskeys, MAX_PASSKEY_NAME_LENGTH } from "@/lib/passkeys";
import { getSettings } from "@/lib/settings";
import { getDisplayName, MAX_DISPLAY_NAME_LENGTH } from "@/lib/sharing";
import { totalLemmas } from "@/lib/vocab";
import KnownWords from "./KnownWords";
import SpeechSettings from "./SpeechSettings";
import SettingsForm from "./SettingsForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "設定 | フラッシュカード" };

// 設定: 学習（レベル・読み上げ・「知ってる」の語）と、アカウント・AI のアプリとのつなぎを、1つの画面にまとめる
export default async function SettingsPage() {
  const user = await requireUser();
  const guest = Boolean(user.guestExpiresAt);
  return (
    <main className="settings-page">
      <p className="back-link">
        <Link href="/">← 単語帳の一覧</Link>
      </p>
      <h1>設定</h1>
      <nav className="settings-toc" aria-label="設定の目次">
        <a href="#learning">学習</a>
        <a href="#account">{guest ? "おためし" : "アカウント"}</a>
        {!guest && <a href="#ai">AI とつなぐ</a>}
      </nav>
      {/* 中身をそのまま組み立てる（データを読む関数として呼ぶ） */}
      {await Learning({ userId: user.id })}
      {guest ? GuestAccount({ expiresAt: user.guestExpiresAt }) : await Account({ user })}
    </main>
  );
}

async function Learning({ userId }) {
  const settings = await getSettings(userId);
  // はじめの4ステップの途中なら、保存したあとにトップ（次のステップ）へ戻るボタンを出す
  const onboarding = await getOnboarding(userId);
  const { rows: known } = await pool.query("SELECT word FROM known_words WHERE user_id = $1 ORDER BY word", [userId]);
  return (
    <section aria-labelledby="learning">
      <h2 id="learning">学習</h2>
      <h3>レベル</h3>
      <p className="note">
        いまの設定: <strong>{settings.levelLabel}</strong>（上位 {settings.vocabSize.toLocaleString()} 語）
      </p>
      <SettingsForm levelKey={settings.levelKey} vocabSize={settings.vocabSize} nextHref={onboarding.show ? "/" : null} />
      <p className="note small">
        このほかに、「知ってる」を押した単語と、学習で「覚えた」（3回続けて「覚えている」）単語も「知っている」として扱います。カードにして学習中の単語を含む文は、覚えるまで新しい候補に出しません。
      </p>
      <h3>読み上げ</h3>
      <SpeechSettings />
      <h3>「知ってる」にした単語（{known.length} 語）</h3>
      <KnownWords words={known.map((r) => r.word)} />
      <p className="note small">
        単語の頻出度は <a href="https://github.com/rspeer/wordfreq">wordfreq</a>（CC BY-SA 4.0）のデータを使っています（原形で約{" "}
        {totalLemmas().toLocaleString()} 語）。
      </p>
    </section>
  );
}

async function Account({ user }) {
  const displayName = await getDisplayName(user.id);
  const passkeys = await listPasskeys(user.id);
  const apiKeys = await listApiKeys(user.id);
  const connections = await listConnections(user.id);
  const { rows } = await pool.query("SELECT recovery_code_hash IS NOT NULL AS has FROM users WHERE id = $1", [user.id]);
  const hasRecoveryCode = rows[0]?.has ?? false;
  const mcpUrl = `${appOrigin()}/api/mcp`;
  return (
    <>
      <section aria-labelledby="account">
        <h2 id="account">アカウント</h2>
        <p className="note">
          ログイン中の ID: <strong>{user.username}</strong>
        </p>
        {!hasRecoveryCode && (
          <p className="error" role="note">
            復旧コードがまだありません。パスワードを忘れたときに戻れるよう、下の「復旧コード」で作ってください。
          </p>
        )}
        <h3>表示名</h3>
        <DisplayNameForm initialName={displayName} maxLength={MAX_DISPLAY_NAME_LENGTH} />
        <h3>パスキー</h3>
        <PasskeyManager passkeys={passkeys} maxNameLength={MAX_PASSKEY_NAME_LENGTH} />
        <h3>パスワードを変更</h3>
        <ChangePasswordForm />
        <h3>復旧コード</h3>
        <p className="note small">
          パスワードを忘れたときに、パスワードを作り直すためのコードです。なくしたときは、ここで作り直します（前のコードは使えなくなります）。
        </p>
        <RegenerateRecoveryForm />
        <h3>ログアウト</h3>
        <form action={logout}>
          <button type="submit" className="secondary-button">
            ログアウト
          </button>
        </form>
      </section>
      <section aria-labelledby="ai">
        <h2 id="ai">AI のアプリとつなぐ</h2>
        <h3>
          Claude とつなぐ <span className="badge">試作</span>
        </h3>
        <Connections connections={connections} mcpUrl={mcpUrl} isPublic={isHttpsApp()} />
        <h3>API の鍵</h3>
        <ApiKeys keys={apiKeys} mcpUrl={mcpUrl} maxKeys={MAX_API_KEYS} maxNameLength={MAX_API_KEY_NAME_LENGTH} />
      </section>
    </>
  );
}

// おためしユーザー。表示名・パスキー・パスワード・AI とのつなぎは使えないので、削除までの時間と「おためしを終える」だけ
function GuestAccount({ expiresAt }) {
  return (
    <section aria-labelledby="account">
      <h2 id="account">おためし中</h2>
      <p>
        <strong>
          {new Date(expiresAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" })}
          （あと {guestHoursLeft(expiresAt)} 時間）に、アカウントごと自動で削除されます。
        </strong>
        作った単語帳・カード・学習の記録も、すべて消えます。
      </p>
      <p className="note">
        単語帳は {GUEST_LIMITS.decks} 冊まで、カードは全部で {GUEST_LIMITS.cards} 枚まで作れます。
        単語帳の公開・表示名・パスワード・パスキーは使えません。続けて使うときは、新規登録してください。
      </p>
      <h3>おためしを終える</h3>
      <p className="note small">今すぐ、アカウントと作ったものを削除します。</p>
      <EndGuestButton />
    </section>
  );
}
