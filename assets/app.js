
    // =========================================================================
    // 1. INITIAL DATA & STATE MODEL (Matches WANO⛩️STORE v2 Spec)
    // =========================================================================
    /* Manager authentication is handled securely by /api/store. */
function addDays(date, days) {
      const d = new Date(date.getTime());
      d.setDate(d.getDate() + days);
      return d;
    }

    function toLocalInput(value) {
      const d = new Date(value);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    }

    // One payout per calendar week (starts Sunday), also correct across new year
    function isCurrentWeekPaid() {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - start.getDay());
      return state.salary_payouts.some((sp) => new Date(sp.created_at) >= start);
    }

    function normalizeName(v) {
      return String(v || '').trim().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').toLowerCase();
    }

    function getCurrentWeekKey() {
      const now = new Date();
      const start = new Date(now.getFullYear(), 0, 1);
      const diff = now - start;
      const week = Math.ceil((diff / 86400000 + start.getDay() + 1) / 7);
      return `${now.getFullYear()}-W${String(week).padStart(2, '0')}`;
    }

    const now = new Date();

    const defaultState = {
      session: null, // { id, name, role: 'MANAGER' | 'SUPERVISOR' | 'MEMBER', member_code? }
      currentPage: 'store', // 'store' | 'wallet' | 'admin' | 'supervisor'
      adminTab: 'members', // 'members' | 'banners' | 'offers' | 'whatsapp' | 'logs' | 'salaries'
      supervisorTab: 'whatsapp', // 'whatsapp' | 'banners' | 'offers' | 'members'
      offerFilter: 'active', // 'active' | 'upcoming' | 'expired'
      loginMode: 'member', // 'member' | 'manager'
      loginError: '',
      loginLoading: false,

      members: [],

      supervisor_logs: [],

      // Section 9: Store starts with NO active banners/packages so the empty state is shown initially!
      products: [],

      purchases: [],

      transaction_logs: [],

      salary_payouts: []
    };

    let state = loadState();

    function loadState() {
      return JSON.parse(JSON.stringify(defaultState));
    }

    function saveState() { /* Supabase is the source of truth. */ }

    // =========================================================================
    // 3. UTILITIES: ARABIC DATES, TOASTS, MODALS, SECURITY HELPERS
    // =========================================================================
    function formatArabicDate(isoString, includeTime = true) {
      if (!isoString) return '—';
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return '—';
      try {
        const opts = includeTime
          ? { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }
          : { year: 'numeric', month: 'long', day: 'numeric' };
        return new Intl.DateTimeFormat('ar-SA-u-ca-gregory', opts).format(d);
      } catch (e) {
        return d.toLocaleDateString('ar');
      }
    }

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function timingSafeEqual(a, b) {
      const s1 = String(a || '');
      const s2 = String(b || '');
      let diff = s1.length ^ s2.length;
      const maxLen = Math.max(s1.length, s2.length);
      for (let i = 0; i < maxLen; i++) {
        const c1 = i < s1.length ? s1.charCodeAt(i) : 0;
        const c2 = i < s2.length ? s2.charCodeAt(i) : 0;
        diff |= c1 ^ c2;
      }
      return diff === 0;
    }

    function showToast(message, type = 'success') {
      const root = document.getElementById('toast-root');
      const el = document.createElement('div');
      const colors = {
        success: 'border-amber-500/50 bg-[#14171f]/95 text-amber-200',
        error: 'border-red-500/50 bg-[#1f1215]/95 text-red-200',
        info: 'border-zinc-600/60 bg-[#15171e]/95 text-zinc-200'
      };
      el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-2xl text-sm font-medium flex items-center justify-between gap-3 transition-all duration-300 ${colors[type] || colors.info}`;
      el.innerHTML = `<span>${escapeHtml(message)}</span>`;
      root.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(8px)';
        setTimeout(() => el.remove(), 300);
      }, 3200);
    }

    function openModal(htmlContent) {
      const modalRoot = document.getElementById('modal-root');
      modalRoot.innerHTML = `
        <div class="card-surface rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 relative" onclick="event.stopPropagation()">
          ${htmlContent}
        </div>
      `;
      modalRoot.classList.remove('hidden');
      modalRoot.classList.add('flex');
      modalRoot.onpointerdown = (e) => { if (e.target === modalRoot) closeModal(); };
    }

    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

    function closeModal() {
      const modalRoot = document.getElementById('modal-root');
      modalRoot.classList.add('hidden');
      modalRoot.classList.remove('flex');
      modalRoot.innerHTML = '';
    }

    // =========================================================================
    // 4. CORE ALGORITHMS (Auth, Atomic Purchase, Salary Adjust, Payout, Offers)
    // =========================================================================
    function getCurrentUserRecord() {
      if (!state.session) return null;
      if (state.session.role === 'MANAGER') {
        return {
          id: ADMIN_CREDENTIALS.id,
          name: ADMIN_CREDENTIALS.admin_name,
          role: 'MANAGER',
          balance: null,
          weekly_salary: null
        };
      }
      return state.members.find((m) => m.id === state.session.id && m.status === 'ACTIVE') || null;
    }

    function handleLogin(name, code, mode) {
      state.loginError = '';
      if (!name.trim() || !code.trim()) {
        state.loginError = 'يرجى إدخال الاسم والكود للمتابعة';
        render();
        return;
      }

      state.loginLoading = true;
      render();

      setTimeout(() => {
        state.loginLoading = false;
        if (mode === 'manager') {
          const nameOk = timingSafeEqual(name.trim(), ADMIN_CREDENTIALS.admin_name);
          const codeOk = timingSafeEqual(code.trim(), ADMIN_CREDENTIALS.admin_code);
          if (!nameOk || !codeOk) {
            state.loginError = 'بيانات دخول الإدارة غير صحيحة';
            render();
            return;
          }
          state.session = {
            id: ADMIN_CREDENTIALS.id,
            name: ADMIN_CREDENTIALS.admin_name,
            role: 'MANAGER'
          };
          state.currentPage = 'admin';
          saveState();
          showToast('تم تسجيل الدخول كمدير للنظام');
          render();
          return;
        }

        // Member or Supervisor login
        const member = state.members.find(
          (m) => normalizeName(m.name) === normalizeName(name) && timingSafeEqual(m.member_code.trim().toUpperCase(), code.trim().toUpperCase())
        );

        if (!member) {
          state.loginError = 'الاسم أو كود العضوية غير صحيح';
          render();
          return;
        }
        if (member.status !== 'ACTIVE') {
          state.loginError = 'هذا الحساب موقوف حالياً، يرجى مراجعة الإدارة';
          render();
          return;
        }

        state.session = {
          id: member.id,
          name: member.name,
          role: member.role,
          member_code: member.member_code
        };
        state.currentPage = 'store';
        saveState();
        showToast(`مرحباً بك، ${member.name}`);
        render();
      }, 320);
    }

    function handleLogout() {
      state.session = null;
      state.currentPage = 'store';
      state.loginError = '';
      saveState();
      render();
    }

    function getProductOfferStatus(product) {
      const t = Date.now();
      const start = new Date(product.offer_start).getTime();
      const end = new Date(product.offer_end).getTime();
      if (t < start) return 'upcoming';
      if (t > end) return 'expired';
      return 'active';
    }

    function formatRemainingTime(endIso) {
      const diff = new Date(endIso).getTime() - Date.now();
      if (diff <= 0) return 'انتهى العرض';
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      if (days > 0) return `${days} يوم و ${hours} ساعة`;
      if (hours > 0) return `${hours} ساعة و ${mins} دقيقة`;
      return `${mins} دقيقة`;
    }

    // Atomic Purchase
    function executeAtomicPurchase(productId) {
      const user = getCurrentUserRecord();
      if (!user || user.role === 'MANAGER') {
        showToast('الشراء متاح للأعضاء والمشرفين المسجلين فقط', 'error');
        return;
      }
      const product = state.products.find((p) => p.id === productId);
      if (!product) {
        showToast('المنتج غير موجود', 'error');
        return;
      }
      if (getProductOfferStatus(product) !== 'active') {
        showToast('هذا العرض غير متاح حالياً', 'error');
        return;
      }
      if (user.balance < product.price) {
        showToast('رصيد NOVA غير كافٍ لإتمام الشراء', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      const expiresIso = addDays(new Date(), Number(product.validity_days) || 30).toISOString();

      // Atomic state mutation
      user.balance -= Number(product.price);
      state.purchases.unshift({
        id: 'pur-' + Date.now(),
        member_id: user.id,
        product_id: product.id,
        product_name: product.name,
        price: Number(product.price),
        purchased_at: nowIso,
        expires_at: expiresIso,
        whatsapp_confirmed: false,
        whatsapp_confirmed_by: null,
        whatsapp_confirmed_at: null
      });
      state.transaction_logs.unshift({
        id: 'tx-' + Date.now(),
        member_id: user.id,
        member_name: user.name,
        type: 'DEBIT',
        amount: Number(product.price),
        reason: `شراء: ${product.name}`,
        executed_by: user.name,
        created_at: nowIso
      });

      saveState();
      closeModal();
      showToast(`تم شراء "${product.name}" بنجاح!`);
      render();
    }

    // Manager Only: Adjust Salary / Balance
    function adjustMemberBalanceOrSalary({ memberId, field, operation, amount, reason }) {
      const actor = getCurrentUserRecord();
      if (!actor || actor.role !== 'MANAGER') {
        showToast('هذه الصلاحية للمدير فقط', 'error');
        return false;
      }
      if (!reason || reason.trim().length < 3) {
        showToast('يجب كتابة سبب التعديل (3 أحرف على الأقل)', 'error');
        return false;
      }
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error');
        return false;
      }
      const member = state.members.find((m) => m.id === memberId);
      if (!member) return false;

      if (field === 'balance') {
        if (operation === 'DEBIT' && member.balance < numAmount) {
          showToast('لا يمكن الخصم: رصيد العضو أقل من المبلغ المطلوب', 'error');
          return false;
        }
        member.balance = operation === 'CREDIT' ? member.balance + numAmount : member.balance - numAmount;
        state.transaction_logs.unshift({
          id: 'tx-' + Date.now(),
          member_id: member.id,
          member_name: member.name,
          type: operation,
          amount: numAmount,
          reason: reason.trim(),
          executed_by: actor.name,
          created_at: new Date().toISOString()
        });
      } else if (field === 'weekly_salary') {
        if (operation === 'DEBIT' && member.weekly_salary < numAmount) {
          showToast('لا يمكن أن يكون الراتب الأسبوعي سالباً', 'error');
          return false;
        }
        const prev = member.weekly_salary;
        member.weekly_salary = operation === 'CREDIT' ? member.weekly_salary + numAmount : member.weekly_salary - numAmount;
        state.transaction_logs.unshift({
          id: 'tx-' + Date.now(),
          member_id: member.id,
          member_name: member.name,
          type: operation,
          amount: numAmount,
          reason: `تعديل الراتب الأسبوعي (${prev} ← ${member.weekly_salary}): ${reason.trim()}`,
          executed_by: actor.name,
          created_at: new Date().toISOString()
        });
      }

      saveState();
      showToast('تم تنفيذ التعديل المالي وتسجيله بنجاح');
      render();
      return true;
    }

    // Manager Only: Appoint / Remove Supervisor
    function toggleSupervisorRole(memberId) {
      const actor = getCurrentUserRecord();
      if (!actor || actor.role !== 'MANAGER') {
        showToast('تعيين أو إزالة المشرفين للمدير فقط', 'error');
        return;
      }
      const member = state.members.find((m) => m.id === memberId);
      if (!member) return;

      const nowIso = new Date().toISOString();
      if (member.role === 'SUPERVISOR') {
        member.role = 'MEMBER';
        state.supervisor_logs.unshift({
          id: 'sl-' + Date.now(),
          member_id: member.id,
          member_name: member.name,
          action: 'REMOVED',
          executed_by: actor.name,
          created_at: nowIso
        });
        showToast(`تمت إزالة الإشراف عن ${member.name}`);
      } else {
        member.role = 'SUPERVISOR';
        member.supervisor_appointed_by = actor.id;
        member.supervisor_appointed_at = nowIso;
        state.supervisor_logs.unshift({
          id: 'sl-' + Date.now(),
          member_id: member.id,
          member_name: member.name,
          action: 'APPOINTED',
          executed_by: actor.name,
          created_at: nowIso
        });
        showToast(`تم تعيين ${member.name} مشرفاً`);
      }
      saveState();
      render();
    }

    // Manager Only: Weekly Salary Payout (with duplicate prevention)
    function disburseWeeklySalaries() {
      const actor = getCurrentUserRecord();
      if (!actor || actor.role !== 'MANAGER') {
        showToast('صرف الرواتب للمدير فقط', 'error');
        return;
      }
      const weekKey = getCurrentWeekKey();
      const alreadyPaid = isCurrentWeekPaid();
      if (alreadyPaid) {
        showToast(`تم صرف رواتب الأسبوع الحالي (${weekKey}) مسبقاً`, 'error');
        return;
      }

      const eligible = state.members.filter((m) => m.status === 'ACTIVE' && m.weekly_salary > 0);
      if (eligible.length === 0) {
        showToast('لا يوجد أعضاء نشطون مستحقون للراتب حالياً', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      let total = 0;
      eligible.forEach((m) => {
        m.balance += m.weekly_salary;
        total += m.weekly_salary;
        state.transaction_logs.unshift({
          id: 'tx-' + Date.now() + '-' + m.id,
          member_id: m.id,
          member_name: m.name,
          type: 'CREDIT',
          amount: m.weekly_salary,
          reason: `صرف الراتب الأسبوعي (${weekKey})`,
          executed_by: actor.name,
          created_at: nowIso
        });
      });

      state.salary_payouts.unshift({
        id: 'sp-' + Date.now(),
        period_key: weekKey,
        total_amount: total,
        member_count: eligible.length,
        executed_by: actor.name,
        created_at: nowIso
      });

      saveState();
      showToast(`تم صرف ${total} NOVA لعدد ${eligible.length} أعضاء بنجاح`);
      render();
    }

    // Manager + Supervisor: Confirm WhatsApp
    function confirmWhatsAppPurchase(purchaseId) {
      const actor = getCurrentUserRecord();
      if (!actor || (actor.role !== 'MANAGER' && actor.role !== 'SUPERVISOR')) {
        showToast('غير مصرح لك بتأكيد إعلانات الواتساب', 'error');
        return;
      }
      const pur = state.purchases.find((p) => p.id === purchaseId);
      if (!pur) return;
      pur.whatsapp_confirmed = true;
      pur.whatsapp_confirmed_by = actor.name;
      pur.whatsapp_confirmed_at = new Date().toISOString();
      saveState();
      showToast('تم تأكيد إعلان الواتساب بنجاح');
      render();
    }

    // =========================================================================
    // 5. UI COMPONENTS
    // =========================================================================

    // Section 11: LoginPage (Approved Design)
    function renderLoginPage() {
      const isManager = state.loginMode === 'manager';
      return `
        <div class="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
          <div class="absolute inset-0  pointer-events-none"></div>
          <div class="w-full max-w-md card-surface rounded-3xl p-7 sm:p-9 relative z-10">
            <div class="text-center mb-7">
              <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-3xl mb-4 torii-pulse">
                ⛩
              </div>
              <h1 class="text-2xl sm:text-3xl font-extrabold gold-text">WANO STORE</h1>
              <p class="text-xs sm:text-sm text-zinc-400 mt-1">
                ${isManager ? 'بوابة دخول الإدارة العليا' : 'تسجيل دخول الأعضاء والمشرفين'}
              </p>
            </div>

            <form id="login-form" class="space-y-4">
              <div>
                <label for="login-name" class="block text-xs font-medium text-amber-200/80 mb-1.5">
                  ${isManager ? 'اسم المدير' : 'الاسم المسجل'}
                </label>
                <input
                  id="login-name"
                  type="text"
                  required
                  autocomplete="off"
                  placeholder="${isManager ? 'أدخل اسم المدير' : 'أدخل اسمك المسجل'}"
                  class="w-full px-4 py-3 rounded-xl bg-black/50 border border-amber-500/25 text-white placeholder-zinc-500 focus:outline-none focus:border-amber-400 transition"
                />
              </div>

              <div>
                <label for="login-code" class="block text-xs font-medium text-amber-200/80 mb-1.5">
                  ${isManager ? 'كود الإدارة الخاص' : 'كود العضوية'}
                </label>
                <input
                  id="login-code"
                  type="password"
                  dir="ltr"
                  required
                  autocomplete="off"
                  placeholder="••••••••"
                  style="letter-spacing: 0.18em;"
                  class="w-full px-4 py-3 rounded-xl bg-black/50 border border-amber-500/25 text-amber-200 placeholder-zinc-600 text-center focus:outline-none focus:border-amber-400 transition"
                />
              </div>

              ${state.loginError ? `
                <div class="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-red-300 text-xs text-center">
                  ${escapeHtml(state.loginError)}
                </div>
              ` : ''}

              <button
                type="submit"
                ${state.loginLoading ? 'disabled' : ''}
                class="w-full py-3.5 rounded-xl gold-btn text-sm sm:text-base flex items-center justify-center gap-2 mt-2"
              >
                ${state.loginLoading ? `
                  <span class="inline-block w-4 h-4 border-2 border-black/40 border-t-black rounded-full animate-spin"></span>
                  <span>جاري التحقق...</span>
                ` : `<span>دخول إلى المتجر</span>`}
              </button>
            </form>

            <div class="mt-6 pt-5 border-t border-white/10 text-center space-y-3">
              <p class="text-xs text-zinc-400">الدخول للأعضاء المسجلين فقط</p>

              <div class="flex items-center justify-center gap-3 text-xs">
                <button
                  type="button"
                  id="toggle-login-mode-btn"
                  class="text-amber-400/80 hover:text-amber-300 underline underline-offset-4 transition"
                >
                  ${isManager ? 'العودة لدخول الأعضاء' : 'دخول الإدارة'}
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // Section 12: Sticky Header + Mobile Nav
    function renderHeader(user) {
      const roleMeta = {
        MANAGER: { label: 'مدير', color: 'text-amber-300 bg-amber-500/15 border-amber-400/40' },
        SUPERVISOR: { label: 'مشرف', color: 'text-purple-300 bg-purple-500/15 border-purple-400/40' },
        MEMBER: { label: 'عضو', color: 'text-zinc-300 bg-zinc-500/15 border-zinc-400/35' }
      }[user.role];

      const navItems = [
        { id: 'store', label: 'المتجر' },
        { id: 'games', label: 'صالة الألعاب' }
      ];
      if (user.role !== 'MANAGER') {
        navItems.push({ id: 'wallet', label: 'محفظتي' });
      }
      if (user.role === 'MANAGER') {
        navItems.push({ id: 'admin', label: 'لوحة الإدارة' });
      }
      if (user.role === 'SUPERVISOR') {
        navItems.push({ id: 'supervisor', label: 'لوحة المشرف' });
      }

      return `
        <header class="sticky top-0 z-40 bg-[#08090d]/85 backdrop-blur-md border-b border-amber-500/20">
          <div class="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
            <!-- Logo -->
            <button type="button" data-nav="store" class="flex items-center gap-2 text-right">
              <span class="text-2xl">⛩</span>
              <span class="text-lg sm:text-xl font-extrabold gold-text tracking-wide">WANO STORE</span>
            </button>

            <!-- Desktop Navigation -->
            <nav class="hidden md:flex items-center gap-1.5">
              ${navItems.map((item) => `
                <button
                  type="button"
                  data-nav="${item.id}"
                  class="px-4 py-2 rounded-xl text-sm font-medium transition ${
                    state.currentPage === item.id
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                      : 'text-zinc-300 hover:text-white hover:bg-white/5'
                  }"
                >
                  ${item.label}
                </button>
              `).join('')}
            </nav>

            <!-- User Info + NOVA Badge + Logout -->
            <div class="flex items-center gap-2.5 sm:gap-3">
              ${user.role !== 'MANAGER' ? `
                <div class="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/35" title="رصيد NOVA">
                  <span class="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-200 inline-block"></span>
                  <span class="text-xs sm:text-sm font-extrabold text-amber-300">${user.balance}</span>
                  <span class="text-[10px] font-bold text-amber-200/75">NOVA</span>
                </div>
              ` : ''}

              <div class="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10">
                <span class="text-xs font-bold text-white">${escapeHtml(user.name)}</span>
                <span class="text-[11px] px-2 py-0.5 rounded-full border font-bold ${roleMeta.color}">
                  ${roleMeta.label}
                </span>
              </div>

              <button
                type="button"
                id="logout-btn"
                class="px-3 py-1.5 rounded-xl text-xs font-bold bg-red-500/10 text-red-300 border border-red-500/25 hover:bg-red-500/20 transition"
              >
                خروج
              </button>
            </div>
          </div>

          <!-- Mobile Navigation Bar -->
          <div class="md:hidden border-t border-white/10 bg-[#0b0c12]/90 px-3 py-2 flex items-center justify-around gap-1">
            ${navItems.map((item) => `
              <button
                type="button"
                data-nav="${item.id}"
                class="flex-1 py-1.5 rounded-lg text-xs font-bold text-center transition ${
                  state.currentPage === item.id
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                    : 'text-zinc-400 hover:text-white'
                }"
              >
                ${item.label}
              </button>
            `).join('')}
          </div>
        </header>
      `;
    }

    // Section 8, 9: Store Page + NovaPackageCard + Empty State
    function renderNovaPackageCard(product, user) {
      const remaining = formatRemainingTime(product.offer_end);
      return `
        <div class="nova-package-card card-surface rounded-2xl overflow-hidden flex flex-col">
          ${product.image_url ? `
            <div class="h-48 w-full overflow-hidden bg-black/60 relative">
              <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" class="w-full h-full object-cover" />
              <span class="absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-extrabold bg-black/75 text-amber-300 border border-amber-400/50">
                ${escapeHtml(product.rarity || 'نادر جداً')}
              </span>
            </div>
          ` : `
            <div class="h-40 w-full bg-gradient-to-br from-amber-500/15 via-black to-amber-900/20 flex items-center justify-center relative border-b border-amber-500/20">
              <span class="text-5xl torii-pulse">⛩</span>
              <span class="absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-extrabold bg-black/75 text-amber-300 border border-amber-400/50">
                ${escapeHtml(product.rarity || 'خاص')}
              </span>
            </div>
          `}
          <div class="p-5 flex-1 flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-start justify-between gap-2 mb-2">
                <h3 class="text-lg font-extrabold gold-text">${escapeHtml(product.name)}</h3>
                <span class="text-xs px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 font-bold whitespace-nowrap">
                  ${product.validity_days} يوم
                </span>
              </div>
              <p class="text-sm text-zinc-300 leading-relaxed">${escapeHtml(product.description)}</p>
            </div>

            <div class="space-y-3 pt-3 border-t border-amber-500/15">
              <div class="flex items-center justify-between text-xs text-amber-200/80">
                <span>ينتهي العرض خلال:</span>
                <span class="font-bold text-amber-300">${remaining}</span>
              </div>
              <div class="flex items-center justify-between gap-3">
                <div>
                  <span class="text-2xl font-extrabold text-white">${product.price}</span>
                  <span class="text-xs font-bold text-amber-400 mr-1">NOVA</span>
                </div>
                ${user.role !== 'MANAGER' ? `
                  <button
                    type="button"
                    data-buy-product="${product.id}"
                    class="px-5 py-2.5 rounded-xl gold-btn text-sm"
                  >
                    شراء الآن
                  </button>
                ` : `
                  <span class="text-xs text-zinc-400">معاينة الإدارة</span>
                `}
              </div>
            </div>
          </div>
        </div>
      `;
    }

    function renderStandardProductCard(product, user) {
      const remaining = formatRemainingTime(product.offer_end);
      return `
        <div class="card-surface rounded-2xl overflow-hidden flex flex-col">
          ${product.image_url ? `
            <div class="h-48 w-full overflow-hidden bg-black/60 relative">
              <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" class="w-full h-full object-cover" />
              <span class="absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-bold bg-black/75 text-zinc-200 border border-white/15">
                ${escapeHtml(product.rarity || 'عادي')}
              </span>
            </div>
          ` : `
            <div class="h-40 w-full bg-[#101219] flex items-center justify-center relative border-b border-white/10">
              <span class="text-4xl text-amber-400/70">⛩</span>
              <span class="absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-bold bg-black/75 text-zinc-200 border border-white/15">
                ${escapeHtml(product.rarity || 'عادي')}
              </span>
            </div>
          `}
          <div class="p-5 flex-1 flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-start justify-between gap-2 mb-2">
                <h3 class="text-lg font-extrabold text-white">${escapeHtml(product.name)}</h3>
                <span class="text-xs px-2.5 py-1 rounded-lg bg-white/5 text-zinc-300 font-bold whitespace-nowrap">
                  ${product.validity_days} يوم
                </span>
              </div>
              <p class="text-sm text-zinc-400 leading-relaxed">${escapeHtml(product.description)}</p>
            </div>

            <div class="space-y-3 pt-3 border-t border-white/10">
              <div class="flex items-center justify-between text-xs text-zinc-400">
                <span>ينتهي العرض خلال:</span>
                <span class="font-bold text-amber-300">${remaining}</span>
              </div>
              <div class="flex items-center justify-between gap-3">
                <div>
                  <span class="text-2xl font-extrabold text-white">${product.price}</span>
                  <span class="text-xs font-bold text-amber-400 mr-1">NOVA</span>
                </div>
                ${user.role !== 'MANAGER' ? `
                  <button
                    type="button"
                    data-buy-product="${product.id}"
                    class="px-5 py-2.5 rounded-xl gold-btn text-sm"
                  >
                    شراء الآن
                  </button>
                ` : `
                  <span class="text-xs text-zinc-400">معاينة الإدارة</span>
                `}
              </div>
            </div>
          </div>
        </div>
      `;
    }

    function renderStorePage(user) {
      const activeProducts = state.products.filter((p) => getProductOfferStatus(p) === 'active');

      return `
        <main class="max-w-6xl mx-auto w-full px-4 py-8 flex-1">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <h2 class="text-2xl sm:text-3xl font-extrabold gold-text">متجر وانو</h2>
              <p class="text-sm text-zinc-400 mt-1">العروض والبنرات المتاحة حالياً للشراء برصيد NOVA</p>
            </div>
            ${(user.role === 'MANAGER' || user.role === 'SUPERVISOR') ? `
              <button
                type="button"
                id="quick-add-banner-from-store"
                class="px-4 py-2.5 rounded-xl gold-btn text-xs sm:text-sm self-start"
              >
                + إضافة بنر / منتج جديد
              </button>
            ` : ''}
          </div>

          ${activeProducts.length === 0 ? `
            <!-- Section 9: Exact Empty State -->
            <div class="card-surface rounded-3xl p-12 sm:p-16 text-center flex flex-col items-center justify-center min-h-[340px]">
              <div class="text-6xl sm:text-7xl mb-5 torii-pulse select-none">⛩</div>
              <h3 class="text-xl sm:text-2xl font-extrabold gold-text mb-2">لم يتم إضافة بنرات بعد</h3>
              <p class="text-sm text-zinc-400 max-w-md">
                ستظهر البنرات والعروض النشطة هنا تلقائياً فور إضافتها من لوحة الإدارة.
              </p>
            </div>
          ` : `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              ${activeProducts.map((p) => {
                const isNova = p.is_nova_special || p.name.includes('بكج نوفا الخاص');
                return isNova ? renderNovaPackageCard(p, user) : renderStandardProductCard(p, user);
              }).join('')}
            </div>
          `}
        </main>
      `;
    }

    // Section 12: WalletPage
    function renderWalletPage(user) {
      const myPurchases = state.purchases.filter((p) => p.member_id === user.id);
      const myLogs = state.transaction_logs.filter((tx) => tx.member_id === user.id);

      return `
        <main class="max-w-5xl mx-auto w-full px-4 py-8 flex-1 space-y-8">
          <div>
            <h2 class="text-2xl sm:text-3xl font-extrabold gold-text">محفظتي</h2>
            <p class="text-sm text-zinc-400 mt-1">رصيد NOVA، المشتريات، تواريخ الصلاحية، والسجل المالي</p>
          </div>

          <!-- Two Balance Cards -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="card-surface rounded-2xl p-6 flex items-center justify-between">
              <div>
                <p class="text-xs text-zinc-400 mb-1">الرصيد الحالي</p>
                <div class="flex items-baseline gap-2">
                  <span class="text-3xl sm:text-4xl font-extrabold gold-text">${user.balance}</span>
                  <span class="text-xs font-bold text-amber-400">NOVA</span>
                </div>
              </div>
              <div class="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-2xl">
                🪙
              </div>
            </div>

            <div class="card-surface rounded-2xl p-6 flex items-center justify-between">
              <div>
                <p class="text-xs text-zinc-400 mb-1">الراتب الأسبوعي</p>
                <div class="flex items-baseline gap-2">
                  <span class="text-3xl sm:text-4xl font-extrabold text-white">${user.weekly_salary}</span>
                  <span class="text-xs font-bold text-amber-400">NOVA</span>
                </div>
              </div>
              <div class="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-2xl">
                📅
              </div>
            </div>
          </div>

          <!-- Purchases List -->
          <section class="card-surface rounded-2xl p-6">
            <h3 class="text-lg font-extrabold text-white mb-4">المشتريات</h3>
            ${myPurchases.length === 0 ? `
              <p class="text-sm text-zinc-500 py-6 text-center">لا توجد مشتريات حتى الآن</p>
            ` : `
              <div class="space-y-3">
                ${myPurchases.map((pur) => {
                  const isValid = new Date(pur.expires_at).getTime() > Date.now();
                  return `
                    <div class="p-4 rounded-xl bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div class="font-bold text-white">${escapeHtml(pur.product_name)}</div>
                        <div class="text-xs text-zinc-400 mt-1 space-y-0.5">
                          <div>تاريخ الشراء: ${formatArabicDate(pur.purchased_at)}</div>
                          <div>تاريخ الانتهاء: ${formatArabicDate(pur.expires_at)}</div>
                        </div>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="text-xs font-bold px-2.5 py-1 rounded-full border ${
                          isValid
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-red-500/15 text-red-300 border-red-500/30'
                        }">
                          ${isValid ? 'صالح' : 'منتهي'}
                        </span>
                        <span class="text-xs font-bold px-2.5 py-1 rounded-full border ${
                          pur.whatsapp_confirmed
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
                        }">
                          إعلان الواتساب: ${pur.whatsapp_confirmed ? 'تم' : 'بانتظار'}
                        </span>
                        <span class="text-sm font-extrabold text-amber-300 mr-1">${pur.price} NOVA</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </section>

          <!-- Financial Log -->
          <section class="card-surface rounded-2xl p-6">
            <h3 class="text-lg font-extrabold text-white mb-4">السجل المالي</h3>
            ${myLogs.length === 0 ? `
              <p class="text-sm text-zinc-500 py-6 text-center">لا توجد حركات مالية مسجلة</p>
            ` : `
              <div class="space-y-2.5">
                ${myLogs.map((tx) => {
                  const isCredit = tx.type === 'CREDIT';
                  return `
                    <div class="p-3.5 rounded-xl bg-black/35 border border-white/5 flex items-center justify-between gap-3">
                      <div>
                        <div class="text-sm font-medium text-white">${escapeHtml(tx.reason)}</div>
                        <div class="text-xs text-zinc-500 mt-0.5">${formatArabicDate(tx.created_at)} — بواسطة: ${escapeHtml(tx.executed_by)}</div>
                      </div>
                      <div class="text-base font-extrabold whitespace-nowrap ${isCredit ? 'text-emerald-400' : 'text-red-400'}" dir="ltr">
                        ${isCredit ? '+' : '-'}${tx.amount} NOVA
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </section>
        </main>
      `;
    }

    // Section 13: Shared Banners / Offers / WhatsApp Views
    function renderBannersTab(canDelete) {
      return `
        <div class="space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-lg font-extrabold text-white">إدارة البنرات والمنتجات</h3>
              <p class="text-xs text-zinc-400">إضافة وتعديل البنرات مع رفع صورة وضبط مدة الصلاحية والعرض</p>
            </div>
            <button type="button" id="open-add-product-modal" class="px-4 py-2.5 rounded-xl gold-btn text-xs sm:text-sm">
              + إضافة بنر جديد
            </button>
          </div>

          ${state.products.length === 0 ? `
            <div class="p-10 rounded-2xl bg-black/40 border border-amber-500/20 text-center">
              <div class="text-4xl mb-2 torii-pulse">⛩</div>
              <p class="text-sm text-amber-200 font-bold">لم يتم إضافة بنرات بعد</p>
              <p class="text-xs text-zinc-400 mt-1">اضغط على "إضافة بنر جديد" لإظهاره في المتجر فوراً.</p>
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              ${state.products.map((p) => {
                const status = getProductOfferStatus(p);
                const statusBadge = {
                  active: '<span class="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">نشط</span>',
                  upcoming: '<span class="px-2 py-0.5 rounded-full text-[11px] bg-blue-500/15 text-blue-300 border border-blue-500/30">قادم</span>',
                  expired: '<span class="px-2 py-0.5 rounded-full text-[11px] bg-red-500/15 text-red-300 border border-red-500/30">منتهي</span>'
                }[status];
                return `
                  <div class="p-4 rounded-2xl bg-black/40 border border-white/10 flex gap-4">
                    <div class="w-20 h-20 rounded-xl bg-zinc-900 border border-amber-500/20 overflow-hidden shrink-0 flex items-center justify-center">
                      ${p.image_url ? `<img src="${escapeHtml(p.image_url)}" class="w-full h-full object-cover" />` : `<span class="text-2xl">⛩</span>`}
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="flex items-center justify-between gap-2">
                        <h4 class="font-extrabold text-white truncate">${escapeHtml(p.name)}</h4>
                        ${statusBadge}
                      </div>
                      <p class="text-xs text-zinc-400 mt-1 line-clamp-2">${escapeHtml(p.description)}</p>
                      <div class="flex flex-wrap items-center gap-3 mt-2 text-xs text-amber-300 font-bold">
                        <span>${p.price} NOVA</span>
                        <span class="text-zinc-500">•</span>
                        <span class="text-zinc-300">${escapeHtml(p.rarity)}</span>
                        <span class="text-zinc-500">•</span>
                        <span class="text-zinc-300">صلاحية ${p.validity_days} يوم</span>
                      </div>
                      <div class="flex items-center gap-2 mt-3">
                        <button type="button" data-edit-product="${p.id}" class="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white">تعديل</button>
                        ${canDelete ? `<button type="button" data-delete-product="${p.id}" class="px-3 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-xs text-red-300">حذف</button>` : ''}
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    function renderOffersTab() {
      const filtered = state.products.filter((p) => getProductOfferStatus(p) === state.offerFilter);
      return `
        <div class="space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-lg font-extrabold text-white">العروض الزمنية</h3>
              <p class="text-xs text-zinc-400">متابعة العروض النشطة والقادمة والمنتهية وتمديدها</p>
            </div>
            <div class="flex items-center gap-1.5 bg-black/50 p-1 rounded-xl border border-white/10">
              ${[
                { id: 'active', label: 'نشطة' },
                { id: 'upcoming', label: 'قادمة' },
                { id: 'expired', label: 'منتهية' }
              ].map((f) => `
                <button
                  type="button"
                  data-offer-filter="${f.id}"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    state.offerFilter === f.id ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-400 hover:text-white'
                  }"
                >
                  ${f.label}
                </button>
              `).join('')}
            </div>
          </div>

          ${filtered.length === 0 ? `
            <p class="text-sm text-zinc-500 py-10 text-center bg-black/30 rounded-2xl border border-white/5">لا توجد عروض في هذا التصنيف</p>
          ` : `
            <div class="space-y-3">
              ${filtered.map((p) => `
                <div class="p-4 rounded-2xl bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div class="font-extrabold text-white">${escapeHtml(p.name)}</div>
                    <div class="text-xs text-zinc-400 mt-1 space-y-0.5">
                      <div>بداية العرض: ${formatArabicDate(p.offer_start)}</div>
                      <div>نهاية العرض: <span class="text-amber-300 font-bold">${formatArabicDate(p.offer_end)}</span></div>
                      ${p.updated_by ? `<div>آخر تعديل بواسطة: ${escapeHtml(p.updated_by)} (${formatArabicDate(p.updated_at)})</div>` : ''}
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <button type="button" data-extend-offer="${p.id}" class="px-4 py-2 rounded-xl gold-btn text-xs">
                      تمديد العرض
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      `;
    }

    function renderWhatsAppTab() {
      const pending = state.purchases.filter((p) => !p.whatsapp_confirmed);
      const confirmed = state.purchases.filter((p) => p.whatsapp_confirmed);

      const getMemberName = (id) => {
        const m = state.members.find((x) => x.id === id);
        return m ? m.name : 'عضو غير معروف';
      };

      return `
        <div class="space-y-6">
          <div>
            <h3 class="text-lg font-extrabold text-white">تأكيد إعلانات الواتساب</h3>
            <p class="text-xs text-zinc-400">تأكيد يدوي لمشتريات الأعضاء المعلنة عبر واتساب</p>
          </div>

          <div class="space-y-3">
            <h4 class="text-sm font-bold text-amber-300">بانتظار التأكيد (${pending.length})</h4>
            ${pending.length === 0 ? `
              <p class="text-xs text-zinc-500 py-6 text-center bg-black/30 rounded-xl">لا توجد طلبات بانتظار التأكيد</p>
            ` : pending.map((pur) => `
              <div class="p-4 rounded-xl bg-black/40 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div class="font-bold text-white">${escapeHtml(pur.product_name)} — <span class="text-amber-300">${escapeHtml(getMemberName(pur.member_id))}</span></div>
                  <div class="text-xs text-zinc-400 mt-1">بتاريخ: ${formatArabicDate(pur.purchased_at)} • السعر: ${pur.price} NOVA</div>
                </div>
                <button type="button" data-confirm-wa="${pur.id}" class="px-4 py-2 rounded-xl gold-btn text-xs self-start sm:self-center">
                  تأكيد الإعلان
                </button>
              </div>
            `).join('')}
          </div>

          <div class="space-y-3 pt-4 border-t border-white/10">
            <h4 class="text-sm font-bold text-zinc-400">المؤكدة سابقاً (${confirmed.length})</h4>
            ${confirmed.length === 0 ? `
              <p class="text-xs text-zinc-500">لا توجد إعلانات مؤكدة بعد</p>
            ` : confirmed.map((pur) => `
              <div class="p-3.5 rounded-xl bg-black/25 border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span class="font-bold text-zinc-200">${escapeHtml(pur.product_name)}</span>
                  <span class="text-zinc-500 mx-1">•</span>
                  <span class="text-zinc-300">${escapeHtml(getMemberName(pur.member_id))}</span>
                </div>
                <div class="text-emerald-400">
                  تم التأكيد بواسطة ${escapeHtml(pur.whatsapp_confirmed_by)} (${formatArabicDate(pur.whatsapp_confirmed_at)})
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    // Section 13: AdminPage (6 Tabs)
    function renderAdminPage() {
      const tabs = [
        { id: 'members', label: 'الأعضاء' },
        { id: 'banners', label: 'البنرات' },
        { id: 'offers', label: 'العروض النشطة' },
        { id: 'whatsapp', label: 'إعلانات الواتساب' },
        { id: 'logs', label: 'السجل المالي' },
        { id: 'salaries', label: 'صرف الرواتب' }
      ];

      let tabContent = '';
      if (state.adminTab === 'members') {
        tabContent = `
          <div class="space-y-6">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 class="text-lg font-extrabold text-white">إدارة الأعضاء والمشرفين</h3>
                <p class="text-xs text-zinc-400">إضافة أعضاء، تعديل الرواتب والأرصدة، تعيين/إزالة المشرفين، وتفعيل/إيقاف الحسابات</p>
              </div>
              <button type="button" id="open-add-member-modal" class="px-4 py-2.5 rounded-xl gold-btn text-xs sm:text-sm">
                + إضافة عضو جديد
              </button>
            </div>

            <div class="space-y-3">
              ${state.members.map((m) => `
                <div class="p-4 rounded-2xl bg-black/40 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-extrabold text-white text-base">${escapeHtml(m.name)}</span>
                      <span dir="ltr" class="text-xs px-2 py-0.5 rounded bg-white/10 text-amber-200 font-mono">${escapeHtml(m.member_number || '')}</span>
                      <span class="text-[11px] px-2 py-0.5 rounded-full font-bold border ${
                        m.role === 'SUPERVISOR'
                          ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                          : 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
                      }">
                        ${m.role === 'SUPERVISOR' ? 'مشرف' : 'عضو'}
                      </span>
                      <span class="text-[11px] px-2 py-0.5 rounded-full font-bold ${
                        m.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                      }">
                        ${m.status === 'ACTIVE' ? 'نشط' : 'موقوف'}
                      </span>
                    </div>
                    <div class="text-xs text-zinc-400 flex flex-wrap gap-4">
                      <span>الرصيد: <strong class="text-amber-300">${m.balance} NOVA</strong></span>
                      <span>الراتب الأسبوعي: <strong class="text-white">${m.weekly_salary} NOVA</strong></span>
                      ${m.role === 'SUPERVISOR' && m.supervisor_appointed_at ? `<span>تاريخ الإشراف: ${formatArabicDate(m.supervisor_appointed_at, false)}</span>` : ''}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <button type="button" data-adjust-member="${m.id}" data-field="balance" class="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold">
                      تعديل الرصيد
                    </button>
                    <button type="button" data-adjust-member="${m.id}" data-field="weekly_salary" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-bold">
                      تعديل الراتب
                    </button>
                    <button type="button" data-toggle-supervisor="${m.id}" class="px-3 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 text-xs font-bold">
                      ${m.role === 'SUPERVISOR' ? 'إزالة الإشراف' : 'تعيين مشرف'}
                    </button>
                    <button type="button" data-delete-member="${m.id}" class="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-bold">حذف العضو</button>
                    <button type="button" data-toggle-status="${m.id}" class="px-3 py-1.5 rounded-lg ${
                      m.status === 'ACTIVE' ? 'bg-red-500/15 text-red-300 hover:bg-red-500/25' : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    } text-xs font-bold">
                      ${m.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'}
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>

            <!-- Supervisor Logs -->
            <div class="pt-4 border-t border-white/10">
              <h4 class="text-sm font-extrabold text-purple-300 mb-3">سجل تعيين وإزالة المشرفين</h4>
              <div class="space-y-2">
                ${state.supervisor_logs.length === 0 ? '<p class="text-xs text-zinc-500">لا توجد سجلات</p>' : state.supervisor_logs.map((sl) => `
                  <div class="p-3 rounded-xl bg-black/30 border border-white/5 flex items-center justify-between text-xs">
                    <div>
                      <span class="font-bold text-white">${escapeHtml(sl.member_name)}</span>
                      <span class="mx-1 text-zinc-500">—</span>
                      <span class="${sl.action === 'APPOINTED' ? 'text-purple-300' : 'text-red-300'} font-bold">
                        ${sl.action === 'APPOINTED' ? 'تعيين كمشرف' : 'إزالة الإشراف'}
                      </span>
                    </div>
                    <div class="text-zinc-400">بواسطة ${escapeHtml(sl.executed_by)} • ${formatArabicDate(sl.created_at)}</div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        `;
      } else if (state.adminTab === 'banners') {
        tabContent = renderBannersTab(true);
      } else if (state.adminTab === 'offers') {
        tabContent = renderOffersTab();
      } else if (state.adminTab === 'whatsapp') {
        tabContent = renderWhatsAppTab();
      } else if (state.adminTab === 'logs') {
        tabContent = `
          <div class="space-y-4">
            <div>
              <h3 class="text-lg font-extrabold text-white">السجل المالي الكامل</h3>
              <p class="text-xs text-zinc-400">جميع الحركات المالية مع توضيح السبب ومن نفّذ العملية</p>
            </div>
            <div class="space-y-2.5">
              ${state.transaction_logs.map((tx) => {
                const isCredit = tx.type === 'CREDIT';
                return `
                  <div class="p-3.5 rounded-xl bg-black/40 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div class="text-sm font-bold text-white">${escapeHtml(tx.member_name)} — <span class="font-normal text-zinc-300">${escapeHtml(tx.reason)}</span></div>
                      <div class="text-xs text-zinc-400 mt-0.5">المنفذ: <span class="text-amber-300">${escapeHtml(tx.executed_by)}</span> • ${formatArabicDate(tx.created_at)}</div>
                    </div>
                    <div class="text-sm font-extrabold ${isCredit ? 'text-emerald-400' : 'text-red-400'}" dir="ltr">
                      ${isCredit ? '+' : '-'}${tx.amount} NOVA
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      } else if (state.adminTab === 'salaries') {
        const weekKey = getCurrentWeekKey();
        const eligible = state.members.filter((m) => m.status === 'ACTIVE' && m.weekly_salary > 0);
        const total = eligible.reduce((sum, m) => sum + m.weekly_salary, 0);
        const alreadyPaid = isCurrentWeekPaid();

        tabContent = `
          <div class="space-y-6">
            <div>
              <h3 class="text-lg font-extrabold text-white">صرف الرواتب الأسبوعي</h3>
              <p class="text-xs text-zinc-400">صرف جماعي للأعضاء النشطين مع منع التكرار لنفس الأسبوع (${weekKey})</p>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div class="p-5 rounded-2xl bg-black/40 border border-amber-500/20">
                <div class="text-xs text-zinc-400 mb-1">عدد المستحقين النشطين</div>
                <div class="text-3xl font-extrabold text-white">${eligible.length} <span class="text-sm font-normal text-zinc-400">عضو</span></div>
              </div>
              <div class="p-5 rounded-2xl bg-black/40 border border-amber-500/20">
                <div class="text-xs text-zinc-400 mb-1">الإجمالي المطلوب صرفه</div>
                <div class="text-3xl font-extrabold gold-text">${total} <span class="text-sm font-bold text-amber-400">NOVA</span></div>
              </div>
            </div>

            <div class="flex items-center justify-between p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30">
              <div class="text-xs sm:text-sm text-amber-200">
                ${alreadyPaid ? `تم صرف رواتب الأسبوع (${weekKey}) بالفعل.` : `جاهز لصرف رواتب الأسبوع (${weekKey}).`}
              </div>
              <button
                type="button"
                id="disburse-salaries-btn"
                ${alreadyPaid || eligible.length === 0 ? 'disabled' : ''}
                class="px-5 py-2.5 rounded-xl gold-btn text-xs sm:text-sm"
              >
                ${alreadyPaid ? 'تم الصرف لهذا الأسبوع' : 'صرف الرواتب الآن'}
              </button>
            </div>

            <div class="pt-4 border-t border-white/10">
              <h4 class="text-sm font-extrabold text-white mb-3">سجل عمليات الصرف السابقة</h4>
              <div class="space-y-2">
                ${state.salary_payouts.map((sp) => `
                  <div class="p-3.5 rounded-xl bg-black/35 border border-white/5 flex items-center justify-between text-xs">
                    <div>
                      <span class="font-bold text-amber-300">${escapeHtml(sp.period_key)}</span>
                      <span class="text-zinc-500 mx-1">•</span>
                      <span class="text-zinc-300">${sp.member_count} أعضاء</span>
                      <span class="text-zinc-500 mx-1">•</span>
                      <span class="text-zinc-400">بواسطة ${escapeHtml(sp.executed_by)}</span>
                    </div>
                    <div class="font-extrabold text-emerald-400">${sp.total_amount} NOVA • ${formatArabicDate(sp.created_at, false)}</div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        `;
      }

      return `
        <main class="max-w-6xl mx-auto w-full px-4 py-8 flex-1 space-y-6">
          <div>
            <h2 class="text-2xl sm:text-3xl font-extrabold gold-text">لوحة الإدارة</h2>
            <p class="text-sm text-zinc-400 mt-1">التحكم الكامل بالأعضاء، البنرات، العروض، الرواتب، والسجلات</p>
          </div>

          <!-- 6 Tabs -->
          <div class="flex items-center gap-2 overflow-x-auto pb-2">
            ${tabs.map((t) => `
              <button
                type="button"
                data-admin-tab="${t.id}"
                class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  state.adminTab === t.id
                    ? 'gold-btn'
                    : 'bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/10'
                }"
              >
                ${t.label}
              </button>
            `).join('')}
          </div>

          <div class="card-surface rounded-3xl p-5 sm:p-7">
            ${tabContent}
          </div>
        </main>
      `;
    }

    // Section 13: SupervisorPage (Lighter Version)
    function renderSupervisorPage() {
      const tabs = [
        { id: 'whatsapp', label: 'إعلانات الواتساب' },
        { id: 'banners', label: 'البنرات' },
        { id: 'offers', label: 'تمديد العروض' },
        { id: 'members', label: 'عرض الأعضاء' }
      ];

      let tabContent = '';
      if (state.supervisorTab === 'whatsapp') {
        tabContent = renderWhatsAppTab();
      } else if (state.supervisorTab === 'banners') {
        tabContent = renderBannersTab(false);
      } else if (state.supervisorTab === 'offers') {
        tabContent = renderOffersTab();
      } else if (state.supervisorTab === 'members') {
        tabContent = `
          <div class="space-y-4">
            <div>
              <h3 class="text-lg font-extrabold text-white">قائمة الأعضاء (للعرض فقط)</h3>
              <p class="text-xs text-zinc-400">عرض الأعضاء المسجلين وحالة حساباتهم</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${state.members.map((m) => `
                <div class="p-4 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between">
                  <div>
                    <div class="font-bold text-white">${escapeHtml(m.name)}</div>
                    <div class="text-xs text-zinc-400 mt-0.5">${m.role === 'SUPERVISOR' ? 'مشرف' : 'عضو'}</div>
                  </div>
                  <span class="text-xs px-2.5 py-1 rounded-full font-bold ${
                    m.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                  }">
                    ${m.status === 'ACTIVE' ? 'نشط' : 'موقوف'}
                  </span>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }

      return `
        <main class="max-w-6xl mx-auto w-full px-4 py-8 flex-1 space-y-6">
          <div>
            <h2 class="text-2xl sm:text-3xl font-extrabold text-purple-300">لوحة المشرف</h2>
            <p class="text-sm text-zinc-400 mt-1">تأكيد إعلانات الواتساب وإدارة البنرات والعروض</p>
          </div>

          <div class="flex items-center gap-2 overflow-x-auto pb-2">
            ${tabs.map((t) => `
              <button
                type="button"
                data-supervisor-tab="${t.id}"
                class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  state.supervisorTab === t.id
                    ? 'bg-purple-500/25 text-purple-200 border border-purple-400/50'
                    : 'bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/10'
                }"
              >
                ${t.label}
              </button>
            `).join('')}
          </div>

          <div class="card-surface rounded-3xl p-5 sm:p-7">
            ${tabContent}
          </div>
        </main>
      `;
    }

    // =========================================================================
    // 6. MODALS (Add/Edit Product, Extend Offer, Add Member, Adjust Balance)
    // =========================================================================
    function openProductModal(productId = null) {
      const existing = productId ? state.products.find((p) => p.id === productId) : null;
      const defaultStart = toLocalInput(existing ? existing.offer_start : new Date());
      const defaultEnd = toLocalInput(existing ? existing.offer_end : addDays(new Date(), 7));

      openModal(`
        <h3 class="text-xl font-extrabold gold-text mb-4">${existing ? 'تعديل البنر / المنتج' : 'إضافة بنر / منتج جديد'}</h3>
        <form id="product-modal-form" class="space-y-3.5">
          <div>
            <label for="pm-name" class="block text-xs text-zinc-300 mb-1">اسم المنتج أو البكج</label>
            <input id="pm-name" type="text" required value="${existing ? escapeHtml(existing.name) : ''}" placeholder="مثال: بكج نوفا الخاص" class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
          </div>
          <div>
            <label for="pm-desc" class="block text-xs text-zinc-300 mb-1">الوصف</label>
            <textarea id="pm-desc" rows="2" required class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm">${existing ? escapeHtml(existing.description) : ''}</textarea>
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div>
              <label for="pm-price" class="block text-xs text-zinc-300 mb-1">السعر (NOVA)</label>
              <input id="pm-price" type="number" min="1" required value="${existing ? existing.price : 100}" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
            </div>
            <div>
              <label for="pm-rarity" class="block text-xs text-zinc-300 mb-1">الندرة</label>
              <select id="pm-rarity" class="w-full px-3 py-2 rounded-xl bg-black/80 border border-white/15 text-white text-sm">
                ${['عادي', 'نادر', 'نادر جداً', 'أسطوري'].map((r) => `<option value="${r}" ${existing && existing.rarity === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="pm-validity" class="block text-xs text-zinc-300 mb-1">الصلاحية (أيام)</label>
              <input id="pm-validity" type="number" min="1" required value="${existing ? existing.validity_days : 30}" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="pm-start" class="block text-xs text-zinc-300 mb-1">بداية العرض</label>
              <input id="pm-start" type="datetime-local" required value="${defaultStart}" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs" dir="ltr" />
            </div>
            <div>
              <label for="pm-end" class="block text-xs text-zinc-300 mb-1">نهاية العرض</label>
              <input id="pm-end" type="datetime-local" required value="${defaultEnd}" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-xs" dir="ltr" />
            </div>
          </div>
          <div>
            <label for="pm-file" class="block text-xs text-zinc-300 mb-1">صورة البنر (رفع ملف)</label>
            <input id="pm-file" type="file" accept="image/*" class="w-full text-xs text-zinc-400 file:ml-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-amber-500/20 file:text-amber-300" />
            <input id="pm-image-data" type="hidden" value="${existing ? escapeHtml(existing.image_url || '') : ''}" />
          </div>
          <label class="flex items-center gap-2 text-xs text-amber-200 cursor-pointer pt-1">
            <input id="pm-nova" type="checkbox" ${existing && existing.is_nova_special ? 'checked' : ''} class="rounded accent-amber-500" />
            <span>تفعيل أنميشن بطاقة نوفا الخاصة (NovaPackageCard)</span>
          </label>
          <div class="flex items-center justify-end gap-2 pt-3">
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
            <button type="submit" class="px-5 py-2 rounded-xl gold-btn text-xs">${existing ? 'حفظ التعديلات' : 'إضافة للمتجر'}</button>
          </div>
        </form>
      `);

      document.getElementById('pm-file').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const submit = document.querySelector('#product-modal-form [type="submit"]');
        submit.disabled = true;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, 900 / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k);
          c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          document.getElementById('pm-image-data').value = c.toDataURL('image/jpeg', 0.8);
          URL.revokeObjectURL(url);
          submit.disabled = false;
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          submit.disabled = false;
          e.target.value = '';
          showToast('تعذر قراءة الصورة', 'error');
        };
        img.src = url;
      });

      document.getElementById('product-modal-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const actor = getCurrentUserRecord();
        const payload = {
          name: document.getElementById('pm-name').value.trim(),
          description: document.getElementById('pm-desc').value.trim(),
          price: Number(document.getElementById('pm-price').value),
          rarity: document.getElementById('pm-rarity').value,
          validity_days: Number(document.getElementById('pm-validity').value),
          offer_start: new Date(document.getElementById('pm-start').value).toISOString(),
          offer_end: new Date(document.getElementById('pm-end').value).toISOString(),
          image_url: document.getElementById('pm-image-data').value,
          is_nova_special: document.getElementById('pm-nova').checked,
          updated_by: actor.name,
          updated_at: new Date().toISOString()
        };

        if (payload.offer_end <= payload.offer_start) {
          showToast('نهاية العرض يجب أن تكون بعد بدايته', 'error');
          return;
        }

        if (existing) {
          Object.assign(existing, payload);
          showToast('تم تحديث المنتج بنجاح');
        } else {
          state.products.unshift({ id: 'prod-' + Date.now(), ...payload });
          showToast('تمت إضافة البنر للمتجر بنجاح');
        }
        saveState();
        closeModal();
        render();
      });
    }

    function openExtendOfferModal(productId) {
      const product = state.products.find((p) => p.id === productId);
      if (!product) return;
      openModal(`
        <h3 class="text-lg font-extrabold gold-text mb-3">تمديد العرض: ${escapeHtml(product.name)}</h3>
        <form id="extend-offer-form" class="space-y-4">
          <div>
            <label for="eo-end" class="block text-xs text-zinc-300 mb-1">تاريخ الانتهاء الجديد</label>
            <input id="eo-end" type="datetime-local" required value="${toLocalInput(product.offer_end)}" class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm" dir="ltr" />
          </div>
          <div class="flex justify-end gap-2">
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
            <button type="submit" class="px-5 py-2 rounded-xl gold-btn text-xs">حفظ التمديد</button>
          </div>
        </form>
      `);
      document.getElementById('extend-offer-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const actor = getCurrentUserRecord();
        const newEnd = new Date(document.getElementById('eo-end').value).toISOString();
        if (newEnd <= product.offer_end || new Date(newEnd) <= new Date()) {
          showToast('التمديد يجب أن يكون بعد النهاية الحالية وفي المستقبل', 'error');
          return;
        }
        product.offer_end = newEnd;
        product.updated_by = actor.name;
        product.updated_at = new Date().toISOString();
        saveState();
        closeModal();
        showToast('تم تمديد العرض وتسجيل التعديل');
        render();
      });
    }

    function openAddMemberModal() {
      openModal(`
        <h3 class="text-lg font-extrabold gold-text mb-4">إضافة عضو جديد</h3>
        <form id="add-member-form" class="space-y-3.5">
          <div>
            <label for="am-name" class="block text-xs text-zinc-300 mb-1">اسم العضو</label>
            <input id="am-name" type="text" required class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
          </div>
          <div>
            <label for="am-code" class="block text-xs text-zinc-300 mb-1">كود العضوية الفريد</label>
            <input id="am-code" type="text" dir="ltr" required placeholder="WANO-5005" class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-amber-200 text-sm" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="am-salary" class="block text-xs text-zinc-300 mb-1">الراتب الأسبوعي</label>
              <input id="am-salary" type="number" min="0" required value="100" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
            </div>
            <div>
              <label for="am-balance" class="block text-xs text-zinc-300 mb-1">الرصيد الابتدائي</label>
              <input id="am-balance" type="number" min="0" required value="0" class="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
            </div>
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
            <button type="submit" class="px-5 py-2 rounded-xl gold-btn text-xs">إضافة العضو</button>
          </div>
        </form>
      `);
      document.getElementById('add-member-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const code = document.getElementById('am-code').value.trim();
        if (state.members.some((m) => m.member_code.toLowerCase() === code.toLowerCase())) {
          showToast('كود العضوية مستخدم مسبقاً، يجب أن يكون فريداً', 'error');
          return;
        }
        state.members.push({
          id: 'm-' + Date.now(),
          name: document.getElementById('am-name').value.trim(),
          member_code: code,
          role: 'MEMBER',
          supervisor_appointed_by: null,
          supervisor_appointed_at: null,
          weekly_salary: Number(document.getElementById('am-salary').value),
          balance: Number(document.getElementById('am-balance').value),
          status: 'ACTIVE'
        });
        saveState();
        closeModal();
        showToast('تمت إضافة العضو بنجاح');
        render();
      });
    }

    function openDeleteMemberModal(memberId) {
      if (getCurrentUserRecord()?.role !== 'MANAGER') return;
      const member = state.members.find((m) => m.id === memberId);
      if (!member) return;
      openModal(`
        <h3 class="text-lg font-extrabold text-white mb-2">حذف العضو</h3>
        <p class="text-sm text-zinc-300 mb-5">سيتم حذف <strong>${escapeHtml(member.name)}</strong> نهائياً مع رصيده (${member.balance} NOVA). تبقى السجلات المالية محفوظة.</p>
        <div class="flex justify-end gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
          <button type="button" id="confirm-delete-btn" class="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold">تأكيد الحذف</button>
        </div>
      `);
      document.getElementById('confirm-delete-btn').addEventListener('click', () => {
        state.members = state.members.filter((m) => m.id !== memberId);
        saveState();
        closeModal();
        showToast(`تم حذف العضو ${member.name}`);
        render();
      });
    }

    function openAdjustModal(memberId, field) {
      const member = state.members.find((m) => m.id === memberId);
      if (!member) return;
      const title = field === 'balance' ? `تعديل رصيد: ${member.name}` : `تعديل الراتب الأسبوعي: ${member.name}`;
      openModal(`
        <h3 class="text-lg font-extrabold gold-text mb-4">${escapeHtml(title)}</h3>
        <form id="adjust-form" class="space-y-3.5">
          <div>
            <label for="adj-op" class="block text-xs text-zinc-300 mb-1">نوع العملية</label>
            <select id="adj-op" class="w-full px-3.5 py-2.5 rounded-xl bg-black/80 border border-white/15 text-white text-sm">
              <option value="CREDIT">إضافة (+)</option>
              <option value="DEBIT">خصم (-)</option>
            </select>
          </div>
          <div>
            <label for="adj-amount" class="block text-xs text-zinc-300 mb-1">المبلغ (NOVA)</label>
            <input id="adj-amount" type="number" min="1" required class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
          </div>
          <div>
            <label for="adj-reason" class="block text-xs text-zinc-300 mb-1">السبب (إلزامي — 3 أحرف على الأقل)</label>
            <input id="adj-reason" type="text" required minlength="3" placeholder="مثال: مكافأة تفاعل أسبوعية" class="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-white text-sm" />
          </div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
            <button type="submit" class="px-5 py-2 rounded-xl gold-btn text-xs">تنفيذ</button>
          </div>
        </form>
      `);
      document.getElementById('adjust-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const ok = adjustMemberBalanceOrSalary({
          memberId,
          field,
          operation: document.getElementById('adj-op').value,
          amount: document.getElementById('adj-amount').value,
          reason: document.getElementById('adj-reason').value
        });
        if (ok) closeModal();
      });
    }

    // =========================================================================
    // 7. MAIN RENDER & EVENT BINDING
    // =========================================================================
    function renderGamesPage(user) {
      return `
        <main class="max-w-6xl mx-auto w-full px-4 py-6 flex-1 wano-games-page">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 class="text-2xl sm:text-3xl font-extrabold gold-text">صالة ألعاب وانو</h2>
              <p class="text-sm text-zinc-400 mt-1">استمتع بالدومينو والورق والشطرنج من داخل المتجر.</p>
            </div>
            <span class="text-xs text-amber-200/80 px-3 py-2 rounded-xl border border-amber-500/20 bg-amber-500/5">مرحباً ${escapeHtml(user.name)}</span>
          </div>
          <section class="wano-games-frame-wrap card-surface rounded-2xl overflow-hidden border border-amber-500/20">
            <iframe
              class="wano-games-frame"
              src="/games/index.html"
              title="صالة ألعاب وانو — دومينو وورق وشطرنج"
              loading="lazy"
              allow="autoplay; fullscreen; clipboard-write"
              allowfullscreen
            ></iframe>
          </section>
          <p class="text-xs text-zinc-500 mt-3 text-center">تُفتح الألعاب داخل مساحة مستقلة حتى لا تتداخل برمجتها أو تنسيقاتها مع المتجر.</p>
        </main>
      `;
    }

    function render() {
      const app = document.getElementById('app');
      const user = getCurrentUserRecord();

      if (!user) {
        app.innerHTML = renderLoginPage();
        bindLoginEvents();
        return;
      }

      let pageHtml = '';
      if (state.currentPage === 'games') {
        pageHtml = renderGamesPage(user);
      } else if (state.currentPage === 'wallet' && user.role !== 'MANAGER') {
        pageHtml = renderWalletPage(user);
      } else if (state.currentPage === 'admin' && user.role === 'MANAGER') {
        pageHtml = renderAdminPage();
      } else if (state.currentPage === 'supervisor' && user.role === 'SUPERVISOR') {
        pageHtml = renderSupervisorPage();
      } else {
        pageHtml = renderStorePage(user);
      }

      app.innerHTML = renderHeader(user) + pageHtml;
      bindAppEvents();
    }

    function bindLoginEvents() {
      const form = document.getElementById('login-form');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const name = document.getElementById('login-name').value;
          const code = document.getElementById('login-code').value;
          handleLogin(name, code, state.loginMode);
        });
      }
      const toggleBtn = document.getElementById('toggle-login-mode-btn');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          state.loginMode = state.loginMode === 'member' ? 'manager' : 'member';
          state.loginError = '';
          render();
        });
      }
    }

    function bindAppEvents() {
      // Navigation
      document.querySelectorAll('[data-nav]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.currentPage = btn.getAttribute('data-nav');
          saveState();
          render();
        });
      });

      const logoutBtn = document.getElementById('logout-btn');
      if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);

      // Store Buy
      document.querySelectorAll('[data-buy-product]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pid = btn.getAttribute('data-buy-product');
          const prod = state.products.find((p) => p.id === pid);
          if (!prod) return;
          openModal(`
            <h3 class="text-lg font-extrabold gold-text mb-2">تأكيد الشراء</h3>
            <p class="text-sm text-zinc-300 mb-5">هل تريد شراء <strong class="text-white">${escapeHtml(prod.name)}</strong> مقابل <strong class="text-amber-300">${prod.price} NOVA</strong>؟</p>
            <div class="flex justify-end gap-2">
              <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
              <button type="button" id="confirm-buy-btn" class="px-5 py-2 rounded-xl gold-btn text-xs">تأكيد الشراء</button>
            </div>
          `);
          document.getElementById('confirm-buy-btn').addEventListener('click', () => executeAtomicPurchase(pid));
        });
      });

      const quickAddBanner = document.getElementById('quick-add-banner-from-store');
      if (quickAddBanner) quickAddBanner.addEventListener('click', () => openProductModal(null));

      // Admin & Supervisor Tabs
      document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.adminTab = btn.getAttribute('data-admin-tab');
          saveState();
          render();
        });
      });

      document.querySelectorAll('[data-supervisor-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.supervisorTab = btn.getAttribute('data-supervisor-tab');
          saveState();
          render();
        });
      });

      // Offer filter
      document.querySelectorAll('[data-offer-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.offerFilter = btn.getAttribute('data-offer-filter');
          render();
        });
      });

      // Banners CRUD
      const addProdBtn = document.getElementById('open-add-product-modal');
      if (addProdBtn) addProdBtn.addEventListener('click', () => openProductModal(null));

      document.querySelectorAll('[data-edit-product]').forEach((btn) => {
        btn.addEventListener('click', () => openProductModal(btn.getAttribute('data-edit-product')));
      });

      document.querySelectorAll('[data-delete-product]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pid = btn.getAttribute('data-delete-product');
          const prod = state.products.find((p) => p.id === pid);
          if (!prod) return;
          openModal(`
            <h3 class="text-lg font-extrabold text-white mb-2">حذف البنر</h3>
            <p class="text-sm text-zinc-300 mb-5">سيتم حذف <strong>${escapeHtml(prod.name)}</strong> نهائياً.</p>
            <div class="flex justify-end gap-2">
              <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
              <button type="button" id="confirm-delete-product" class="px-5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold">تأكيد الحذف</button>
            </div>
          `);
          document.getElementById('confirm-delete-product').addEventListener('click', () => {
            state.products = state.products.filter((p) => p.id !== pid);
            saveState();
            closeModal();
            showToast('تم حذف البنر');
            render();
          });
        });
      });

      document.querySelectorAll('[data-extend-offer]').forEach((btn) => {
        btn.addEventListener('click', () => openExtendOfferModal(btn.getAttribute('data-extend-offer')));
      });

      // WhatsApp Confirm
      document.querySelectorAll('[data-confirm-wa]').forEach((btn) => {
        btn.addEventListener('click', () => confirmWhatsAppPurchase(btn.getAttribute('data-confirm-wa')));
      });

      // Members Management
      const addMemberBtn = document.getElementById('open-add-member-modal');
      if (addMemberBtn) addMemberBtn.addEventListener('click', openAddMemberModal);

      document.querySelectorAll('[data-adjust-member]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openAdjustModal(btn.getAttribute('data-adjust-member'), btn.getAttribute('data-field'));
        });
      });

      document.querySelectorAll('[data-toggle-supervisor]').forEach((btn) => {
        btn.addEventListener('click', () => toggleSupervisorRole(btn.getAttribute('data-toggle-supervisor')));
      });

      document.querySelectorAll('[data-toggle-status]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const m = state.members.find((x) => x.id === btn.getAttribute('data-toggle-status'));
          if (!m) return;
          m.status = m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
          saveState();
          showToast(`تم تغيير حالة ${m.name} إلى ${m.status === 'ACTIVE' ? 'نشط' : 'موقوف'}`);
          render();
        });
      });

      document.querySelectorAll('[data-delete-member]').forEach((btn) => {
        btn.addEventListener('click', () => openDeleteMemberModal(btn.getAttribute('data-delete-member')));
      });

      // Disburse Salaries
      const disburseBtn = document.getElementById('disburse-salaries-btn');
      if (disburseBtn) disburseBtn.addEventListener('click', disburseWeeklySalaries);
    }

    // =========================================================================
    // 8. INTRO SPLASH LIFECYCLE (Mandatory Fullscreen Video)
    // =========================================================================
    function finishSplash() {
      const splash = document.getElementById('intro-splash');
      const app = document.getElementById('app');
      if (!splash || splash.dataset.done) return;
      splash.dataset.done = '1';
      splash.style.opacity = '0';
      splash.style.pointerEvents = 'none';
      app.classList.remove('hidden');
      render();
      setTimeout(() => {
        splash.remove();
      }, 700);
    }

    window.addEventListener('storage', (e) => {
      if (e.key !== 'wano_store_v2_state') return;
      state = loadState();
      closeModal();
      if (!document.getElementById('app').classList.contains('hidden')) render();
    });

    window.addEventListener('DOMContentLoaded', () => {
      const video = document.getElementById('intro-video');
      if (!video) {
        finishSplash();
        return;
      }
      try {
        if (sessionStorage.getItem('wano_intro_seen')) {
          video.pause();
          finishSplash();
          return;
        }
        sessionStorage.setItem('wano_intro_seen', '1');
      } catch (e) {}

      video.addEventListener('ended', finishSplash);
      video.addEventListener('error', finishSplash);

      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          // If autoplay is blocked, try muted play; if still blocked, reveal after short fallback
          video.muted = true;
          video.play().catch(() => setTimeout(finishSplash, 1200));
        });
      }

      // Safety fallback in case ended event doesn't fire (10s video + buffer)
      setTimeout(finishSplash, 10800);
    });
  

/* WANO CLOUD SYNC PATCH APPLIED */

/* WANO Cloud Sync frontend patch. Append this file's contents to assets/js/app.js. */
(function () {
  'use strict';

  const apiUrl = (action) => '/api/store?action=' + encodeURIComponent(action);

  async function apiRequest(action, payload, method) {
    const response = await fetch(apiUrl(action), {
      method: method || 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(payload || {})
    });
    let data = {};
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) throw new Error(data.message || 'تعذر الاتصال بالخادم.');
    return data;
  }

  async function syncFromServer() {
    const data = await apiRequest('bootstrap', null, 'GET');
    state = {
      ...state,
      session: data.user || null,
      members: Array.isArray(data.members) ? data.members : [],
      products: Array.isArray(data.products) ? data.products : [],
      purchases: Array.isArray(data.purchases) ? data.purchases : [],
      transaction_logs: Array.isArray(data.transaction_logs) ? data.transaction_logs : [],
      salary_payouts: Array.isArray(data.salary_payouts) ? data.salary_payouts : [],
      supervisor_logs: Array.isArray(data.supervisor_logs) ? data.supervisor_logs : [],
      loginError: '',
      loginLoading: false
    };
    return data;
  }

  async function refreshAndRender() {
    await syncFromServer();
    render();
  }

  function reportError(error) {
    showToast(error && error.message ? error.message : 'تعذر تنفيذ العملية.', 'error');
  }

  window.saveState = function () {
    // Persistent business data is stored in Supabase, never in localStorage.
  };

  window.getCurrentUserRecord = function () {
    if (!state.session) return null;
    if (state.session.role === 'MANAGER') {
      return { id: state.session.id, name: state.session.name, role: 'MANAGER', balance: null, weekly_salary: null };
    }
    return state.members.find(m => m.id === state.session.id) || {
      id: state.session.id, name: state.session.name, role: state.session.role,
      balance: 0, weekly_salary: 0
    };
  };

  window.handleLogin = async function (name, code, mode) {
    state.loginError = '';
    if (!String(name || '').trim() || !String(code || '').trim()) {
      state.loginError = 'يرجى إدخال الاسم والكود للمتابعة';
      render();
      return;
    }
    state.loginLoading = true;
    render();
    try {
      await apiRequest('login', {
        name: String(name).trim(),
        code: String(code).trim(),
        mode: mode === 'manager' ? 'manager' : 'member'
      });
      await syncFromServer();
      state.currentPage = state.session && state.session.role === 'MANAGER' ? 'admin' : 'store';
      showToast('تم تسجيل الدخول بنجاح');
      render();
    } catch (error) {
      state.loginLoading = false;
      state.loginError = error.message || 'تعذر تسجيل الدخول.';
      render();
    }
  };

  window.handleLogout = async function () {
    try { await apiRequest('logout', {}); } catch (error) { reportError(error); }
    state.session = null;
    state.currentPage = 'store';
    state.members = [];
    state.purchases = [];
    state.transaction_logs = [];
    state.salary_payouts = [];
    state.supervisor_logs = [];
    state.loginError = '';
    render();
  };

  window.executeAtomicPurchase = async function (productId) {
    try {
      await apiRequest('purchase', { product_id: productId });
      await syncFromServer();
      closeModal();
      showToast('تم الشراء وتحديث رصيد NOVA بنجاح');
      render();
    } catch (error) { reportError(error); }
  };

  window.adjustMemberBalanceOrSalary = async function (args) {
    try {
      await apiRequest(args.field === 'balance' ? 'adjust-balance' : 'adjust-salary', {
        member_id: args.memberId,
        operation: args.operation,
        amount: Number(args.amount),
        reason: String(args.reason || '').trim()
      });
      await syncFromServer();
      showToast('تم حفظ التعديل المالي في قاعدة البيانات');
      render();
      return true;
    } catch (error) { reportError(error); return false; }
  };

  window.toggleSupervisorRole = async function (memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member) return;
    try {
      await apiRequest('set-supervisor', { member_id: memberId, is_supervisor: member.role !== 'SUPERVISOR' });
      await syncFromServer();
      showToast('تم تحديث صلاحية المشرف');
      render();
    } catch (error) { reportError(error); }
  };

  window.disburseWeeklySalaries = async function () {
    try {
      const result = await apiRequest('disburse-salaries', { period_key: getCurrentWeekKey() });
      await syncFromServer();
      showToast('تم صرف ' + Number(result.result && result.result.total_amount_nova || 0) + ' NOVA بنجاح');
      render();
    } catch (error) { reportError(error); }
  };

  window.confirmWhatsAppPurchase = async function (purchaseId) {
    try {
      await apiRequest('confirm-whatsapp', { purchase_id: purchaseId });
      await syncFromServer();
      showToast('تم تأكيد إعلان الواتساب');
      render();
    } catch (error) { reportError(error); }
  };

  window.openDeleteMemberModal = function (memberId) {
    const member = state.members.find(m => m.id === memberId);
    if (!member || state.session?.role !== 'MANAGER') return;
    window.__wanoPendingMemberId = memberId;
    openModal(`
      <h3 class="text-lg font-extrabold text-white mb-2">إيقاف حساب العضو</h3>
      <p class="text-sm text-zinc-300 mb-5">سيتم إيقاف حساب <strong>${escapeHtml(member.name)}</strong> ومنعه من الدخول. ستبقى مشترياته وسجلاته المالية محفوظة.</p>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300">إلغاء</button>
        <button type="button" id="confirm-delete-btn" class="px-5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold">تأكيد الإيقاف</button>
      </div>
    `);
  };

  window.finishSplash = async function () {
    const splash = document.getElementById('intro-splash');
    const app = document.getElementById('app');
    if (!app || (splash && splash.dataset.done)) return;
    if (splash) {
      splash.dataset.done = '1';
      splash.style.opacity = '0';
      splash.style.pointerEvents = 'none';
    }
    app.classList.remove('hidden');
    try {
      await syncFromServer();
    } catch (error) {
      state.session = null;
      state.loginError = error.message || 'تعذر الاتصال بالخادم. تحقق من إعدادات Vercel.';
      state.members = [];
      state.products = [];
      state.purchases = [];
      state.transaction_logs = [];
      state.salary_payouts = [];
      state.supervisor_logs = [];
    }
    render();
    if (splash) setTimeout(() => splash.remove(), 700);
  };

  // Remember the selected record before the original UI opens its modal.
  document.addEventListener('click', function (event) {
    const el = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!el) return;
    if (el.matches('[data-buy-product]')) window.__wanoPendingProductId = el.getAttribute('data-buy-product');
    if (el.matches('[data-edit-product]')) window.__wanoEditingProductId = el.getAttribute('data-edit-product');
    if (el.matches('#open-add-product-modal, #quick-add-banner-from-store')) window.__wanoEditingProductId = null;
    if (el.matches('[data-delete-product]')) window.__wanoPendingDeleteProductId = el.getAttribute('data-delete-product');
    if (el.matches('[data-delete-member]')) window.__wanoPendingMemberId = el.getAttribute('data-delete-member');
    if (el.matches('[data-adjust-member]')) {
      window.__wanoAdjustMemberId = el.getAttribute('data-adjust-member');
      window.__wanoAdjustField = el.getAttribute('data-field');
    }
    if (el.matches('[data-extend-offer]')) window.__wanoExtendProductId = el.getAttribute('data-extend-offer');
  }, true);

  // Intercept form submissions before old local-only listeners can run.
  document.addEventListener('submit', async function (event) {
    const form = event.target;
    if (!form || !form.id) return;
    const id = form.id;
    if (!['product-modal-form', 'add-member-form', 'adjust-form', 'extend-offer-form'].includes(id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      if (id === 'product-modal-form') {
        const start = new Date(document.getElementById('pm-start').value);
        const end = new Date(document.getElementById('pm-end').value);
        if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) throw new Error('تاريخ نهاية العرض يجب أن يكون بعد بدايته.');
        const product = {
          id: window.__wanoEditingProductId || undefined,
          name: document.getElementById('pm-name').value.trim(),
          description: document.getElementById('pm-desc').value.trim(),
          price: Number(document.getElementById('pm-price').value),
          rarity: document.getElementById('pm-rarity').value,
          validity_days: Number(document.getElementById('pm-validity').value),
          offer_start: start.toISOString(), offer_end: end.toISOString(),
          image_url: document.getElementById('pm-image-data').value,
          is_nova_special: document.getElementById('pm-nova').checked
        };
        await apiRequest('save-product', { product });
        await syncFromServer(); closeModal(); showToast('تم حفظ البنر في قاعدة البيانات'); render();
      } else if (id === 'add-member-form') {
        await apiRequest('create-member', {
          name: document.getElementById('am-name').value.trim(),
          member_code: document.getElementById('am-code').value.trim().toUpperCase(),
          weekly_salary: Number(document.getElementById('am-salary').value),
          initial_balance: Number(document.getElementById('am-balance').value)
        });
        await syncFromServer(); closeModal(); showToast('تمت إضافة العضو إلى قاعدة البيانات'); render();
      } else if (id === 'adjust-form') {
        const action = window.__wanoAdjustField === 'balance' ? 'adjust-balance' : 'adjust-salary';
        await apiRequest(action, {
          member_id: window.__wanoAdjustMemberId,
          operation: document.getElementById('adj-op').value,
          amount: Number(document.getElementById('adj-amount').value),
          reason: document.getElementById('adj-reason').value.trim()
        });
        await syncFromServer(); closeModal(); showToast('تم حفظ التعديل المالي'); render();
      } else if (id === 'extend-offer-form') {
        const product = state.products.find(p => p.id === window.__wanoExtendProductId);
        if (!product) throw new Error('لم يتم العثور على العرض.');
        const newEnd = new Date(document.getElementById('eo-end').value);
        if (!Number.isFinite(newEnd.getTime()) || newEnd <= new Date(product.offer_end) || newEnd <= new Date()) throw new Error('التمديد يجب أن يكون بعد النهاية الحالية وفي المستقبل.');
        await apiRequest('save-product', { product: { ...product, offer_end: newEnd.toISOString() } });
        await syncFromServer(); closeModal(); showToast('تم تمديد العرض'); render();
      }
    } catch (error) { reportError(error); }
  }, true);

  // Intercept mutating button actions before local-only handlers.
  document.addEventListener('click', async function (event) {
    const target = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!target) return;
    let action = null;
    let payload = null;
    let successMessage = 'تم تحديث البيانات';

    if (target.id === 'confirm-buy-btn') {
      action = 'purchase'; payload = { product_id: window.__wanoPendingProductId }; successMessage = 'تم الشراء وتحديث الرصيد';
    } else if (target.id === 'confirm-delete-product') {
      action = 'delete-product'; payload = { id: window.__wanoPendingDeleteProductId }; successMessage = 'تم إخفاء البنر من المتجر';
    } else if (target.id === 'confirm-delete-btn') {
      action = 'set-member-status'; payload = { member_id: window.__wanoPendingMemberId, status: 'INACTIVE' }; successMessage = 'تم إيقاف حساب العضو مع الاحتفاظ بسجلاته';
    } else if (target.matches('[data-toggle-status]')) {
      const member = state.members.find(m => m.id === target.getAttribute('data-toggle-status'));
      if (!member) return;
      action = 'set-member-status'; payload = { member_id: member.id, status: member.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' };
      successMessage = 'تم تحديث حالة العضو';
    } else if (target.matches('[data-toggle-supervisor]')) {
      const member = state.members.find(m => m.id === target.getAttribute('data-toggle-supervisor'));
      if (!member) return;
      action = 'set-supervisor'; payload = { member_id: member.id, is_supervisor: member.role !== 'SUPERVISOR' };
      successMessage = 'تم تحديث صلاحية المشرف';
    } else if (target.matches('[data-confirm-wa]')) {
      action = 'confirm-whatsapp'; payload = { purchase_id: target.getAttribute('data-confirm-wa') }; successMessage = 'تم تأكيد إعلان الواتساب';
    } else if (target.id === 'disburse-salaries-btn') {
      action = 'disburse-salaries'; payload = { period_key: getCurrentWeekKey() }; successMessage = 'تم صرف الرواتب الأسبوعية';
    }
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    target.disabled = true;
    try {
      await apiRequest(action, payload);
      await syncFromServer();
      closeModal();
      showToast(successMessage);
      render();
    } catch (error) {
      target.disabled = false;
      reportError(error);
    }
  }, true);

  // The bootstrap replaces any stale local-only business data on initial load.
})();

