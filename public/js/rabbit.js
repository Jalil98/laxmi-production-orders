// Kelinci di halaman login:
// - mata mengikuti arah mouse
// - mengintip ke kolom username saat mengetik
// - menutup mata dengan kedua tangan saat mengisi password
// - diklik: melompat dan bersuara. Untuk memakai suara sendiri, simpan file di
//   public/sounds/rabbit.mp3. Jika file tidak ada, dipakai suara cicit buatan.
(function () {
  const host = document.getElementById("rabbit");
  if (!host) return;

  const FUR = "#d9d1c0", FUR_DARK = "#bfb5a1", EAR = "#f2a9a1", WHITE = "#fbf8f2", LINE = "#6b5a4a";
  const EYES = [{ x: 96, y: 136 }, { x: 144, y: 136 }];

  const eye = (e, i) => `
    <g class="rb-eye">
      <ellipse cx="${e.x}" cy="${e.y}" rx="15" ry="18" fill="#fff" stroke="${LINE}" stroke-width="2"/>
      <g class="rb-iris" id="rbIris${i}">
        <circle cx="${e.x}" cy="${e.y + 2}" r="9.5" fill="#c98a2b"/>
        <circle cx="${e.x}" cy="${e.y + 2}" r="6" fill="#1d1712"/>
        <circle cx="${e.x + 3}" cy="${e.y - 1.5}" r="2.6" fill="#fff"/>
      </g>
      <g clip-path="url(#rbEyeClip${i})">
        <g class="rb-lid">
          <rect x="${e.x - 20}" y="${e.y - 60}" width="40" height="42" fill="${FUR}"/>
        </g>
      </g>
      <path class="rb-lash" d="M${e.x - 14} ${e.y + 3} q14 9 28 0" stroke="${LINE}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    </g>`;

  const paw = (cls, x) => `
    <g class="rb-paw ${cls}">
      <rect x="${x - 15}" y="236" width="30" height="170" rx="15" fill="${FUR}" stroke="${FUR_DARK}" stroke-width="1.5"/>
      <path d="M${x - 6} 238 v7 M${x} 237 v8 M${x + 6} 238 v7" stroke="${FUR_DARK}" stroke-width="1.6" stroke-linecap="round"/>
    </g>`;

  host.innerHTML = `
  <button type="button" class="rabbit" aria-label="Kelinci Laxmi. Klik untuk mendengar suaranya.">
    <svg viewBox="0 0 240 252" width="240" height="252" aria-hidden="true">
      <defs>
        <radialGradient id="rbHead" cx="45%" cy="38%" r="70%">
          <stop offset="0" stop-color="#ebe5d8"/><stop offset="1" stop-color="${FUR}"/>
        </radialGradient>
        ${EYES.map((e, i) => `<clipPath id="rbEyeClip${i}"><ellipse cx="${e.x}" cy="${e.y}" rx="15" ry="18"/></clipPath>`).join("")}
      </defs>
      <g class="rb-body">
        <g class="rb-ear rb-ear-l"><ellipse cx="88" cy="58" rx="19" ry="54" transform="rotate(-12 88 58)" fill="${FUR}" stroke="${FUR_DARK}" stroke-width="1.5"/>
          <ellipse cx="89" cy="62" rx="10" ry="42" transform="rotate(-12 89 62)" fill="${EAR}"/></g>
        <g class="rb-ear rb-ear-r"><ellipse cx="152" cy="58" rx="19" ry="54" transform="rotate(12 152 58)" fill="${FUR}" stroke="${FUR_DARK}" stroke-width="1.5"/>
          <ellipse cx="151" cy="62" rx="10" ry="42" transform="rotate(12 151 62)" fill="${EAR}"/></g>
        <ellipse cx="120" cy="258" rx="64" ry="62" fill="${FUR}"/>
        <ellipse cx="120" cy="262" rx="34" ry="46" fill="${WHITE}"/>
        <ellipse cx="120" cy="140" rx="70" ry="61" fill="url(#rbHead)" stroke="${FUR_DARK}" stroke-width="1.5"/>
        <path d="M106 84 q5 -16 13 -3 q5 -13 12 1" fill="${FUR}" stroke="${FUR_DARK}" stroke-width="1.5" stroke-linejoin="round"/>
        <ellipse cx="76" cy="164" rx="10" ry="7" fill="${EAR}" opacity=".45"/>
        <ellipse cx="164" cy="164" rx="10" ry="7" fill="${EAR}" opacity=".45"/>
        <ellipse cx="120" cy="168" rx="30" ry="20" fill="${WHITE}"/>
        <path d="M86 110 q9 -6 18 -1 M136 109 q9 -5 18 1" stroke="#a5806a" stroke-width="3.2" fill="none" stroke-linecap="round"/>
        ${EYES.map(eye).join("")}
        <path d="M114 156 q6 -5 12 0 q-2 6 -6 7 q-4 -1 -6 -7z" fill="#e9877f"/>
        <path class="rb-mouth" d="M110 168 q10 10 20 0" stroke="${LINE}" stroke-width="2.2" fill="#d9706a" stroke-linecap="round"/>
        ${paw("rb-paw-l", 82)}${paw("rb-paw-r", 158)}
      </g>
    </svg>
  </button>`;

  const root = host.querySelector(".rabbit");
  const svg = host.querySelector("svg");
  const irises = [0, 1].map((i) => host.querySelector("#rbIris" + i));
  const user = document.getElementById("username");
  const pass = document.getElementById("password");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Mata mengikuti mouse ----------
  function lookAt(px, py) {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const k = r.width / 240;
    EYES.forEach((e, i) => {
      const dx = px - (r.left + e.x * k);
      const dy = py - (r.top + e.y * k);
      const dist = Math.hypot(dx, dy) || 1;
      const m = Math.min(6, dist / 25);
      irises[i].setAttribute("transform", `translate(${((dx / dist) * m).toFixed(2)} ${((dy / dist) * m * 0.9).toFixed(2)})`);
    });
  }
  let lastMove = 0;
  document.addEventListener("mousemove", (e) => {
    if (document.activeElement === user) return;
    const now = performance.now();
    if (now - lastMove < 16) return;
    lastMove = now;
    lookAt(e.clientX, e.clientY);
  });

  // ---------- Mengintip saat mengetik username ----------
  function followCaret() {
    const r = user.getBoundingClientRect();
    const ratio = Math.min(1, (user.value.length || 0) / 22);
    lookAt(r.left + 20 + ratio * (r.width - 40), r.top + r.height / 2);
  }
  user.addEventListener("focus", followCaret);
  user.addEventListener("input", followCaret);

  // ---------- Tutup mata saat password ----------
  const shy = (on) => root.classList.toggle("shy", on);
  for (const el of [pass, document.getElementById("otpCode")]) {
    if (!el) continue;
    el.addEventListener("focus", () => shy(true));
    el.addEventListener("blur", () => shy(false));
  }

  // ---------- Kedip acak ----------
  function blinkLoop() {
    setTimeout(() => {
      if (!root.classList.contains("shy") && !reduceMotion) {
        root.classList.add("blink");
        setTimeout(() => root.classList.remove("blink"), 160);
      }
      blinkLoop();
    }, 2500 + Math.random() * 3500);
  }
  blinkLoop();

  // ---------- Suara ----------
  let audioCtx = null;
  let customSound = null;
  fetch("/sounds/rabbit.mp3", { method: "HEAD" })
    .then((r) => { if (r.ok && /audio/.test(r.headers.get("content-type") || "")) customSound = new Audio("/sounds/rabbit.mp3"); })
    .catch(() => {});

  function chipmunk() {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audioCtx.currentTime;
    // Tiga cicitan pendek bernada tinggi, seperti suara chipmunk.
    [[0, 1500, 2600], [0.13, 1700, 3000], [0.26, 1400, 2400], [0.42, 1900, 3200]].forEach(([at, f1, f2]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f1, t0 + at);
      osc.frequency.exponentialRampToValueAtTime(f2, t0 + at + 0.05);
      osc.frequency.exponentialRampToValueAtTime(f1 * 0.9, t0 + at + 0.09);
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.1);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + 0.11);
    });
  }
  function playSound() {
    if (customSound) {
      customSound.currentTime = 0;
      customSound.play().catch(chipmunk);
    } else {
      chipmunk();
    }
  }

  // ---------- Klik: lompat + suara ----------
  root.addEventListener("click", () => {
    playSound();
    if (reduceMotion) return;
    root.classList.remove("hop");
    void root.offsetWidth; // ulangi animasi
    root.classList.add("hop");
  });
  root.addEventListener("animationend", () => root.classList.remove("hop"));
})();
