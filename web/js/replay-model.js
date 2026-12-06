// Pure helpers for the game replay: no DOM, no engine, testable in Node.
import { explainMistake } from "./coach.js";

// My winning chances (0-100) at each position 0..n of a reviewed game.
export function evalCurve(moves) {
  if (!moves.length) return [50];
  const mine = (m, v) => (m.side === "me" ? v : 100 - v);
  return [mine(moves[0], moves[0].win_before), ...moves.map((m) => mine(m, m.win_after))];
}

const r = (n) => Math.round(n);

// What to say about the move that led to position `idx` (1-based ply), or null at the start.
export function commentFor(m) {
  if (!m) return null;
  if (m.side === "me") {
    if (m.class) return { kind: m.class, text: explainMistake(m), tryable: !!m.best };
    return { kind: "good", text: `${m.move_no} ${m.played}: a good move. Your winning chances after it: ${r(m.win_after)}%.` };
  }
  if (m.class) return { kind: "opp", text: `${m.move_no} ${m.played}: a ${m.class} by your opponent (their chances ${r(m.win_before)}% to ${r(m.win_after)}%).${m.best ? ` ${m.best} was better.` : ""}` };
  return { kind: "neutral", text: `${m.move_no} ${m.played}` };
}

// SVG path for the curve, and the x position of each point, in a w x h box (0% at the bottom).
export function curvePoints(values, w = 300, h = 70) {
  const n = Math.max(1, values.length - 1);
  return values.map((v, i) => [+((i / n) * w).toFixed(1), +(h - (v / 100) * h).toFixed(1)]);
}

export const indexFromX = (x, width, count) => Math.max(0, Math.min(count - 1, Math.round((x / width) * (count - 1))));

// Move list rows: [{no, white: {idx, san, cls}, black: {...}|null}]
export function movePairs(moves) {
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    const cell = (m, k) => (m ? { idx: k + 1, san: m.played, cls: m.side === "me" ? m.class : null } : null);
    rows.push({ no: i / 2 + 1, white: cell(moves[i], i), black: cell(moves[i + 1], i + 1) });
  }
  return rows;
}
