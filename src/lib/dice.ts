/**
 * Dice engine.
 *
 * The server is the single source of randomness: the client only *animates*
 * the values it receives, so the visual roll can never disagree with the log.
 * Supports: 2d6+3, d20, 4d6kh3, 2d20kl1, 1d100, chained modifiers, adv/dis.
 */
import { randomInt } from "node:crypto";
import type { DiceResult, DiceTermResult } from "./types";

export interface DiceInstruction {
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: { mode: "h" | "l"; n: number };
}

export interface ParsedFormula {
  formula: string;
  dice: DiceInstruction[];
  constant: number;
}

export type Rng = (sides: number) => number;

export function cryptoRng(sides: number): number {
  return randomInt(1, sides + 1);
}

const MAX_TERMS = 24;
const MAX_DICE_PER_TERM = 100;
const MAX_SIDES = 1000;

export class FormulaError extends Error {}

export function parseFormula(input: string): ParsedFormula {
  const formula = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!formula) throw new FormulaError("Fórmula vazia.");
  if (formula.length > 120) throw new FormulaError("Fórmula muito longa.");
  if (!/^[0-9d+\-*()khml]+$/.test(formula)) throw new FormulaError("Caracteres inválidos na fórmula.");

  const dice: DiceInstruction[] = [];
  let constant = 0;
  let sign: 1 | -1 = 1;
  let index = 0;
  let terms = 0;
  let expectingTerm = true;

  while (index < formula.length) {
    const char = formula[index];
    if (char === "+" || char === "-") {
      sign = char === "-" ? -1 : 1;
      index += 1;
      expectingTerm = true;
      continue;
    }
    if (!expectingTerm) throw new FormulaError("Operador ausente na fórmula.");
    const rest = formula.slice(index);
    const diceMatch = /^(\d{0,3})d(\d{1,4})(?:(kh|kl|k)(\d{1,3}))?/.exec(rest);
    if (diceMatch) {
      const count = diceMatch[1] === "" ? 1 : Number(diceMatch[1]);
      const sides = Number(diceMatch[2]);
      if (!Number.isFinite(count) || count < 1 || count > MAX_DICE_PER_TERM) {
        throw new FormulaError(`Quantidade de dados inválida (máx. ${MAX_DICE_PER_TERM}).`);
      }
      if (!Number.isFinite(sides) || sides < 2 || sides > MAX_SIDES) {
        throw new FormulaError(`Dado inválido: d${diceMatch[2]} (use de d2 a d${MAX_SIDES}).`);
      }
      const keepRaw = diceMatch[3];
      const keepN = diceMatch[4] ? Number(diceMatch[4]) : undefined;
      const instruction: DiceInstruction = { sign, count, sides };
      if (keepRaw && keepN !== undefined) {
        const mode = keepRaw === "kl" ? "l" : "h";
        instruction.keep = { mode, n: Math.max(1, Math.min(keepN, count)) };
      }
      dice.push(instruction);
      index += diceMatch[0].length;
      expectingTerm = false;
      terms += 1;
      continue;
    }
    const numMatch = /^(\d{1,4})/.exec(rest);
    if (numMatch) {
      constant += sign * Number(numMatch[1]);
      index += numMatch[0].length;
      expectingTerm = false;
      terms += 1;
      continue;
    }
    throw new FormulaError(`Não foi possível interpretar a fórmula em "${rest.slice(0, 12)}".`);
  }

  if (expectingTerm) throw new FormulaError("Fórmula incompleta.");
  if (terms === 0) throw new FormulaError("Fórmula sem termos.");
  if (terms > MAX_TERMS) throw new FormulaError("Fórmula com termos demais.");
  if (dice.length === 0 && constant === 0) throw new FormulaError("Fórmula sem efeito.");
  return { formula, dice, constant };
}

export function rollFormula(formula: string, rng: Rng = cryptoRng): DiceResult {
  const parsed = parseFormula(formula);
  return rollParsed(parsed, rng);
}

export function rollParsed(parsed: ParsedFormula, rng: Rng = cryptoRng): DiceResult {
  const terms: DiceTermResult[] = [];
  let total = parsed.constant;

  for (const instruction of parsed.dice) {
    const rolls: number[] = [];
    for (let i = 0; i < instruction.count; i += 1) rolls.push(clampRoll(rng(instruction.sides), instruction.sides));
    const indexed = rolls.map((value, i) => ({ value, i }));
    let kept = indexed;
    let dropped: typeof indexed = [];
    if (instruction.keep) {
      const sorted =
        instruction.keep.mode === "h"
          ? [...indexed].sort((a, b) => b.value - a.value || a.i - b.i)
          : [...indexed].sort((a, b) => a.value - b.value || a.i - b.i);
      const keepSet = new Set(sorted.slice(0, instruction.keep.n).map((d) => d.i));
      kept = indexed.filter((d) => keepSet.has(d.i));
      dropped = indexed.filter((d) => !keepSet.has(d.i));
    }
    const termResult: DiceTermResult = {
      sides: instruction.sides,
      rolls,
      kept: kept.map((d) => d.value),
      dropped: dropped.map((d) => d.value),
    };
    terms.push(termResult);
    total += instruction.sign * kept.reduce((sum, d) => sum + d.value, 0);
  }

  return {
    formula: parsed.formula,
    terms,
    modifier: parsed.constant,
    total,
    mode: "public",
  };
}

function clampRoll(value: number, sides: number): number {
  if (!Number.isFinite(value)) return 1;
  const int = Math.floor(value);
  if (int < 1) return 1;
  if (int > sides) return sides;
  return int;
}

/** Advantage/disadvantage helper used by the quick-roll bar. */
export function advantageFormula(sides: number, mode: "adv" | "dis" | "normal", modifier = 0): string {
  const mod = modifier === 0 ? "" : modifier > 0 ? `+${modifier}` : `${modifier}`;
  if (mode === "adv") return `2d${sides}kh1${mod}`;
  if (mode === "dis") return `2d${sides}kl1${mod}`;
  return `1d${sides}${mod}`;
}

export function describeResult(result: DiceResult): string {
  const pieces = result.terms.map((term) => {
    const detail = term.rolls.join(", ");
    const dropped = term.dropped.length ? ` (descarta ${term.dropped.join(", ")})` : "";
    return `d${term.sides}[${detail}]${dropped}`;
  });
  const mod = result.modifier === 0 ? "" : result.modifier > 0 ? ` + ${result.modifier}` : ` - ${Math.abs(result.modifier)}`;
  return `${pieces.join(" + ")}${mod}`;
}
