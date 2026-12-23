/* WANO CLOUD SYNC PATCH APPLIED */

(function () {
  'use strict';
  window.__WANO_CLOUD_SYNC_READY__ = true;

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
      state.currentPage = state.session && state.session.role === 'MANAGER'
        ? 'admin'
        : state.session && state.session.role === 'SUPERVISOR'
          ? 'supervisor'
          : 'store';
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
      state.currentPage = state.session && state.session.role === 'MANAGER'
        ? 'admin'
        : state.session && state.session.role === 'SUPERVISOR'
          ? 'supervisor'
          : 'store';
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
