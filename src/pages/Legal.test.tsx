import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import Legal from "./Legal";

function renderLegal() {
  return render(
    <MemoryRouter initialEntries={["/legal"]}>
      <Legal />
    </MemoryRouter>
  );
}

describe("Legal page", () => {
  it("allows both personal and commercial use and removes non-commercial restriction", () => {
    renderLegal();

    expect(screen.getByText(/personal and commercial/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/private, non-commercial use/i)
    ).not.toBeInTheDocument();
  });

  it("references the GNU AGPL v3 license and links to GitHub repository and LICENSE", () => {
    renderLegal();

    const licenseLink = screen.getByRole("link", {
      name: /GNU Affero General Public License v3\.0 \(GNU AGPL v3\)/i,
    });
    expect(licenseLink).toHaveAttribute(
      "href",
      "https://github.com/graflinger/sql-for-files/blob/main/LICENSE"
    );

    const repoLink = screen.getByRole("link", { name: /GitHub repository/i });
    expect(repoLink).toHaveAttribute(
      "href",
      "https://github.com/graflinger/sql-for-files"
    );
  });

  it("clarifies third-party library licenses and displays the updated date", () => {
    renderLegal();

    expect(
      screen.getByText(/third-party content and open-source libraries/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/December 1, 2026/)).toBeInTheDocument();
  });
});
