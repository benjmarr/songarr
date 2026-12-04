// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/toast-provider", () => ({ useToast: () => ({ error: vi.fn() }) }));

const { LogoutButton } = await import("@/components/ui/logout-button");

afterEach(() => cleanup());

describe("LogoutButton", () => {
  it("is icon-only by default", () => {
    render(<LogoutButton />);
    expect(screen.getByRole("button", { name: "Log out" }).querySelector(".sr-only")).not.toBeNull();
  });

  it("shows its label in words when given one", () => {
    render(<LogoutButton label="Sign out" />);
    expect(screen.getByRole("button", { name: "Sign out" }).textContent).toContain("Sign out");
  });
});
