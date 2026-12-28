import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { hasAiConnection } from "@/lib/oauth";
import { aiCaptionRequestText, CAPTION_HELP_TITLE, CAPTION_HELP_TITLE_ONLY } from "@/lib/aiCaptionRequest";
import { getSettings } from "@/lib/settings";
import { MAX_REGISTER_CARDS } from "@/lib/transcript";
import { getTranscriptAiStatus } from "@/lib/transcriptAiRequests";
import { CAPTION_HELP_CLOSED, CAPTION_HELP_COOKIE } from "@/lib/uiPrefs";
import { videoUrl } from "@/lib/youtube";
import AiCaptionHint from "./AiCaptionHint";
import CaptionHelp from "./CaptionHelp";
import ImportClient from "./ImportClient";

export const dynamic = "force-dynamic";

export default async function ImportPage({ params }) {
  const user = await requireUser();
  const { id } = await params;
  const deckId = Number(id);
  if (!Number.isSafeInteger(deckId) || deckId <= 0) notFound();

  const { rows } = await pool.query(
    "SELECT id, name, video_id, transcript FROM decks WHERE id = $1 AND user_id = $2",
    [deckId, user.id]
  );
  const deck = rows[0];
  if (!deck) notFound();
  const settings = await getSettings(user.id);
  const guest = Boolean(user.guestExpiresAt);
  const connected = await hasAiConnection(user.id);
  const aiStatus = connected ? await getTranscriptAiStatus(user.id, deck.id) : null;
  // 字幕のコピー方法: はじめは開いて出す。「閉じる」を押した人には1行だけ
  const helpClosed = (await cookies()).get(CAPTION_HELP_COOKIE)?.value === CAPTION_HELP_CLOSED;

  return (
    <main>
      <p className="back-link">
        <Link href={`/decks/${deck.id}`}>← {deck.name}</Link>
      </p>
      <h1>字幕から例文を追加</h1>
      <p className="note">
        いまのレベル: <strong>{settings.levelLabel}</strong>（上位 {settings.vocabSize.toLocaleString()} 語）{" "}
        <Link href="/settings">変更</Link>
      </p>
      {/* 1. Claude に取ってきてもらう（おためし中は AI のアプリとつなげないので出さない） */}
      {!guest && (
        <p className="caption-ways">
          <strong>字幕の入れ方は2つあります。</strong>
        </p>
      )}
      {!guest && (
        <AiCaptionHint
          connected={connected}
          requestText={aiCaptionRequestText({
            deckId: deck.id,
            deckName: deck.name,
            videoUrl: deck.video_id ? videoUrl(deck.video_id) : null,
          })}
        />
      )}
      {/* 2. 自分でコピーして貼る */}
      <CaptionHelp initialClosed={helpClosed} title={guest ? CAPTION_HELP_TITLE_ONLY : CAPTION_HELP_TITLE} />
      <ImportClient
        deckId={deck.id}
        initialUrl={deck.video_id ? videoUrl(deck.video_id) : ""}
        initialText={deck.transcript ?? ""}
        aiStatus={aiStatus}
        maxCards={MAX_REGISTER_CARDS}
      />
    </main>
  );
}
