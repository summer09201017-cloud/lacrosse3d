import "./styles.css";
// lacrosse3d main.js —— UI 接線+比分+播報(字幕+mp3 人聲)
// 進攻:A/D 移位、W/S 調角度、按住空白鍵蓄力放開射門;防守:A/D(或拖曳)移動守門員!
import { HockeyGame, DIFFICULTY_PRESETS, GAME_MODES } from "./game.js";
import { AudioManager } from "./audio.js";
import { loadSettings, saveSettings } from "./storage.js";
import { speakLine, setVoiceEnabled } from "./voice.js";

const $ = (id) => document.getElementById(id);
const ui = {
  canvas: $("gameCanvas"),
  scoreSheet: $("scoreSheet"),
  powerPanel: $("powerPanel"), powerFill: $("powerFill"),
  statusMessage: $("statusMessage"), commentaryBar: $("commentaryBar"), strikeFlash: $("strikeFlash"),
  touchRoll: $("touchRoll"), touchLeft: $("touchLeft"), touchRight: $("touchRight"),
  menuButton: $("menuButton"), audioButton: $("audioButton"), cameraButton: $("cameraButton"),
  matchOverlay: $("matchOverlay"), overlayTitle: $("overlayTitle"), overlayText: $("overlayText"),
  overlayMenuButton: $("overlayMenuButton"), overlayReplayButton: $("overlayReplayButton"),
  homeScreen: $("homeScreen"), modeCardGrid: $("modeCardGrid"),
  framesSelect: $("framesSelect"), difficultySelect: $("difficultySelect"), audioSelect: $("audioSelect"),
  startMatchButton: $("startMatchButton"),
};

const settings = loadSettings();
let selectedMode = GAME_MODES[settings.modeId] ? settings.modeId : "vsai";
let selectedDifficulty = DIFFICULTY_PRESETS[settings.difficulty] ? settings.difficulty : "easy";
let selectedShots = [3, 5, 7].includes(settings.frames) ? settings.frames : 5;
let audioEnabled = settings.audioEnabled !== false;

const audio = new AudioManager();
audio.setEnabled(audioEnabled);
setVoiceEnabled(audioEnabled);

const game = new HockeyGame({ canvas: ui.canvas });
window.__lacrosse3d = game; // dev hook

function pushCommentary(sub, tone = "info", say = "") {
  const bar = ui.commentaryBar;
  if (!bar || !sub) return;
  bar.hidden = false;
  bar.dataset.tone = tone;
  bar.textContent = sub;
  bar.style.animation = "none";
  void bar.offsetWidth;
  bar.style.animation = "";
  if (say) speakLine(say);
}
function flash(text, ms = 1400) {
  ui.strikeFlash.hidden = false;
  ui.strikeFlash.textContent = text;
  ui.strikeFlash.style.animation = "none";
  void ui.strikeFlash.offsetWidth;
  ui.strikeFlash.style.animation = "";
  setTimeout(() => { ui.strikeFlash.hidden = true; }, ms);
}

const atkGo = () => (["aiming", "charging"].includes(game.phase) ? "打!" : "守住!");
game.onEvent = (event) => {
  switch (event.type) {
    case "match-start":
      audio.whistle();
      audio.startCrowd();
      pushCommentary("LA 2028 新項目——袋棍球射門對決開始!", "info", "歡迎來到袋棍球場!比賽開始!");
      break;
    case "turn":
      if (!event.attacking) pushCommentary(`${event.name} 準備射門——守住球門!`, "cool", "輪到阿福射門,守住球門!");
      break;
    case "count":
      if (event.n > 0) { audio.uiTap(); flash(String(event.n), 700); }
      else { audio.whistle(); flash(atkGo(), 800); }
      break;
    case "shot":
      audio.kick(0.5 + event.power * 0.5);
      break;
    case "board":
      audio.bounce();
      break;
    case "save":
      audio.cheer();
      if (event.byHuman) { flash("好撲救!", 1100); audio.crowdCheer(0.8); pushCommentary("你擋下來了!好撲救!", "hot", "守住了!好撲救!"); }
      else pushCommentary("被守門員擋下來了……再瞄準一點!", "cool", "被擋下來了!");
      break;
    case "goal":
      audio.horn(); audio.cheer(); audio.crowdCheer(1);
      flash("進球!🏒", 1500);
      pushCommentary(`${event.scorer} 進球!(${event.score[0]}:${event.score[1]})`, "hot", event.byHuman ? "漂亮的射門!進球!" : "被進了一球,穩住!");
      break;
    case "miss":
      audio.buzz();
      pushCommentary(event.saved ? "球被撥出去了!" : "偏了……沒進!", "cool", "");
      break;
    case "last-shot":
      pushCommentary("最後一球——決勝負!", "hot", "最後一球,加油!");
      break;
    case "status":
      pushCommentary(event.text, "info", "");
      break;
    case "match-end":
      audio.horn(); audio.cheer(); audio.crowdCheer(1);
      ui.matchOverlay.classList.add("visible");
      ui.overlayTitle.textContent = event.title;
      ui.overlayText.textContent = event.text;
      pushCommentary("終場!", "hot", "終場!比賽結束!");
      try { if (!['localhost','127.0.0.1'].includes(location.hostname)) {   // -done:玩完一局(t=本局秒數,/stats 使用次數與平均停留吃這個)
        var __dt = Math.round((Date.now() - (window.__matchT0 || Date.now())) / 1000);
        navigator.sendBeacon?.('https://hfpc-play-stats.summer09201017.workers.dev/api/ping?g=lacrosse3d-done&t=' + __dt);
      } } catch (_) {}
      break;
    default:
      break;
  }
};

// 比分板
game.onHud = (s) => {
  ui.statusMessage.textContent = s.message;
  { // 五鍵顯示切換(07-14):進攻=瞄準/蓄力/挑射,防守=四式撲救
    const atk = ["aiming", "charging"].includes(s.phase);
    const def = s.defending;
    for (const [id, show] of [["btnLob", atk], ["btnDiveL", def], ["btnDiveR", def], ["btnDiveUp", def], ["btnSpread", def], ["btnDiveUL", def], ["btnDiveUR", def]]) {
      const b = document.getElementById(id);
      if (b) { b.hidden = !show; b.disabled = def && (s.committed || (s.countdown || 0) > 0); } // 倒數中反灰
    }
    if (ui.touchLeft) ui.touchLeft.hidden = def;
    if (ui.touchRight) ui.touchRight.hidden = def;
    if (ui.touchRoll) ui.touchRoll.hidden = def;
  }
  ui.powerPanel.hidden = !s.charging;
  if (s.charging) ui.powerFill.style.transform = `scaleX(${s.power})`;
  if (s.defending) {
    ui.touchRoll.textContent = "A/D 移動守門員!";
    ui.touchRoll.disabled = true;
  } else if (["aiming", "charging"].includes(s.phase)) {
    const cd = s.countdown || 0;
    ui.touchRoll.textContent = cd > 0 ? `⏱ 倒數 ${cd}…(可先按住)` : "按住蓄力射門";
    ui.touchRoll.disabled = false; // 不反灰:倒數中按住=排隊
    const lobBtn = document.getElementById("btnLob");
    if (lobBtn) lobBtn.disabled = cd > 0;
  } else {
    ui.touchRoll.textContent = "按住蓄力射門";
    ui.touchRoll.disabled = s.phase !== "aiming" && s.phase !== "charging";
  }
  if (s.phase === "menu") { ui.scoreSheet.hidden = true; return; }
  ui.scoreSheet.hidden = false;
  let html = "<table><tr><th></th><th>進球</th></tr>";
  (s.players ?? []).forEach((p, pi) => {
    const active = pi === s.current && s.phase !== "done" ? " class='turn'" : "";
    html += `<tr${active}><td class="pname">${p.name}</td><td class="total">${s.score[pi]}</td></tr>`;
  });
  html += "</table>";
  html += `<div class="stones-left">第 ${Math.min(s.shotsTaken + 1, s.shotsTotal)}/${s.shotsTotal} 球</div>`;
  ui.scoreSheet.innerHTML = html;
};

// ── 鍵盤 ──
window.addEventListener("keydown", (e) => {
  if (e.target && ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
  if (["Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  if (game.phase === "menu" || game.phase === "done") return;
  audio.unlock();
  const defending = ["defending", "defAim"].includes(game.phase);
  if (defending) { // 守門六鍵——門後視角鏡像:玩家按「螢幕方向」,世界座標相反(07-14 修正)
    if (e.code === "KeyA" || e.code === "ArrowLeft") game.dive("right");
    if (e.code === "KeyD" || e.code === "ArrowRight") game.dive("left");
    if (e.code === "KeyW" || e.code === "ArrowUp") game.dive("up");
    if (e.code === "KeyS" || e.code === "ArrowDown") game.dive("spread");
    if (e.code === "KeyQ") game.dive("upright");
    if (e.code === "KeyE") game.dive("upleft");
  } else {
    if (e.code === "KeyA" || e.code === "ArrowLeft") game.moveAim(-0.07);
    if (e.code === "KeyD" || e.code === "ArrowRight") game.moveAim(0.07);
    if (e.code === "KeyW" || e.code === "ArrowUp") game.turnAim(-0.02);
    if (e.code === "KeyS" || e.code === "ArrowDown") game.turnAim(0.02);
    if (e.code === "KeyL" && !e.repeat) game.lobShot();
  }
  if (e.code === "Space" && !e.repeat) game.beginCharge();
  if (e.code === "KeyV" && !e.repeat) game.cycleCamView();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") game.endCharge();
});

// ── 單指流:拖曳=移位/移守門員;按住不動 0.25s=蓄力,放開=射門 ──
let press = null;
ui.canvas.addEventListener("pointerdown", (e) => {
  if (game.phase === "menu" || game.phase === "done") return;
  audio.unlock();
  press = {
    x: e.clientX, y: e.clientY, mode: "pending",
    timer: setTimeout(() => { if (press && press.mode === "pending" && game.phase === "aiming") { press.mode = "charge"; game.beginCharge(); } }, 250),
  };
});
window.addEventListener("pointermove", (e) => {
  if (!press) return;
  if (press.mode === "pending" && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) {
    clearTimeout(press.timer);
    press.mode = "drag";
  }
  if (press.mode === "drag") game.moveAim((e.movementX || 0) * 0.006);
});
window.addEventListener("pointerup", () => {
  if (!press) return;
  clearTimeout(press.timer);
  if (press.mode === "charge") game.endCharge();
  press = null;
});
window.addEventListener("pointercancel", () => { if (press) { clearTimeout(press.timer); game.cancelCharge(); press = null; } });
window.addEventListener("contextmenu", (e) => { if (e.target.closest(".touch-action") || e.target.id === "gameCanvas") e.preventDefault(); });

// 觸控鈕
ui.touchRoll.addEventListener("pointerdown", (e) => {
  e.preventDefault(); audio.unlock();
  try { ui.touchRoll.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  game.beginCharge();
});
ui.touchRoll.addEventListener("pointerup", (e) => { e.preventDefault(); game.endCharge(); });
let holdL = null, holdR = null;
ui.touchLeft.addEventListener("pointerdown", (e) => { e.preventDefault(); holdL = setInterval(() => game.moveAim(-0.05), 50); });
ui.touchRight.addEventListener("pointerdown", (e) => { e.preventDefault(); holdR = setInterval(() => game.moveAim(0.05), 50); });
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
  ui.touchLeft.addEventListener(ev, () => clearInterval(holdL));
  ui.touchRight.addEventListener(ev, () => clearInterval(holdR));
}

// HUD 鈕
ui.cameraButton.addEventListener("click", () => { audio.uiTap(); game.cycleCamView(); });
ui.menuButton.addEventListener("click", () => {
  audio.uiTap();
  audio.stopCrowd();
  game.phase = "menu";
  ui.homeScreen.classList.add("visible");
  ui.matchOverlay.classList.remove("visible");
  ui.scoreSheet.hidden = true;
});
const setAudio = (on) => {
  audioEnabled = on;
  audio.setEnabled(on);
  setVoiceEnabled(on);
  ui.audioButton.textContent = on ? "音效開啟" : "音效靜音";
  persist();
};
ui.audioButton.addEventListener("click", () => setAudio(!audioEnabled));
ui.audioSelect.addEventListener("change", (e) => setAudio(e.target.value === "on"));

function persist() {
  saveSettings({ modeId: selectedMode, difficulty: selectedDifficulty, frames: selectedShots, audioEnabled });
}
function syncMenu() {
  for (const c of ui.modeCardGrid.querySelectorAll(".mode-card")) c.classList.toggle("selected", c.dataset.mode === selectedMode);
  ui.difficultySelect.value = selectedDifficulty;
  ui.framesSelect.value = String(selectedShots);
  ui.audioSelect.value = audioEnabled ? "on" : "off";
}
ui.modeCardGrid.addEventListener("click", (e) => {
  const card = e.target.closest(".mode-card");
  if (!card) return;
  audio.unlock(); audio.uiTap();
  selectedMode = card.dataset.mode;
  syncMenu();
});
ui.difficultySelect.addEventListener("change", (e) => { selectedDifficulty = e.target.value; persist(); });
ui.framesSelect.addEventListener("change", (e) => { selectedShots = Number(e.target.value); persist(); });

ui.startMatchButton.addEventListener("click", () => {
  window.__matchT0 = Date.now();   // -done beacon 用:本局開始時間
  audio.unlock(); audio.uiTap();
  persist();
  game.applyPresentation({ modeId: selectedMode, difficulty: selectedDifficulty, frames: selectedShots });
  ui.homeScreen.classList.remove("visible");
  ui.matchOverlay.classList.remove("visible");
  game.startMatch();
});
ui.overlayReplayButton.addEventListener("click", () => {
  audio.uiTap();
  ui.matchOverlay.classList.remove("visible");
  game.startMatch();
});
ui.overlayMenuButton.addEventListener("click", () => {
  audio.uiTap();
  ui.matchOverlay.classList.remove("visible");
  game.phase = "menu";
  ui.homeScreen.classList.add("visible");
  ui.scoreSheet.hidden = true;
});

// 五鍵(07-14):挑射+守門四式
const btn = (id) => document.getElementById(id);
btn("btnLob")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.lobShot(); });
btn("btnDiveL")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("right"); }); // 鏡像
btn("btnDiveR")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("left"); }); // 鏡像
btn("btnDiveUp")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("up"); });
btn("btnSpread")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("spread"); });
btn("btnDiveUL")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("upright"); }); // 鏡像
btn("btnDiveUR")?.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); game.dive("upleft"); }); // 鏡像

const doResize = () => game.resize();
window.addEventListener("resize", doResize);
syncMenu();
doResize();
game.startLoop();


// ── 真實停留 -dwell(07-25 廣佈:開頁到離開單發回報,手機安全;/stats 真實平均+最近一次)──
(function () {
  if (["localhost", "127.0.0.1"].includes(location.hostname)) return;
  var _dwT0 = Date.now(), _dwSent = false;
  function _dwLeave() {
    if (_dwSent) return; _dwSent = true;
    var s = Math.round((Date.now() - _dwT0) / 1000);
    if (s >= 3 && s <= 1800 && navigator.sendBeacon)
      navigator.sendBeacon("https://hfpc-play-stats.summer09201017.workers.dev/api/ping?g=lacrosse3d-dwell&t=" + s);
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") _dwLeave(); });
  window.addEventListener("pagehide", _dwLeave);
})();
