
    (() => {
      // ===========================
      // AUDIO ENGINE (Web Audio API)
      // ===========================
      let audioCtx = null;
      let soundEnabled = true;

      function ensureAudio() {
        if (!soundEnabled) return null;
        if (!audioCtx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) audioCtx = new AC();
        }
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
        return audioCtx;
      }

      function playTone(freq, dur, type = 'sine', vol = 0.08, delay = 0) {
        const ctx = ensureAudio();
        if (!ctx) return;
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(vol, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }

      let noiseBuffer = null;
      function getNoiseBuffer(ctx) {
        if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
        const len = Math.floor(ctx.sampleRate * 0.5);
        noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        return noiseBuffer;
      }

      function playNoiseBurst(ctx, startOffset, duration, filterType, freqStart, freqEnd, q, gainPeak) {
        const src = ctx.createBufferSource();
        src.buffer = getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        const now = ctx.currentTime + startOffset;
        filter.frequency.setValueAtTime(freqStart, now);
        if (freqEnd && freqEnd !== freqStart) {
          filter.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
        }
        filter.Q.setValueAtTime(q, now);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(gainPeak, now + Math.min(0.006, duration * 0.2));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now, Math.random() * 0.25, duration + 0.02);
      }

      function playResonantKnock(ctx, startOffset, freq, dur, gainPeak, q = 14) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        osc.type = 'triangle';
        const now = ctx.currentTime + startOffset;
        osc.frequency.setValueAtTime(freq * 1.18, now);
        osc.frequency.exponentialRampToValueAtTime(freq, now + 0.012);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(freq, now);
        filter.Q.setValueAtTime(q, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }

      // Realistic Bakelite/ivory domino clack on wooden table + subtle rebound tap
      const sfxDominoClack = () => {
        const ctx = ensureAudio();
        if (!ctx) return;
        playNoiseBurst(ctx, 0, 0.022, 'highpass', 2400, 1400, 1.8, 0.28);
        playResonantKnock(ctx, 0, 1680, 0.048, 0.22, 12);
        playResonantKnock(ctx, 0, 2940, 0.032, 0.14, 18);
        playResonantKnock(ctx, 0.002, 210, 0.068, 0.28, 3.2);
        // tiny natural rebound click
        playNoiseBurst(ctx, 0.046, 0.014, 'highpass', 2600, 1800, 2, 0.11);
        playResonantKnock(ctx, 0.046, 1920, 0.026, 0.09, 14);
      };

      // Realistic crisp playing card snap/flick onto felt
      const sfxCardSnap = () => {
        const ctx = ensureAudio();
        if (!ctx) return;
        // card edge air slice & paper flex
        playNoiseBurst(ctx, 0, 0.062, 'bandpass', 1050, 3400, 2.2, 0.24);
        playNoiseBurst(ctx, 0.018, 0.036, 'highpass', 2600, 1900, 1.2, 0.12);
        // soft felt landing pat
        playNoiseBurst(ctx, 0.044, 0.032, 'lowpass', 520, 180, 0.9, 0.14);
      };

      // Realistic drawing a card off a deck (or domino tile slide)
      const sfxDraw = () => {
        const ctx = ensureAudio();
        if (!ctx) return;
        if (activeGame === 'domino') {
          playNoiseBurst(ctx, 0, 0.048, 'bandpass', 900, 1600, 2.4, 0.12);
          playResonantKnock(ctx, 0.038, 1520, 0.026, 0.1, 14);
        } else {
          // two-phase paper friction brush
          playNoiseBurst(ctx, 0, 0.075, 'bandpass', 1300, 2900, 1.9, 0.18);
          playNoiseBurst(ctx, 0.035, 0.048, 'highpass', 3100, 2200, 1.1, 0.09);
        }
      };

      // Realistic hardwood chess piece thud
      const sfxChessMove = () => {
        const ctx = ensureAudio();
        if (!ctx) return;
        playNoiseBurst(ctx, 0, 0.018, 'bandpass', 1200, 650, 1.6, 0.22);
        playResonantKnock(ctx, 0, 290, 0.065, 0.3, 4.5);
        playResonantKnock(ctx, 0, 740, 0.032, 0.1, 9);
      };

      // Realistic chess capture (sharp piece knock + board impact)
      const sfxChessCapture = () => {
        const ctx = ensureAudio();
        if (!ctx) return;
        playNoiseBurst(ctx, 0, 0.024, 'bandpass', 1800, 900, 1.8, 0.26);
        playResonantKnock(ctx, 0, 980, 0.038, 0.18, 10);
        playResonantKnock(ctx, 0.018, 250, 0.075, 0.34, 3.8);
      };
      const sfxCheck = () => {
        playTone(660, 0.09, 'triangle', 0.08, 0);
        playTone(520, 0.12, 'triangle', 0.08, 0.08);
      };
      const sfxWin = () => {
        playTone(523.25, 0.14, 'triangle', 0.09, 0);
        playTone(659.25, 0.14, 'triangle', 0.09, 0.11);
        playTone(783.99, 0.18, 'triangle', 0.1, 0.22);
        playTone(1046.5, 0.32, 'triangle', 0.11, 0.34);
      };
      const sfxLose = () => {
        playTone(330, 0.16, 'sawtooth', 0.05, 0);
        playTone(277, 0.16, 'sawtooth', 0.05, 0.14);
        playTone(220, 0.28, 'sawtooth', 0.05, 0.28);
      };

      // ===========================
      // CONFETTI
      // ===========================
      const confettiCanvas = document.getElementById('confetti-canvas');
      const cctx = confettiCanvas.getContext('2d');
      let confettiPieces = [];
      let confettiRAF = null;

      function resizeConfetti() {
        confettiCanvas.width = window.innerWidth;
        confettiCanvas.height = window.innerHeight;
      }
      window.addEventListener('resize', resizeConfetti);
      resizeConfetti();

      function launchConfetti() {
        const colors = ['#f0c048', '#2fd193', '#ff6b6b', '#4dabf7', '#ffffff'];
        confettiPieces = Array.from({ length: 90 }, () => ({
          x: Math.random() * confettiCanvas.width,
          y: -20 - Math.random() * 140,
          w: 7 + Math.random() * 6,
          h: 5 + Math.random() * 5,
          vx: (Math.random() - 0.5) * 4,
          vy: 2.8 + Math.random() * 3.6,
          rot: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.22,
          color: colors[Math.floor(Math.random() * colors.length)]
        }));
        if (confettiRAF) cancelAnimationFrame(confettiRAF);
        const tick = () => {
          cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
          confettiPieces.forEach(p => {
            p.x += p.vx; p.y += p.vy; p.rot += p.vr;
            cctx.save();
            cctx.translate(p.x, p.y);
            cctx.rotate(p.rot);
            cctx.fillStyle = p.color;
            cctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            cctx.restore();
          });
          confettiPieces = confettiPieces.filter(p => p.y < confettiCanvas.height + 30);
          if (confettiPieces.length > 0) confettiRAF = requestAnimationFrame(tick);
          else cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        };
        tick();
      }

      // ===========================
      // STORAGE & COMMON HELPERS
      // ===========================
      function loadStore(key, fallback) {
        try {
          const val = localStorage.getItem(key);
          return val ? JSON.parse(val) : fallback;
        } catch { return fallback; }
      }
      function saveStore(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
      }

      let toastTimer = null;
      function showToast(msg) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
      }

      function shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      }

      // Navigation tabs
      let activeGame = 'domino';
      const tabMap = {
        domino: [document.getElementById('tab-domino'), document.getElementById('view-domino')],
        cards: [document.getElementById('tab-cards'), document.getElementById('view-cards')],
        chess: [document.getElementById('tab-chess'), document.getElementById('view-chess')]
      };

      function switchGame(name) {
        if (isOnlineSession() && name !== onlineState.gameKey) {
          showToast(`أنت داخل غرفة ${GAME_NAMES[onlineState.gameKey]} — غادرها قبل تغيير اللعبة`);
          name = onlineState.gameKey;
        }
        activeGame = name;
        Object.keys(tabMap).forEach(k => {
          tabMap[k][0].classList.toggle('active', k === name);
          tabMap[k][1].classList.toggle('active', k === name);
        });
        ensureAudio();

      }

      tabMap.domino[0].addEventListener('click', () => switchGame('domino'));
      tabMap.cards[0].addEventListener('click', () => switchGame('cards'));
      tabMap.chess[0].addEventListener('click', () => switchGame('chess'));

      const btnSound = document.getElementById('btn-sound');
      btnSound.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        btnSound.textContent = soundEnabled ? 'الصوت: تشغيل' : 'الصوت: كتم';
        showToast(soundEnabled ? 'تم تشغيل الصوت' : 'تم كتم الصوت');
      });

      document.getElementById('btn-new').addEventListener('click', () => {
        if (isOnlineSession() && onlineState.role !== 'host') { showToast('بدء جولة جديدة متاح لمنشئ الغرفة'); return; }
        ensureAudio();
        if (activeGame === 'domino') startDominoRound();
        else if (activeGame === 'cards') startCardRound();
        else startChessGame();
      });

      // Result Modal
      const resultModal = document.getElementById('result-modal');
      document.getElementById('result-next-btn').addEventListener('click', () => {
        if (isOnlineSession() && onlineState.role !== 'host') { showToast('بانتظار منشئ الغرفة لبدء الجولة التالية'); return; }
        resultModal.classList.remove('open');
        if (activeGame === 'domino') {
          if (domState.playerScore >= 100 || domState.aiScore >= 100) {
            domState.playerScore = 0; domState.aiScore = 0;
            saveStore('wano_game_dom_scores', { p: 0, a: 0 });
          }
          startDominoRound();
        } else if (activeGame === 'cards') {
          startCardRound();
        } else {
          startChessGame();
        }
      });

      document.getElementById('result-reset-btn').addEventListener('click', () => {
        if (isOnlineSession() && onlineState.role !== 'host') { showToast('تصفير النتيجة متاح لمنشئ الغرفة'); return; }
        resultModal.classList.remove('open');
        if (activeGame === 'domino') {
          domState.playerScore = 0; domState.aiScore = 0;
          saveStore('wano_game_dom_scores', { p: 0, a: 0 });
          startDominoRound();
        } else if (activeGame === 'cards') {
          cardState.playerWins = 0; cardState.aiWins = 0;
          saveStore('wano_game_card_scores', { p: 0, a: 0 });
          startCardRound();
        } else {
          chessState.whiteWins = 0; chessState.blackWins = 0;
          saveStore('wano_game_chess_scores', { w: 0, b: 0 });
          startChessGame();
        }
      });

      function showResult(title, body, nextLabel = 'جولة جديدة') {
        document.getElementById('result-title').textContent = title;
        document.getElementById('result-body').textContent = body;
        document.getElementById('result-next-btn').textContent = nextLabel;
        resultModal.classList.add('open');
      }

      // Rules Modal
      const rulesModal = document.getElementById('rules-modal');
      document.getElementById('btn-rules').addEventListener('click', () => {
        const title = document.getElementById('rules-title');
        const list = document.getElementById('rules-list');
        if (activeGame === 'domino') {
          title.textContent = 'قوانين لعبة الدومينو';
          list.innerHTML = `
            <li>تبدأ كل جولة بـ <strong>7 قطع</strong> لكل لاعب و14 قطعة في كومة السحب.</li>
            <li>انقر على أي قطعة ذات إطار ذهبي لوضعها على الطرف المطابق على الطاولة.</li>
            <li>عندما تناسب القطعة الطرفين، ستظهر منطقتا وضع متوهجتان على <strong>اليسار</strong> و<strong>اليمين</strong> مباشرة داخل الساحة.</li>
            <li>استخدم أزرار <strong>− / +</strong> لتكبير أو تصغير السلسلة عندما تطول.</li>
            <li>أول من يفرغ يده يفوز بالجولة ويجمع نقاط قطع الخصم حتى <strong>100 نقطة</strong>.</li>
          `;
        } else if (activeGame === 'cards') {
          title.textContent = 'قوانين لعبة الورق (8 المجنونة)';
          list.innerHTML = `
            <li>تبدأ كل جولة بـ <strong>7 أوراق</strong> لكل لاعب وورقة واحدة مكشوفة في الوسط.</li>
            <li>العب ورقة تطابق <strong>النوع</strong> (♠ ♥ ♦ ♣) أو <strong>الرقم</strong> للورقة العليا.</li>
            <li>الورقة <strong>8</strong> مجنونة: يمكنك لعبها في أي وقت واختيار النوع المطلوب.</li>
            <li>إذا لم تتوفر ورقة مناسبة، اسحب من الكومة ثم العبها أو مرّر الدور.</li>
            <li>أول من ينهي جميع أوراقه يفوز بالجولة.</li>
          `;
        } else {
          title.textContent = 'قوانين الشطرنج';
          list.innerHTML = `
            <li>انقر على إحدى قطعك لتظهر جميع النقلات القانونية بنقاط أو حلقات أسر.</li>
            <li>يدعم الشطرنج جميع القوانين الرسمية: <strong>التبييت</strong>، <strong>الأخذ بالتجاوز</strong>، <strong>ترقية البيدق</strong>، <strong>كش</strong>، و<strong>كش مات</strong>.</li>
            <li>يمكنك التبديل بين <strong>ضد الكمبيوتر</strong> و<strong>لاعبان محلياً</strong> أو التراجع عن النقلة وقلب الرقعة.</li>
          `;
        }
        rulesModal.classList.add('open');
      });
      document.getElementById('rules-close-btn').addEventListener('click', () => rulesModal.classList.remove('open'));

      // ===========================
      // 1. DOMINO GAME ENGINE
      // ===========================
      const PIP_MAP = {
        0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8],
        4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
      };

      const savedDom = loadStore('wano_game_dom_scores', { p: 0, a: 0 });
      const domState = {
        playerHand: [], aiHand: [], boneyard: [], board: [],
        turn: 'player', selectedIndex: null, gameOver: false,
        consecutivePasses: 0, lastPlayedIdx: -1,
        playerScore: savedDom.p || 0, aiScore: savedDom.a || 0,
        zoom: 1, aiTimer: null
      };

      function updateDomZoom() {
        const board = document.getElementById('dom-board');
        board.style.transform = `scale(${domState.zoom})`;
        document.getElementById('dom-zoom-label').textContent = `${Math.round(domState.zoom * 100)}%`;
      }
      document.getElementById('dom-zoom-in').addEventListener('click', () => {
        domState.zoom = Math.min(1.25, +(domState.zoom + 0.1).toFixed(2));
        updateDomZoom();
      });
      document.getElementById('dom-zoom-out').addEventListener('click', () => {
        domState.zoom = Math.max(0.6, +(domState.zoom - 0.1).toFixed(2));
        updateDomZoom();
      });
      document.getElementById('dom-zoom-reset').addEventListener('click', () => {
        domState.zoom = 1;
        updateDomZoom();
      });

      function createDominoSet() {
        const set = [];
        for (let i = 0; i <= 6; i++) for (let j = i; j <= 6; j++) set.push({ a: i, b: j, id: `${i}-${j}` });
        return set;
      }
      const dominoSum = hand => hand.reduce((s, t) => s + t.a + t.b, 0);
      const boardEnds = () => domState.board.length ? { left: domState.board[0].left, right: domState.board[domState.board.length - 1].right } : null;

      function getPlayableSides(tile) {
        const ends = boardEnds();
        if (!ends) return { left: true, right: true };
        return {
          left: tile.a === ends.left || tile.b === ends.left,
          right: tile.a === ends.right || tile.b === ends.right
        };
      }
      const hasPlayableDomino = hand => hand.some(t => { const s = getPlayableSides(t); return s.left || s.right; });

      function placeDominoOnBoard(tile, side) {
        if (domState.board.length === 0) {
          domState.board.push({ left: tile.a, right: tile.b });
          domState.lastPlayedIdx = 0;
          return;
        }
        const ends = boardEnds();
        if (side === 'left') {
          const leftVal = tile.a === ends.left ? tile.b : tile.a;
          const rightVal = tile.a === ends.left ? tile.a : tile.b;
          domState.board.unshift({ left: leftVal, right: rightVal });
          domState.lastPlayedIdx = 0;
        } else {
          const leftVal = tile.a === ends.right ? tile.a : tile.b;
          const rightVal = tile.a === ends.right ? tile.b : tile.a;
          domState.board.push({ left: leftVal, right: rightVal });
          domState.lastPlayedIdx = domState.board.length - 1;
        }
      }

      function renderPipHalf(val) {
        const half = document.createElement('div');
        half.className = 'domino-half';
        const active = PIP_MAP[val] || [];
        for (let i = 0; i < 9; i++) {
          const cell = document.createElement('span');
          if (active.includes(i)) cell.className = `pip p${val}`;
          half.appendChild(cell);
        }
        return half;
      }

      function createDominoEl(v1, v2, orientation = 'vertical', extraClass = '') {
        const tile = document.createElement('div');
        tile.className = `domino-tile ${orientation} ${extraClass}`.trim();
        tile.appendChild(renderPipHalf(v1));
        const div = document.createElement('div');
        div.className = orientation === 'horizontal' ? 'domino-divider-v' : 'domino-divider-h';
        tile.appendChild(div);
        tile.appendChild(renderPipHalf(v2));
        return tile;
      }

      function renderDomino() {
        document.getElementById('dom-score-player').textContent = domState.playerScore;
        document.getElementById('dom-score-ai').textContent = domState.aiScore;
        document.getElementById('dom-boneyard-count').textContent = domState.boneyard.length;
        document.getElementById('dom-hand-pips').textContent = isOnlineSpectator() ? '—' : dominoSum(domState.playerHand);
        document.getElementById('dom-ai-count').textContent = `${domState.aiHand.length} قطع`;
        document.getElementById('dom-ai-badge').textContent = isOnlineSession() ? (isOnlineHost() ? (onlineState.guestName || 'اللاعب الثاني') : onlineState.hostName || 'المضيف') : 'الخصم الذكي';
        document.getElementById('dom-player-badge').textContent = isOnlineSpectator() ? 'مشاهدة' : isOnlineHost() ? onlineState.hostName : isOnlineGuest() ? onlineState.guestName : 'يدك';

        const isPlayerTurn = domState.turn === 'player' && !domState.gameOver;
        document.getElementById('dom-hud-player').classList.toggle('turn-active', isPlayerTurn);
        document.getElementById('dom-hud-ai').classList.toggle('turn-active', !isPlayerTurn && !domState.gameOver);
        document.getElementById('dom-player-badge').classList.toggle('active-turn', isPlayerTurn);
        document.getElementById('dom-ai-badge').classList.toggle('active-turn', !isPlayerTurn && !domState.gameOver);

        const aiHandEl = document.getElementById('dom-ai-hand');
        aiHandEl.innerHTML = '';
        for (let i = 0; i < domState.aiHand.length; i++) {
          const b = document.createElement('div');
          b.className = 'domino-back';
          aiHandEl.appendChild(b);
        }

        const boardEl = document.getElementById('dom-board');
        boardEl.innerHTML = '';
        const ends = boardEnds();
        document.getElementById('dom-left-end-label').innerHTML = ends ? `الطرف الأيسر: <strong>${ends.left}</strong>` : 'الطرف الأيسر: <strong>-</strong>';
        document.getElementById('dom-right-end-label').innerHTML = ends ? `الطرف الأيمن: <strong>${ends.right}</strong>` : 'الطرف الأيمن: <strong>-</strong>';

        if (domState.board.length === 0) {
          const empty = document.createElement('div');
          empty.style.cssText = 'color:rgba(255,255,255,0.62);font-size:0.95rem;padding:18px 28px;border:2px dashed rgba(240,192,72,0.3);border-radius:14px;direction:rtl;';
          empty.textContent = 'ابدأ بوضع أول قطعة في وسط الطاولة';
          boardEl.appendChild(empty);
        } else {
          if (domState.selectedIndex !== null && isPlayerTurn && ends) {
            const leftDrop = document.createElement('button');
            leftDrop.type = 'button';
            leftDrop.className = 'domino-drop-zone';
            leftDrop.textContent = `ضع هنا (${ends.left})`;
            leftDrop.addEventListener('click', () => executePlayerDominoMove(domState.selectedIndex, 'left'));
            boardEl.appendChild(leftDrop);
          }

          domState.board.forEach((b, idx) => {
            const isDouble = b.left === b.right;
            const cls = idx === domState.lastPlayedIdx ? 'last-played' : '';
            boardEl.appendChild(createDominoEl(b.left, b.right, isDouble ? 'board-vertical' : 'horizontal', cls));
          });

          if (domState.selectedIndex !== null && isPlayerTurn && ends) {
            const rightDrop = document.createElement('button');
            rightDrop.type = 'button';
            rightDrop.className = 'domino-drop-zone';
            rightDrop.textContent = `ضع هنا (${ends.right})`;
            rightDrop.addEventListener('click', () => executePlayerDominoMove(domState.selectedIndex, 'right'));
            boardEl.appendChild(rightDrop);
          }
        }

        const picker = document.getElementById('dom-end-picker');
        if (domState.selectedIndex !== null && isPlayerTurn && ends) {
          picker.style.display = 'flex';
          document.getElementById('dom-place-left').textContent = `ضع على اليسار (${ends.left})`;
          document.getElementById('dom-place-right').textContent = `ضع على اليمين (${ends.right})`;
        } else {
          picker.style.display = 'none';
        }

        const pHandEl = document.getElementById('dom-player-hand');
        pHandEl.innerHTML = '';
        const canPlayAny = hasPlayableDomino(domState.playerHand);

        domState.playerHand.forEach((tile, idx) => {
          if (isOnlineSpectator()) {
            const back = document.createElement('div');
            back.className = 'domino-back';
            pHandEl.appendChild(back);
            return;
          }
          const sides = getPlayableSides(tile);
          const playable = isPlayerTurn && (sides.left || sides.right) && !isOnlineSpectator();
          const selected = domState.selectedIndex === idx;
          const cls = selected ? 'playable selected' : playable ? 'playable' : isPlayerTurn ? 'dimmed' : '';
          const el = createDominoEl(tile.a, tile.b, 'vertical', cls);
          if (playable) el.addEventListener('click', () => handlePlayerDominoClick(idx));
          pHandEl.appendChild(el);
        });

        const drawBtn = document.getElementById('dom-draw-btn');
        const passBtn = document.getElementById('dom-pass-btn');
        drawBtn.textContent = `اسحب قطعة (${domState.boneyard.length})`;
        const shouldDraw = isPlayerTurn && !canPlayAny && domState.boneyard.length > 0;
        const shouldPass = isPlayerTurn && !canPlayAny && domState.boneyard.length === 0;
        drawBtn.disabled = !shouldDraw;
        drawBtn.classList.toggle('pulse', shouldDraw);
        passBtn.disabled = !shouldPass || isOnlineSpectator();
        drawBtn.disabled = drawBtn.disabled || isOnlineSpectator();
        passBtn.classList.toggle('pulse', shouldPass && !isOnlineSpectator());

        // Auto gentle zoom when chain grows long
        updateDomZoom();
        publishRoomSnapshot('domino');
      }

      const setDomStatus = msg => document.getElementById('dom-status').textContent = msg;

      function handlePlayerDominoClick(idx) {
        if (isOnlineSpectator() || domState.turn !== 'player' || domState.gameOver) return;
        const tile = domState.playerHand[idx];
        const sides = getPlayableSides(tile);
        const ends = boardEnds();
        if (!sides.left && !sides.right) return;

        if (!ends || (sides.left && !sides.right)) executePlayerDominoMove(idx, 'left');
        else if (sides.right && !sides.left) executePlayerDominoMove(idx, 'right');
        else if (ends.left === ends.right) executePlayerDominoMove(idx, 'right');
        else {
          domState.selectedIndex = domState.selectedIndex === idx ? null : idx;
          setDomStatus(domState.selectedIndex !== null ? 'القطعة تناسب الطرفين — انقر على منطقة الوضع المتوهجة' : 'دورك: اختر قطعة للعب');
          renderDomino();
        }
      }

      function executePlayerDominoMove(idx, side) {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'domino_play', index: idx, side }); return; }
        if (isOnlineSpectator()) return;
        const [tile] = domState.playerHand.splice(idx, 1);
        placeDominoOnBoard(tile, side);
        domState.selectedIndex = null;
        domState.consecutivePasses = 0;
        sfxDominoClack();
        if (domState.playerHand.length === 0) { finishDominoRound('player', 'emptied'); return; }
        domState.turn = 'ai';
        setDomStatus('الخصم الذكي يفكر...');
        renderDomino();
        if (!isOnlineSession()) domState.aiTimer = setTimeout(aiDominoTurn, 720);
      }

      document.getElementById('dom-place-left').addEventListener('click', () => { if (domState.selectedIndex !== null) executePlayerDominoMove(domState.selectedIndex, 'left'); });
      document.getElementById('dom-place-right').addEventListener('click', () => { if (domState.selectedIndex !== null) executePlayerDominoMove(domState.selectedIndex, 'right'); });
      document.getElementById('dom-cancel-pick').addEventListener('click', () => {
        domState.selectedIndex = null;
        setDomStatus('دورك: اختر قطعة للعب');
        renderDomino();
      });

      document.getElementById('dom-draw-btn').addEventListener('click', () => {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'domino_draw' }); return; }
        if (isOnlineSpectator() || domState.turn !== 'player' || domState.gameOver || domState.boneyard.length === 0) return;
        domState.playerHand.push(domState.boneyard.pop());
        sfxDraw();
        setDomStatus(hasPlayableDomino(domState.playerHand) ? 'سحبت قطعة مناسبة! يمكنك لعبها الآن.' : 'سحبت قطعة جديدة — استمر في السحب أو التمرير.');
        renderDomino();
      });

      document.getElementById('dom-pass-btn').addEventListener('click', () => {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'domino_pass' }); return; }
        if (isOnlineSpectator() || domState.turn !== 'player' || domState.gameOver) return;
        domState.consecutivePasses++;
        if (domState.consecutivePasses >= 2) { finishDominoBlocked(); return; }
        domState.turn = 'ai';
        setDomStatus('مرّرت الدور — الآن دور الخصم الذكي');
        renderDomino();
        if (!isOnlineSession()) domState.aiTimer = setTimeout(aiDominoTurn, 720);
      });

      function aiDominoTurn() {
        if (isOnlineSession() || domState.gameOver || domState.turn !== 'ai') return;
        while (!hasPlayableDomino(domState.aiHand) && domState.boneyard.length > 0) {
          domState.aiHand.push(domState.boneyard.pop());
          sfxDraw();
        }
        let best = null;
        domState.aiHand.forEach((tile, idx) => {
          const sides = getPlayableSides(tile);
          if (sides.left || sides.right) {
            const weight = tile.a + tile.b + (tile.a === tile.b ? 3 : 0);
            if (!best || weight > best.weight) best = { idx, side: sides.right ? 'right' : 'left', weight };
          }
        });
        if (!best) {
          domState.consecutivePasses++;
          showToast('الخصم مرّر الدور');
          if (domState.consecutivePasses >= 2) { finishDominoBlocked(); return; }
          domState.turn = 'player';
          setDomStatus('الخصم مرّر الدور — دورك الآن!');
          renderDomino();
          return;
        }
        const [tile] = domState.aiHand.splice(best.idx, 1);
        placeDominoOnBoard(tile, best.side);
        domState.consecutivePasses = 0;
        sfxDominoClack();
        if (domState.aiHand.length === 0) { finishDominoRound('ai', 'emptied'); return; }
        domState.turn = 'player';
        setDomStatus(`لعب الخصم [${tile.a}|${tile.b}] — دورك الآن!`);
        renderDomino();
      }

      function finishDominoBlocked() {
        const pSum = dominoSum(domState.playerHand);
        const aSum = dominoSum(domState.aiHand);
        if (pSum < aSum) finishDominoRound('player', 'blocked', aSum - pSum, pSum, aSum);
        else if (aSum < pSum) finishDominoRound('ai', 'blocked', pSum - aSum, pSum, aSum);
        else {
          domState.gameOver = true;
          renderDomino();
          setDomStatus('تعادل في التسكير!');
          showResult('تعادل!', `أُغلقت الطاولة بتساوي مجموع النقاط (${pSum} لكل لاعب).`);
        }
      }

      function finishDominoRound(winner, reason, customPts = null, pSum = null, aSum = null) {
        domState.gameOver = true;
        const pts = customPts !== null ? customPts : (winner === 'player' ? dominoSum(domState.aiHand) : dominoSum(domState.playerHand));
        if (winner === 'player') { domState.playerScore += pts; sfxWin(); launchConfetti(); }
        else { domState.aiScore += pts; sfxLose(); }
        saveStore('wano_game_dom_scores', { p: domState.playerScore, a: domState.aiScore });
        renderDomino();
        const matchOver = domState.playerScore >= 100 || domState.aiScore >= 100;
        const reasonTxt = reason === 'blocked' ? `أُغلقت اللعبة! مجموعك ${pSum} ومجموع الخصم ${aSum}.` : (winner === 'player' ? 'أفرغت يدك أولاً!' : 'أفرغ الخصم يده أولاً.');
        if (matchOver) {
          const youWon = domState.playerScore >= 100;
          setDomStatus(youWon ? 'مبروك! فزت بالمباراة!' : 'انتهت المباراة بفوز الخصم');
          showResult(youWon ? 'بطل الدومينو!' : 'انتهت المباراة', `${reasonTxt} النتيجة: أنت ${domState.playerScore} — الخصم ${domState.aiScore}.`, 'مباراة جديدة');
        } else {
          setDomStatus(winner === 'player' ? `فزت بالجولة (+${pts})` : `فاز الخصم بالجولة (+${pts})`);
          showResult(winner === 'player' ? 'فزت بالجولة!' : 'فاز الخصم بالجولة', `${reasonTxt} حصل الفائز على +${pts} نقطة. (أنت ${domState.playerScore} — الخصم ${domState.aiScore})`, 'الجولة التالية');
        }
      }

      function findHighestDoubleOwner(pHand, aHand) {
        for (let d = 6; d >= 0; d--) {
          if (pHand.some(t => t.a === d && t.b === d)) return 'player';
          if (aHand.some(t => t.a === d && t.b === d)) return 'ai';
        }
        return dominoSum(pHand) >= dominoSum(aHand) ? 'player' : 'ai';
      }

      function startDominoRound() {
        clearTimeout(domState.aiTimer);
        const deck = shuffle(createDominoSet());
        domState.playerHand = deck.slice(0, 7);
        domState.aiHand = deck.slice(7, 14);
        domState.boneyard = deck.slice(14);
        domState.board = [];
        domState.selectedIndex = null;
        domState.gameOver = false;
        domState.consecutivePasses = 0;
        domState.lastPlayedIdx = -1;
        domState.zoom = 1;
        const starter = findHighestDoubleOwner(domState.playerHand, domState.aiHand);
        domState.turn = starter;
        if (starter === 'player') {
          setDomStatus('دورك للبدء! اختر أي قطعة لوضعها في وسط الطاولة.');
          renderDomino();
        } else {
          setDomStatus('الخصم الذكي يبدأ الجولة...');
          renderDomino();
          domState.aiTimer = setTimeout(aiDominoTurn, 720);
        }
      }

      // ===========================
      // 2. CARD GAME ENGINE
      // ===========================
      const SUITS = {
        S: { sym: '♠', name: 'بستوني', color: 'black' },
        H: { sym: '♥', name: 'كبة', color: 'red' },
        D: { sym: '♦', name: 'ديناري', color: 'red' },
        C: { sym: '♣', name: 'سباتي', color: 'black' }
      };
      const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
      const savedCards = loadStore('wano_game_card_scores', { p: 0, a: 0 });
      const cardState = {
        deck: [], discard: [], playerHand: [], aiHand: [],
        activeSuit: 'S', turn: 'player', hasDrawnThisTurn: false,
        pendingWildIdx: null, gameOver: false,
        playerWins: savedCards.p || 0, aiWins: savedCards.a || 0, aiTimer: null
      };

      const createCardDeck = () => {
        const d = [];
        Object.keys(SUITS).forEach(suit => RANKS.forEach(rank => d.push({ suit, rank, id: `${rank}${suit}` })));
        return d;
      };
      const topDiscard = () => cardState.discard[cardState.discard.length - 1];
      const isCardPlayable = c => {
        const t = topDiscard();
        return !t || c.rank === '8' || c.suit === cardState.activeSuit || c.rank === t.rank;
      };
      const hasPlayableCard = h => h.some(isCardPlayable);

      function recycleDeckIfNeeded() {
        if (cardState.deck.length > 0 || cardState.discard.length <= 1) return;
        const top = cardState.discard.pop();
        cardState.deck = shuffle(cardState.discard);
        cardState.discard = [top];
        showToast('تم خلط كومة الورق مجدداً');
      }

      function createCardEl(card, extraClass = '') {
        const meta = SUITS[card.suit];
        const el = document.createElement('div');
        el.className = `playing-card ${meta.color} ${card.rank === '8' ? 'wild-card' : ''} ${extraClass}`.trim();
        el.innerHTML = `
          <div class="card-corner"><span>${card.rank}</span><span>${meta.sym}</span></div>
          <div class="card-center">${card.rank === '8' ? '★' : meta.sym}</div>
          <div class="card-corner bottom"><span>${card.rank}</span><span>${meta.sym}</span></div>
        `;
        return el;
      }

      function renderCards() {
        document.getElementById('card-wins-player').textContent = cardState.playerWins;
        document.getElementById('card-wins-ai').textContent = cardState.aiWins;
        document.getElementById('card-deck-count').textContent = cardState.deck.length;
        document.getElementById('card-pile-num').textContent = cardState.deck.length;
        document.getElementById('card-ai-count').textContent = `${cardState.aiHand.length} أوراق`;
        document.getElementById('card-ai-badge').textContent = isOnlineSession() ? (isOnlineHost() ? (onlineState.guestName || 'اللاعب الثاني') : onlineState.hostName || 'المضيف') : 'الخصم الذكي';
        document.getElementById('card-player-badge').textContent = isOnlineSpectator() ? 'مشاهدة' : isOnlineHost() ? onlineState.hostName : isOnlineGuest() ? onlineState.guestName : 'يدك';
        const sMeta = SUITS[cardState.activeSuit];
        document.getElementById('card-active-suit').textContent = `${sMeta.sym} ${sMeta.name}`;
        const pill = document.getElementById('card-suit-pill');
        pill.textContent = `${sMeta.sym} ${sMeta.name}`;
        pill.className = `suit-indicator ${sMeta.color}`;

        const isPlayerTurn = cardState.turn === 'player' && !cardState.gameOver;
        document.getElementById('card-hud-player').classList.toggle('turn-active', isPlayerTurn);
        document.getElementById('card-hud-ai').classList.toggle('turn-active', !isPlayerTurn && !cardState.gameOver);
        document.getElementById('card-player-badge').classList.toggle('active-turn', isPlayerTurn);
        document.getElementById('card-ai-badge').classList.toggle('active-turn', !isPlayerTurn && !cardState.gameOver);

        const aiEl = document.getElementById('card-ai-hand');
        aiEl.innerHTML = '';
        for (let i = 0; i < cardState.aiHand.length; i++) {
          const b = document.createElement('div');
          b.className = 'card-back';
          aiEl.appendChild(b);
        }

        const discEl = document.getElementById('card-discard-top');
        discEl.innerHTML = '';
        if (topDiscard()) discEl.appendChild(createCardEl(topDiscard()));

        const pEl = document.getElementById('card-player-hand');
        pEl.innerHTML = '';
        const canPlayAny = hasPlayableCard(cardState.playerHand);
        cardState.playerHand.forEach((card, idx) => {
          if (isOnlineSpectator()) {
            const back = document.createElement('div');
            back.className = 'card-back';
            pEl.appendChild(back);
            return;
          }
          const playable = isPlayerTurn && isCardPlayable(card);
          const el = createCardEl(card, playable ? 'playable' : isPlayerTurn ? 'dimmed' : '');
          if (playable) el.addEventListener('click', () => handlePlayerCardClick(idx));
          pEl.appendChild(el);
        });

        const canDraw = isPlayerTurn && !cardState.hasDrawnThisTurn;
        const mustDraw = canDraw && !canPlayAny;
        const drawBtn = document.getElementById('card-draw-btn');
        const passBtn = document.getElementById('card-pass-btn');
        drawBtn.disabled = !canDraw;
        drawBtn.classList.toggle('pulse', mustDraw);
        document.getElementById('card-draw-pile').classList.toggle('pulse', mustDraw);
        passBtn.disabled = !(isPlayerTurn && cardState.hasDrawnThisTurn) || isOnlineSpectator();
        drawBtn.disabled = drawBtn.disabled || isOnlineSpectator();
        document.getElementById('card-draw-pile').style.pointerEvents = isOnlineSpectator() ? 'none' : '';
        publishRoomSnapshot('cards');
      }

      const setCardStatus = msg => document.getElementById('card-status').textContent = msg;
      const suitModal = document.getElementById('suit-modal');
      document.querySelectorAll('.suit-choice').forEach(btn => {
        btn.addEventListener('click', () => {
          suitModal.classList.remove('open');
          if (cardState.pendingWildIdx !== null) {
            completePlayerCardMove(cardState.pendingWildIdx, btn.dataset.suit);
            cardState.pendingWildIdx = null;
          }
        });
      });

      function handlePlayerCardClick(idx) {
        if (isOnlineSpectator() || cardState.turn !== 'player' || cardState.gameOver) return;
        const card = cardState.playerHand[idx];
        if (!isCardPlayable(card)) return;
        if (card.rank === '8') { cardState.pendingWildIdx = idx; suitModal.classList.add('open'); return; }
        completePlayerCardMove(idx, card.suit);
      }

      function completePlayerCardMove(idx, nextSuit) {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'cards_play', index: idx, nextSuit }); return; }
        if (isOnlineSpectator()) return;
        applyCardMoveForSide('player', idx, nextSuit);
      }

      function applyCardMoveForSide(side, idx, nextSuit) {
        if (cardState.gameOver || cardState.turn !== side) return;
        const hand = side === 'player' ? cardState.playerHand : cardState.aiHand;
        if (!hand[idx] || !isCardPlayable(hand[idx])) return;
        const [card] = hand.splice(idx, 1);
        cardState.discard.push(card);
        cardState.activeSuit = card.rank === '8' && SUITS[nextSuit] ? nextSuit : card.suit;
        cardState.hasDrawnThisTurn = false;
        sfxCardSnap();
        if (hand.length === 0) { finishCardRound(side); return; }
        cardState.turn = side === 'player' ? 'ai' : 'player';
        setCardStatus(side === 'player' ? (card.rank === '8' ? `اخترت نوع ${SUITS[cardState.activeSuit].name} — دور الخصم` : 'دور اللاعب الآخر...') : `لعب الخصم ${card.rank}${SUITS[card.suit].sym} — دورك الآن!`);
        renderCards();
        if (!isOnlineSession() && cardState.turn === 'ai') cardState.aiTimer = setTimeout(aiCardTurn, 760);
      }

      function playerDrawCard() {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'cards_draw' }); return; }
        if (isOnlineSpectator() || cardState.turn !== 'player' || cardState.gameOver || cardState.hasDrawnThisTurn) return;
        applyCardDrawForSide('player');
      }

      function applyCardDrawForSide(side) {
        if (cardState.turn !== side || cardState.gameOver || cardState.hasDrawnThisTurn) return;
        recycleDeckIfNeeded();
        if (cardState.deck.length === 0) {
          cardState.hasDrawnThisTurn = true;
          setCardStatus('الكومة فارغة — يمكنك التمرير.');
          renderCards(); return;
        }
        const card = cardState.deck.pop();
        (side === 'player' ? cardState.playerHand : cardState.aiHand).push(card);
        cardState.hasDrawnThisTurn = true;
        sfxDraw();
        setCardStatus(isCardPlayable(card) ? `سُحبت ورقة ${card.rank}${SUITS[card.suit].sym} — يمكنك لعبها أو التمرير.` : 'سُحبت ورقة — يمكنك التمرير.');
        renderCards();
      }

      document.getElementById('card-draw-btn').addEventListener('click', playerDrawCard);
      document.getElementById('card-draw-pile').addEventListener('click', playerDrawCard);
      document.getElementById('card-pass-btn').addEventListener('click', () => {
        if (isOnlineGuest()) { sendOnlineAction({ type: 'cards_pass' }); return; }
        if (isOnlineSpectator() || cardState.turn !== 'player' || cardState.gameOver || !cardState.hasDrawnThisTurn) return;
        applyCardPassForSide('player');
      });

      function applyCardPassForSide(side) {
        if (cardState.gameOver || cardState.turn !== side || !cardState.hasDrawnThisTurn) return;
        cardState.hasDrawnThisTurn = false;
        cardState.turn = side === 'player' ? 'ai' : 'player';
        setCardStatus(side === 'player' ? 'مرّرت الدور — دور اللاعب الآخر' : 'مرّر الخصم الدور — دورك الآن');
        renderCards();
        if (!isOnlineSession() && cardState.turn === 'ai') cardState.aiTimer = setTimeout(aiCardTurn, 720);
      }

      function aiCardTurn() {
        if (isOnlineSession() || cardState.gameOver || cardState.turn !== 'ai') return;
        let idx = cardState.aiHand.findIndex(c => c.rank !== '8' && isCardPlayable(c));
        if (idx === -1) idx = cardState.aiHand.findIndex(isCardPlayable);
        if (idx === -1) {
          recycleDeckIfNeeded();
          if (cardState.deck.length > 0) {
            const drawn = cardState.deck.pop();
            cardState.aiHand.push(drawn);
            sfxDraw();
            if (isCardPlayable(drawn)) idx = cardState.aiHand.length - 1;
          }
        }
        if (idx === -1) {
          cardState.turn = 'player';
          showToast('الخصم سحب ورقة ومرّر الدور');
          setCardStatus('الخصم مرّر الدور — دورك الآن!');
          renderCards(); return;
        }
        const [card] = cardState.aiHand.splice(idx, 1);
        cardState.discard.push(card);
        if (card.rank === '8') {
          const counts = { S: 0, H: 0, D: 0, C: 0 };
          cardState.aiHand.forEach(c => { if (c.rank !== '8') counts[c.suit]++; });
          cardState.activeSuit = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
          showToast(`الخصم لعب 8 وغيّر النوع إلى ${SUITS[cardState.activeSuit].name}`);
        } else cardState.activeSuit = card.suit;
        sfxCardSnap();
        if (cardState.aiHand.length === 0) { finishCardRound('ai'); return; }
        cardState.turn = 'player';
        setCardStatus(`لعب الخصم ${card.rank}${SUITS[card.suit].sym} — دورك الآن!`);
        renderCards();
      }

      function finishCardRound(winner) {
        cardState.gameOver = true;
        if (winner === 'player') { cardState.playerWins++; sfxWin(); launchConfetti(); }
        else { cardState.aiWins++; sfxLose(); }
        saveStore('wano_game_card_scores', { p: cardState.playerWins, a: cardState.aiWins });
        renderCards();
        setCardStatus(winner === 'player' ? 'أفرغت أوراقك وفزت!' : 'فاز الخصم بهذه الجولة');
        showResult(winner === 'player' ? 'فزت بالجولة!' : 'فاز الخصم بالجولة', `النتيجة: أنت ${cardState.playerWins} — الخصم ${cardState.aiWins}.`, 'جولة جديدة');
      }

      function startCardRound() {
        clearTimeout(cardState.aiTimer);
        suitModal.classList.remove('open');
        const deck = shuffle(createCardDeck());
        cardState.playerHand = deck.splice(0, 7);
        cardState.aiHand = deck.splice(0, 7);
        let firstIdx = deck.findIndex(c => c.rank !== '8');
        if (firstIdx === -1) firstIdx = 0;
        const [first] = deck.splice(firstIdx, 1);
        cardState.deck = deck;
        cardState.discard = [first];
        cardState.activeSuit = first.suit;
        cardState.turn = 'player';
        cardState.hasDrawnThisTurn = false;
        cardState.pendingWildIdx = null;
        cardState.gameOver = false;
        setCardStatus(`بدأت الجولة! طابق ${first.rank} أو نوع ${SUITS[first.suit].name} أو العب 8.`);
        renderCards();
      }

      // ===========================
      // 3. CHESS ENGINE (Full Rules + Crisp SVG + Smooth AI)
      // ===========================
      const PIECE_SVG = {
        K: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><g fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"><path d="M22.5 11.6V6M20 8h5" fill="none" stroke-linecap="round"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M12.5 37c5.5 3.5 14.5 3.5 20 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7"/><path d="M12.5 30c5.5-3 14.5-3 20 0M12.5 33.5c5.5-3 14.5-3 20 0M12.5 37c5.5-3 14.5-3 20 0" fill="none"/></g></svg>`,
        Q: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><g fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"><circle cx="6" cy="12" r="2.2"/><circle cx="14" cy="9" r="2.2"/><circle cx="22.5" cy="8" r="2.2"/><circle cx="31" cy="9" r="2.2"/><circle cx="39" cy="12" r="2.2"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-0.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/></g></svg>`,
        R: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><g fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path d="M11 14h23" fill="none"/></g></svg>`,
        B: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><g fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.3"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" stroke-linecap="round"/></g></svg>`,
        N: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><g fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="15" cy="15.5" r="1.2" fill="${s}"/></g></svg>`,
        P: (f, s) => `<svg class="chess-piece" viewBox="0 0 45 45"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="${f}" stroke="${s}" stroke-width="1.6" stroke-linejoin="round"/></svg>`
      };

      const renderPieceSvg = piece => {
        if (!piece) return '';
        const isW = piece === piece.toUpperCase();
        return PIECE_SVG[piece.toUpperCase()](isW ? '#fffdf8' : '#232827', isW ? '#1d2221' : '#e8dec8');
      };

      const PIECE_VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
      const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

      const savedChess = loadStore('wano_game_chess_scores', { w: 0, b: 0 });
      const chessState = {
        board: [],
        turn: 'w',
        castling: { wK: true, wQ: true, bK: true, bQ: true },
        enPassant: null,
        selected: null,
        legalMoves: [],
        lastMove: null,
        history: [],
        movesLog: [],
        capturedByWhite: [],
        capturedByBlack: [],
        mode: 'ai',
        flipped: false,
        gameOver: false,
        pendingPromo: null,
        whiteWins: savedChess.w || 0,
        blackWins: savedChess.b || 0,
        aiTimer: null
      };

      const isWhitePiece = p => p && p === p.toUpperCase();
      const pieceColor = p => p ? (isWhitePiece(p) ? 'w' : 'b') : null;
      const inBounds = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
      const cloneBoard = b => b.map(row => row.slice());

      function findKing(board, color) {
        const target = color === 'w' ? 'K' : 'k';
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c] === target) return { r, c };
        return null;
      }

      function isSquareAttacked(board, r, c, byColor) {
        const pDir = byColor === 'w' ? 1 : -1;
        const enemyPawn = byColor === 'w' ? 'P' : 'p';
        for (const dc of [-1, 1]) {
          const pr = r + pDir, pc = c + dc;
          if (inBounds(pr, pc) && board[pr][pc] === enemyPawn) return true;
        }
        const enemyN = byColor === 'w' ? 'N' : 'n';
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
          const nr = r + dr, nc = c + dc;
          if (inBounds(nr, nc) && board[nr][nc] === enemyN) return true;
        }
        const enemyK = byColor === 'w' ? 'K' : 'k';
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const kr = r + dr, kc = c + dc;
          if (inBounds(kr, kc) && board[kr][kc] === enemyK) return true;
        }
        const enemyB = byColor === 'w' ? 'B' : 'b';
        const enemyR = byColor === 'w' ? 'R' : 'r';
        const enemyQ = byColor === 'w' ? 'Q' : 'q';
        for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
          let nr = r + dr, nc = c + dc;
          while (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p) { if (p === enemyB || p === enemyQ) return true; break; }
            nr += dr; nc += dc;
          }
        }
        for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
          let nr = r + dr, nc = c + dc;
          while (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p) { if (p === enemyR || p === enemyQ) return true; break; }
            nr += dr; nc += dc;
          }
        }
        return false;
      }

      function isInCheck(board, color) {
        const k = findKing(board, color);
        return k ? isSquareAttacked(board, k.r, k.c, color === 'w' ? 'b' : 'w') : false;
      }

      function applyMoveOnBoard(board, move, enPassantTarget) {
        const nb = cloneBoard(board);
        const piece = nb[move.fr][move.fc];
        nb[move.fr][move.fc] = '';
        if (move.enPassant) {
          nb[move.fr][move.tc] = '';
        }
        nb[move.tr][move.tc] = move.promo ? (pieceColor(piece) === 'w' ? move.promo.toUpperCase() : move.promo.toLowerCase()) : piece;
        if (move.castle === 'K') {
          nb[move.tr][5] = nb[move.tr][7];
          nb[move.tr][7] = '';
        } else if (move.castle === 'Q') {
          nb[move.tr][3] = nb[move.tr][0];
          nb[move.tr][0] = '';
        }
        return nb;
      }

      function generateLegalMoves(board, color, castling, enPassant) {
        const moves = [];
        const enemy = color === 'w' ? 'b' : 'w';
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = board[r][c];
            if (!p || pieceColor(p) !== color) continue;
            const type = p.toUpperCase();
            if (type === 'P') {
              const dir = color === 'w' ? -1 : 1;
              const startRow = color === 'w' ? 6 : 1;
              const promoRow = color === 'w' ? 0 : 7;
              if (inBounds(r + dir, c) && !board[r + dir][c]) {
                if (r + dir === promoRow) {
                  moves.push({ fr: r, fc: c, tr: r + dir, tc: c, promo: 'Q' });
                } else {
                  moves.push({ fr: r, fc: c, tr: r + dir, tc: c });
                  if (r === startRow && !board[r + 2 * dir][c]) {
                    moves.push({ fr: r, fc: c, tr: r + 2 * dir, tc: c, doublePush: true });
                  }
                }
              }
              for (const dc of [-1, 1]) {
                const nr = r + dir, nc = c + dc;
                if (!inBounds(nr, nc)) continue;
                const target = board[nr][nc];
                if (target && pieceColor(target) === enemy) {
                  if (nr === promoRow) moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: target, promo: 'Q' });
                  else moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: target });
                } else if (enPassant && enPassant.r === nr && enPassant.c === nc) {
                  moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: board[r][nc], enPassant: true });
                }
              }
            } else if (type === 'N') {
              for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
                const nr = r + dr, nc = c + dc;
                if (!inBounds(nr, nc)) continue;
                const t = board[nr][nc];
                if (!t || pieceColor(t) === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: t || null });
              }
            } else if (type === 'B' || type === 'R' || type === 'Q') {
              const dirs = [];
              if (type !== 'R') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
              if (type !== 'B') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
              for (const [dr, dc] of dirs) {
                let nr = r + dr, nc = c + dc;
                while (inBounds(nr, nc)) {
                  const t = board[nr][nc];
                  if (!t) moves.push({ fr: r, fc: c, tr: nr, tc: nc });
                  else {
                    if (pieceColor(t) === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: t });
                    break;
                  }
                  nr += dr; nc += dc;
                }
              }
            } else if (type === 'K') {
              for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                if (!dr && !dc) continue;
                const nr = r + dr, nc = c + dc;
                if (!inBounds(nr, nc)) continue;
                const t = board[nr][nc];
                if (!t || pieceColor(t) === enemy) moves.push({ fr: r, fc: c, tr: nr, tc: nc, capture: t || null });
              }
              const homeRow = color === 'w' ? 7 : 0;
              if (r === homeRow && c === 4 && !isInCheck(board, color)) {
                if (castling[color + 'K'] && !board[homeRow][5] && !board[homeRow][6] &&
                    !isSquareAttacked(board, homeRow, 5, enemy) && !isSquareAttacked(board, homeRow, 6, enemy)) {
                  moves.push({ fr: r, fc: c, tr: homeRow, tc: 6, castle: 'K' });
                }
                if (castling[color + 'Q'] && !board[homeRow][3] && !board[homeRow][2] && !board[homeRow][1] &&
                    !isSquareAttacked(board, homeRow, 3, enemy) && !isSquareAttacked(board, homeRow, 2, enemy)) {
                  moves.push({ fr: r, fc: c, tr: homeRow, tc: 2, castle: 'Q' });
                }
              }
            }
          }
        }
        return moves.filter(m => {
          const nb = applyMoveOnBoard(board, m, enPassant);
          return !isInCheck(nb, color);
        });
      }

      function formatMoveNotation(piece, move, isCheck, isMate) {
        if (move.castle === 'K') return 'O-O' + (isMate ? '#' : isCheck ? '+' : '');
        if (move.castle === 'Q') return 'O-O-O' + (isMate ? '#' : isCheck ? '+' : '');
        const p = piece.toUpperCase();
        const cap = move.capture ? 'x' : '';
        const dest = FILES[move.tc] + (8 - move.tr);
        const prefix = p === 'P' ? (move.capture ? FILES[move.fc] : '') : p;
        const promo = move.promo ? '=' + move.promo : '';
        return `${prefix}${cap}${dest}${promo}${isMate ? '#' : isCheck ? '+' : ''}`;
      }

      function evaluateBoard(board) {
        let score = 0;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = board[r][c];
            if (!p) continue;
            const val = PIECE_VALUES[p.toUpperCase()];
            const centerBonus = (3.5 - Math.abs(c - 3.5)) * 4 + (3.5 - Math.abs(r - 3.5)) * 4;
            const advanceBonus = p.toUpperCase() === 'P' ? (isWhitePiece(p) ? (6 - r) * 10 : (r - 1) * 10) : 0;
            const total = val + (p.toUpperCase() === 'K' ? 0 : centerBonus + advanceBonus);
            score += isWhitePiece(p) ? total : -total;
          }
        }
        return score;
      }

      function minimax(board, depth, alpha, beta, maximizing, castling, enPassant) {
        const color = maximizing ? 'w' : 'b';
        const moves = generateLegalMoves(board, color, castling, enPassant);
        if (moves.length === 0) {
          if (isInCheck(board, color)) return maximizing ? -99999 - depth : 99999 + depth;
          return 0;
        }
        if (depth === 0) return evaluateBoard(board);
        moves.sort((a, b) => (b.capture ? PIECE_VALUES[b.capture.toUpperCase()] : 0) - (a.capture ? PIECE_VALUES[a.capture.toUpperCase()] : 0));

        if (maximizing) {
          let maxEval = -Infinity;
          for (const m of moves) {
            const nb = applyMoveOnBoard(board, m, enPassant);
            const nc = Object.assign({}, castling);
            updateCastlingRights(nc, board[m.fr][m.fc], m);
            const nep = m.doublePush ? { r: (m.fr + m.tr) / 2, c: m.fc } : null;
            const ev = minimax(nb, depth - 1, alpha, beta, false, nc, nep);
            if (ev > maxEval) maxEval = ev;
            if (ev > alpha) alpha = ev;
            if (beta <= alpha) break;
          }
          return maxEval;
        } else {
          let minEval = Infinity;
          for (const m of moves) {
            const nb = applyMoveOnBoard(board, m, enPassant);
            const nc = Object.assign({}, castling);
            updateCastlingRights(nc, board[m.fr][m.fc], m);
            const nep = m.doublePush ? { r: (m.fr + m.tr) / 2, c: m.fc } : null;
            const ev = minimax(nb, depth - 1, alpha, beta, true, nc, nep);
            if (ev < minEval) minEval = ev;
            if (ev < beta) beta = ev;
            if (beta <= alpha) break;
          }
          return minEval;
        }
      }

      function updateCastlingRights(castling, piece, move) {
        if (!piece) return;
        if (piece === 'K') { castling.wK = false; castling.wQ = false; }
        if (piece === 'k') { castling.bK = false; castling.bQ = false; }
        if (move.fr === 7 && move.fc === 0) castling.wQ = false;
        if (move.fr === 7 && move.fc === 7) castling.wK = false;
        if (move.fr === 0 && move.fc === 0) castling.bQ = false;
        if (move.fr === 0 && move.fc === 7) castling.bK = false;
        if (move.tr === 7 && move.tc === 0) castling.wQ = false;
        if (move.tr === 7 && move.tc === 7) castling.wK = false;
        if (move.tr === 0 && move.tc === 0) castling.bQ = false;
        if (move.tr === 0 && move.tc === 7) castling.bK = false;
      }

      function isInsufficientMaterial(board) {
        const pieces = [];
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
          const p = board[r][c];
          if (p && p.toUpperCase() !== 'K') pieces.push(p.toUpperCase());
        }
        return pieces.length === 0 || (pieces.length === 1 && (pieces[0] === 'N' || pieces[0] === 'B'));
      }


      function renderChess() {
        const boardEl = document.getElementById('chess-board');
        boardEl.innerHTML = '';
        const inChk = isInCheck(chessState.board, chessState.turn);
        const kingPos = inChk ? findKing(chessState.board, chessState.turn) : null;

        for (let vr = 0; vr < 8; vr++) {
          for (let vc = 0; vc < 8; vc++) {
            const r = chessState.flipped ? 7 - vr : vr;
            const c = chessState.flipped ? 7 - vc : vc;
            const sq = document.createElement('div');
            const isLight = (r + c) % 2 === 0;
            sq.className = `chess-sq ${isLight ? 'light' : 'dark'}`;
            const piece = chessState.board[r][c];

            if (chessState.lastMove && ((chessState.lastMove.fr === r && chessState.lastMove.fc === c) || (chessState.lastMove.tr === r && chessState.lastMove.tc === c))) {
              sq.classList.add('last-move');
            }
            if (chessState.selected && chessState.selected.r === r && chessState.selected.c === c) {
              sq.classList.add('selected');
            }
            if (kingPos && kingPos.r === r && kingPos.c === c) {
              sq.classList.add('in-check');
            }
            const legal = chessState.legalMoves.find(m => m.tr === r && m.tc === c);
            if (legal) sq.classList.add(legal.capture ? 'legal-capture' : 'legal-empty');

            if (vc === 0) {
              const rl = document.createElement('span');
              rl.className = 'chess-coord rank';
              rl.textContent = 8 - r;
              sq.appendChild(rl);
            }
            if (vr === 7) {
              const fl = document.createElement('span');
              fl.className = 'chess-coord file';
              fl.textContent = FILES[c];
              sq.appendChild(fl);
            }
            if (piece) sq.innerHTML += renderPieceSvg(piece);

            sq.addEventListener('click', () => handleChessSquareClick(r, c));
            boardEl.appendChild(sq);
          }
        }

        document.getElementById('chess-wins-white').textContent = chessState.whiteWins;
        document.getElementById('chess-wins-black').textContent = chessState.blackWins;
        document.getElementById('chess-turn-label').textContent = chessState.turn === 'w' ? 'الأبيض' : 'الأسود';
        document.getElementById('chess-move-count').textContent = Math.ceil(chessState.movesLog.length / 2);
        document.getElementById('chess-hud-white').classList.toggle('turn-active', chessState.turn === 'w' && !chessState.gameOver);
        document.getElementById('chess-hud-black').classList.toggle('turn-active', chessState.turn === 'b' && !chessState.gameOver);
        document.getElementById('chess-undo-btn').disabled = chessState.history.length === 0 || isOnlineSession();

        document.getElementById('chess-cap-by-white').innerHTML = chessState.capturedByWhite.map(renderPieceSvg).join('') || '<span style="color:var(--muted);font-size:0.74rem;">—</span>';
        document.getElementById('chess-cap-by-black').innerHTML = chessState.capturedByBlack.map(renderPieceSvg).join('') || '<span style="color:var(--muted);font-size:0.74rem;">—</span>';
        const matVal = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
        let wMat = 0, bMat = 0;
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
          const pc = chessState.board[r][c];
          if (!pc) continue;
          const v = matVal[pc.toUpperCase()] || 0;
          if (isWhitePiece(pc)) wMat += v; else bMat += v;
        }
        const advW = document.getElementById('chess-adv-white');
        const advB = document.getElementById('chess-adv-black');
        advW.style.display = wMat > bMat ? 'inline-block' : 'none';
        advW.textContent = `+${wMat - bMat}`;
        advB.style.display = bMat > wMat ? 'inline-block' : 'none';
        advB.textContent = `+${bMat - wMat}`;

        const logEl = document.getElementById('chess-moves-log');
        logEl.innerHTML = '';
        for (let i = 0; i < chessState.movesLog.length; i += 2) {
          const num = document.createElement('span');
          num.className = 'mnum';
          num.textContent = `${i / 2 + 1}.`;
          const w = document.createElement('span');
          w.textContent = chessState.movesLog[i] || '';
          const b = document.createElement('span');
          b.textContent = chessState.movesLog[i + 1] || '';
          logEl.append(num, w, b);
        }
        logEl.scrollTop = logEl.scrollHeight;
        publishRoomSnapshot('chess');
      }

      const setChessStatus = msg => document.getElementById('chess-status').textContent = msg;

      function handleChessSquareClick(r, c) {
        if (isOnlineSpectator() || chessState.gameOver || chessState.pendingPromo) return;
        if (chessState.mode === 'ai' && chessState.turn === 'b') return;
        if (chessState.mode === 'online') {
          const myColor = onlineState.role === 'guest' ? 'b' : 'w';
          if (!isOnlineSession()) { showToast('أنشئ غرفة أو انضم إلى مباراة أولاً'); return; }
          if (chessState.turn !== myColor) { showToast('انتظر دور خصمك'); return; }
        }

        const targetMove = chessState.legalMoves.find(m => m.tr === r && m.tc === c);
        if (targetMove) {
          if (targetMove.promo) {
            openPromoModal(targetMove);
            return;
          }
          executeChessMove(targetMove);
          return;
        }

        const p = chessState.board[r][c];
        if (p && pieceColor(p) === chessState.turn) {
          chessState.selected = { r, c };
          const all = generateLegalMoves(chessState.board, chessState.turn, chessState.castling, chessState.enPassant);
          chessState.legalMoves = all.filter(m => m.fr === r && m.fc === c);
        } else {
          chessState.selected = null;
          chessState.legalMoves = [];
        }
        renderChess();
      }

      const promoModal = document.getElementById('promo-modal');
      function openPromoModal(move) {
        chessState.pendingPromo = move;
        const grid = document.getElementById('promo-grid');
        grid.innerHTML = '';
        const names = { Q: 'وزير', R: 'قلعة', B: 'فيل', N: 'حصان' };
        ['Q', 'R', 'B', 'N'].forEach(type => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'promo-choice';
          const pChar = chessState.turn === 'w' ? type : type.toLowerCase();
          btn.innerHTML = `${renderPieceSvg(pChar)}<span>${names[type]}</span>`;
          btn.addEventListener('click', () => {
            promoModal.classList.remove('open');
            const m = Object.assign({}, chessState.pendingPromo, { promo: type });
            chessState.pendingPromo = null;
            executeChessMove(m);
          });
          grid.appendChild(btn);
        });
        promoModal.classList.add('open');
      }

      function executeChessMove(move, fromRemote = false) {
        if (chessState.mode === 'online' && isOnlineGuest() && !fromRemote) {
          sendOnlineAction({ type: 'chess_move', move });
          return;
        }
        if (isOnlineSpectator()) return;
        // Save snapshot for Undo
        chessState.history.push({
          board: cloneBoard(chessState.board),
          turn: chessState.turn,
          castling: Object.assign({}, chessState.castling),
          enPassant: chessState.enPassant ? Object.assign({}, chessState.enPassant) : null,
          lastMove: chessState.lastMove ? Object.assign({}, chessState.lastMove) : null,
          movesLog: chessState.movesLog.slice(),
          capturedByWhite: chessState.capturedByWhite.slice(),
          capturedByBlack: chessState.capturedByBlack.slice()
        });

        const piece = chessState.board[move.fr][move.fc];
        if (move.capture) {
          if (chessState.turn === 'w') chessState.capturedByWhite.push(move.capture);
          else chessState.capturedByBlack.push(move.capture);
        }

        chessState.board = applyMoveOnBoard(chessState.board, move, chessState.enPassant);
        updateCastlingRights(chessState.castling, piece, move);
        chessState.enPassant = move.doublePush ? { r: (move.fr + move.tr) / 2, c: move.fc } : null;
        chessState.lastMove = move;
        chessState.selected = null;
        chessState.legalMoves = [];

        const nextTurn = chessState.turn === 'w' ? 'b' : 'w';
        chessState.turn = nextTurn;
        const nextMoves = generateLegalMoves(chessState.board, nextTurn, chessState.castling, chessState.enPassant);
        const inChk = isInCheck(chessState.board, nextTurn);
        const isMate = inChk && nextMoves.length === 0;
        const isStale = !inChk && nextMoves.length === 0;

        chessState.movesLog.push(formatMoveNotation(piece, move, inChk, isMate));

        if (isMate) {
          sfxWin();
          launchConfetti();
          chessState.gameOver = true;
          const winner = nextTurn === 'b' ? 'w' : 'b';
          if (winner === 'w') chessState.whiteWins++; else chessState.blackWins++;
          saveStore('wano_game_chess_scores', { w: chessState.whiteWins, b: chessState.blackWins });
          setChessStatus(`كش مات! فاز ${winner === 'w' ? 'الأبيض' : 'الأسود'}!`);
          renderChess();
          showResult('كش مات!', `انتهت المباراة بفوز ${winner === 'w' ? 'الأبيض' : 'الأسود'} بعد ${Math.ceil(chessState.movesLog.length / 2)} نقلة.`, 'مباراة جديدة');
          return;
        }
        if (isStale || isInsufficientMaterial(chessState.board)) {
          chessState.gameOver = true;
          setChessStatus('تعادل!');
          renderChess();
          showResult('تعادل!', isStale ? 'لا توجد نقلات قانونية (تعادل بالخنق).' : 'مواد غير كافية لتحقيق الفوز.', 'مباراة جديدة');
          return;
        }

        if (inChk) { sfxCheck(); setChessStatus(`كش! دور ${nextTurn === 'w' ? 'الأبيض' : 'الأسود'}`); }
        else {
          if (move.capture) sfxChessCapture(); else sfxChessMove();
          setChessStatus(chessState.mode === 'ai' && nextTurn === 'b' ? 'الكمبيوتر يفكر...' : `دور ${nextTurn === 'w' ? 'الأبيض' : 'الأسود'}`);
        }
        renderChess();

        if (chessState.mode === 'ai' && chessState.turn === 'b' && !chessState.gameOver) {
          chessState.aiTimer = setTimeout(aiChessTurn, 260);
        }
      }

      function aiChessTurn() {
        if (chessState.gameOver || chessState.turn !== 'b') return;
        const moves = generateLegalMoves(chessState.board, 'b', chessState.castling, chessState.enPassant);
        if (moves.length === 0) return;
        moves.sort((a, b) => (b.capture ? PIECE_VALUES[b.capture.toUpperCase()] : 0) - (a.capture ? PIECE_VALUES[a.capture.toUpperCase()] : 0));

        let bestMove = moves[0];
        let bestScore = Infinity;
        for (const m of moves) {
          const nb = applyMoveOnBoard(chessState.board, m, chessState.enPassant);
          const nc = Object.assign({}, chessState.castling);
          updateCastlingRights(nc, chessState.board[m.fr][m.fc], m);
          const nep = m.doublePush ? { r: (m.fr + m.tr) / 2, c: m.fc } : null;
          const sc = minimax(nb, 1, -Infinity, Infinity, true, nc, nep) + (Math.random() - 0.5) * 8;
          if (sc < bestScore) { bestScore = sc; bestMove = m; }
        }
        executeChessMove(bestMove);
      }

      document.getElementById('chess-mode-ai').addEventListener('click', () => {
        if (isOnlineSession()) cleanupPeer();
        setChessMode('ai');
        startChessGame(true);
      });
      document.getElementById('chess-mode-pvp').addEventListener('click', () => {
        if (isOnlineSession()) cleanupPeer();
        setChessMode('pvp');
        startChessGame(true);
      });

      // ===========================
      // UNIFIED ONLINE LOBBY (PeerJS / WebRTC)
      // Host owns the game state; the second connection plays and others watch.
      // The lobby directory is backed by the Vercel API + Supabase table.
      // ===========================
      const onlineModal = document.getElementById('online-modal');
      const onlineState = {
        peer: null, role: null, gameKey: null, roomCode: '', hostPeerId: '',
        manageToken: '', hostName: '', guestName: '', playerConnection: null,
        connections: new Map(), myColor: 'w', heartbeatTimer: null,
        roomsTimer: null, isLeaving: false
      };
      const GAME_NAMES = { domino: 'الدومينو', cards: 'الورق (8)', chess: 'الشطرنج' };
      const isOnlineSession = () => ['host', 'guest', 'spectator'].includes(onlineState.role);
      const isOnlineGuest = () => onlineState.role === 'guest';
      const isOnlineSpectator = () => onlineState.role === 'spectator';
      const isOnlineHost = () => onlineState.role === 'host';
      const onlinePlayerName = () => (document.getElementById('online-player-name').value || '').trim().slice(0, 24) || 'لاعب';

      function genRoomCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = '';
        for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
        return code;
      }

      function apiRoomRequest(method, body, query = '') {
        return fetch(`/api/games/rooms${query}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          cache: 'no-store'
        }).then(async response => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
          return data;
        });
      }

      function updateOnlineUI(statusMsg, connected = isOnlineSession()) {
        const status = document.getElementById('online-status-text');
        if (status) status.textContent = statusMsg;
        document.getElementById('online-disconnected-view').style.display = connected ? 'none' : 'block';
        document.getElementById('online-connected-view').style.display = connected ? 'block' : 'none';
        const pill = document.getElementById('chess-online-pill');
        const pillText = document.getElementById('chess-online-pill-text');
        if (pill && pillText) {
          pill.classList.toggle('connected', connected);
          if (connected) pillText.textContent = isOnlineSpectator() ? 'مشاهدة مباشرة' : isOnlineHost() ? 'غرفة أونلاين' : 'متصل أونلاين';
          else pillText.textContent = chessState.mode === 'ai' ? 'ضد الكمبيوتر' : chessState.mode === 'pvp' ? 'لعب محلي' : 'أونلاين';
        }
      }

      function setChessMode(mode) {
        chessState.mode = mode;
        document.getElementById('chess-mode-ai').classList.toggle('active', mode === 'ai');
        document.getElementById('chess-mode-pvp').classList.toggle('active', mode === 'pvp');
        document.getElementById('chess-mode-online').classList.toggle('active', mode === 'online');
        updateOnlineUI(document.getElementById('online-status-text').textContent, isOnlineSession());
      }

      function switchToRoomGame(gameKey) {
        if (!GAME_NAMES[gameKey]) return;
        switchGame(gameKey);
        if (gameKey === 'chess') setChessMode('online');
      }

      function localSnapshot(gameKey) {
        if (gameKey === 'domino') return {
          playerHand: domState.playerHand, aiHand: domState.aiHand, boneyard: domState.boneyard,
          board: domState.board, turn: domState.turn, gameOver: domState.gameOver,
          consecutivePasses: domState.consecutivePasses, lastPlayedIdx: domState.lastPlayedIdx,
          playerScore: domState.playerScore, aiScore: domState.aiScore
        };
        if (gameKey === 'cards') return {
          deck: cardState.deck, discard: cardState.discard, playerHand: cardState.playerHand,
          aiHand: cardState.aiHand, activeSuit: cardState.activeSuit, turn: cardState.turn,
          hasDrawnThisTurn: cardState.hasDrawnThisTurn, gameOver: cardState.gameOver,
          playerWins: cardState.playerWins, aiWins: cardState.aiWins
        };
        return {
          board: chessState.board, turn: chessState.turn, castling: chessState.castling,
          enPassant: chessState.enPassant, lastMove: chessState.lastMove,
          movesLog: chessState.movesLog, capturedByWhite: chessState.capturedByWhite,
          capturedByBlack: chessState.capturedByBlack, gameOver: chessState.gameOver,
          whiteWins: chessState.whiteWins, blackWins: chessState.blackWins
        };
      }

      function cloneJSON(value) { return JSON.parse(JSON.stringify(value)); }
      function swapTurn(turn) { return turn === 'player' ? 'ai' : turn === 'ai' ? 'player' : turn; }

      function snapshotForRecipient(gameKey, recipientRole) {
        const state = cloneJSON(localSnapshot(gameKey));
        if (gameKey === 'domino' || gameKey === 'cards') {
          if (recipientRole === 'guest') {
            [state.playerHand, state.aiHand] = [state.aiHand, state.playerHand];
            state.turn = swapTurn(state.turn);
            if (gameKey === 'domino') [state.playerScore, state.aiScore] = [state.aiScore, state.playerScore];
            else [state.playerWins, state.aiWins] = [state.aiWins, state.playerWins];
            // Only transmit the receiving player's hand; keep the opponent's hand private.
            state.aiHand = Array.from({ length: state.aiHand.length }, () => gameKey === 'domino' ? { a: 0, b: 0, id: 'hidden' } : { suit: 'S', rank: '?', id: 'hidden' });
          } else if (recipientRole === 'spectator') {
            // Spectators receive hand sizes only, never card/tile identities.
            state.playerHand = Array.from({ length: state.playerHand.length }, () => gameKey === 'domino' ? { a: 0, b: 0, id: 'hidden' } : { suit: 'S', rank: '?', id: 'hidden' });
            state.aiHand = Array.from({ length: state.aiHand.length }, () => gameKey === 'domino' ? { a: 0, b: 0, id: 'hidden' } : { suit: 'S', rank: '?', id: 'hidden' });
          }
        }
        return { type: 'room_snapshot', gameKey, state, roomCode: onlineState.roomCode, hostName: onlineState.hostName, guestName: onlineState.guestName };
      }

      function publishRoomSnapshot(gameKey) {
        if (!isOnlineHost() || onlineState.gameKey !== gameKey) return;
        for (const conn of onlineState.connections.values()) {
          if (conn && conn.open) {
            const role = conn._wanoRole || 'spectator';
            try { conn.send(snapshotForRecipient(gameKey, role)); } catch {}
          }
        }
      }

      function applyRoomSnapshot(message) {
        const gameKey = message.gameKey;
        const state = message.state || {};
        onlineState.gameKey = gameKey;
        if (message.hostName) onlineState.hostName = message.hostName;
        if (message.guestName) onlineState.guestName = message.guestName;
        switchToRoomGame(gameKey);
        if (gameKey === 'domino') {
          Object.assign(domState, state);
          domState.selectedIndex = null;
          domState.aiTimer = null;
          setDomStatus(domState.gameOver ? 'انتهت المباراة' : `دور ${domState.turn === 'player' ? 'اللاعب' : 'الخصم'}`);
          renderDomino();
        } else if (gameKey === 'cards') {
          Object.assign(cardState, state);
          cardState.pendingWildIdx = null;
          cardState.aiTimer = null;
          setCardStatus(cardState.gameOver ? 'انتهت الجولة' : `دور ${cardState.turn === 'player' ? 'اللاعب' : 'الخصم'}`);
          renderCards();
        } else if (gameKey === 'chess') {
          Object.assign(chessState, state);
          chessState.mode = 'online';
          chessState.selected = null;
          chessState.legalMoves = [];
          chessState.pendingPromo = null;
          chessState.history = [];
          chessState.flipped = isOnlineGuest();
          renderChess();
        }
        if (isOnlineSpectator()) {
          const note = gameKey === 'chess' ? 'أنت تشاهد المباراة مباشرة — لا يمكنك تحريك القطع.' : 'أنت تشاهد المباراة مباشرة — أيدي اللاعبين مخفية.';
          if (gameKey === 'domino') setDomStatus(note);
          if (gameKey === 'cards') setCardStatus(note);
          if (gameKey === 'chess') setChessStatus(note);
        }
      }

      function sendOnlineAction(action) {
        if (!isOnlineGuest() || !onlineState.playerConnection || !onlineState.playerConnection.open) {
          showToast('اتصال اللاعب غير جاهز حالياً');
          return;
        }
        try { onlineState.playerConnection.send({ type: 'room_action', gameKey: onlineState.gameKey, action }); }
        catch { showToast('تعذر إرسال الحركة'); }
      }

      function applyRemoteGameAction(gameKey, action) {
        if (!isOnlineHost() || !onlineState.playerConnection || !action) return;
        if (gameKey === 'domino' && domState.turn === 'ai' && !domState.gameOver) {
          if (action.type === 'domino_play') {
            const idx = Number(action.index), side = action.side === 'left' ? 'left' : 'right';
            const tile = domState.aiHand[idx];
            if (!tile) return;
            const sides = getPlayableSides(tile);
            if (!(sides[side] || (domState.board.length === 0 && side === 'left'))) return;
            domState.aiHand.splice(idx, 1);
            placeDominoOnBoard(tile, side);
            domState.consecutivePasses = 0;
            domState.turn = 'player';
            if (domState.aiHand.length === 0) finishDominoRound('ai', 'emptied');
            else { setDomStatus('لعب الخصم قطعة — دورك الآن'); renderDomino(); }
          } else if (action.type === 'domino_draw') {
            if (hasPlayableDomino(domState.aiHand) || !domState.boneyard.length) return;
            domState.aiHand.push(domState.boneyard.pop());
            renderDomino();
          } else if (action.type === 'domino_pass') {
            if (hasPlayableDomino(domState.aiHand) || domState.boneyard.length) return;
            domState.consecutivePasses++;
            if (domState.consecutivePasses >= 2) finishDominoBlocked();
            else { domState.turn = 'player'; setDomStatus('مرّر الخصم — دورك الآن'); renderDomino(); }
          }
          return;
        }
        if (gameKey === 'cards' && cardState.turn === 'ai' && !cardState.gameOver) {
          if (action.type === 'cards_play') applyCardMoveForSide('ai', Number(action.index), action.nextSuit);
          else if (action.type === 'cards_draw') applyCardDrawForSide('ai');
          else if (action.type === 'cards_pass') applyCardPassForSide('ai');
          return;
        }
        if (gameKey === 'chess' && chessState.mode === 'online' && chessState.turn === 'b' && action.type === 'chess_move') {
          const proposed = action.move || {};
          const legal = generateLegalMoves(chessState.board, 'b', chessState.castling, chessState.enPassant);
          const promoAllowed = !proposed.promo || ['Q', 'R', 'B', 'N'].includes(proposed.promo);
          const move = promoAllowed && legal.find(m => m.fr === proposed.fr && m.fc === proposed.fc && m.tr === proposed.tr && m.tc === proposed.tc && (!!m.promo === !!proposed.promo));
          if (move) executeChessMove(Object.assign({}, move, proposed.promo ? { promo: proposed.promo } : {}), true);
        }
      }

      async function refreshActiveRooms() {
        const list = document.getElementById('active-rooms-list');
        if (!list) return;
        try {
          const data = await apiRoomRequest('GET');
          const rooms = data.rooms || [];
          if (!rooms.length) {
            list.innerHTML = '<div class="active-rooms-empty">لا توجد مباريات نشطة الآن. أنشئ غرفة لتبدأ.</div>';
            return;
          }
          list.innerHTML = rooms.map(room => {
            const game = GAME_NAMES[room.game_key] || room.game_key;
            const status = room.status === 'playing' ? 'مباراة مباشرة' : 'بانتظار لاعب';
            const players = room.player_name ? `${room.host_name} × ${room.player_name}` : `${room.host_name} — لم ينضم لاعب بعد`;
            return `<div class="active-room-card">
              <div class="active-room-info">
                <div class="active-room-title">${escapeRoomText(game)} · ${escapeRoomText(status)}</div>
                <div class="active-room-meta">الغرفة ${escapeRoomText(room.code)} · ${escapeRoomText(players)}<br>مشاهدون: ${Number(room.spectator_count) || 0}</div>
              </div>
              <div class="active-room-actions">
                ${room.status === 'waiting' ? `<button class="action-btn emerald-btn" data-room-play="${escapeRoomText(room.code)}">العب</button>` : ''}
                <button class="action-btn" data-room-watch="${escapeRoomText(room.code)}">شاهد</button>
              </div>
            </div>`;
          }).join('');
        } catch (error) {
          list.innerHTML = `<div class="active-rooms-empty">قائمة الغرف غير متاحة: ${escapeRoomText(error.message)}<br>تحقق من إعداد قاعدة البيانات ونشر API.</div>`;
        }
      }

      function escapeRoomText(value) {
        return String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
      }

      function updateRoomRecord(fields) {
        if (!onlineState.roomCode || !onlineState.manageToken) return Promise.resolve();
        return apiRoomRequest('PATCH', { code: onlineState.roomCode, manage_token: onlineState.manageToken, ...fields }).catch(() => {});
      }

      function handleHostConnection(conn) {
        conn.on('open', () => {
          const requestedRole = conn.metadata && conn.metadata.role === 'spectator' ? 'spectator' : 'player';
          if (requestedRole === 'player' && onlineState.playerConnection && onlineState.playerConnection.open) {
            try { conn.send({ type: 'room_full' }); } catch {}
            setTimeout(() => conn.close(), 250);
            return;
          }
          conn._wanoRole = requestedRole === 'player' ? 'guest' : 'spectator';
          onlineState.connections.set(conn.peer, conn);
          if (requestedRole === 'player') {
            onlineState.playerConnection = conn;
            onlineState.guestName = cleanOnlineName(conn.metadata && conn.metadata.name);
            updateRoomRecord({ status: 'playing', player_name: onlineState.guestName });
          }
          updateRoomRecord({ spectator_count: [...onlineState.connections.values()].filter(c => c._wanoRole === 'spectator').length });
          try { conn.send(snapshotForRecipient(onlineState.gameKey, conn._wanoRole)); } catch {}
          refreshActiveRooms();
          updateOnlineUI(requestedRole === 'player' ? `${onlineState.guestName} انضم إلى المباراة.` : 'مشاهد يتابع المباراة مباشرة.');
          conn.on('data', data => {
            if (!data || typeof data !== 'object') return;
            if (data.type === 'room_action' && conn._wanoRole === 'guest') applyRemoteGameAction(data.gameKey, data.action);
          });
          conn.on('close', () => removeHostConnection(conn));
          conn.on('error', () => removeHostConnection(conn));
        });
      }

      function cleanOnlineName(value) { return String(value || 'لاعب').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 24) || 'لاعب'; }

      function removeHostConnection(conn) {
        onlineState.connections.delete(conn.peer);
        if (onlineState.playerConnection === conn) {
          onlineState.playerConnection = null;
          onlineState.guestName = '';
          updateRoomRecord({ status: 'waiting', player_name: '' });
          updateOnlineUI('غادر اللاعب الآخر. الغرفة متاحة للاعب جديد.', true);
        }
        updateRoomRecord({ spectator_count: [...onlineState.connections.values()].filter(c => c._wanoRole === 'spectator').length });
        refreshActiveRooms();
      }

      function handleClientMessage(data) {
        if (!data || typeof data !== 'object') return;
        if (data.type === 'room_full') {
          showToast('الغرفة تحتوي على لاعبَين بالفعل. يمكنك مشاهدتها من الغرف النشطة.');
          leaveOnlineRoom(false);
          return;
        }
        if (data.type === 'room_snapshot') applyRoomSnapshot(data);
      }

      function attachClientConnection(conn, role, room) {
        onlineState.playerConnection = conn;
        conn.on('open', () => {
          onlineState.role = role;
          onlineState.gameKey = room.game_key;
          onlineState.roomCode = room.code;
          onlineState.hostPeerId = room.host_peer_id;
          onlineState.hostName = room.host_name;
          onlineState.guestName = onlinePlayerName();
          document.getElementById('online-connected-code').textContent = room.code;
          document.getElementById('online-role-text').textContent = role === 'guest' ? `دخلت المباراة باسم ${onlineState.guestName}` : 'أنت تشاهد المباراة مباشرة — لا يمكنك التحكم باللعب.';
          onlineModal.classList.remove('open');
          updateOnlineUI(role === 'guest' ? 'اتصلت بالغرفة — يتم تحميل حالة المباراة...' : 'اتصلت كمشاهد — يتم تحميل المباراة...', true);
          refreshActiveRooms();
        });
        conn.on('data', handleClientMessage);
        conn.on('close', () => {
          if (!onlineState.isLeaving) {
            showToast('انقطع اتصال الغرفة');
            leaveOnlineRoom(false);
          }
        });
        conn.on('error', () => showToast('تعذر الاتصال بالغرفة'));
      }

      async function createOnlineRoom() {
        if (typeof Peer === 'undefined') { updateOnlineUI('مكتبة الاتصال غير متاحة. تحقق من الإنترنت.'); return; }
        if (isOnlineSession()) leaveOnlineRoom(true);
        const gameKey = document.getElementById('online-game-select').value;
        const code = genRoomCode();
        const peerId = `wano-${gameKey}-${code}`;
        onlineState.role = 'host';
        onlineState.gameKey = gameKey;
        onlineState.roomCode = code;
        onlineState.hostPeerId = peerId;
        onlineState.hostName = onlinePlayerName();
        onlineState.guestName = '';
        onlineState.connections = new Map();
        updateOnlineUI('جارٍ إنشاء الغرفة وتسجيلها في قائمة الغرف النشطة...', false);
        try {
          const peer = new Peer(peerId);
          onlineState.peer = peer;
          peer.on('open', async () => {
            try {
              const data = await apiRoomRequest('POST', { code, game_key: gameKey, host_peer_id: peerId, host_name: onlineState.hostName });
              onlineState.manageToken = data.manage_token;
              document.getElementById('online-room-code').textContent = code;
              document.getElementById('online-room-display').style.display = 'block';
              document.getElementById('online-connected-code').textContent = code;
              document.getElementById('online-role-text').textContent = `أنت منشئ الغرفة — أرسل الرمز ${code} لصديقك.`;
              updateOnlineUI('الغرفة جاهزة. انتظر لاعباً أو ابدأ مشاركة الرمز مع أصدقائك.', false);
              switchToRoomGame(gameKey);
              if (gameKey === 'domino') startDominoRound();
              else if (gameKey === 'cards') startCardRound();
              else { chessState.flipped = false; setChessMode('online'); startChessGame(true); }
              document.getElementById('online-connected-view').style.display = 'block';
              document.getElementById('online-disconnected-view').style.display = 'block';
              document.getElementById('online-role-text').textContent = `أنت منشئ الغرفة ${code} — بانتظار اللاعب.`;
              startRoomHeartbeat();
              refreshActiveRooms();
            } catch (error) {
              updateOnlineUI(error.message || 'تعذر حفظ الغرفة. أكمل إعداد Supabase ثم أعد المحاولة.', false);
              leaveOnlineRoom(false);
            }
          });
          peer.on('connection', handleHostConnection);
          peer.on('error', error => {
            updateOnlineUI(error && error.type === 'unavailable-id' ? 'رمز الغرفة مستخدم. أغلق النافذة وأنشئ غرفة جديدة.' : 'تعذر إنشاء اتصال الغرفة. تحقق من الشبكة.', false);
          });
        } catch (error) {
          updateOnlineUI('تعذر تشغيل الاتصال المباشر في هذا المتصفح.', false);
        }
      }

      async function connectToRoom(code, role) {
        if (typeof Peer === 'undefined') { showToast('مكتبة الاتصال غير متاحة حالياً'); return; }
        const cleanCode = String(code || '').trim().toUpperCase();
        if (!/^[A-HJ-NP-Z2-9]{6}$/.test(cleanCode)) { showToast('أدخل رمز غرفة صحيحاً'); return; }
        if (isOnlineSession()) leaveOnlineRoom(true);
        updateOnlineUI('جارٍ البحث عن الغرفة...', false);
        try {
          const result = await apiRoomRequest('GET', null, `?code=${encodeURIComponent(cleanCode)}`);
          const room = result.rooms && result.rooms[0];
          if (!room) { updateOnlineUI('الغرفة غير نشطة أو انتهت صلاحيتها.'); return; }
          document.getElementById('online-game-select').value = room.game_key;
          const peer = new Peer();
          onlineState.peer = peer;
          onlineState.role = role;
          onlineState.gameKey = room.game_key;
          onlineState.roomCode = room.code;
          onlineState.hostPeerId = room.host_peer_id;
          peer.on('open', () => {
            const conn = peer.connect(room.host_peer_id, { reliable: true, metadata: { role: role === 'guest' ? 'player' : 'spectator', name: onlinePlayerName() } });
            attachClientConnection(conn, role, room);
          });
          peer.on('error', () => updateOnlineUI('تعذر الاتصال بالغرفة. قد يكون المضيف قد غادرها.', false));
        } catch (error) {
          updateOnlineUI(error.message || 'تعذر الوصول إلى قائمة الغرف. تحقق من إعداد قاعدة البيانات.', false);
        }
      }

      function startRoomHeartbeat() {
        clearInterval(onlineState.heartbeatTimer);
        onlineState.heartbeatTimer = setInterval(() => {
          if (!isOnlineHost()) return;
          updateRoomRecord({
            status: onlineState.playerConnection && onlineState.playerConnection.open ? 'playing' : 'waiting',
            spectator_count: [...onlineState.connections.values()].filter(c => c._wanoRole === 'spectator').length
          });
        }, 25000);
      }

      function leaveOnlineRoom(removeDirectory = true) {
        const previousGame = onlineState.gameKey;
        const hadSession = isOnlineSession();
        onlineState.isLeaving = true;
        clearInterval(onlineState.heartbeatTimer);
        onlineState.heartbeatTimer = null;
        if (isOnlineHost() && removeDirectory && onlineState.manageToken) {
          apiRoomRequest('DELETE', { code: onlineState.roomCode, manage_token: onlineState.manageToken }).catch(() => {});
        }
        if (onlineState.playerConnection) { try { onlineState.playerConnection.close(); } catch {} }
        for (const conn of onlineState.connections.values()) { try { conn.close(); } catch {} }
        if (onlineState.peer) { try { onlineState.peer.destroy(); } catch {} }
        onlineState.peer = null;
        onlineState.playerConnection = null;
        onlineState.connections = new Map();
        onlineState.role = null;
        onlineState.gameKey = null;
        onlineState.roomCode = '';
        onlineState.hostPeerId = '';
        onlineState.manageToken = '';
        onlineState.guestName = '';
        onlineState.isLeaving = false;
        if (chessState.mode === 'online') setChessMode('ai');
        if (hadSession && previousGame === 'domino') startDominoRound();
        else if (hadSession && previousGame === 'cards') startCardRound();
        else if (hadSession && previousGame === 'chess') startChessGame(true);
        updateOnlineUI('اختر لعبة وأنشئ غرفة جديدة، أو شاهد إحدى الغرف النشطة.', false);
        document.getElementById('online-room-display').style.display = 'none';
        refreshActiveRooms();
      }

      function cleanupPeer() { leaveOnlineRoom(true); }

      document.getElementById('online-create-btn').addEventListener('click', createOnlineRoom);
      document.getElementById('online-join-btn').addEventListener('click', () => connectToRoom(document.getElementById('online-join-input').value, 'guest'));
      document.getElementById('online-copy-btn').addEventListener('click', () => copyRoomCode(document.getElementById('online-room-code').textContent));
      document.getElementById('online-copy-connected-btn').addEventListener('click', () => copyRoomCode(document.getElementById('online-connected-code').textContent));
      function copyRoomCode(code) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(() => showToast('تم نسخ الرمز')).catch(() => fallbackCopy(code));
        else fallbackCopy(code);
      }
      function fallbackCopy(text) {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); showToast('تم نسخ الرمز'); } catch { showToast('انسخ الرمز يدوياً'); }
        document.body.removeChild(ta);
      }
      document.getElementById('online-disconnect-btn').addEventListener('click', () => leaveOnlineRoom(true));
      document.getElementById('online-refresh-btn').addEventListener('click', refreshActiveRooms);
      document.getElementById('active-rooms-list').addEventListener('click', event => {
        const playButton = event.target.closest('[data-room-play]');
        const watchButton = event.target.closest('[data-room-watch]');
        if (playButton) connectToRoom(playButton.dataset.roomPlay, 'guest');
        else if (watchButton) connectToRoom(watchButton.dataset.roomWatch, 'spectator');
      });
      document.getElementById('btn-online').addEventListener('click', () => {
        document.getElementById('online-game-select').value = activeGame;
        onlineModal.classList.add('open'); refreshActiveRooms();
      });
      document.getElementById('chess-mode-online').addEventListener('click', () => {
        document.getElementById('online-game-select').value = 'chess';
        onlineModal.classList.add('open'); refreshActiveRooms();
      });
      document.getElementById('online-close-btn').addEventListener('click', () => onlineModal.classList.remove('open'));
      document.getElementById('online-game-select').addEventListener('change', event => {
        if (isOnlineHost()) { showToast('مغادرة الغرفة الحالية قبل إنشاء غرفة للعبة أخرى'); event.target.value = onlineState.gameKey; }
      });
      document.getElementById('online-room-code').addEventListener('click', () => copyRoomCode(document.getElementById('online-room-code').textContent));
      document.getElementById('online-connected-code').addEventListener('click', () => copyRoomCode(document.getElementById('online-connected-code').textContent));
      window.addEventListener('beforeunload', () => {
        if (isOnlineHost() && onlineState.manageToken) {
          try {
            fetch('/api/games/rooms', {
              method: 'DELETE', keepalive: true,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: onlineState.roomCode, manage_token: onlineState.manageToken })
            });
          } catch {}
        }
      });
      refreshActiveRooms();
      onlineState.roomsTimer = setInterval(refreshActiveRooms, 12000);

      document.getElementById('chess-flip-btn').addEventListener('click', () => {
        if (isOnlineSpectator()) return;
        chessState.flipped = !chessState.flipped;
        renderChess();
      });
      document.getElementById('chess-restart-btn').addEventListener('click', () => {
        if (isOnlineSession() && !isOnlineHost()) { showToast('إعادة المباراة متاحة لمنشئ الغرفة'); return; }
        startChessGame(false);
      });
      document.getElementById('chess-undo-btn').addEventListener('click', () => {
        clearTimeout(chessState.aiTimer);
        if (chessState.mode === 'online' || isOnlineSpectator()) { showToast('التراجع غير متاح في هذه المباراة'); return; }
        if (chessState.history.length === 0) return;
        const steps = chessState.mode === 'ai' && chessState.history.length >= 2 && chessState.turn === 'w' ? 2 : 1;
        let snap = null;
        for (let i = 0; i < steps; i++) snap = chessState.history.pop();
        if (!snap) return;
        chessState.board = snap.board;
        chessState.turn = snap.turn;
        chessState.castling = snap.castling;
        chessState.enPassant = snap.enPassant;
        chessState.lastMove = snap.lastMove;
        chessState.movesLog = snap.movesLog;
        chessState.capturedByWhite = snap.capturedByWhite;
        chessState.capturedByBlack = snap.capturedByBlack;
        chessState.selected = null;
        chessState.legalMoves = [];
        chessState.gameOver = false;
        setChessStatus(`تم التراجع — دور ${chessState.turn === 'w' ? 'الأبيض' : 'الأسود'}`);
        renderChess();
      });

      function startChessGame(fromRemote = false) {
        clearTimeout(chessState.aiTimer);
        promoModal.classList.remove('open');
        chessState.board = [
          ['r','n','b','q','k','b','n','r'],
          ['p','p','p','p','p','p','p','p'],
          ['','','','','','','',''],
          ['','','','','','','',''],
          ['','','','','','','',''],
          ['','','','','','','',''],
          ['P','P','P','P','P','P','P','P'],
          ['R','N','B','Q','K','B','N','R']
        ];
        chessState.turn = 'w';
        chessState.castling = { wK: true, wQ: true, bK: true, bQ: true };
        chessState.enPassant = null;
        chessState.selected = null;
        chessState.legalMoves = [];
        chessState.lastMove = null;
        chessState.history = [];
        chessState.movesLog = [];
        chessState.capturedByWhite = [];
        chessState.capturedByBlack = [];
        chessState.gameOver = false;
        chessState.pendingPromo = null;
        setChessStatus('دور الأبيض: اختر قطعة للبدء');
        renderChess();
      }

      // Initialize all 3 games
      startDominoRound();
      startCardRound();
      startChessGame();
    })();
  