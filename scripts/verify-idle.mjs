// verify-idle.mjs — hockey3d「idle 生動」獨立驗證(專屬 port 5412,自起 vite preview,不碰共用 MCP)
// 用法:node scripts/verify-idle.mjs   (先 npm run build)
// 驗:0 pageerror/0 console error + 主角 headGroup yaw 會動 + 觀眾手臂大幅擺動;存三張截圖到 scripts/shots/
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import playwright from "file:///C:/Users/HFP/node_modules/playwright/index.js";
const { chromium } = playwright;

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const SHOTS = join(__dirname, "shots");
mkdirSync(SHOTS, { recursive: true });
const PORT = 5412;
const HOST = "127.0.0.1";
const URL = `http://${HOST}:${PORT}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUrl(url, ms = 20000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try { const r = await fetch(url); if (r.ok || r.status < 500) return; } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error("preview not reachable: " + url);
}

const viteBin = join(ROOT, "node_modules", "vite", "bin", "vite.js");
const server = spawn(process.execPath, [viteBin, "preview", "--port", String(PORT), "--strictPort", "--host", HOST], { cwd: ROOT, stdio: "ignore" });

async function cleanup() {
  try { spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* ignore */ }
}

const errors = [];
let exitCode = 0;
try {
  await waitUrl(URL);
  await sleep(600);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE.ERROR: " + m.text()); });

  await page.goto(URL, { waitUntil: "networkidle" });
  await page.bringToFront();
  await sleep(500);

  // 開一場 vsai(用 dev hook)
  await page.evaluate(() => {
    const g = window.__hockey3d;
    g.applyPresentation({ modeId: "vsai", difficulty: "easy", frames: 5 });
    g.startMatch();
    // 隱藏 DOM 選單/結算蓋版(平時由按鈕處理),好讓截圖看得到 canvas 內的 3D 場景
    document.getElementById("homeScreen")?.classList.remove("visible");
    document.getElementById("matchOverlay")?.classList.remove("visible");
  });
  await sleep(1000);

  // 取樣 ~5 秒:主角 headGroup yaw + 觀眾手臂 rotation.x 的 min/max
  const samples = await page.evaluate(async () => {
    const g = window.__hockey3d;
    const out = { shooterYaw: [], goalieYaw: [], crowdArm: [], smile: [] };
    const c0 = g.crowdFigures[0].fig, c1 = g.crowdFigures[6].fig;
    for (let i = 0; i < 90; i++) {
      out.shooterYaw.push(g.shooter.userData.headGroup.rotation.y);
      out.goalieYaw.push(g.goalieFig.userData.headGroup.rotation.y);
      out.smile.push(g.shooter.userData.smile.scale.x);
      out.crowdArm.push(c0.leftArm.pivot.rotation.x, c1.rightArm.pivot.rotation.x);
      await new Promise((r) => setTimeout(r, 55));
    }
    const span = (a) => Math.max(...a) - Math.min(...a);
    return {
      shooterYawSpan: span(out.shooterYaw), goalieYawSpan: span(out.goalieYaw),
      smileSpan: span(out.smile),
      crowdArmMin: Math.min(...out.crowdArm), crowdArmMax: Math.max(...out.crowdArm),
      crowdArmSpan: span(out.crowdArm),
    };
  });

  // 截圖② 觀眾舉手人浪(右看台視角,等到手臂舉高的一幀)
  await page.evaluate(() => { window.__hockey3d.camView = 4; });
  await sleep(1400);
  await page.evaluate(async () => {
    const g = window.__hockey3d;
    for (let i = 0; i < 60; i++) {
      if (g.crowdFigures.some((c) => c.fig.leftArm.pivot.rotation.x < -2.2)) return;
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await page.screenshot({ path: "scripts/shots/2-crowd-wave.png".replace("scripts/shots", SHOTS) });

  // 截圖③ 全景(高空俯瞰)
  await page.evaluate(() => { window.__hockey3d.camView = 2; });
  await sleep(1300);
  await page.screenshot({ path: join(SHOTS, "3-full.png") });

  // 截圖① 臉部特寫(凍結 render loop → 手動把鏡頭擺到射手臉前 → 手動渲染一次)
  await page.evaluate(() => {
    const g = window.__hockey3d;
    g.render = () => {}; // 凍結遊戲每幀鏡頭覆蓋,好讓 portrait 相機不被蓋掉
    g.shooter.rotation.y = 0; // 讓射手正面朝 +z 拍臉
    const px = g.shooter.position.x, pz = g.shooter.position.z;
    const s = g.shooter.scale.x || 0.85;
    g.camera.position.set(px, 2.12 * s, pz + 1.2);
    g.camera.lookAt(px, 2.05 * s, pz);
    g.renderer.render(g.scene, g.camera);
  });
  await sleep(200);
  await page.screenshot({ path: join(SHOTS, "1-face.png") });

  await browser.close();

  // 判定
  const ok = samples.shooterYawSpan > 0.08 && samples.goalieYawSpan > 0.08 && samples.crowdArmSpan > 1.5 && errors.length === 0;
  console.log("=== hockey3d idle 驗證 ===");
  console.log("shooter headGroup yaw span:", samples.shooterYawSpan.toFixed(3), "(>0.08 需動)");
  console.log("goalie  headGroup yaw span:", samples.goalieYawSpan.toFixed(3), "(>0.08 需動)");
  console.log("shooter smile scale span :", samples.smileSpan.toFixed(3));
  console.log("crowd arm rotation.x     :", samples.crowdArmMin.toFixed(2), "→", samples.crowdArmMax.toFixed(2), "span", samples.crowdArmSpan.toFixed(2), "(>1.5 需大幅擺)");
  console.log("pageerror/console.error  :", errors.length);
  if (errors.length) errors.forEach((e) => console.log("  " + e));
  console.log("screenshots:", SHOTS);
  console.log(ok ? "RESULT: PASS ✅" : "RESULT: FAIL ❌");
  exitCode = ok ? 0 : 1;
} catch (e) {
  console.error("VERIFY CRASH:", e && e.stack || e);
  exitCode = 2;
} finally {
  await cleanup();
}
process.exit(exitCode);
