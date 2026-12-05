import { describe, it, expect } from "vitest";
import { SKILL_TABS } from "./constants";
import { parseSkillTab } from "./helpers";

describe("parseSkillTab", () => {
  it("opens the context tab right after Config and falls back to Preview for unknown values", () => {
    expect(parseSkillTab("context")).toBe("context");
    const keys = SKILL_TABS.map((t) => t.key);
    expect(keys[keys.indexOf("config") + 1]).toBe("context");
    expect(parseSkillTab("nope")).toBe("preview");
    expect(parseSkillTab(null)).toBe("preview");
  });
});
