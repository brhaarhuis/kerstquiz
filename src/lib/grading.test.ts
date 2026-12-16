import { describe, expect, it } from "vitest";
import { groupAnswers, normalizeAnswer, suggestVerdict } from "./grading";

describe("normalizeAnswer", () => {
  it("ignores case, accents, punctuation and articles", () => {
    expect(normalizeAnswer("  Het Café!  ")).toBe("cafe");
    expect(normalizeAnswer("Rock & Roll")).toBe("rock en roll");
  });
});

describe("suggestVerdict", () => {
  it("matches exact answers regardless of case", () => {
    expect(suggestVerdict("amsterdam", "Amsterdam")).toBe("match");
  });
  it("flags small spelling mistakes as close", () => {
    expect(suggestVerdict("Amsterdm", "Amsterdam")).toBe("close");
    expect(suggestVerdict("Tsjaikovski", "Tsjaikovsky")).toBe("close");
  });
  it("accepts listed variants", () => {
    expect(suggestVerdict("Sinterklaas", "Sint-Nicolaas", ["Sinterklaas"])).toBe("match");
  });
  it("finds the answer inside a longer sentence", () => {
    expect(suggestVerdict("ik denk Amsterdam", "Amsterdam")).toBe("match");
  });
  it("does not accept different answers", () => {
    expect(suggestVerdict("Rotterdam", "Amsterdam")).toBe("unlikely");
  });
  it("requires numbers to match exactly", () => {
    expect(suggestVerdict("1945", "1944")).toBe("unlikely");
    expect(suggestVerdict("1944", "1944")).toBe("match");
  });
});

describe("groupAnswers", () => {
  it("groups identical answers and puts likely matches first", () => {
    const groups = groupAnswers(
      [
        { text_answer: "Rotterdam" },
        { text_answer: "amsterdam" },
        { text_answer: "Amsterdam " },
        { text_answer: "Amsterdm" },
      ],
      "Amsterdam",
    );
    expect(groups.map((g) => [g.label, g.items.length, g.suggestion])).toEqual([
      ["amsterdam", 2, "match"],
      ["Amsterdm", 1, "close"],
      ["Rotterdam", 1, "unlikely"],
    ]);
  });
});
