import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import Privacy from "./Privacy";

function renderPrivacy() {
  return render(
    <MemoryRouter initialEntries={["/privacy"]}>
      <Privacy />
    </MemoryRouter>
  );
}

describe("Privacy page", () => {
  it("documents Cloudflare hosting and Cloudflare Web Analytics without undeclared CDNs", () => {
    renderPrivacy();

    expect(screen.getByRole("heading", { name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Website Hosting" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Cloudflare Web Analytics" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/jsdelivr/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/extensions\.duckdb\.org/i)).not.toBeInTheDocument();
  });

  it("displays the updated Last Updated date", () => {
    renderPrivacy();
    expect(screen.getByText(/December 1, 2026/)).toBeInTheDocument();
  });
});
