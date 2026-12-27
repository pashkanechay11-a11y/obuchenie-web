// Spaced repetition (Leitner intervals), daily exam plan, and offline answer scoring
window.LabLingoStudy = (function () {
  const passScore = 70;
  const intervals = [1, 3, 7, 14, 30];

  function dateKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function after(day, days) {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
    return dateKey(d);
  }

  function isLearned(q) {
    return (q.lastScore ?? 0) >= passScore;
  }

  function isDue(q, today = new Date()) {
    if (!q.due) return isLearned(q);
    return q.due <= dateKey(today);
  }

  function answered(q, score, today = new Date()) {
    const box = Number(q.box) || 0;
    if (score < passScore) {
      return { ...q, lastScore: score, box: 0, due: after(today, 1) };
    }
    if (box > 0 && !isDue(q, today)) {
      return { ...q, lastScore: score };
    }
    const nextBox = box < intervals.length ? box + 1 : intervals.length;
    return {
      ...q,
      lastScore: score,
      box: nextBox,
      due: after(today, intervals[nextBox - 1]),
      learnedOn: q.learnedOn || dateKey(today),
    };
  }

  function daysUntil(dateStr, today = new Date()) {
    if (!dateStr) return null;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    const examUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((examUtc - todayUtc) / 86400000);
  }

  function todayPlan(questions, examDate, today = new Date()) {
    const due = questions.filter((q) => isDue(q, today));
    const daysRaw = daysUntil(examDate, today);
    if (daysRaw === null) return due;

    const todayStr = dateKey(today);
    const fresh = questions.filter((q) => !q.learnedOn && !isDue(q, today) && !isLearned(q));
    const learnedToday = questions.filter((q) => q.learnedOn === todayStr).length;
    const days = Math.max(1, daysRaw);
    const quota = Math.max(0, Math.ceil((fresh.length + learnedToday) / days) - learnedToday);
    return [...due, ...fresh.slice(0, quota)];
  }

  function keywordScore(answer, model) {
    const words = [...new Set(
      String(model || '').toLowerCase().split(/[^a-zа-яё0-9]+/).filter((w) => w.length >= 5)
    )];
    if (!words.length) return 75;
    const text = String(answer || '').toLowerCase();
    const matches = words.filter((w) => text.includes(w)).length;
    const ratio = Math.min(1, Math.max(0.2, matches / (words.length * 0.35)));
    return Math.round(ratio * 100);
  }

  return {
    passScore,
    intervals,
    dateKey,
    isLearned,
    isDue,
    answered,
    daysUntil,
    todayPlan,
    keywordScore,
  };
})();
