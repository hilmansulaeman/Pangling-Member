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

function stampsOf(member) {
  return (member.tx || []).reduce((acc, t) => acc + (Number(t.stamps) || 0), 0);
}

function cardInfo(member) {
  const total = stampsOf(member);
  const done = Math.floor(total / SLOTS);
  const card = total > 0 && total % SLOTS === 0 ? done : done + 1;
  const filled = total - (card - 1) * SLOTS;
  return { total, card, filled };
}

function normalizePhone(hp) {
  let d = String(hp || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return d.length >= 10 ? d : '';
}

function getUnlockedRewardsRange(beforeTotal, afterTotal, rewardMap = REWARD) {
  const hits = [];
  for (let s = beforeTotal + 1; s <= afterTotal; s++) {
    const slot = ((s - 1) % SLOTS) + 1;
    const cardNum = Math.floor((s - 1) / SLOTS) + 1;
    if (rewardMap[slot]) {
      hits.push({
        key: `${cardNum}-${slot}`,
        card: cardNum,
        slot,
        reward: rewardMap[slot],
      });
    }
  }
  return hits;
}

function computeStampHistory(member, rewardMap = REWARD) {
  const txs = member.tx || [];
  let running = 0;
  const events = [];

  for (const t of txs) {
    const stamps = Number(t.stamps) || 0;
    const beforeTotal = running;
    const afterTotal = running + stamps;
    running = afterTotal;

    const unlocked = getUnlockedRewardsRange(beforeTotal, afterTotal, rewardMap);
    const cardAfter = afterTotal > 0 ? Math.floor((afterTotal - 1) / SLOTS) + 1 : 1;
    const slotAfter = afterTotal > 0 ? ((afterTotal - 1) % SLOTS) + 1 : 0;

    events.push({
      id: t.id,
      memberId: member.id,
      memberName: member.name,
      memberHp: member.hp || '',
      date: t.date,
      createdAt: t.createdAt || null,
      amount: Number(t.amount) || 0,
      stamps,
      beforeTotal,
      afterTotal,
      card: cardAfter,
      slotAfter,
      note: t.note || '',
      source: t.source || 'manual',
      unlockedRewards: unlocked,
    });
  }

  return events.reverse();
}

function todayStr() {
  const d = new Date();
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

module.exports = {
  REWARD,
  PER,
  SLOTS,
  stampsOf,
  cardInfo,
  normalizePhone,
  getUnlockedRewardsRange,
  computeStampHistory,
  todayStr,
};
