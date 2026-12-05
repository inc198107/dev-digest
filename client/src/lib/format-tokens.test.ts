import { describe, it, expect } from "vitest";
import { formatTokenSize } from "./format-tokens";

describe("formatTokenSize", () => {
  it("shows values below 1,000 as integers", () => {
    expect(formatTokenSize(0)).toBe("0");
    expect(formatTokenSize(950)).toBe("950");
    expect(formatTokenSize(999)).toBe("999");
  });

  it("shows thousands with one decimal and drops a trailing .0", () => {
    expect(formatTokenSize(1000)).toBe("1K");
    expect(formatTokenSize(1200)).toBe("1.2K");
    expect(formatTokenSize(4000)).toBe("4K");
    expect(formatTokenSize(12_340)).toBe("12.3K");
  });
});
