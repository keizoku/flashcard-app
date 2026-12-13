import base from "./playwright.config.mjs";

// 画面設計書（docs/screens.md）に載せる写真を撮るときの設定。
// 動かし方: docker compose run --rm e2e npm run screens（写真は docs/images/screens/ に入る）
export default { ...base, testMatch: "screens.shots.mjs", timeout: 180_000 };
