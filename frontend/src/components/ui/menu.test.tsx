import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Menu, MenuContent, MenuDotsTrigger, MenuItem } from "./menu";

describe("MenuContent", () => {
  it("opens on the overlay layer, above the sticky admin top bar", async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuDotsTrigger label="Job actions" />
        <MenuContent>
          <MenuItem>Duplicate</MenuItem>
        </MenuContent>
      </Menu>,
    );
    await user.click(screen.getByRole("button", { name: "Job actions" }));
    const panel = await screen.findByRole("menu");
    expect(panel).toHaveClass("z-50");
    expect(panel).not.toHaveClass("z-10");
  });
});
