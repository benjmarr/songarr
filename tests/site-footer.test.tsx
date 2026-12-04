// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SiteFooter } from "@/components/site-footer";
import { version } from "@/package.json";

afterEach(() => cleanup());

describe("SiteFooter", () => {
  it("shows the running version next to the support and source links", () => {
    render(<SiteFooter />);

    expect(screen.getByText(`v${version}`).closest("footer")).not.toBeNull();
    expect(screen.getByRole("link", { name: /GitHub/ })).toBeDefined();
  });
});
