import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { Sparkline } from "./Sparkline";

afterEach(cleanup);

describe("Sparkline", () => {
  it("SPEC-05 AC-126 skips nulls, draws one point without NaN and renders nothing for all-null", () => {
    const gaps = render(<Sparkline data={[1, null, 3]} />);
    const d = gaps.container.querySelector("path")!.getAttribute("d")!;
    /** Two real points give a two-vertex path, the null is not drawn as zero. */
    expect(d.match(/[ML]/g)).toHaveLength(2);
    /** The path never contains NaN. */
    expect(d).not.toContain("NaN");
    cleanup();

    const single = render(<Sparkline data={[5]} />);
    const dSingle = single.container.querySelector("path")!.getAttribute("d")!;
    /** One point yields a valid path and a dot, with no NaN. */
    expect(dSingle).not.toContain("NaN");
    /** A single point is drawn as a dot. */
    expect(single.container.querySelector("circle")).not.toBeNull();
    cleanup();

    const empty = render(<Sparkline data={[null, null]} />);
    /** All-null data renders nothing. */
    expect(empty.container.firstChild).toBeNull();
  });
});
