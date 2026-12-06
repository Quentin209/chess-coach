// Progress tracking: are you improving, and is the training the cause? Pure functions over reviews and the training store.
import { aggregateMistakes } from "./stats.mjs";
import { mistakeTags } from "./puzzles.mjs";

const byTime = (a, b) => `${a.date} ${a.id}`.localeCompare(`${b.date} ${b.id}`);
const round = (n, d = 2) => +n.toFixed(d);

// Reviewed games in chronological order, cut into batches of `size`. A short last batch (< 5) joins the previous one.
export function batches(analyses, size = 10) {
  const sorted = [...analyses].sort(byTime);
  const out = [];
  for (let i = 0; i < sorted.length; i += size) out.push(sorted.slice(i, i + size));
  if (out.length > 1 && out.at(-1).length < 5) out[out.length - 2].push(...out.pop());
  return out;
}

export function batchMetrics(batch) {
  const a = aggregateMistakes(batch);
  return {
    from: batch[0].date, to: batch.at(-1).date, games: batch.length,
    blunders: a.per_game.blunders,
    mistakes: a.per_game.mistakes,
    accuracy: a.avg_accuracy.all,
    hanging: round(a.blunder_types.reply_wins_material / batch.length),
    thrown_wins: round(a.thrown_wins / batch.length),
    score_pct: a.record.n ? a.record.score_pct : null,
  };
}

// Series for the charts, plus a verdict comparing the first and the last batch.
export function progressSeries(analyses, size = 10) {
  const bs = batches(analyses, size);
  if (bs.length < 2) return { enough: false, batches: bs.length, points: [] };
  const points = bs.map(batchMetrics);
  const first = points[0], last = points.at(-1);
  const verdict = (key, lowerIsBetter) => {
    const delta = last[key] - first[key];
    const small = Math.abs(delta) < (key === "accuracy" ? 1 : 0.15);
    return { first: first[key], last: last[key], delta: round(delta), trend: small ? "flat" : (delta < 0) === lowerIsBetter ? "better" : "worse" };
  };
  return {
    enough: true, batches: bs.length, points,
    blunders: verdict("blunders", true), accuracy: verdict("accuracy", false), hanging: verdict("hanging", true), thrown_wins: verdict("thrown_wins", true),
  };
}

const TRAINABLE = (m) => m.side === "me" && (m.class === "mistake" || m.class === "blunder") && m.win_before >= 25;

// Does training work? Per kind of mistake, compares how often it happens per game in games played before
// your first training attempt and after it. Only compares with at least 5 games on each side.
export function trainingEffect(store, analyses) {
  const firstTrained = store.history?.[0]?.t?.slice(0, 10);
  if (!firstTrained) return { started: false };
  const before = analyses.filter((a) => a.date < firstTrained);
  const after = analyses.filter((a) => a.date >= firstTrained);
  const attempts = store.history.length;
  if (before.length < 5 || after.length < 5) return { started: true, enough: false, since: firstTrained, before: before.length, after: after.length, attempts };

  const perGame = (games, tag) => games.flatMap((a) => a.moves.filter(TRAINABLE)).filter((m) => mistakeTags(m).includes(tag)).length / games.length;
  const tried = {};
  for (const h of store.history) for (const t of new Set(h.tags)) (tried[t] ||= []).push(h);
  const tags = Object.entries(tried)
    .filter(([, hs]) => hs.length >= 5)
    .map(([tag, hs]) => {
      const b = perGame(before, tag), a = perGame(after, tag);
      return { tag, attempts: hs.length, success_pct: round((100 * hs.filter((h) => h.correct).length) / hs.length, 0), before_per_game: round(b), after_per_game: round(a), change_pct: b ? round((100 * (a - b)) / b, 0) : null };
    })
    .sort((x, y) => (x.change_pct ?? 0) - (y.change_pct ?? 0));

  const blunders = (games) => aggregateMistakes(games).per_game.blunders;
  return { started: true, enough: true, since: firstTrained, before: before.length, after: after.length, attempts, blunders_before: blunders(before), blunders_after: blunders(after), tags };
}

// What to do this week: the problems the reviews show, ordered by how costly they are, with the exercise count.
export function focusPlan(findings, stats) {
  const items = findings.filter((f) => f.tag && (f.level === "high" || f.level === "medium")).slice(0, 3)
    .map((f) => ({ title: f.title, tag: f.tag, action: f.action }));
  return { items, due_now: stats.due_now, streak: stats.days_trained_streak, weakest: stats.weakest_tags.slice(0, 3) };
}
