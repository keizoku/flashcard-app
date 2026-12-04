"use client";

import { useEffect, useState } from "react";
import { subscribePush, unsubscribePush } from "./actions";

// 毎日のお知らせを、この端末で受け取る・やめる。
// iPhone・iPad では、ホーム画面に追加したアプリから開いたときだけ使える（Safari の画面のままでは使えない）
function base64ToBytes(b64) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export default function PushSettings({ publicKey }) {
  const [state, setState] = useState("loading"); // loading / unsupported / ios-browser / off / on / denied
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
    if (!supported) {
      setState(ios && !standalone ? "ios-browser" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    navigator.serviceWorker
      .getRegistration("/")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setState(sub ? "on" : "off"))
      .catch(() => setState("off"));
  }, []);

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKey) }));
      const r = await subscribePush(JSON.parse(JSON.stringify(sub)));
      if (r.error) {
        setError(r.error);
        return;
      }
      setState("on");
    } catch {
      setError("お知らせを受け取れるようにできませんでした");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } catch {
      setError("お知らせをやめられませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="push-settings">
      {state === "ios-browser" && (
        <p className="note small">
          iPhone・iPad では、先にホーム画面に追加してください（Safari の共有ボタン → 「ホーム画面に追加」）。
          追加したアイコンから開くと、ここでお知らせを受け取れるようになります。
        </p>
      )}
      {state === "unsupported" && <p className="note small">このブラウザでは、お知らせを受け取れません。</p>}
      {state === "denied" && (
        <p className="note small">お知らせが、ブラウザ（または端末）の設定で止められています。設定で許可してから、もう一度開いてください。</p>
      )}
      {state === "off" && (
        <button type="button" onClick={enable} disabled={busy}>
          {busy ? "準備中…" : "この端末でお知らせを受け取る"}
        </button>
      )}
      {state === "on" && (
        <p>
          この端末で受け取っています。{" "}
          <button type="button" className="secondary-button" onClick={disable} disabled={busy}>
            やめる
          </button>
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
