'use strict';

/*
 * The legacy bundle registers a local-only DOMContentLoaded callback before
 * the cloud patch overrides window.finishSplash. That callback closes over
 * its original local finishSplash function, so this separate bootstrap keeps
 * cookie-based sessions and shared data in sync on a normal page reload.
 */
window.addEventListener('DOMContentLoaded', async function () {
  try {
    const response = await fetch('/api/store?action=bootstrap', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    });

    let data = {};
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      throw new Error(data.message || 'تعذر تحميل بيانات المتجر من الخادم.');
    }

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

    state.currentPage = state.session && state.session.role === 'MANAGER'
      ? 'admin'
      : state.session && state.session.role === 'SUPERVISOR'
        ? 'supervisor'
        : 'store';
  } catch (error) {
    state = {
      ...state,
      session: null,
      members: [],
      products: [],
      purchases: [],
      transaction_logs: [],
      salary_payouts: [],
      supervisor_logs: [],
      loginError: error && error.message
        ? error.message
        : 'تعذر الاتصال بالخادم. تحقق من إعدادات Vercel.'
    };
  }

  try {
    render();
  } catch (error) {
    console.error('WANO bootstrap render failed:', error);
  }
}, { once: true });
