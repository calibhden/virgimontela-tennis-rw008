/* Transparansi dana Gate Virgimontela — data dibaca dari catatan publik dengan fallback Supabase.
 * Penerimaan: gate-fundraising-donations.json; fallback public.gate_fundraising_donations
 * Pengeluaran: gate-fundraising-expenses.json; fallback public.gate_fundraising_expenses
 */
(function () {
  "use strict";

  var SUPABASE_URL = "https://uakhvqjqyplkuxfleggk.supabase.co";
  var SUPABASE_KEY = "sb_publishable_5nSODU833YAt89vnbNaUGA_MtqGYGAR";
  var TOTAL_UNITS = 395;
  var BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  var allDonationRows = [];
  var activeAccountFilter = "all";

  function formatRupiah(nilai) {
    return "Rp" + new Intl.NumberFormat("id-ID").format(Number(nilai) || 0);
  }

  function formatTanggal(iso) {
    if (!iso) return "—";
    var parts = String(iso).slice(0, 10).split("-");
    if (parts.length !== 3) return String(iso);
    return Number(parts[2]) + " " + BULAN[Number(parts[1]) - 1] + " " + parts[0];
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function optionalText(value) {
    var text = String(value == null ? "" : value).trim();
    return text ? escapeHtml(text) : "—";
  }

  function receivingAccount(row) {
    var account = String(row.rekening_penampungan || "").trim();
    if (/belum dikonfirmasi/i.test(account)) return "Belum dikonfirmasi";
    if (/Rek\s*RT\s*0?2\b/i.test(account)) return "Rek RT 02";
    if (/Rek\s*RT\s*0?1\b/i.test(account) || /RT\s*0?1\s*\(VP\)/i.test(account)) return "Rek RT 01";
    return account || "Belum dikonfirmasi";
  }

  function residentRT(row) {
    return /RT\s*0?1\s*\(VP\)/i.test(String(row.rekening_penampungan || ""))
      ? "RT 01" : "RT 02";
  }

  function donorLabel(row) {
    var name = String(row.donatur || "").trim() || "—";
    return name + " | " + residentRT(row);
  }

  async function fetchJson(path) {
    var res = await fetch(SUPABASE_URL + path, {
      headers: { apikey: SUPABASE_KEY }
    });
    if (!res.ok) {
      var error = new Error("HTTP " + res.status);
      error.status = res.status;
      throw error;
    }
    return res.json();
  }

  async function fetchPublishedDonations() {
    var res = await fetch("/gate-fundraising-donations.json?v=20261214-1");
    if (!res.ok) throw new Error("HTTP " + res.status);
    var data = await res.json();
    return Array.isArray(data) ? data : (data.rows || []);
  }

  async function fetchDonations() {
    try {
      var publishedRows = await fetchPublishedDonations();
      if (publishedRows.length > 0) return publishedRows;
    } catch (error) {
      // Gunakan database lama jika catatan publik belum dapat dimuat.
    }

    return fetchJson(
      "/rest/v1/gate_fundraising_donations" +
      "?select=tanggal,donatur,rekening_penampungan,jumlah,is_sample&order=tanggal,id"
    );
  }

  async function fetchPublishedExpenses() {
    var res = await fetch("/gate-fundraising-expenses.json?v=20261208-2");
    if (!res.ok) throw new Error("HTTP " + res.status);
    var data = await res.json();
    return Array.isArray(data) ? data : (data.rows || []);
  }

  async function fetchExpenses() {
    try {
      var publishedRows = await fetchPublishedExpenses();
      if (publishedRows.length > 0) {
        return { available: true, rows: publishedRows };
      }
    } catch (error) {
      // Gunakan database lama jika catatan publik belum dapat dimuat.
    }

    var databaseRows = await fetchJson(
      "/rest/v1/gate_fundraising_expenses" +
      "?select=tanggal,uraian,penerima,jumlah,keterangan,bukti_url,is_sample&order=tanggal,id"
    );
    return { available: true, rows: databaseRows };
  }

  function isAllSample(rows) {
    return rows.length > 0 && rows.every(function (row) { return row.is_sample; });
  }

  function totalOf(rows) {
    return rows.reduce(function (sum, row) {
      return sum + (Number(row.jumlah) || 0);
    }, 0);
  }

  function setAmount(element, text, pending) {
    if (!element) return;
    element.textContent = text;
    element.classList.toggle("pending", Boolean(pending));
  }

  function renderDonationRows(rows, query) {
    var tbody = document.getElementById("fundraising-rows");
    var countEl = document.getElementById("donations-count");
    if (!tbody) return;

    var term = String(query || "").trim().toLowerCase();
    var visible = rows.filter(function (row) {
      var acc = receivingAccount(row);
      if (activeAccountFilter !== "all" && acc !== activeAccountFilter) {
        return false;
      }
      if (!term) return true;
      var haystack = [
        formatTanggal(row.tanggal),
        donorLabel(row),
        acc
      ].join(" ").toLowerCase();
      return haystack.indexOf(term) !== -1;
    });

    if (countEl) {
      countEl.textContent = (term || activeAccountFilter !== "all")
        ? "Menampilkan " + visible.length + " dari " + rows.length + " catatan donasi"
        : rows.length + " catatan donasi tercatat";
    }

    if (visible.length === 0) {
      tbody.innerHTML = (term || activeAccountFilter !== "all")
        ? '<tr><td class="fundraising-empty" colspan="4">Tidak ada catatan yang cocok dengan filter saat ini.</td></tr>'
        : '<tr><td class="fundraising-empty" colspan="4">Belum ada data sumbangan yang dipublikasikan.</td></tr>';
      return;
    }

    tbody.innerHTML = visible.map(function (row) {
      return (
        "<tr><td>" + escapeHtml(formatTanggal(row.tanggal)) + "</td>" +
        "<td>" + optionalText(donorLabel(row)) + "</td>" +
        "<td>" + optionalText(receivingAccount(row)) + "</td>" +
        '<td class="amount">' + escapeHtml(formatRupiah(row.jumlah)) + "</td></tr>"
      );
    }).join("");
  }

  function renderDonationAccountSummary(rows, failed) {
    var tbody = document.getElementById("donation-account-rows");
    var totalCell = document.getElementById("donation-account-total");
    var ctaCount = document.getElementById("donation-cta-count");
    if (ctaCount && !failed) {
      ctaCount.textContent = "(" + rows.length + " catatan)";
    }
    if (!tbody || !totalCell) return;

    if (failed) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="3">Ringkasan donasi tidak dapat dimuat saat ini.</td></tr>';
      totalCell.textContent = "—";
      return;
    }

    var map = Object.create(null);
    rows.forEach(function (row) {
      var key = receivingAccount(row);
      if (!map[key]) map[key] = { name: key, count: 0, sum: 0 };
      map[key].count += 1;
      map[key].sum += Number(row.jumlah) || 0;
    });

    var groups = Object.keys(map).map(function (k) { return map[k]; });
    groups.sort(function (a, b) { return b.sum - a.sum; });

    if (groups.length === 0) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="3">Belum ada data sumbangan yang dipublikasikan.</td></tr>';
    } else {
      tbody.innerHTML = groups.map(function (g) {
        return (
          "<tr><td>" + escapeHtml(g.name) + "</td>" +
          "<td>" + g.count + " transaksi</td>" +
          '<td class="amount">' + escapeHtml(formatRupiah(g.sum)) + "</td></tr>"
        );
      }).join("");
    }
    totalCell.textContent = formatRupiah(totalOf(rows));
  }

  function renderDonationTable(rows, failed) {
    var metaEl = document.getElementById("donations-summary-meta");
    if (metaEl) {
      metaEl.textContent = failed
        ? "Data belum tersedia"
        : rows.length + " catatan (" + countParticipatingUnits(rows) + " unit) · Total " + formatRupiah(totalOf(rows));
    }

    var pageCountEl = document.getElementById("donasi-page-tx-count");
    if (pageCountEl && !failed) {
      pageCountEl.textContent = rows.length + " transaksi";
    }
    var pageUnitsEl = document.getElementById("donasi-page-unit-count");
    if (pageUnitsEl && !failed) {
      pageUnitsEl.textContent = countParticipatingUnits(rows) + " dari " + TOTAL_UNITS + "+";
    }

    renderDonationAccountSummary(rows, failed);

    var tbody = document.getElementById("fundraising-rows");
    var totalCell = document.getElementById("fundraising-total");
    var sampleNote = document.getElementById("fundraising-sample-note");
    if (!tbody || !totalCell) return;

    if (failed) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="4">Data sumbangan tidak dapat dimuat saat ini. Silakan coba lagi nanti.</td></tr>';
      totalCell.textContent = "—";
      return;
    }

    allDonationRows = rows;
    var searchInput = document.getElementById("donations-search");
    renderDonationRows(rows, searchInput ? searchInput.value : "");
    totalCell.textContent = formatRupiah(totalOf(rows));
    if (sampleNote) sampleNote.hidden = !isAllSample(rows);
  }

  function evidenceHtml(row) {
    var parts = [];
    var url = String(row.bukti_url || "").trim();
    if (/^https:\/\//i.test(url)) {
      parts.push('<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">Lihat bukti</a>');
    }
    if (String(row.keterangan || "").trim()) {
      parts.push("<span>" + escapeHtml(row.keterangan) + "</span>");
    }
    return parts.length ? parts.join("<br>") : "—";
  }

  function renderExpenseTable(expenses, failed) {
    var tbody = document.getElementById("expense-rows");
    var totalCell = document.getElementById("expenses-total");
    var sampleNote = document.getElementById("expenses-sample-note");
    if (!tbody || !totalCell) return;

    if (failed) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="5">Data pengeluaran tidak dapat dimuat saat ini. Silakan coba lagi nanti.</td></tr>';
      totalCell.textContent = "—";
      return;
    }

    if (!expenses.available) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="5">Rincian pengeluaran belum dipublikasikan oleh pengurus.</td></tr>';
      totalCell.textContent = "Belum tersedia";
      return;
    }

    if (expenses.rows.length === 0) {
      tbody.innerHTML = '<tr><td class="fundraising-empty" colspan="5">Belum ada pengeluaran yang tercatat.</td></tr>';
    } else {
      tbody.innerHTML = expenses.rows.map(function (row) {
        return (
          "<tr><td>" + escapeHtml(formatTanggal(row.tanggal)) + "</td>" +
          "<td>" + optionalText(row.uraian) + "</td>" +
          "<td>" + optionalText(row.penerima) + "</td>" +
          '<td class="amount">' + escapeHtml(formatRupiah(row.jumlah)) + "</td>" +
          "<td>" + evidenceHtml(row) + "</td></tr>"
        );
      }).join("");
    }

    var totalFormatted = formatRupiah(totalOf(expenses.rows));
    totalCell.textContent = totalFormatted;
    var metaEl = document.getElementById("expenses-summary-meta");
    if (metaEl) metaEl.textContent = expenses.rows.length + " transaksi · Total " + totalFormatted;
    if (sampleNote) sampleNote.hidden = !isAllSample(expenses.rows);
  }

  function countParticipatingUnits(rows) {
    var seen = Object.create(null);
    var count = 0;
    rows.forEach(function (row) {
      var name = String(row.donatur || "").trim().toLowerCase();
      if (!name || name === "anonim" || name === "noname") {
        count += 1;
      } else if (!seen[name]) {
        seen[name] = true;
        count += 1;
      }
    });
    return count;
  }

  function renderProgressMeters(donations, donationFailed) {
    var units = donationFailed ? 0 : countParticipatingUnits(donations);
    var clamped = Math.min(units, TOTAL_UNITS);
    var pct = Math.round((units / TOTAL_UNITS) * 100);
    var remainingUnits = Math.max(0, TOTAL_UNITS - units);
    var remainingPct = Math.max(0, 100 - pct);

    var mainBar = document.getElementById("fundraising-progress-bar");
    var mainPct = document.getElementById("fundraising-progress-pct");
    var mainUnits = document.getElementById("fundraising-progress-units");
    var mainRemaining = document.getElementById("fundraising-progress-remaining");
    if (mainBar) {
      mainBar.max = TOTAL_UNITS;
      mainBar.value = clamped;
    }
    if (mainPct) {
      mainPct.textContent = donationFailed ? "—" : pct + "% warga berpartisipasi";
    }
    if (mainUnits) {
      mainUnits.textContent = donationFailed
        ? "Data belum tersedia"
        : units + " dari " + TOTAL_UNITS + "+";
    }
    if (mainRemaining) {
      mainRemaining.textContent = donationFailed
        ? "Data belum tersedia"
        : (remainingUnits > 0
            ? "Masih " + remainingUnits + "+ unit (" + remainingPct + "%) belum berpartisipasi"
            : "Seluruh unit tercatat telah berpartisipasi");
    }

    var homeBar = document.getElementById("home-progress-bar");
    var homePct = document.getElementById("home-progress-pct");
    var homeUnits = document.getElementById("home-progress-units");
    if (homeBar) {
      homeBar.max = TOTAL_UNITS;
      homeBar.value = clamped;
    }
    if (homePct) {
      homePct.textContent = donationFailed ? "—" : pct + "% warga";
    }
    if (homeUnits) {
      homeUnits.textContent = donationFailed
        ? "Data belum tersedia"
        : "Baru " + units + " dari " + TOTAL_UNITS + "+ rumah & kavling · " + remainingUnits + "+ unit belum berpartisipasi";
    }

    var quickVal = document.getElementById("quick-fact-participation");
    var quickSub = document.getElementById("quick-fact-participation-sub");
    if (quickVal && !donationFailed) quickVal.textContent = pct + "% warga";
    if (quickSub && !donationFailed) {
      quickSub.textContent = "Baru " + units + " dari " + TOTAL_UNITS + "+ rumah & kavling yang berpartisipasi";
    }
  }

  function renderCashflow(donations, donationFailed, expenses, expenseFailed) {
    var donationsEl = document.getElementById("cashflow-donations-total");
    var expensesEl = document.getElementById("cashflow-expenses-total");
    var balanceEl = document.getElementById("cashflow-balance-total");
    var statusNote = document.getElementById("cashflow-status-note");
    if (!donationsEl && !expensesEl && !balanceEl) return;

    var expensesReady = !expenseFailed && expenses.available;
    setAmount(donationsEl, donationFailed ? "Tidak tersedia" : formatRupiah(totalOf(donations)), donationFailed);
    setAmount(expensesEl, expensesReady ? formatRupiah(totalOf(expenses.rows)) : "Belum tersedia", !expensesReady);

    if (!donationFailed && expensesReady) {
      setAmount(balanceEl, formatRupiah(totalOf(donations) - totalOf(expenses.rows)), false);
      if (statusNote) statusNote.hidden = true;
    } else {
      setAmount(balanceEl, "Menunggu data", true);
      if (statusNote) statusNote.hidden = false;
    }
  }

  function renderHomeSummary(donations, donationFailed, expenses, expenseFailed) {
    var totalEl = document.getElementById("fundraising-summary-total");
    var expensesEl = document.getElementById("fundraising-summary-expenses");
    var balanceEl = document.getElementById("fundraising-summary-balance");
    var sampleEl = document.getElementById("fundraising-summary-sample");
    if (!totalEl) return;

    var expensesReady = !expenseFailed && expenses.available;
    totalEl.textContent = donationFailed ? "Tidak tersedia" : formatRupiah(totalOf(donations));
    if (expensesEl) expensesEl.textContent = expensesReady ? formatRupiah(totalOf(expenses.rows)) : "Belum tersedia";
    if (balanceEl) {
      balanceEl.textContent = !donationFailed && expensesReady
        ? formatRupiah(totalOf(donations) - totalOf(expenses.rows))
        : "Menunggu data";
    }
    if (sampleEl) sampleEl.hidden = !isAllSample(donations);
  }

  function wireSearch() {
    var searchInput = document.getElementById("donations-search");
    if (searchInput) {
      searchInput.addEventListener("input", function () {
        renderDonationRows(allDonationRows, searchInput.value);
      });
    }

    var pills = document.querySelectorAll(".filter-pill[data-account]");
    if (pills.length) {
      pills.forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeAccountFilter = btn.dataset.account || "all";
          pills.forEach(function (other) {
            other.classList.toggle("active", other === btn);
          });
          renderDonationRows(allDonationRows, searchInput ? searchInput.value : "");
        });
      });
    }
  }

  function wireExclusiveAccordions() {
    var accordions = Array.prototype.slice.call(document.querySelectorAll("details.fund-accordion"));
    if (accordions.length < 2) return;
    accordions.forEach(function (item) {
      item.addEventListener("toggle", function () {
        if (!item.open) return;
        accordions.forEach(function (other) {
          if (other !== item && other.open) other.open = false;
        });
      });
    });
  }

  function openAccordionForHash() {
    var hash = window.location.hash ? window.location.hash.slice(1) : "";
    if (!hash) return;
    var target = document.getElementById(hash);
    if (!target) return;
    var node = target;
    while (node && node !== document.body) {
      if (node.tagName === "DETAILS") node.open = true;
      node = node.parentElement;
    }
    setTimeout(function () {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  }

  async function loadFinancialData() {
    wireSearch();
    wireExclusiveAccordions();
    openAccordionForHash();
    window.addEventListener("hashchange", openAccordionForHash);

    var donationState = { rows: [], failed: false };
    var expenseState = { data: { available: false, rows: [] }, failed: false };

    await Promise.all([
      fetchDonations().then(function (rows) {
        donationState.rows = rows;
      }).catch(function () {
        donationState.failed = true;
      }),
      fetchExpenses().then(function (data) {
        expenseState.data = data;
      }).catch(function () {
        expenseState.failed = true;
      })
    ]);

    renderDonationTable(donationState.rows, donationState.failed);
    renderExpenseTable(expenseState.data, expenseState.failed);
    renderProgressMeters(donationState.rows, donationState.failed);
    renderCashflow(
      donationState.rows,
      donationState.failed,
      expenseState.data,
      expenseState.failed
    );
    renderHomeSummary(
      donationState.rows,
      donationState.failed,
      expenseState.data,
      expenseState.failed
    );
  }

  document.addEventListener("DOMContentLoaded", loadFinancialData);
})();
