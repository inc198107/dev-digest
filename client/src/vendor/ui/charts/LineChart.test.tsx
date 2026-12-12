import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { LineChart, formatYTick, isolatedPoints } from "./LineChart";

afterEach(cleanup);

describe("LineChart", () => {
  it("SPEC-05 AC-131 accepts null points and a single-point series", () => {
    const { container } = render(
      <LineChart
        series={[
          { name: "a", color: "red", data: [0.7, null, 0.9] },
          { name: "b", color: "blue", data: [null, 0.8, null] },
        ]}
        ariaLabel="Recall over runs"
      />,
    );
    /** The chart mounts with null gaps and exposes its accessible name. */
    expect(screen.getByRole("group", { name: "Recall over runs" })).toBeInTheDocument();
    /** Null gaps never leak NaN into the rendered chart. */
    expect(container.innerHTML).not.toContain("NaN");
  });

  it("SPEC-05 AC-132 draws markers as labelled images positioned by index", () => {
    render(
      <LineChart
        series={[{ name: "a", color: "red", data: [0.7, 0.8, 0.9, 0.85, 0.9] }]}
        markers={[
          { index: 0, label: "Start" },
          { index: 2, label: "Prompt changed" },
          { index: 4, label: "End" },
        ]}
      />,
    );
    /** Each marker is an img with its label, at index / (n - 1) of the width. */
    expect(screen.getByRole("img", { name: "Start" }).style.left).toBe("0%");
    /** A middle marker sits at half of the chart width. */
    expect(screen.getByRole("img", { name: "Prompt changed" }).style.left).toBe("50%");
    /** The last marker sits at the full chart width. */
    expect(screen.getByRole("img", { name: "End" }).style.left).toBe("100%");
  });
});

describe("formatYTick", () => {
  it("SPEC-05 AC-131 labels quarter ticks of the 0..1 trend axis exactly", () => {
    /** Ticks of a 0..1 domain are 0, 0.25, 0.5, 0.75, 1: none may be rounded to a neighbouring value. */
    expect([0, 0.25, 0.5, 0.75, 1].map(formatYTick)).toEqual(["0.0", "0.25", "0.5", "0.75", "1.0"]);
    /** Tenth ticks of the default 0.6..1 domain keep their one-decimal labels. */
    expect([0.6, 0.7, 0.8, 0.9].map(formatYTick)).toEqual(["0.6", "0.7", "0.8", "0.9"]);
  });
});

describe("isolatedPoints", () => {
  it("SPEC-05 AC-131 marks a point between null gaps so the trend still shows it as a dot", () => {
    /** A metric that is null on the middle run (a single must-not-flag case) leaves both ends unconnected. */
    expect([...isolatedPoints([1, null, 0.5])]).toEqual([0, 2]);
    /** A lone point of a series is isolated too. */
    expect([...isolatedPoints([null, 0.8, null])]).toEqual([1]);
    /** Points joined by a segment need no dot. */
    expect([...isolatedPoints([0.7, 0.8, null, 0.9])]).toEqual([3]);
    /** A series with no points has no isolated points. */
    expect(isolatedPoints([null, null]).size).toBe(0);
  });
});
