import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LazyLassoLayer } from "./LazyLassoLayer";
import { LazySavedCreationsHost } from "@/components/creations/LazySavedCreationsHost";

describe("Lazy Home overlays", () => {
  it("renders null at initial paint so Lasso and SavedFolder stay off the critical path", () => {
    expect(renderToStaticMarkup(<LazyLassoLayer lang="en" isNative={false} hasLiveKey />)).toBe("");
    expect(renderToStaticMarkup(<LazySavedCreationsHost lang="en" />)).toBe("");
  });
});
