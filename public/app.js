(() => {
  const REWARD = {
    2: 'FREE FACIAL',
    4: 'PDT',
    5: 'FREE PEELING',
    7: 'MESSO BRIGHT',
    9: 'MICRONEEDLING',
    11: 'MESSO',
    12: 'BABY SOFTSKIN',
  };
  const PER = 1_000_000;
  const SLOTS = 12;

  const $ = (s) => document.querySelector(s);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  const today = () => {
    const d = new Date();
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  };
  const fmtD = (s) => {
    if (!s || !String(s).includes('-')) return s || '-';
    const [y, m, d] = String(s).split('-');
    return `${d}/${m}/${y}`;
  };
  const parseAmt = (v) => Number(String(v).replace(/[^\d]/g, '')) || 0;

  let members = {};
  let sel = null;
  let editing = null;
  let activeTab = 'members';
  let detailSubTab = 'history';
  let globalHistory = [];
  let historyFilter = { q: '', onlyStamped: true };
  let excelPreview = null;
  let selectedExcelFile = null;
  let pendingDel = null;

  const publicMemberMatch = window.location.pathname.match(/^\/member\/([A-Za-z0-9_-]+)$/);
  const publicMemberId = publicMemberMatch ? publicMemberMatch[1] : null;

  const toast = (t) => {
    const e = $('#toast');
    e.textContent = t;
    e.classList.add('show');
    clearTimeout(e._t);
    e._t = setTimeout(() => e.classList.remove('show'), 2400);
  };

  async function api(url, options = {}) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Terjadi kesalahan pada server');
    }
    return data;
  }

  function stampsOf(m) {
    return (m.tx || []).reduce((a, t) => a + (Number(t.stamps) || 0), 0);
  }

  function cardInfo(m) {
    const total = stampsOf(m);
    const done = Math.floor(total / SLOTS);
    const card = total > 0 && total % SLOTS === 0 ? done : done + 1;
    const filled = total - (card - 1) * SLOTS;
    return { total, card, filled };
  }

  function computeMemberHistory(m) {
    let running = 0;
    const events = [];
    for (const t of m.tx || []) {
      const stamps = Number(t.stamps) || 0;
      const before = running;
      const after = running + stamps;
      running = after;
      const unlocked = [];
      for (let s = before + 1; s <= after; s++) {
        const slot = ((s - 1) % SLOTS) + 1;
        if (REWARD[slot]) unlocked.push(REWARD[slot]);
      }
      const card = after > 0 ? Math.floor((after - 1) / SLOTS) + 1 : 1;
      events.push({
        ...t,
        before,
        after,
        card,
        unlocked,
      });
    }
    return events.reverse();
  }

  function waNum(hp) {
    let d = String(hp || '').replace(/\D/g, '');
    if (d.startsWith('0')) d = '62' + d.slice(1);
    else if (d.startsWith('8')) d = '62' + d;
    return d.length >= 10 ? d : '';
  }

  function waMsg(m) {
    const { card, filled } = cardInfo(m);
    const cl = m.claimed || {};
    const ready = [];
    for (let c = 1; c <= card; c++) {
      for (const n in REWARD) {
        if ((c < card || Number(n) <= filled) && !cl[`${c}-${n}`]) {
          ready.push(REWARD[n]);
        }
      }
    }
    const nextR = Object.keys(REWARD).map(Number).find((n) => n > filled);
    const last = (m.tx || []).slice(-1)[0];
    return [
      `Halo Kak ${m.name} 👋`,
      `Terima kasih sudah percaya sama Pangling Aesthetic Clinic ✨`,
      '',
      `*Update Loyalty Card* (ID ${m.id})`,
      last
        ? `🧾 Transaksi terakhir ${fmtD(last.date)}: ${rp(last.amount)}${last.stamps ? ' (+' + last.stamps + ' stamp)' : ''}`
        : null,
      `⭐ Stamp: *${filled}/12*${card > 1 ? ' (kartu ke-' + card + ')' : ''}`,
      ready.length ? `🎁 Reward siap diklaim: *${ready.join(', ')}*` : null,
      nextR
        ? `➡️ Reward berikutnya: ${REWARD[nextR]} (${nextR - filled} stamp lagi)`
        : `🎉 Kartu kamu sudah penuh!`,
      '',
      `Setiap transaksi min. Rp1.000.000 dapat 1 stamp, berlaku kelipatan.`,
      `Pulang Pasti Pangling 💚`,
    ]
      .filter((x) => x !== null)
      .join('\n');
  }

  function renderLoyaltyCard(m) {
    const { card, filled } = cardInfo(m);
    const claimed = m.claimed || {};
    const slots = Array.from({ length: SLOTS }, (_, i) => {
      const n = i + 1;
      const on = n <= filled;
      const r = REWARD[n];
      const key = `${card}-${n}`;
      const cl = r && claimed[key];
      return `<div class="st ${on ? 'on' : ''} ${cl ? 'cl' : ''}" title="${
        r ? esc(r) + (cl ? ' (sudah diklaim)' : '') : 'Stamp ' + n
      }">${r ? esc(r).replace(' ', '<br>') : '<span class="n">' + n + '</span>'}</div>`;
    }).join('');
    return `<div class="lc">
      <div class="lc-top">
        <b>Loyalty Card · ${esc(m.id)}</b>
        <span>Kartu ke-${card}</span>
      </div>
      <div class="grid">${slots}</div>
      <div class="foot">Minimal transaksi Rp 1.000.000 mendapat 1 stamp (berlaku kelipatan).</div>
    </div>`;
  }

  function renderMemberHistoryTable(m, allowDelete = false) {
    const events = computeMemberHistory(m);
    if (!events.length) {
      return '<div class="empty">Belum ada history stamp untuk member ini.</div>';
    }
    return `<div style="overflow-x:auto"><table>
      <thead>
        <tr>
          <th>Tanggal</th>
          <th>Treatment / Catatan</th>
          <th class="r">Nominal</th>
          <th class="r">Stamp</th>
          <th>Progres</th>
          <th>Sumber</th>
          ${allowDelete ? '<th></th>' : ''}
        </tr>
      </thead>
      <tbody>${events
        .map((ev) => {
          const srcBadge =
            ev.source === 'excel'
              ? '<span class="badge muted">Excel</span>'
              : '<span class="badge">Kasir</span>';
          const stampBadge =
            ev.stamps > 0
              ? `<span class="badge gold">+${ev.stamps}</span>`
              : '<span class="sub">0</span>';
          const rewardsHtml =
            ev.unlocked && ev.unlocked.length
              ? `<div class="sub" style="margin-top:3px">Reward terbuka: <b>${esc(ev.unlocked.join(', '))}</b></div>`
              : '';
          return `<tr>
            <td class="nw">${fmtD(ev.date)}</td>
            <td>${esc(ev.note || 'Transaksi')}${rewardsHtml}</td>
            <td class="r nw">${rp(ev.amount)}</td>
            <td class="r nw">${stampBadge}</td>
            <td class="nw">${ev.before} → ${ev.after} <span class="sub">(K${ev.card})</span></td>
            <td>${srcBadge}</td>
            ${
              allowDelete
                ? `<td class="r"><button class="dan" data-deltx="${esc(
                    ev.id
                  )}" aria-label="Hapus transaksi" style="min-height:30px;padding:0 8px">×</button></td>`
                : ''
            }
          </tr>`;
        })
        .join('')}</tbody>
    </table></div>`;
  }

  function renderPublicMemberView(m) {
    const root = $('#appRoot');
    $('#mainNav').style.display = 'none';
    $('#topbarActions').style.display = 'none';
    if (!m) {
      root.innerHTML = `<main class="single"><div class="pane empty">Data member tidak ditemukan.</div></main>`;
      return;
    }
    const { total, filled } = cardInfo(m);
    const nextR = Object.keys(REWARD).map(Number).find((n) => n > filled);
    root.innerHTML = `<main class="single">
      <div class="pane">
        <div class="mh">
          <div style="flex:1">
            <h2>${esc(m.name)}</h2>
            <div class="mh-meta"><span>ID ${esc(m.id)}</span></div>
          </div>
          <a href="/" class="btn">Halaman Kasir</a>
        </div>
        ${renderLoyaltyCard(m)}
        <div class="kp-strip">
          <div class="kp-item"><span class="sub">Stamp kartu ini</span><b>${filled}/12</b></div>
          <div class="kp-item"><span class="sub">Total stamp</span><b>${total}</b></div>
          <div class="kp-item"><span class="sub">Reward berikutnya</span><b style="font-size:14px">${
            nextR ? esc(REWARD[nextR]) + ' (' + (nextR - filled) + ' lagi)' : 'Kartu Penuh'
          }</b></div>
          <div class="kp-item"><span class="sub">Total transaksi</span><b>${(m.tx || []).length}x</b></div>
        </div>
        <div class="sec" style="margin-top:16px;padding-top:16px">
          <div class="sec-head"><h3>History Stamp Anda</h3></div>
          ${renderMemberHistoryTable(m, false)}
        </div>
      </div>
    </main>`;
  }

  function renderMembersTab() {
    const root = $('#appRoot');
    if (!$('#q')) {
      root.innerHTML = `<main class="layout">
        <section class="pane sidebar-pane">
          <div class="search-wrap">
            <input id="q" type="search" placeholder="Cari nama, no. HP, atau ID..." aria-label="Cari member">
          </div>
          <div class="sub" id="count" style="margin-top:8px;font-size:12px"></div>
          <ul id="list"></ul>
        </section>
        <section id="detail"></section>
      </main>`;

      $('#q').addEventListener('input', renderMembersListAndDetail);
      $('#list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-id]');
        if (b) {
          sel = b.dataset.id;
          renderMembersListAndDetail();
          if (window.innerWidth < 860) {
            $('#detail').scrollIntoView({ behavior: 'smooth' });
          }
        }
      });

      $('#detail').addEventListener('input', (e) => {
        if (e.target.id === 'waTxt') waUpdate();
        if (e.target.id === 'tAmt') {
          const a = parseAmt(e.target.value);
          e.target.value = a ? a.toLocaleString('id-ID') : '';
          const s = Math.floor(a / PER);
          $('#tPrev').textContent = a
            ? s
              ? `Otomatis mendapat +${s} stamp`
              : 'Di bawah Rp 1.000.000 — tercatat tanpa stamp'
            : '\u00a0';
        }
      });

      $('#detail').addEventListener('submit', async (e) => {
        if (e.target.id !== 'tf') return;
        e.preventDefault();
        const amount = parseAmt($('#tAmt').value);
        if (!amount || !sel) return;
        try {
          const res = await api(`/api/members/${encodeURIComponent(sel)}/transactions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              amount,
              date: $('#tDate').value || today(),
              note: $('#tNote').value.trim(),
            }),
          });
          members[sel] = res.member;
          renderMembersListAndDetail();
          const st = res.transaction.stamps;
          const hits = (res.unlockedRewards || []).map((r) => r.reward);
          toast(
            st
              ? `+${st} stamp${hits.length ? ' · Reward terbuka: ' + hits.join(', ') : ''}`
              : 'Transaksi tercatat (tanpa stamp)'
          );
        } catch (err) {
          toast(err.message);
        }
      });

      $('#detail').addEventListener('click', async (e) => {
        const t = e.target;
        const m = members[sel];
        if (!m) return;

        if (t.dataset.subtab) {
          detailSubTab = t.dataset.subtab;
          renderMembersListAndDetail();
          return;
        }
        if (t.id === 'bEdit') openForm(m);
        if (t.id === 'bShare') {
          const url = `${window.location.origin}/member/${encodeURIComponent(m.id)}`;
          navigator.clipboard?.writeText(url).then(
            () => toast('Link kartu user disalin'),
            () => toast(url)
          );
        }
        if (t.id === 'waLink' && t.getAttribute('aria-disabled') === 'true') {
          e.preventDefault();
          toast('Isi no. HP dulu lewat tombol Edit');
        }
        if (t.id === 'waCopy') {
          navigator.clipboard.writeText($('#waTxt').value).then(
            () => toast('Pesan disalin'),
            () => toast('Gagal menyalin, blok teksnya lalu salin manual')
          );
        }
        if (t.id === 'waReset') {
          $('#waTxt').value = waMsg(m);
          waUpdate();
        }
        if (t.id === 'bDel') {
          if (pendingDel === m.id) {
            try {
              await api(`/api/members/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
              delete members[m.id];
              sel = null;
              pendingDel = null;
              renderMembersListAndDetail();
              toast('Member dihapus');
            } catch (err) {
              toast(err.message);
            }
          } else {
            pendingDel = m.id;
            t.textContent = 'Yakin hapus?';
            setTimeout(() => {
              pendingDel = null;
              if (t.isConnected) t.textContent = 'Hapus';
            }, 3000);
          }
        }
        if (t.dataset.claim) {
          try {
            const res = await api(`/api/members/${encodeURIComponent(m.id)}/rewards/claim`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key: t.dataset.claim }),
            });
            members[m.id] = res.member;
            renderMembersListAndDetail();
            toast('Reward diklaim');
          } catch (err) {
            toast(err.message);
          }
        }
        if (t.dataset.unclaim) {
          try {
            const res = await api(`/api/members/${encodeURIComponent(m.id)}/rewards/unclaim`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key: t.dataset.unclaim }),
            });
            members[m.id] = res.member;
            renderMembersListAndDetail();
            toast('Klaim dibatalkan');
          } catch (err) {
            toast(err.message);
          }
        }
        if (t.dataset.deltx) {
          if (t.dataset.sure) {
            try {
              const res = await api(
                `/api/members/${encodeURIComponent(m.id)}/transactions/${encodeURIComponent(t.dataset.deltx)}`,
                { method: 'DELETE' }
              );
              members[m.id] = res.member;
              renderMembersListAndDetail();
              toast('Transaksi dihapus');
            } catch (err) {
              toast(err.message);
            }
          } else {
            t.dataset.sure = 1;
            t.textContent = 'Hapus?';
            setTimeout(() => {
              if (t.isConnected) {
                delete t.dataset.sure;
                t.textContent = '×';
              }
            }, 3000);
          }
        }
      });
    }
    renderMembersListAndDetail();
  }

  function waUpdate() {
    const t = $('#waTxt');
    const a = $('#waLink');
    const m = members[sel];
    if (!t || !a || !m) return;
    const n = waNum(m.hp);
    a.href = n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent(t.value) : '#';
    a.setAttribute('aria-disabled', n ? 'false' : 'true');
  }

  function renderMembersListAndDetail() {
    const qEl = $('#q');
    if (!qEl) return;
    const q = qEl.value.trim().toLowerCase();
    const arr = Object.values(members).sort((a, b) =>
      (b.updated || '').localeCompare(a.updated || '')
    );
    const f = arr.filter(
      (m) =>
        !q ||
        [m.name, m.hp, m.id].some((v) => String(v || '').toLowerCase().includes(q))
    );
    $('#count').textContent = arr.length + ' member' + (q ? ' · ' + f.length + ' cocok' : '');
    $('#list').innerHTML = f.length
      ? f
          .map((m) => {
            const c = cardInfo(m);
            return `<li><button data-id="${esc(m.id)}" aria-current="${m.id === sel}">
              <span class="av">${esc((m.name || '?').trim()[0] || '?').toUpperCase()}</span>
              <span style="flex:1;min-width:0">
                <div class="m-name">${esc(m.name)}</div>
                <div class="sub">${esc(m.id)} · ${c.filled}/12 stamp${
              c.card > 1 ? ' · K' + c.card : ''
            }</div>
              </span>
            </button></li>`;
          })
          .join('')
      : `<li class="empty">${
          arr.length ? 'Tidak ada member yang cocok.' : 'Belum ada member. Tambah member baru atau import Excel.'
        }</li>`;

    const m = members[sel];
    const el = $('#detail');
    if (!m) {
      el.innerHTML =
        '<div class="pane empty">Pilih member di sebelah kiri, atau klik <b>+ Member Baru</b> untuk mendaftarkan pelanggan.</div>';
      return;
    }

    const { total, card, filled } = cardInfo(m);
    const claimed = m.claimed || {};
    const spend = (m.tx || []).reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const avail = [];
    const done = [];
    for (let c = 1; c <= card; c++) {
      for (const n in REWARD) {
        const reached = c < card || Number(n) <= filled;
        if (!reached) continue;
        const k = `${c}-${n}`;
        (claimed[k] ? done : avail).push({ k, c, n, r: REWARD[n], at: claimed[k] });
      }
    }
    const nextR = Object.keys(REWARD).map(Number).find((n) => n > filled);

    let subContent = '';
    if (detailSubTab === 'history') {
      subContent = renderMemberHistoryTable(m, true);
    } else if (detailSubTab === 'rewards') {
      subContent = `
        <div class="sec-head"><h3>Reward Siap Diklaim</h3></div>
        ${
          avail.length
            ? `<ul class="rw">${avail
                .map(
                  (a) =>
                    `<li><span class="rw-info"><b>${esc(a.r)}</b> <span class="sub">stamp ke-${a.n}${
                      card > 1 ? ' · kartu ' + a.c : ''
                    }</span></span><span class="badge">Siap diklaim</span><button class="pri" data-claim="${
                      a.k
                    }">Klaim</button></li>`
                )
                .join('')}</ul>`
            : '<div class="sub">Belum ada reward yang siap diklaim.</div>'
        }
        ${
          done.length
            ? `<div class="sec-head" style="margin-top:20px"><h3>Sudah Diklaim</h3></div>
               <ul class="rw">${done
                 .map(
                   (a) =>
                     `<li><span class="rw-info">${esc(a.r)} <span class="sub">kartu ${
                       a.c
                     } · diklaim ${fmtD(a.at)}</span></span><span class="badge gold">Diklaim</span><button data-unclaim="${
                       a.k
                     }">Batal</button></li>`
                 )
                 .join('')}</ul>`
            : ''
        }`;
    } else if (detailSubTab === 'whatsapp') {
      subContent = `
        <div class="sec-head">
          <h3>Kirim Update Stamp via WhatsApp</h3>
          ${
            waNum(m.hp)
              ? `<span class="sub">Tujuan: ${esc(m.hp)}</span>`
              : `<span class="sub" style="color:var(--red)">No. HP belum diisi</span>`
          }
        </div>
        <textarea id="waTxt" rows="8">${esc(waMsg(m))}</textarea>
        <div class="row" style="margin-top:10px">
          <a id="waLink" class="wa" target="_blank" rel="noopener" href="#">Kirim ke WhatsApp</a>
          <button type="button" id="waCopy" style="flex:0 0 auto">Salin pesan</button>
          <button type="button" id="waReset" style="flex:0 0 auto">Reset pesan</button>
        </div>`;
    }

    el.innerHTML = `<div class="pane">
      <div class="mh">
        <div style="flex:1">
          <h2>${esc(m.name)}</h2>
          <div class="mh-meta">
            <span>ID ${esc(m.id)}</span>
            ${m.hp ? `<span>${esc(m.hp)}</span>` : ''}
            ${m.addr ? `<span>${esc(m.addr)}</span>` : ''}
          </div>
        </div>
        <div class="mh-actions">
          <button type="button" id="bShare" class="quiet" title="Salin link kartu member">Link User</button>
          <button type="button" id="bEdit">Edit</button>
          <button type="button" class="dan" id="bDel">Hapus</button>
        </div>
      </div>

      ${renderLoyaltyCard(m)}

      <div class="kp-strip">
        <div class="kp-item"><span class="sub">Stamp kartu ini</span><b>${filled}/12</b></div>
        <div class="kp-item"><span class="sub">Total stamp</span><b>${total}</b></div>
        <div class="kp-item"><span class="sub">Total belanja</span><b class="nw">${rp(spend)}</b></div>
        <div class="kp-item"><span class="sub">Reward berikutnya</span><b style="font-size:14px">${
          nextR
            ? esc(REWARD[nextR]) + ' <span class="sub">(' + (nextR - filled) + ' lagi)</span>'
            : 'Kartu Penuh'
        }</b></div>
      </div>

      <div class="sec">
        <div class="sec-head">
          <h3>Catat Transaksi &amp; Stamp</h3>
          <span class="sub">1 stamp / Rp 1.000.000</span>
        </div>
        <form id="tf" class="row">
          <div><label for="tAmt">Nominal (Rp)</label><input id="tAmt" inputmode="numeric" placeholder="1.500.000" required></div>
          <div><label for="tDate">Tanggal</label><input id="tDate" type="date" value="${today()}"></div>
          <div><label for="tNote">Treatment / catatan</label><input id="tNote" placeholder="mis. Facial + Peeling"></div>
          <div style="flex:0 0 auto"><button class="pri" type="submit">Tambah</button></div>
        </form>
        <div class="sub" id="tPrev" style="margin-top:6px">&nbsp;</div>
      </div>

      <div class="subtabs" role="tablist">
        <button type="button" class="subtab ${detailSubTab === 'history' ? 'active' : ''}" data-subtab="history">
          History Stamp (${(m.tx || []).length})
        </button>
        <button type="button" class="subtab ${detailSubTab === 'rewards' ? 'active' : ''}" data-subtab="rewards">
          Reward (${avail.length} siap)
        </button>
        <button type="button" class="subtab ${detailSubTab === 'whatsapp' ? 'active' : ''}" data-subtab="whatsapp">
          Kirim WhatsApp
        </button>
      </div>

      <div>${subContent}</div>
    </div>`;

    waUpdate();
  }

  async function loadGlobalHistory() {
    const params = new URLSearchParams();
    if (historyFilter.q) params.set('q', historyFilter.q);
    if (historyFilter.onlyStamped) params.set('onlyStamped', '1');
    const res = await api('/api/history?' + params.toString());
    globalHistory = res.history || [];
    renderHistoryTab();
  }

  function renderHistoryTab() {
    const root = $('#appRoot');
    root.innerHTML = `<main class="single">
      <div class="pane">
        <div class="mh">
          <div style="flex:1">
            <h2>History Stamp Pelanggan</h2>
            <div class="mh-meta"><span>Catatan kronologis seluruh pelanggan yang sudah melakukan stamp</span></div>
          </div>
          <a href="/api/excel/export" class="btn">Export Excel</a>
        </div>
        <div class="row" style="margin-bottom:16px">
          <div>
            <input id="hq" type="search" placeholder="Cari nama, ID member, no. HP, atau treatment..." value="${esc(
              historyFilter.q
            )}">
          </div>
          <div style="flex:0 0 auto;display:flex;align-items:center;gap:8px;min-height:40px">
            <input id="hOnly" type="checkbox" style="width:18px;min-height:18px" ${
              historyFilter.onlyStamped ? 'checked' : ''
            }>
            <label for="hOnly" style="margin:0;cursor:pointer;font-size:13.5px">Hanya transaksi ber-stamp</label>
          </div>
        </div>
        ${
          globalHistory.length
            ? `<div style="overflow-x:auto"><table>
                <thead><tr><th>Tanggal</th><th>Member</th><th>Catatan</th><th class="r">Nominal</th><th class="r">Stamp</th><th>Progres</th><th>Sumber</th><th></th></tr></thead>
                <tbody>${globalHistory
                  .map(
                    (ev) => `<tr>
                      <td class="nw">${fmtD(ev.date)}</td>
                      <td><b>${esc(ev.memberName)}</b><br><span class="sub">${esc(ev.memberId)}</span></td>
                      <td>${esc(ev.note || '-')}${
                      ev.unlockedRewards && ev.unlockedRewards.length
                        ? `<br><span class="badge gold" style="margin-top:4px">${esc(
                            ev.unlockedRewards.map((r) => r.reward).join(', ')
                          )}</span>`
                        : ''
                    }</td>
                      <td class="r nw">${rp(ev.amount)}</td>
                      <td class="r nw"><span class="badge gold">+${ev.stamps}</span></td>
                      <td class="nw">${ev.beforeTotal} → ${ev.afterTotal} <span class="sub">(K${ev.card})</span></td>
                      <td>${
                        ev.source === 'excel'
                          ? '<span class="badge muted">Excel</span>'
                          : '<span class="badge">Kasir</span>'
                      }</td>
                      <td class="r"><button type="button" data-open-member="${esc(
                        ev.memberId
                      )}" style="min-height:32px;padding:0 10px;font-size:13px">Buka</button></td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table></div>`
            : '<div class="empty">Belum ada history stamp yang cocok.</div>'
        }
      </div>
    </main>`;

    let timer;
    $('#hq').addEventListener('input', (e) => {
      historyFilter.q = e.target.value;
      clearTimeout(timer);
      timer = setTimeout(loadGlobalHistory, 250);
    });
    $('#hOnly').addEventListener('change', (e) => {
      historyFilter.onlyStamped = e.target.checked;
      loadGlobalHistory();
    });
    root.querySelectorAll('[data-open-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sel = btn.dataset.openMember;
        detailSubTab = 'history';
        setTab('members');
      });
    });
  }

  function renderExcelTab() {
    const root = $('#appRoot');
    root.innerHTML = `<main class="single">
      <div class="excel-grid">
        <div class="pane">
          <div class="step-num">Langkah 01</div>
          <h3 style="margin:6px 0 8px">Template &amp; Export Excel</h3>
          <p class="sub" style="margin-top:0">Unduh template Excel untuk pencatatan massal, atau export seluruh data member dan history stamp ke file <code>.xlsx</code>.</p>
          <div class="row" style="margin-top:16px">
            <a href="/api/excel/template" class="btn">Download Template</a>
            <a href="/api/excel/export" class="btn pri">Export Semua Data</a>
          </div>
        </div>
        <div class="pane">
          <div class="step-num">Langkah 02</div>
          <h3 style="margin:6px 0 8px">Import Pencatatan dari Excel</h3>
          <p class="sub" style="margin-top:0">Pilih file <code>.xlsx</code>, <code>.xls</code>, atau <code>.csv</code>. ID Member / No. HP dicocokkan otomatis dan stamp dihitung per kelipatan Rp 1.000.000.</p>
          <div class="dropzone">
            <input type="file" id="excelFile" accept=".xlsx,.xls,.csv" style="border:0;padding:2px;background:transparent">
          </div>
          <div class="row" style="margin-top:14px">
            <button type="button" id="btnPreviewExcel">Preview Data</button>
            <button type="button" id="btnImportExcel" class="pri" ${
              excelPreview && excelPreview.rows && excelPreview.rows.length ? '' : 'disabled'
            }>Simpan ke Database</button>
          </div>
        </div>
      </div>

      ${
        excelPreview
          ? `<div class="pane">
              <div class="sec-head"><h3>Preview Import Excel</h3></div>
              <div class="kp-strip" style="margin-top:0">
                <div class="kp-item"><span class="sub">Baris valid</span><b>${excelPreview.summary.totalRows}</b></div>
                <div class="kp-item"><span class="sub">Member baru</span><b>${excelPreview.summary.createdMembers}</b></div>
                <div class="kp-item"><span class="sub">Total stamp masuk</span><b>+${excelPreview.summary.totalStampsAdded}</b></div>
                <div class="kp-item"><span class="sub">Dilewati / error</span><b>${excelPreview.summary.errorCount}</b></div>
              </div>
              ${
                excelPreview.errors && excelPreview.errors.length
                  ? `<div style="color:var(--red);margin-bottom:12px;font-size:13.5px">${excelPreview.errors
                      .map((er) => esc(er))
                      .join('<br>')}</div>`
                  : ''
              }
              <div style="overflow-x:auto">
                <table>
                  <thead><tr><th>Baris</th><th>Status</th><th>ID</th><th>Nama</th><th>Tanggal</th><th class="r">Nominal</th><th class="r">Stamp</th><th>Catatan</th></tr></thead>
                  <tbody>${excelPreview.rows
                    .map(
                      (r) => `<tr>
                        <td>${r.rowNum}</td>
                        <td>${
                          r.action === 'create'
                            ? '<span class="badge gold">Member Baru</span>'
                            : '<span class="badge">Update Member</span>'
                        }</td>
                        <td>${esc(r.memberId)}</td>
                        <td>${esc(r.memberName)}</td>
                        <td class="nw">${fmtD(r.date)}</td>
                        <td class="r nw">${rp(r.amount)}</td>
                        <td class="r">+${r.stamps}</td>
                        <td>${esc(r.note)}</td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table>
              </div>
            </div>`
          : ''
      }
    </main>`;

    $('#excelFile').addEventListener('change', (e) => {
      selectedExcelFile = e.target.files[0] || null;
      excelPreview = null;
    });

    $('#btnPreviewExcel').addEventListener('click', async () => {
      if (!selectedExcelFile) {
        toast('Pilih file Excel terlebih dahulu');
        return;
      }
      const fd = new FormData();
      fd.append('file', selectedExcelFile);
      try {
        excelPreview = await api('/api/excel/import?preview=1', { method: 'POST', body: fd });
        renderExcelTab();
        toast('Preview Excel siap');
      } catch (err) {
        toast(err.message);
      }
    });

    $('#btnImportExcel').addEventListener('click', async () => {
      if (!selectedExcelFile) return;
      const fd = new FormData();
      fd.append('file', selectedExcelFile);
      try {
        const res = await api('/api/excel/import', { method: 'POST', body: fd });
        await refreshMembers();
        excelPreview = null;
        selectedExcelFile = null;
        toast(
          `Berhasil import ${res.summary.totalRows} baris (+${res.summary.totalStampsAdded} stamp)`
        );
        setTab('history');
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function setTab(tab) {
    activeTab = tab;
    document.querySelectorAll('#mainNav [data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    if (tab === 'members') renderMembersTab();
    else if (tab === 'history') loadGlobalHistory();
    else if (tab === 'excel') renderExcelTab();
  }

  const dlg = $('#dlg');
  function openForm(m) {
    editing = m || null;
    $('#dlgT').textContent = m ? 'Edit Member' : 'Member Baru';
    $('#fName').value = m?.name || '';
    $('#fHp').value = m?.hp || '';
    $('#fAddr').value = m?.addr || '';
    dlg.showModal();
    $('#fName').focus();
  }

  $('#btnNew').addEventListener('click', () => openForm());
  $('#fCancel').addEventListener('click', () => dlg.close());
  $('#fCancelX').addEventListener('click', () => dlg.close());
  $('#fm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#fName').value.trim();
    if (!name) return;
    const payload = {
      name,
      hp: $('#fHp').value.trim(),
      addr: $('#fAddr').value.trim(),
    };
    try {
      const res = editing
        ? await api(`/api/members/${encodeURIComponent(editing.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await api('/api/members', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      members[res.member.id] = res.member;
      sel = res.member.id;
      dlg.close();
      setTab('members');
      toast(editing ? 'Data member diperbarui' : `Member ${res.member.id} dibuat`);
    } catch (err) {
      toast(err.message);
    }
  });

  document.querySelectorAll('#mainNav [data-tab]').forEach((b) => {
    b.addEventListener('click', () => setTab(b.dataset.tab));
  });

  async function refreshMembers() {
    const res = await api('/api/members');
    members = res.members || {};
  }

  (async () => {
    try {
      await refreshMembers();
      if (publicMemberId) {
        renderPublicMemberView(members[publicMemberId] || null);
      } else {
        setTab('members');
      }
    } catch (err) {
      $('#appRoot').innerHTML = `<main class="single"><div class="pane empty">Gagal memuat data: ${esc(
        err.message
      )}</div></main>`;
    }
  })();
})();
