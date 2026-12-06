// Why games end in a draw, from reviewed games. Draws between players who both know the endgame are rare:
// most often a won game was not finished.
const mine = (m) => (m.side === "me" ? m.win_after : 100 - m.win_after); // my winning chances after the move

const TERMINATION_TEXT = {
  stalemate: "You stalemated your opponent: after your last move they had no legal move and were not in check. With a big lead, before every quiet move ask whether the enemy king still has a square.",
  repetition: "The same position appeared three times. When you are ahead, repeating moves means you ran out of ideas. Pick a plan: push a passed pawn, bring the king, trade a pair of pieces.",
  "50move": "Fifty moves went by without a capture or a pawn move. When you are winning, make progress every few moves: a pawn push, a trade, a cut-off of the king.",
  insufficient: "No side had enough material left to mate. The win was lost earlier, when material was traded or lost.",
  timevsinsufficient: "You ran out of time but the opponent could not mate, so it was a draw. In a won ending, play the technique quickly and keep a few seconds in reserve.",
  agreed: "You agreed to a draw. Do not agree to a draw when your position is clearly better.",
  draw: "The game ended in a draw.",
};

export function drawAnalysis(analyses) {
  const draws = analyses.filter((a) => a.result === "draw");
  const result = { draws: draws.length, thrown: [], saved: 0, even: 0 };
  for (const a of draws) {
    const curve = a.moves.map(mine);
    const peak = curve.length ? Math.max(...curve) : 50;
    const above = curve.findIndex((v) => v >= 80);
    if (above < 0) { (Math.min(...curve) <= 20 ? result.saved++ : result.even++); continue; }
    // First move after the position was clearly winning that dropped it below 65%.
    const dropIdx = a.moves.findIndex((m, i) => i >= above && m.side === "me" && m.win_before >= 75 && m.win_after < 65);
    const drop = dropIdx >= 0 ? a.moves[dropIdx] : null;
    const text = TERMINATION_TEXT[a.termination] ?? TERMINATION_TEXT.draw;
    result.thrown.push({
      url: a.url, date: a.date, opening: a.opening, termination: a.termination, peak: Math.round(peak),
      explanation: `${drop ? `You were winning (${Math.round(drop.win_before)}%) before ${drop.move_no} ${drop.played}, which dropped your chances to ${Math.round(drop.win_after)}%${drop.best ? `; ${drop.best} kept the win` : ""}. ` : `You reached ${Math.round(peak)}% winning chances. `}${text}`,
    });
  }
  const byTermination = {};
  for (const t of result.thrown) byTermination[t.termination] = (byTermination[t.termination] ?? 0) + 1;
  return { ...result, by_termination: byTermination };
}

export function drawFindings(d) {
  const out = [];
  if (d.draws < 3) return out;
  if (d.thrown.length >= 2) {
    const stale = d.by_termination.stalemate ?? 0;
    out.push({
      id: "draws-thrown", level: d.thrown.length >= 4 ? "high" : "medium", tag: "drills",
      title: "You draw games you were winning",
      body: `${d.thrown.length} of your ${d.draws} draws came from a position where you had over 80% winning chances${stale ? ` (${stale} by stalemate)` : ""}. At this level a draw is rarely a fair result: the win was not finished.`,
      action: "Practise the standard endings: queen or rook against a bare king, and promoting a pawn. They take two minutes each and remove this kind of draw.",
    });
  }
  if (d.saved >= 2) {
    out.push({ id: "draws-saved", level: "good", tag: null, title: "You save lost games", body: `${d.saved} of your ${d.draws} draws came from positions where you were close to lost.`, action: "Resilience is a real skill. Keep fighting." });
  }
  return out;
}

// Without the engine: how your drawn games ended.
export function drawTerminations(games) {
  const out = {};
  for (const g of games) if (g.result === "draw") out[g.termination] = (out[g.termination] ?? 0) + 1;
  return out;
}
