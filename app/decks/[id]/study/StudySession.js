"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import CardDetails from "@/app/components/CardDetails";
import SpeakButton from "@/app/components/SpeakButton";
import { getSpeechSettings, speak, stopSpeaking, useSpeechSettings } from "@/app/components/speech";
import { useVocabTimer } from "@/app/components/studyTimer";
import { useSwipeKeys } from "@/app/components/useSwipeKeys";
import VideoPlayer from "@/app/components/VideoPlayer";
import { findSpans, HighlightedMany } from "@/app/components/Highlighted";
import { setStudyMode, useStudyMode } from "@/app/components/studyMode";
import { blankHint, clipSeconds, clozeParts, STUDY_MODES } from "@/lib/studyModes";
import { trackSave, useWaitForSavesOnLeave } from "@/app/components/pendingSaves";
import { displayTarget } from "@/lib/format";
import { formatTime, videoUrl } from "@/lib/youtube";
import { recordReview, undoReview } from "./actions";

// 1枚ずつカードを出して、「覚えている / 覚えていない」を記録する。
// 「覚えていない」カードは、この回の最後にもう一度出す。
// 表の面で ← を押すと、前のカードに戻る（そのカードへの答えは取り消して、答え直せる）
// deckId が null のとき（苦手なカードの復習など、単語帳をまたぐとき）は、終わったら backHref に戻る
export default function StudySession({ deckId, cards, studyAll, backHref = null, backLabel = "単語帳に戻る" }) {
  const [queue, setQueue] = useState(cards);
  const [revealed, setRevealed] = useState(false);
  const [counts, setCounts] = useState({ remembered: 0, forgot: 0 });
  const [error, setError] = useState(null);
  // 答えるたびに、答える前の状態を積んでおく（前のカードに戻るため）
  const [history, setHistory] = useState([]);
  // 答えの面で「動画のこの場面」を押したカード（その場で動画を再生する）と、再生しているか
  const [videoCardId, setVideoCardId] = useState(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  // カードを出した回数。同じカードがもう一度出たとき（「もう一度」で続けて出るとき）も、出たことが分かるように
  const [shown, setShown] = useState(0);

  const card = queue[0];
  const speech = useSpeechSettings();
  // 出し方（ふつう・穴埋め・聞き取り）。穴埋めは覚えたい語のあるカード、聞き取りは全部のカードで使える
  const mode = useStudyMode();
  const cardMode = mode === "cloze" && !(card?.targets?.length > 0) ? "normal" : mode;
  const listenVideo = cardMode === "listen" && Boolean(card?.video_id);
  const listenPlayerRef = useRef(null);
  // 答えの保存が終わる前にリンクで移ったら、保存が終わってから移る（移った先で、今日の枚数が減っているように）
  useWaitForSavesOnLeave();

  // 「カードが出たら自動で読み上げる」設定なら、表の面（答えを考える面）を出したときに読み上げる
  // 穴埋めでは読み上げない（答えが分かってしまう）。聞き取りでは、動画がなければ必ず読み上げる（動画があれば動画の音）
  useEffect(() => {
    if (!card) return;
    if (cardMode === "listen" ? !listenVideo : cardMode === "normal" && getSpeechSettings().autoReadFront) speak(card.front);
    return () => stopSpeaking();
  }, [shown, card?.id, speech.autoReadFront, cardMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // めくったら（→ = わかった）読み上げを止める。答えの面では、自動では読み上げない（↑ で読み上げられる）
  useEffect(() => {
    if (revealed) stopSpeaking();
  }, [revealed]);
  const done = !card;
  // 単語を覚えた時間を測る。動画を再生している間はリスニングとして数えるので、こちらは止める。終わったあとも止める
  useVocabTimer({ deckId, paused: done || videoPlaying });
  const total = cards.length;
  const firstTimeLeft = queue.filter((c) => !c.retry).length;

  const answer = useCallback(
    (remembered) => {
      if (!card || !revealed) return;
      stopSpeaking(); // 答えの面で ↑ で読み上げていたら止める
      // 記録は裏で送り、画面はすぐ次のカードへ
      const saving = trackSave(recordReview(card.id, remembered)).then(
        (r) => {
          if (r.error) setError(r.error);
          return r;
        },
        () => {
          setError("記録できませんでした。ページを再読み込み（⌘R）してから、もう一度試してください");
          return {};
        }
      );
      setHistory((h) => [...h, { queue, counts, saving }]);
      setCounts((c) => (remembered ? { ...c, remembered: c.remembered + 1 } : { ...c, forgot: c.forgot + 1 }));
      setQueue((q) => (remembered ? q.slice(1) : [...q.slice(1), { ...card, retry: true }]));
      setShown((n) => n + 1);
      setRevealed(false);
    },
    [card, revealed, queue, counts]
  );

  // 前のカードに戻る。そのカードへの答えは取り消す
  const goBack = useCallback(() => {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setQueue(last.queue);
    setCounts(last.counts);
    setShown((n) => n + 1);
    setRevealed(false);
    setError(null);
    trackSave(last.saving.then((r) => (r.logId ? undoReview(r.logId) : { error: "前の答えを取り消せませんでした" })))
      .then((r) => r?.error && setError(r.error))
      .catch(() => setError("前の答えを取り消せませんでした。ページを再読み込み（⌘R）してください"));
  }, [history]);

  // キーボード:
  //   表の面   … → で答えを見る（スペース/Enter でも可）、← で前のカードに戻る
  //   答えの面 … ← または 1 で覚えていない、→ または 2 で覚えている
  //   どちらでも … ↑ で読み上げ、Shift+↑ でゆっくり読み上げ
  // iPhone・iPad では、カードのタップが → の代わり（答えを見る・覚えている）、
  // 左へのスワイプが ← の代わり（前のカードへ・覚えていない）。右へのスワイプではなにもしない
  useSwipeKeys({ keys: ["ArrowLeft"], tapKey: "ArrowRight", tapArea: ".study-card" });
  useEffect(() => {
    function onKey(e) {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea")) return;
      if (e.repeat) return; // キーの押しっぱなしで、めくって次へ進んでしまわないように
      if (e.key === "ArrowUp" && card) {
        // ↑ で読み上げ（Shift+↑ でゆっくり）。ページのスクロールはしない。
        // 穴埋めの表の面では読み上げない。聞き取りで動画があれば、動画の場面をもう一度流す
        e.preventDefault();
        if (listenVideo) listenPlayerRef.current?.playAt(card.start_seconds ?? 0);
        else if (!(cardMode === "cloze" && !revealed)) speak(card.front, e.shiftKey ? { rate: 0.7 } : {});
        return;
      }
      if (!revealed && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
      } else if (!revealed && (e.key === "ArrowRight" || e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && (e.key === "ArrowLeft" || e.key === "1")) {
        answer(false);
      } else if (revealed && (e.key === "ArrowRight" || e.key === "2")) {
        answer(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed, answer, goBack, card, cardMode, listenVideo]);

  if (done) {
    return (
      <div className="study-done">
        <h1>お疲れさまでした</h1>
        <p>
          {total} 枚を学習しました（覚えている {counts.remembered} 回 / 覚えていない {counts.forgot} 回）。
        </p>
        <p className="note small">
          覚えていたカードは、だんだん間隔をあけて出てきます（決め方は設定で変えられます）。
        </p>
        <div className="form-buttons">
          <button type="button" className="secondary-button" onClick={goBack}>
            ← 最後のカードに戻る
          </button>
          <Link href={backHref ?? `/decks/${deckId}`} className="button-link">
            {backLabel}
          </Link>
          {!studyAll && deckId && (
            <Link href={`/decks/${deckId}/study?all=1`} className="button-link">
              全カードをもう一度
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="study">
      <div className="study-progress">
        <span>
          残り {firstTimeLeft} 枚{queue.length > firstTimeLeft && `（＋やり直し ${queue.length - firstTimeLeft} 枚）`}
        </span>
        <span>
          覚えている {counts.remembered} / 覚えていない {counts.forgot}
        </span>
        <label className="study-mode">
          出し方
          <select value={mode} onChange={(e) => setStudyMode(e.target.value)}>
            {STUDY_MODES.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="study-bar" aria-hidden="true">
        <div style={{ width: `${((total - firstTimeLeft) / total) * 100}%` }} />
      </div>

      <section className="study-card" aria-live="polite">
        {card.retry && <span className="tag">もう一度</span>}
        {listenVideo && (
          <div className="listen-video">
            <VideoPlayer
              key={`${card.id}-${shown}`}
              ref={listenPlayerRef}
              videoId={card.video_id}
              deckId={deckId ?? card.deck_id}
              start={card.start_seconds}
              stopAfter={clipSeconds(card.front)}
              autoplay
              onPlayingChange={setVideoPlaying}
            />
            <button type="button" className="link-button" onClick={() => listenPlayerRef.current?.playAt(card.start_seconds ?? 0)}>
              ▶ もう一度聞く（↑）
            </button>
          </div>
        )}
        {!revealed && cardMode === "listen" ? (
          <p className="study-front listen-prompt">聞いて、意味を思い出しましょう</p>
        ) : !revealed && cardMode === "cloze" ? (
          <>
            <p className="study-front cloze">
              {clozeParts(card.front, findSpans(card.front, card.targets.map((t) => t.form), true)).map((p, i) =>
                p.blank ? (
                  <span key={i} className="cloze-blank" aria-label="空欄">
                    {blankHint(p.blank)}
                  </span>
                ) : (
                  p.text
                )
              )}
            </p>
            {card.ai_translation && <p className="cloze-hint">{card.ai_translation}</p>}
          </>
        ) : (
          <p className="study-front">
            <HighlightedMany text={card.front} forms={(card.targets ?? []).map((t) => t.form)} />
          </p>
        )}
        {!(cardMode === "cloze" && !revealed) && !listenVideo && (
          <div className="speak-row">
            <SpeakButton text={card.front} label="読み上げる（↑）" shortcut="↑" />
            <SpeakButton text={card.front} slow label="ゆっくり読み上げる（Shift+↑）" shortcut="Shift+↑" />
          </div>
        )}

        {revealed ? (
          <div className="study-back">
            {card.targets?.length > 0 && (
                <p className="card-word">{card.targets.map((t) => displayTarget(t.word)).join(" / ")}</p>
              )}
            {card.back && <p className="card-note">{card.back}</p>}
            <CardDetails card={card} />
            {card.video_id && !listenVideo && (
              <p className="card-actions">
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setVideoCardId(videoCardId === card.id ? null : card.id)}
                >
                  {videoCardId === card.id ? "動画を閉じる" : "▶ 動画のこの場面"}
                  {card.start_seconds !== null && `（${formatTime(card.start_seconds)}）`}
                </button>
                <a href={videoUrl(card.video_id, card.start_seconds)} target="_blank" rel="noreferrer">
                  YouTube で開く
                </a>
              </p>
            )}
            {card.video_id && !listenVideo && videoCardId === card.id && (
              <VideoPlayer
                key={card.id}
                videoId={card.video_id}
                deckId={deckId ?? card.deck_id}
                start={card.start_seconds}
                autoplay
                onPlayingChange={setVideoPlaying}
              />
            )}
          </div>
        ) : (
          <div className="study-front-actions">
            <button
              type="button"
              className="study-back-button"
              onClick={goBack}
              disabled={history.length === 0}
              aria-label="前のカードに戻る"
            >
              <kbd>←</kbd> 前へ
            </button>
            <button type="button" className="study-reveal" onClick={() => setRevealed(true)}>
              答えを見る <kbd>→</kbd>
            </button>
          </div>
        )}
      </section>

      {revealed && (
        <div className="study-answers">
          <button type="button" className="study-forgot" onClick={() => answer(false)}>
            覚えていない <kbd>←</kbd>
          </button>
          <button type="button" className="study-remembered" onClick={() => answer(true)}>
            覚えている <kbd>→</kbd>
          </button>
        </div>
      )}
      <p className="note small touch-only">
        {revealed ? "カードをタップで「覚えている」、左へスワイプで「覚えていない」" : "カードをタップで答えを見る、左へスワイプで前のカードに戻る"}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
