import { render, screen } from "@testing-library/react-native";
import { ProductCard } from "../src/components/ProductCard";
import { product } from "./fixtures";

describe("ProductCard", () => {
  it("shows title, brand and a formatted price, with one accessible label", async () => {
    await render(<ProductCard product={product("p1", "Round frames No. 5")} />);
    expect(screen.getByText("Round frames No. 5")).toBeTruthy();
    expect(screen.getByText("Demo Atelier")).toBeTruthy();
    expect(screen.getByText(/1,?500/)).toBeTruthy();
    const link = screen.getByRole("link");
    expect(link.props.accessibilityLabel).toContain("Round frames No. 5");
    expect(link.props.accessibilityLabel).toContain("Demo Atelier");
  });
  it("marks look-alikes with Similar (and never on plain cards); the label says not the same item", async () => {
    const { rerender } = await render(<ProductCard product={product("p1")} />);
    expect(screen.queryByText("Similar")).toBeNull();
    await rerender(<ProductCard product={product("p1")} label="similar" />);
    expect(screen.getByText("Similar")).toBeTruthy();
    expect(screen.getByRole("link").props.accessibilityLabel).toContain("Similar, not the same item");
  });
  it("shows the old price only when it is higher", async () => {
    await render(<ProductCard product={product("p1", "Bag", { price: 900, compare_at_price: 1200 })} />);
    expect(screen.getByText(/1,?200/)).toBeTruthy();
  });
  it("offers a Save action to screen readers (long press does the same)", async () => {
    await render(<ProductCard product={product("p1")} />);
    expect(screen.getByRole("link").props.accessibilityActions).toEqual([{ name: "save", label: "Save" }]);
  });
});
