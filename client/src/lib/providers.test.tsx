import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMutation } from "@tanstack/react-query";
import { Providers } from "./providers";
import { ApiError } from "./api";
import { isRateLimited } from "./computed-time";

/**
 * Button that runs a mutation which fails with the given status.
 * @param props `status` of the ApiError, optional `meta` for the mutation.
 */
function Failing({ status, withMeta }: { status: number; withMeta: boolean }) {
  const m = useMutation({
    mutationFn: async () => {
      throw new ApiError(`server said ${status}`, status);
    },
    meta: withMeta
      ? { errorMessage: (err: unknown) => (isRateLimited(err) ? "Custom limit text" : null) }
      : undefined,
  });
  return <button onClick={() => m.mutate()}>go</button>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Providers MutationCache.onError", () => {
  it("toasts meta.errorMessage once, and falls back to the ApiError message", async () => {
    const user = userEvent.setup();
    const first = render(
      <Providers>
        <Failing status={429} withMeta />
      </Providers>,
    );
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(await screen.findAllByText("Custom limit text")).toHaveLength(1);
    expect(screen.queryByText("server said 429")).toBeNull();
    first.unmount();

    render(
      <Providers>
        <Failing status={429} withMeta={false} />
      </Providers>,
    );
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(await screen.findAllByText("server said 429")).toHaveLength(1);
  });

  it("falls back to the error message when meta returns null (non-429)", async () => {
    const user = userEvent.setup();
    render(
      <Providers>
        <Failing status={500} withMeta />
      </Providers>,
    );
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(await screen.findAllByText("server said 500")).toHaveLength(1);
  });
});
