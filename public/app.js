(() => {
  const DEFAULT_REWARD = {
    2: 'FREE FACIAL',
    4: 'PDT',
    5: 'FREE PEELING',
    7: 'MESSO BRIGHT',
    9: 'MICRONEEDLING',
    11: 'MESSO',
    12: 'BABY SOFTSKIN',
  };
  let REWARD = { ...DEFAULT_REWARD };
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
  let reportFilter = { from: '', to: '', view: 'summary' };
  let pendingDel = null;
  let viewCard = {};
  let treatments = [];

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
    const { total, card: maxCard } = cardInfo(m);
    const activeCard = Math.min(maxCard, Math.max(1, viewCard[m.id] || maxCard));
    const filledForCard =
      activeCard < maxCard ? SLOTS : total - (maxCard - 1) * SLOTS;
    const claimed = m.claimed || {};
    const slots = Array.from({ length: SLOTS }, (_, i) => {
      const n = i + 1;
      const on = n <= filledForCard;
      const r = REWARD[n];
      const key = `${activeCard}-${n}`;
      const cl = r && claimed[key];
      return `<div class="st ${on ? 'on' : ''} ${cl ? 'cl' : ''}" title="${
        r ? esc(r) + (cl ? ' (sudah diklaim)' : '') : 'Stamp ' + n
      }">${r ? esc(r).replace(' ', '<br>') : '<span class="n">' + n + '</span>'}</div>`;
    }).join('');
    const cardNav =
      maxCard > 1
        ? `<div class="lc-nav">
            <button type="button" class="lc-btn" data-card-prev="${esc(m.id)}" ${
              activeCard <= 1 ? 'disabled' : ''
            } aria-label="Kartu sebelumnya">‹</button>
            <span>Kartu ke-${activeCard} / ${maxCard}</span>
            <button type="button" class="lc-btn" data-card-next="${esc(m.id)}" ${
              activeCard >= maxCard ? 'disabled' : ''
            } aria-label="Kartu berikutnya">›</button>
          </div>`
        : `<span>Kartu ke-${activeCard}</span>`;
    return `<div class="lc">
      <div class="lc-top">
        <b>Loyalty Card · ${esc(m.id)}</b>
        ${cardNav}
      </div>
      <div class="grid">${slots}</div>
      <div class="foot">Minimal transaksi Rp 1.000.000 mendapat 1 stamp (berlaku kelipatan).</div>
    </div>`;
  }

  function shiftMemberCard(m, delta) {
    const { card: maxCard } = cardInfo(m);
    const cur = Math.min(maxCard, Math.max(1, viewCard[m.id] || maxCard));
    const next = Math.min(maxCard, Math.max(1, cur + delta));
    viewCard[m.id] = next;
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

  function lockPublicHeader() {
    $('#mainNav').style.display = 'none';
    $('#topbarActions').style.display = 'none';
    const brand = $('.brand');
    if (brand) {
      brand.removeAttribute('href');
      brand.style.cursor = 'default';
    }
  }

  function renderPublicMemberView(m) {
    const root = $('#appRoot');
    lockPublicHeader();
    if (!m) {
      root.innerHTML = `<main class="single"><div class="pane empty">Data member tidak ditemukan.</div></main>`;
      return;
    }
    root.innerHTML = `<main class="single">
      <div class="pane">
        <div class="mh">
          <div style="flex:1">
            <h2>${esc(m.name)}</h2>
            <div class="mh-meta"><span>ID ${esc(m.id)}</span></div>
          </div>
        </div>
        ${renderLoyaltyCard(m)}
      </div>
    </main>`;

    root.querySelector('[data-card-prev]')?.addEventListener('click', () => {
      shiftMemberCard(m, -1);
      renderPublicMemberView(m);
    });
    root.querySelector('[data-card-next]')?.addEventListener('click', () => {
      shiftMemberCard(m, 1);
      renderPublicMemberView(m);
    });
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
          updateAmountPreview(a);
        }
      });

      $('#detail').addEventListener('change', (e) => {
        if (e.target.id === 'tNote') {
          const isCustom = e.target.value === '__custom__';
          const customEl = $('#tNoteCustom');
          if (customEl) {
            customEl.style.display = isCustom ? 'block' : 'none';
            if (isCustom) customEl.focus();
          }
          if (!isCustom) {
            const opt = e.target.selectedOptions?.[0];
            const price = Number(opt?.dataset?.price || 0);
            if (price > 0 && !parseAmt($('#tAmt').value)) {
              $('#tAmt').value = price.toLocaleString('id-ID');
              updateAmountPreview(price);
            }
          }
        }
      });

      $('#detail').addEventListener('submit', async (e) => {
        if (e.target.id !== 'tf') return;
        e.preventDefault();
        const amount = parseAmt($('#tAmt').value);
        if (!amount || !sel) return;
        const noteVal =
          $('#tNote').value === '__custom__'
            ? ($('#tNoteCustom')?.value || '').trim()
            : $('#tNote').value.trim();
        try {
          const res = await api(`/api/members/${encodeURIComponent(sel)}/transactions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              amount,
              date: $('#tDate').value || today(),
              note: noteVal,
            }),
          });
          members[sel] = res.member;
          viewCard[sel] = cardInfo(res.member).card;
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
        if (t.dataset.cardPrev) {
          shiftMemberCard(m, -1);
          renderMembersListAndDetail();
          return;
        }
        if (t.dataset.cardNext) {
          shiftMemberCard(m, 1);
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
          <div>
            <label for="tNote">Treatment / catatan</label>
            <select id="tNote">
              <option value="">-- Pilih Treatment --</option>
              ${treatments
                .map(
                  (tr) =>
                    `<option value="${esc(tr.name)}" data-price="${tr.price || 0}">${esc(tr.name)}${
                      tr.price > 0 ? ' · ' + rp(tr.price) : ''
                    }</option>`
                )
                .join('')}
              <option value="__custom__">+ Catatan manual...</option>
            </select>
            <input id="tNoteCustom" placeholder="Tulis catatan manual..." style="display:none;margin-top:6px">
          </div>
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

  function inDateRange(dateStr, from, to) {
    const d = String(dateStr || '').slice(0, 10);
    if (!d) return !from && !to;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  }

  function buildReportData() {
    const { from, to } = reportFilter;
    const list = Object.values(members).sort((a, b) =>
      (b.updated || '').localeCompare(a.updated || '')
    );

    const summaryRows = list.map((m) => {
      const { total, card, filled } = cardInfo(m);
      const spend = (m.tx || []).reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
      const claimed = m.claimed || {};
      const ready = [];
      for (let c = 1; c <= card; c++) {
        for (const n in REWARD) {
          if ((c < card || Number(n) <= filled) && !claimed[`${c}-${n}`]) {
            ready.push(REWARD[n]);
          }
        }
      }
      return {
        id: m.id,
        name: m.name,
        hp: m.hp || '-',
        card,
        filled,
        total,
        spend,
        ready,
        updated: m.updated ? m.updated.slice(0, 10) : m.created || '-',
      };
    });

    const txRows = [];
    const claimRows = [];
    for (const m of list) {
      for (const ev of computeMemberHistory(m)) {
        if (!inDateRange(ev.date, from, to)) continue;
        txRows.push({ ...ev, memberId: m.id, memberName: m.name });
      }
      const claimed = m.claimed || {};
      for (const key of Object.keys(claimed)) {
        if (!inDateRange(claimed[key], from, to)) continue;
        const [cStr, nStr] = key.split('-');
        claimRows.push({
          date: claimed[key],
          memberId: m.id,
          memberName: m.name,
          card: Number(cStr),
          slot: Number(nStr),
          reward: REWARD[nStr] || key,
        });
      }
    }

    txRows.sort((a, b) =>
      String((b.date || '') + (b.createdAt || '')).localeCompare(
        String((a.date || '') + (a.createdAt || ''))
      )
    );
    claimRows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const totalOmzet = txRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const totalStamps = txRows.reduce((acc, r) => acc + (Number(r.stamps) || 0), 0);

    return { summaryRows, txRows, claimRows, totalOmzet, totalStamps };
  }

  function renderExcelTab() {
    const root = $('#appRoot');
    const { summaryRows, txRows, claimRows, totalOmzet, totalStamps } = buildReportData();
    const params = new URLSearchParams();
    if (reportFilter.from) params.set('from', reportFilter.from);
    if (reportFilter.to) params.set('to', reportFilter.to);
    const exportUrl = '/api/excel/export' + (params.toString() ? '?' + params.toString() : '');

    let tableHtml = '';
    if (reportFilter.view === 'summary') {
      tableHtml = summaryRows.length
        ? `<div style="overflow-x:auto"><table>
            <thead><tr><th>ID</th><th>Nama Member</th><th>No. HP</th><th>Kartu</th><th>Stamp</th><th class="r">Total Belanja</th><th>Reward Siap Klaim</th><th>Update</th></tr></thead>
            <tbody>${summaryRows
              .map(
                (r) => `<tr>
                  <td>${esc(r.id)}</td>
                  <td><b>${esc(r.name)}</b></td>
                  <td>${esc(r.hp)}</td>
                  <td class="nw">Kartu ${r.card}</td>
                  <td class="nw">${r.filled}/${SLOTS} <span class="sub">(${r.total})</span></td>
                  <td class="r nw">${rp(r.spend)}</td>
                  <td>${r.ready.length ? esc(r.ready.join(', ')) : '<span class="sub">-</span>'}</td>
                  <td class="nw">${fmtD(r.updated)}</td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`
        : '<div class="empty">Belum ada data member.</div>';
    } else if (reportFilter.view === 'transactions') {
      tableHtml = txRows.length
        ? `<div style="overflow-x:auto"><table>
            <thead><tr><th>Tanggal</th><th>Member</th><th>Treatment / Catatan</th><th class="r">Nominal</th><th class="r">Stamp</th><th>Progres</th></tr></thead>
            <tbody>${txRows
              .map(
                (ev) => `<tr>
                  <td class="nw">${fmtD(ev.date)}</td>
                  <td><b>${esc(ev.memberName)}</b><br><span class="sub">${esc(ev.memberId)}</span></td>
                  <td>${esc(ev.note || '-')}</td>
                  <td class="r nw">${rp(ev.amount)}</td>
                  <td class="r nw">${ev.stamps > 0 ? `<span class="badge gold">+${ev.stamps}</span>` : '<span class="sub">0</span>'}</td>
                  <td class="nw">${ev.before} → ${ev.after} <span class="sub">(K${ev.card})</span></td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`
        : '<div class="empty">Tidak ada transaksi pada periode ini.</div>';
    } else {
      tableHtml = claimRows.length
        ? `<div style="overflow-x:auto"><table>
            <thead><tr><th>Tanggal Klaim</th><th>Member</th><th>Kartu</th><th>Stamp Ke</th><th>Reward</th></tr></thead>
            <tbody>${claimRows
              .map(
                (c) => `<tr>
                  <td class="nw">${fmtD(c.date)}</td>
                  <td><b>${esc(c.memberName)}</b><br><span class="sub">${esc(c.memberId)}</span></td>
                  <td class="nw">Kartu ${c.card}</td>
                  <td class="nw">Stamp ${c.slot}</td>
                  <td><span class="badge gold">${esc(c.reward)}</span></td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`
        : '<div class="empty">Tidak ada klaim reward pada periode ini.</div>';
    }

    root.innerHTML = `<main class="single">
      <div class="pane">
        <div class="mh">
          <div style="flex:1">
            <h2>Laporan &amp; Export Excel</h2>
            <div class="mh-meta"><span>Export laporan lengkap ke file <code>.xlsx</code> (3 sheet: Ringkasan Member, Riwayat Transaksi &amp; Stamp, Riwayat Klaim Reward)</span></div>
          </div>
          <a href="${exportUrl}" class="btn pri" id="btnExportExcel">Export ke Excel (.xlsx)</a>
        </div>

        <div class="row" style="margin-bottom:18px;align-items:flex-end">
          <div>
            <label for="repFrom">Dari Tanggal</label>
            <input id="repFrom" type="date" value="${esc(reportFilter.from)}">
          </div>
          <div>
            <label for="repTo">Sampai Tanggal</label>
            <input id="repTo" type="date" value="${esc(reportFilter.to)}">
          </div>
          <div style="flex:0 0 auto">
            <button type="button" id="repReset" ${reportFilter.from || reportFilter.to ? '' : 'disabled'}>Semua Periode</button>
          </div>
        </div>

        <div class="kp-strip" style="margin-top:0">
          <div class="kp-item"><span class="sub">Total member</span><b>${summaryRows.length}</b></div>
          <div class="kp-item"><span class="sub">Transaksi (periode)</span><b>${txRows.length}</b></div>
          <div class="kp-item"><span class="sub">Total omzet</span><b class="nw">${rp(totalOmzet)}</b></div>
          <div class="kp-item"><span class="sub">Stamp &amp; Klaim</span><b>+${totalStamps} / ${claimRows.length}</b></div>
        </div>

        <div class="subtabs" role="tablist">
          <button type="button" class="subtab ${reportFilter.view === 'summary' ? 'active' : ''}" data-repview="summary">
            Ringkasan Member (${summaryRows.length})
          </button>
          <button type="button" class="subtab ${reportFilter.view === 'transactions' ? 'active' : ''}" data-repview="transactions">
            Riwayat Transaksi (${txRows.length})
          </button>
          <button type="button" class="subtab ${reportFilter.view === 'claims' ? 'active' : ''}" data-repview="claims">
            Klaim Reward (${claimRows.length})
          </button>
        </div>

        ${tableHtml}
      </div>
    </main>`;

    $('#repFrom').addEventListener('change', (e) => {
      reportFilter.from = e.target.value;
      renderExcelTab();
    });
    $('#repTo').addEventListener('change', (e) => {
      reportFilter.to = e.target.value;
      renderExcelTab();
    });
    $('#repReset').addEventListener('click', () => {
      reportFilter.from = '';
      reportFilter.to = '';
      renderExcelTab();
    });
    root.querySelectorAll('[data-repview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        reportFilter.view = btn.dataset.repview;
        renderExcelTab();
      });
    });
  }

  async function loadTreatmentsTab() {
    try {
      await Promise.all([refreshTreatments(), refreshRewards()]);
    } catch (err) {
      toast(err.message);
    }
    renderTreatmentsTab();
  }

  function renderTreatmentsTab() {
    const root = $('#appRoot');
    const slotInputs = Array.from({ length: SLOTS }, (_, i) => {
      const n = i + 1;
      return `<div>
        <label for="slotR${n}">Stamp ke-${n}</label>
        <input id="slotR${n}" data-slot-reward="${n}" list="treatSlotList" value="${esc(
          REWARD[n] || ''
        )}" placeholder="Kosong = angka ${n}">
      </div>`;
    }).join('');

    root.innerHTML = `<main class="single">
      <div class="pane">
        <div class="mh">
          <div style="flex:1">
            <h2>Master Treatment / Catatan</h2>
            <div class="mh-meta"><span>Daftar treatment yang muncul di dropdown pencatatan transaksi kasir</span></div>
          </div>
          <span class="sub">${treatments.length} treatment</span>
        </div>

        <form id="ftreat" class="row" style="margin-bottom:18px;align-items:flex-end">
          <div>
            <label for="trName">Nama Treatment</label>
            <input id="trName" placeholder="mis. Facial Glow / Peeling" required>
          </div>
          <div>
            <label for="trPrice">Nominal Default (Rp, opsional)</label>
            <input id="trPrice" inputmode="numeric" placeholder="mis. 1.000.000">
          </div>
          <div style="flex:0 0 auto">
            <button class="pri" type="submit">+ Tambah</button>
          </div>
        </form>

        ${
          treatments.length
            ? `<div style="overflow-x:auto"><table>
                <thead><tr><th>Nama Treatment</th><th class="r">Nominal Default</th><th></th></tr></thead>
                <tbody id="trList">${treatments
                  .map(
                    (tr) => `<tr>
                      <td><b>${esc(tr.name)}</b></td>
                      <td class="r nw">${tr.price > 0 ? rp(tr.price) : '<span class="sub">Fleksibel</span>'}</td>
                      <td class="r"><button type="button" class="dan" data-deltreat="${esc(
                        tr.id
                      )}" style="min-height:30px;padding:0 10px">Hapus</button></td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table></div>`
            : '<div class="empty">Belum ada data master treatment.</div>'
        }
      </div>

      <div class="pane" style="margin-top:18px">
        <div class="mh">
          <div style="flex:1">
            <h2>Pengaturan Treatment di Kartu (12 Slot)</h2>
            <div class="mh-meta"><span>Atur reward/treatment yang tampil di setiap slot Loyalty Card. Kosongkan jika hanya nomor stamp.</span></div>
          </div>
        </div>
        <form id="frewards">
          <datalist id="treatSlotList">${treatments
            .map((tr) => `<option value="${esc(tr.name.toUpperCase())}">`)
            .join('')}</datalist>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px">
            ${slotInputs}
          </div>
          <div class="row" style="margin-top:16px">
            <button type="submit" class="pri">Simpan Pengaturan Kartu</button>
            <button type="button" id="btnResetRewards">Reset Default</button>
          </div>
        </form>
      </div>
    </main>`;

    $('#trPrice')?.addEventListener('input', (e) => {
      const a = parseAmt(e.target.value);
      e.target.value = a ? a.toLocaleString('id-ID') : '';
    });

    $('#ftreat')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#trName').value.trim();
      if (!name) return;
      const price = parseAmt($('#trPrice').value);
      try {
        const res = await api('/api/treatments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, price }),
        });
        treatments = res.treatments || treatments;
        renderTreatmentsTab();
        toast('Master treatment ditambahkan');
      } catch (err) {
        toast(err.message);
      }
    });

    $('#trList')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-deltreat]');
      if (!btn) return;
      try {
        const res = await api(`/api/treatments/${encodeURIComponent(btn.dataset.deltreat)}`, {
          method: 'DELETE',
        });
        treatments = res.treatments || treatments;
        renderTreatmentsTab();
        toast('Treatment dihapus');
      } catch (err) {
        toast(err.message);
      }
    });

    $('#frewards')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const next = {};
      root.querySelectorAll('[data-slot-reward]').forEach((inp) => {
        const val = inp.value.trim();
        if (val) next[inp.dataset.slotReward] = val;
      });
      try {
        const res = await api('/api/rewards', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rewards: next }),
        });
        REWARD = res.rewards || next;
        toast('Pengaturan kartu disimpan');
      } catch (err) {
        toast(err.message);
      }
    });

    $('#btnResetRewards')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/rewards', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rewards: DEFAULT_REWARD }),
        });
        REWARD = res.rewards || { ...DEFAULT_REWARD };
        renderTreatmentsTab();
        toast('Pengaturan kartu direset ke default');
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
    else if (tab === 'treatments') loadTreatmentsTab();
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

  function updateAmountPreview(a) {
    const prev = $('#tPrev');
    if (!prev) return;
    const s = Math.floor(a / PER);
    prev.textContent = a
      ? s
        ? `Otomatis mendapat +${s} stamp`
        : 'Di bawah Rp 1.000.000 — tercatat tanpa stamp'
      : '\u00a0';
  }

  async function refreshMembers() {
    const res = await api('/api/members');
    members = res.members || {};
  }

  async function refreshTreatments() {
    const res = await api('/api/treatments');
    treatments = res.treatments || [];
  }

  async function refreshRewards() {
    const res = await api('/api/rewards');
    if (res.rewards) REWARD = res.rewards;
  }

  (async () => {
    try {
      if (publicMemberId) {
        lockPublicHeader();
        try {
          const res = await api(`/api/members/${encodeURIComponent(publicMemberId)}`);
          if (res.rewards) REWARD = res.rewards;
          renderPublicMemberView(res.member || null);
        } catch {
          renderPublicMemberView(null);
        }
      } else {
        await Promise.all([refreshMembers(), refreshTreatments(), refreshRewards()]);
        setTab('members');
      }
    } catch (err) {
      $('#appRoot').innerHTML = `<main class="single"><div class="pane empty">Gagal memuat data: ${esc(
        err.message
      )}</div></main>`;
    }
  })();
})();
