import { describe, expect, test } from "bun:test";
import { planFlip, type Point } from "../utils/flip";

const m = (entries: [string, number, number][]) =>
  new Map<string, Point>(entries.map(([k, x, y]) => [k, { x, y }]));

describe("planFlip", () => {
  test("a card that moved plays from its old offset", () => {
    const plan = planFlip(m([["a", 0, 0]]), m([["a", 100, 50]]), 1000);
    expect(plan.moves).toEqual([{ key: "a", dx: -100, dy: -50 }]);
    expect(plan.enters).toEqual([]);
    expect(plan.exits).toEqual([]);
  });

  test("new cards enter and missing cards exit", () => {
    const plan = planFlip(m([["a", 0, 0], ["b", 0, 100]]), m([["a", 0, 0], ["c", 0, 200]]), 1000);
    expect(plan.moves).toEqual([]);
    expect(plan.enters).toEqual(["c"]);
    expect(plan.exits).toEqual(["b"]);
  });

  test("a card that would travel too far fades in instead", () => {
    const plan = planFlip(m([["a", 0, 0]]), m([["a", 0, 3000]]), 1200);
    expect(plan.moves).toEqual([]);
    expect(plan.enters).toEqual(["a"]);
  });

  test("sub-pixel re-packs are left alone", () => {
    const plan = planFlip(m([["a", 10, 10]]), m([["a", 10.2, 10.1]]), 1000);
    expect(plan).toEqual({ moves: [], enters: [], exits: [] });
  });
});
