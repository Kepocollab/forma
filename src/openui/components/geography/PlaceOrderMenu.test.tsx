import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlaceOrderMenu } from "./PlaceOrderMenu";

describe("PlaceOrderMenu custom optical-glass stop selector", () => {
  it("renders a native-free 44px combobox trigger instead of an OS select", () => {
    const html = renderToStaticMarkup(
      <PlaceOrderMenu value={1} count={4} labels={["Paris", "London", "Tokyo", "NYC"]} fr={false} onChange={vi.fn()} />,
    );
    expect(html).not.toContain("<select");
    expect(html).toContain('data-testid="geo-order-trigger"');
    expect(html).toContain('aria-label="Place order"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain(">2<");
  });

  it("localizes aria-label for French and disables when count <= 1", () => {
    const html = renderToStaticMarkup(
      <PlaceOrderMenu value={0} count={1} labels={["Paris"]} fr onChange={vi.fn()} />,
    );
    expect(html).toContain('aria-label="Position du lieu"');
    expect(html).toContain("disabled");
  });
});
